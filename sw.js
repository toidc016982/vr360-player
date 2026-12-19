const CACHE_NAME = 'vr360-player-v5';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icon.svg'
];

const localVideos = new Map();

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || !data.type) return;

  if (data.type === 'SET_VIDEO') {
    localVideos.clear();
    localVideos.set(data.key, {
      file: data.file,
      mime: data.mime || 'video/mp4'
    });
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true, key: data.key });
    }
    return;
  }

  if (data.type === 'PING') {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true });
    }
  }
});

function handleLocalVideoRequest(key, request) {
  const entry = localVideos.get(key);
  if (!entry || !entry.file) {
    return new Response('Video not found', { status: 404 });
  }

  const { file, mime } = entry;
  const total = file.size;
  const rangeHeader = request.headers.get('range');

  if (!rangeHeader) {
    return new Response(file, {
      status: 200,
      statusText: 'OK',
      headers: {
        'Content-Type': mime,
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      }
    });
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    return new Response('Invalid Range', {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }

  let start;
  let end;

  if (match[1] === '' && match[2] !== '') {
    const suffixLen = parseInt(match[2], 10);
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  } else {
    start = match[1] === '' ? 0 : parseInt(match[1], 10);
    if (match[2] !== '') {
      end = Math.min(parseInt(match[2], 10), total - 1);
    } else {
      const maxChunk = 4 * 1024 * 1024;
      end = Math.min(start + maxChunk - 1, total - 1);
    }
  }

  if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= total || end < start) {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }

  const slice = file.slice(start, end + 1, mime);
  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': mime,
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store'
    }
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol === 'blob:' || url.origin !== self.location.origin) return;

  const localMatch = url.pathname.match(/\/__local_video__\/([^/]+)$/);
  if (localMatch) {
    event.respondWith(handleLocalVideoRequest(localMatch[1], request));
    return;
  }

  if (request.headers.has('range')) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
  );
});
