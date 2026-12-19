(() => {
  'use strict';

  const STORAGE_KEY = 'vr360_player_settings_v1';
  const DEG2RAD = Math.PI / 180;

  const DEFAULT_SETTINGS = {
    projection: 'mono',
    distortion: 0.18,
    ipd: 0.0,
    fov: 90,
    sensitivity: 1.0
  };

  // DOM elements
  const canvas = document.getElementById('glCanvas');
  let video = document.getElementById('video');
  const fileInput = document.getElementById('fileInput');

  const welcomeOverlay = document.getElementById('welcomeOverlay');
  const btnPickWelcome = document.getElementById('btnPickWelcome');
  const btnDemoMode = document.getElementById('btnDemoMode');

  const countdownOverlay = document.getElementById('countdownOverlay');
  const countdownNumber = document.getElementById('countdownNumber');
  const btnCancelCountdown = document.getElementById('btnCancelCountdown');
  const toastBanner = document.getElementById('toastBanner');
  const centerPlayBtn = document.getElementById('centerPlayBtn');

  const hud = document.getElementById('hud');
  const btnPick = document.getElementById('btnPick');
  const fileNameEl = document.getElementById('fileName');
  const btnVR = document.getElementById('btnVR');
  const btnGyro = document.getElementById('btnGyro');
  const btnRecenter = document.getElementById('btnRecenter');
  const btnSettings = document.getElementById('btnSettings');

  const settingsPanel = document.getElementById('settingsPanel');
  const btnCloseSettings = document.getElementById('btnCloseSettings');
  const projectionSelect = document.getElementById('projectionSelect');
  const distortionRange = document.getElementById('distortionRange');
  const distortionVal = document.getElementById('distortionVal');
  const ipdRange = document.getElementById('ipdRange');
  const ipdVal = document.getElementById('ipdVal');
  const fovRange = document.getElementById('fovRange');
  const fovVal = document.getElementById('fovVal');
  const sensitivityRange = document.getElementById('sensitivityRange');
  const sensitivityVal = document.getElementById('sensitivityVal');
  const btnResetSettings = document.getElementById('btnResetSettings');
  const statusText = document.getElementById('statusText');

  const btnPlay = document.getElementById('btnPlay');
  const btnDelayPlay = document.getElementById('btnDelayPlay');
  const seekBar = document.getElementById('seekBar');
  const timeDisplay = document.getElementById('timeDisplay');
  const btnLoop = document.getElementById('btnLoop');
  const btnMute = document.getElementById('btnMute');

  // Ensure inline playback on iOS Safari and remove crossorigin for blob: URLs
  video.removeAttribute('crossorigin');
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');

  // App state
  const settings = loadSettings();
  let isStereo = false;
  let hasVideo = false;
  let currentObjectUrl = null;
  let isSeeking = false;
  let hudHideTimer = null;
  let countdownTimer = null;
  let toastTimer = null;
  let wakeLock = null;
  let needsFrameUpload = false;
  let checkedFirstUpload = false;
  let currentLoop = true;
  let currentMuted = false;
  let activeLoadId = 0;
  let activeFile = null;
  let detectedCodecInfo = '';
  let texAllocatedW = 0;
  let texAllocatedH = 0;
  let lastUploadedTime = -1;
  let hasRVFC = false;
  let usingServiceWorkerStream = false;

  // Orientation & camera state
  let gyroEnabled = false;
  let gyroListening = false;
  let hasGyroData = false;
  let manualYaw = 0;
  let manualPitch = 0;
  let yawOffset = 0;
  let deviceQuat = [0, 0, 0, 1];
  const rotMatrix = new Float32Array(9);

  // Pointer drag state
  let isDragging = false;
  let dragMoved = false;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;

  // --- Settings Persistence ---
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors in private browsing
    }
  }

  function syncSettingsUI() {
    projectionSelect.value = settings.projection;
    distortionRange.value = String(settings.distortion);
    distortionVal.textContent = Number(settings.distortion).toFixed(2);
    ipdRange.value = String(settings.ipd);
    ipdVal.textContent = Number(settings.ipd).toFixed(3);
    fovRange.value = String(settings.fov);
    fovVal.textContent = `${Math.round(settings.fov)}°`;
    sensitivityRange.value = String(settings.sensitivity);
    sensitivityVal.textContent = `${Number(settings.sensitivity).toFixed(1)}x`;
  }

  function setStatus(msg) {
    statusText.textContent = msg;
  }

  function showToast(msg, isError = false, durationMs = 4500) {
    setStatus(msg);
    toastBanner.textContent = msg;
    toastBanner.classList.toggle('is-error', isError);
    toastBanner.classList.remove('hidden');
    clearTimeout(toastTimer);
    if (durationMs > 0) {
      toastTimer = setTimeout(() => {
        toastBanner.classList.add('hidden');
      }, durationMs);
    }
  }

  // --- Quaternion & Matrix Math ---
  function quatFromAxisAngle(ax, ay, az, rad) {
    const half = rad * 0.5;
    const s = Math.sin(half);
    return [ax * s, ay * s, az * s, Math.cos(half)];
  }

  // Intrinsic YXZ Euler: Ry(y) * Rx(x) * Rz(z)
  function quatFromEulerYXZ(x, y, z) {
    const c1 = Math.cos(x * 0.5);
    const c2 = Math.cos(y * 0.5);
    const c3 = Math.cos(z * 0.5);
    const s1 = Math.sin(x * 0.5);
    const s2 = Math.sin(y * 0.5);
    const s3 = Math.sin(z * 0.5);

    return [
      s1 * c2 * c3 + c1 * s2 * s3,
      c1 * s2 * c3 - s1 * c2 * s3,
      c1 * c2 * s3 - s1 * s2 * c3,
      c1 * c2 * c3 + s1 * s2 * s3
    ];
  }

  function quatMultiply(a, b) {
    const ax = a[0], ay = a[1], az = a[2], aw = a[3];
    const bx = b[0], by = b[1], bz = b[2], bw = b[3];
    return [
      ax * bw + aw * bx + ay * bz - az * by,
      ay * bw + aw * by + az * bx - ax * bz,
      az * bw + aw * bz + ax * by - ay * bx,
      aw * bw - ax * bx - ay * by - az * bz
    ];
  }

  // Column-major 3x3 rotation matrix for WebGL uniformMatrix3fv
  function quatToMat3(q, out) {
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;

    out[0] = 1 - (yy + zz);
    out[1] = xy + wz;
    out[2] = xz - wy;

    out[3] = xy - wz;
    out[4] = 1 - (xx + zz);
    out[5] = yz + wx;

    out[6] = xz + wy;
    out[7] = yz - wx;
    out[8] = 1 - (xx + yy);
  }

  function updateRotationMatrix() {
    if (gyroEnabled && hasGyroData) {
      const qYaw = quatFromAxisAngle(0, 1, 0, yawOffset);
      const qFinal = quatMultiply(qYaw, deviceQuat);
      quatToMat3(qFinal, rotMatrix);
    } else {
      const qFinal = quatFromEulerYXZ(manualPitch, manualYaw, 0);
      quatToMat3(qFinal, rotMatrix);
    }
  }

  function recenterView() {
    if (gyroEnabled && hasGyroData) {
      const tempMat = new Float32Array(9);
      quatToMat3(deviceQuat, tempMat);
      // Forward ray (0, 0, -1) transformed by deviceQuat = -col2
      const fx = -tempMat[6];
      const fz = -tempMat[8];
      const currentYaw = Math.atan2(fx, -fz);
      yawOffset = -currentYaw;
    } else {
      manualYaw = 0;
      manualPitch = 0;
    }
    setStatus('Đã đặt lại hướng nhìn về phía trước.');
  }

  // --- WebGL2 (preferred) / WebGL1 Setup ---
  const glOpts = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance'
  };
  let gl = canvas.getContext('webgl2', glOpts);
  const isWebGL2 = Boolean(gl);
  if (!gl) {
    gl = canvas.getContext('webgl', glOpts);
  }

  if (!gl) {
    setStatus('Trình duyệt không hỗ trợ WebGL.');
    alert('Thiết bị hoặc trình duyệt này không hỗ trợ WebGL.');
    return;
  }

  const VERT_SRC = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = aPos * 0.5 + 0.5;
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FRAG_SRC = `
    precision highp float;
    const float PI = 3.14159265359;

    varying vec2 vUv;

    uniform sampler2D uTex;
    uniform mat3 uRotMatrix;
    uniform float uEyeAspect;
    uniform float uInvAspectSq;
    uniform int uStereo;
    uniform int uProjection;
    uniform float uTanHalfFov;
    uniform float uDistortion;
    uniform float uIpdShift;
    uniform int uHasVideo;

    vec4 renderCalibrationGrid(float u, float v, vec3 dir) {
      float gridU = abs(fract(u * 12.0) - 0.5);
      float gridV = abs(fract(v * 6.0) - 0.5);
      float line = smoothstep(0.03, 0.0, min(gridU, gridV));

      float horizon = smoothstep(0.015, 0.0, abs(dir.y));
      float frontMark = smoothstep(0.06, 0.02, length(vec2(u - 0.5, v - 0.5)));

      vec3 sky = mix(vec3(0.05, 0.09, 0.18), vec3(0.08, 0.19, 0.34), clamp(dir.y * 0.5 + 0.5, 0.0, 1.0));
      vec3 col = mix(sky, vec3(0.22, 0.74, 0.97), line * 0.45);
      col = mix(col, vec3(0.98, 0.75, 0.14), horizon * 0.85);
      col = mix(col, vec3(0.13, 0.83, 0.93), frontMark * 0.9);
      return vec4(col, 1.0);
    }

    void main() {
      if (uStereo == 1 && abs(vUv.x - 0.5) < 0.0012) {
        gl_FragColor = vec4(0.18, 0.18, 0.18, 1.0);
        return;
      }

      int eye = (uStereo == 1 && vUv.x >= 0.5) ? 1 : 0;
      float localX = (uStereo == 1)
        ? (eye == 0 ? vUv.x * 2.0 : (vUv.x - 0.5) * 2.0)
        : vUv.x;

      vec2 p = vec2(localX * 2.0 - 1.0, vUv.y * 2.0 - 1.0);
      if (uStereo == 1) {
        p.x += (eye == 0) ? -uIpdShift : uIpdShift;
      }

      vec2 pc = vec2(p.x * uEyeAspect, p.y);

      vec2 pd = pc;
      if (uStereo == 1 && uDistortion > 0.001) {
        float r2 = dot(pc, pc) * uInvAspectSq;
        float distScale = 1.0 + uDistortion * r2 + (uDistortion * 0.4) * r2 * r2;
        pd = pc * distScale;
        if (abs(pd.x) > uEyeAspect || abs(pd.y) > 1.0) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
      }

      vec3 rayCam = normalize(vec3(pd.x * uTanHalfFov, pd.y * uTanHalfFov, -1.0));
      vec3 dir = normalize(uRotMatrix * rayCam);

      float lon = atan(dir.x, -dir.z);
      float lat = asin(clamp(dir.y, -1.0, 1.0));

      float u = 0.5 + lon / (2.0 * PI);
      float v = 0.5 - lat / PI;

      if (uHasVideo == 0) {
        gl_FragColor = renderCalibrationGrid(u, v, dir);
        return;
      }

      vec2 texUv = vec2(u, v);
      if (uProjection == 1) {
        texUv = vec2(u, eye == 0 ? v * 0.5 : 0.5 + v * 0.5);
      } else if (uProjection == 2) {
        texUv = vec2(eye == 0 ? u * 0.5 : 0.5 + u * 0.5, v);
      } else if (uProjection == 3) {
        float u180 = 0.5 + lon / PI;
        if (u180 < 0.0 || u180 > 1.0) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
        texUv = vec2(eye == 0 ? u180 * 0.5 : 0.5 + u180 * 0.5, v);
      }

      gl_FragColor = texture2D(uTex, texUv);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader error: ${info}`);
    }
    return shader;
  }

  function createProgram(vertSrc, fragSrc) {
    const vs = compileShader(gl.VERTEX_SHADER, vertSrc);
    const fs = compileShader(gl.FRAGMENT_SHADER, fragSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Link error: ${gl.getProgramInfoLog(prog)}`);
    }
    return prog;
  }

  const program = createProgram(VERT_SRC, FRAG_SRC);
  gl.useProgram(program);

  const quadBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );

  const aPosLoc = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPosLoc);
  gl.vertexAttribPointer(aPosLoc, 2, gl.FLOAT, false, 0, 0);

  const uniforms = {
    uTex: gl.getUniformLocation(program, 'uTex'),
    uRotMatrix: gl.getUniformLocation(program, 'uRotMatrix'),
    uEyeAspect: gl.getUniformLocation(program, 'uEyeAspect'),
    uInvAspectSq: gl.getUniformLocation(program, 'uInvAspectSq'),
    uStereo: gl.getUniformLocation(program, 'uStereo'),
    uProjection: gl.getUniformLocation(program, 'uProjection'),
    uTanHalfFov: gl.getUniformLocation(program, 'uTanHalfFov'),
    uDistortion: gl.getUniformLocation(program, 'uDistortion'),
    uIpdShift: gl.getUniformLocation(program, 'uIpdShift'),
    uHasVideo: gl.getUniformLocation(program, 'uHasVideo')
  };

  // Video texture (NPOT-safe)
  const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
  let downscaleCanvas = null;
  let downscaleCtx = null;

  const videoTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, videoTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([0, 0, 0, 255])
  );

  function getUploadSource() {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw <= maxTexSize && vh <= maxTexSize) {
      return { src: video, w: vw, h: vh };
    }

    const cap = Math.min(maxTexSize, 2048);
    const scale = Math.min(cap / vw, cap / vh);
    const tw = Math.max(1, Math.floor(vw * scale));
    const th = Math.max(1, Math.floor(vh * scale));
    if (!downscaleCanvas) {
      downscaleCanvas = document.createElement('canvas');
      downscaleCtx = downscaleCanvas.getContext('2d');
    }
    if (downscaleCanvas.width !== tw || downscaleCanvas.height !== th) {
      downscaleCanvas.width = tw;
      downscaleCanvas.height = th;
    }
    downscaleCtx.drawImage(video, 0, 0, tw, th);
    return { src: downscaleCanvas, w: tw, h: th };
  }

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  }

  function getProjectionIndex() {
    switch (settings.projection) {
      case 'tb': return 1;
      case 'sbs': return 2;
      case 'vr180': return 3;
      default: return 0;
    }
  }

  function renderFrame() {
    resizeCanvas();
    updateRotationMatrix();

    const videoReady = hasVideo && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0;
    const shouldUpload = videoReady && (
      needsFrameUpload || (!hasRVFC && !video.paused && video.currentTime !== lastUploadedTime)
    );

    if (shouldUpload) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, videoTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      try {
        const { src, w, h } = getUploadSource();
        if (w === texAllocatedW && h === texAllocatedH) {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
        } else {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
          texAllocatedW = w;
          texAllocatedH = h;
        }
        lastUploadedTime = video.currentTime;
        needsFrameUpload = false;
        if (!checkedFirstUpload) {
          checkedFirstUpload = true;
          const glErr = gl.getError();
          if (glErr !== gl.NO_ERROR) {
            showToast(`Lỗi WebGL (${glErr}) khi nạp khung hình video.`, true, 8000);
          }
        }
      } catch (err) {
        if (!checkedFirstUpload) {
          checkedFirstUpload = true;
          showToast(`Không thể vẽ video lên WebGL: ${err && err.message ? err.message : 'Lỗi không xác định'}`, true, 8000);
        }
      }
    }

    const eyeWidth = isStereo ? (canvas.width * 0.5) : canvas.width;
    const eyeAspect = eyeWidth / Math.max(1, canvas.height);
    const invAspectSq = 1.0 / Math.max(1.0, eyeAspect * eyeAspect);
    const tanHalfFov = Math.tan(settings.fov * DEG2RAD * 0.5);

    gl.uniform1i(uniforms.uTex, 0);
    gl.uniformMatrix3fv(uniforms.uRotMatrix, false, rotMatrix);
    gl.uniform1f(uniforms.uEyeAspect, eyeAspect);
    gl.uniform1f(uniforms.uInvAspectSq, invAspectSq);
    gl.uniform1i(uniforms.uStereo, isStereo ? 1 : 0);
    gl.uniform1i(uniforms.uProjection, getProjectionIndex());
    gl.uniform1f(uniforms.uTanHalfFov, tanHalfFov);
    gl.uniform1f(uniforms.uDistortion, settings.distortion);
    gl.uniform1f(uniforms.uIpdShift, settings.ipd);
    gl.uniform1i(uniforms.uHasVideo, videoReady ? 1 : 0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    requestAnimationFrame(renderFrame);
  }

  // --- Gyroscope Handling ---
  function onDeviceOrientation(e) {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    hasGyroData = true;

    const alpha = e.alpha * DEG2RAD;
    const beta = e.beta * DEG2RAD;
    const gamma = e.gamma * DEG2RAD;

    const rawOrient = typeof window.orientation === 'number'
      ? window.orientation
      : (window.screen && window.screen.orientation ? window.screen.orientation.angle : 0);
    const orient = (rawOrient || 0) * DEG2RAD;

    const qEuler = quatFromEulerYXZ(beta, alpha, -gamma);
    const q1 = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];
    const q0 = quatFromAxisAngle(0, 0, 1, -orient);
    deviceQuat = quatMultiply(quatMultiply(qEuler, q1), q0);
  }

  function startGyroListener() {
    if (!gyroListening) {
      window.addEventListener('deviceorientation', onDeviceOrientation, true);
      gyroListening = true;
    }
    gyroEnabled = true;
    btnGyro.classList.add('is-active');
    btnGyro.setAttribute('aria-pressed', 'true');
  }

  function stopGyroListener() {
    gyroEnabled = false;
    btnGyro.classList.remove('is-active');
    btnGyro.setAttribute('aria-pressed', 'false');
    setStatus('Đã tắt Gyro (vuốt tay để xoay).');
  }

  // Must be called synchronously inside a user click handler for iOS Safari
  function requestGyroPermission(silentIfUnavailable) {
    if (!window.isSecureContext) {
      setStatus('iOS yêu cầu HTTPS (vd: GitHub Pages) để bật Gyro.');
      return;
    }

    const DOE = window.DeviceOrientationEvent;
    if (!DOE) {
      if (!silentIfUnavailable) setStatus('Thiết bị không hỗ trợ cảm biến Gyro.');
      return;
    }

    if (typeof DOE.requestPermission === 'function') {
      DOE.requestPermission()
        .then((state) => {
          if (state === 'granted') {
            startGyroListener();
            setStatus('Đã bật Gyro.');
          } else {
            stopGyroListener();
            setStatus('Bạn đã từ chối quyền cảm biến chuyển động.');
          }
        })
        .catch(() => {
          setStatus('Không thể xin quyền Gyro. Hãy mở qua HTTPS trên Safari.');
        });
    } else {
      startGyroListener();
      setStatus('Đã bật Gyro.');
    }
  }

  // --- Wake Lock ---
  async function requestWakeLock() {
    if (!('wakeLock' in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    } catch {
      // Ignore if unsupported or battery-saver blocks it
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (isStereo || !video.paused)) {
      requestWakeLock();
    }
  });

  // --- HUD Auto-Hide & Pointer Controls ---
  function showHud(autoHide = true) {
    hud.classList.remove('hud-hidden');
    clearTimeout(hudHideTimer);
    if (autoHide && settingsPanel.classList.contains('hidden')) {
      hudHideTimer = setTimeout(() => {
        if (!video.paused || isStereo) {
          hud.classList.add('hud-hidden');
        }
      }, 4000);
    }
  }

  function toggleHud() {
    if (hud.classList.contains('hud-hidden')) {
      showHud(true);
    } else if (settingsPanel.classList.contains('hidden')) {
      clearTimeout(hudHideTimer);
      hud.classList.add('hud-hidden');
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    isDragging = true;
    dragMoved = false;
    startX = lastX = e.clientX;
    startY = lastY = e.clientY;
  });

  window.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) {
      dragMoved = true;
    }

    const scale = 0.0035 * settings.sensitivity;
    if (gyroEnabled && hasGyroData) {
      yawOffset += dx * scale;
    } else {
      manualYaw += dx * scale;
      manualPitch = Math.max(-85 * DEG2RAD, Math.min(85 * DEG2RAD, manualPitch + dy * scale));
    }
  });

  window.addEventListener('pointerup', () => {
    if (!isDragging) return;
    isDragging = false;
    if (!dragMoved) {
      toggleHud();
    }
  });

  window.addEventListener('pointercancel', () => {
    isDragging = false;
  });

  // --- Video & File Handling ---
  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updatePlayButton() {
    btnPlay.textContent = video.paused ? 'Phát' : 'Tạm dừng';
  }

  function openFilePicker() {
    fileInput.value = '';
    fileInput.click();
  }

  function syncMuteButton() {
    btnMute.classList.toggle('is-active', video.muted);
    btnMute.setAttribute('aria-pressed', String(video.muted));
    btnMute.textContent = video.muted ? 'Tắt tiếng' : 'Tiếng';
  }

  function tryPlayVideo(fromUserGesture) {
    const playPromise = video.play();
    if (!playPromise || typeof playPromise.then !== 'function') {
      centerPlayBtn.classList.add('hidden');
      updatePlayButton();
      requestWakeLock();
      return;
    }

    playPromise
      .then(() => {
        centerPlayBtn.classList.add('hidden');
        updatePlayButton();
        requestWakeLock();
      })
      .catch(() => {
        if (fromUserGesture && !video.muted) {
          currentMuted = true;
          video.muted = true;
          syncMuteButton();
          video.play()
            .then(() => {
              centerPlayBtn.classList.add('hidden');
              updatePlayButton();
              requestWakeLock();
              showToast('Đang phát (tạm tắt tiếng do iOS chặn tự phát, bấm "Tắt tiếng" để bật lại).', false, 5000);
            })
            .catch(() => {
              updatePlayButton();
              centerPlayBtn.classList.remove('hidden');
              showToast('Đã nạp video — bấm nút ▶ giữa màn hình để phát.', false, 6000);
            });
        } else {
          updatePlayButton();
          centerPlayBtn.classList.remove('hidden');
          showToast('Đã nạp video — bấm nút ▶ giữa màn hình để phát.', false, 6000);
        }
      });
  }

  function inferVideoMime(file) {
    if (file.type && file.type.startsWith('video/')) return file.type;
    const name = (file.name || '').toLowerCase();
    if (name.endsWith('.mov')) return 'video/quicktime';
    if (name.endsWith('.webm')) return 'video/webm';
    if (name.endsWith('.m4v') || name.endsWith('.mp4')) return 'video/mp4';
    return 'video/mp4';
  }

  async function sniffVideoCodec(file) {
    try {
      const chunk = 131072;
      const headBuf = await file.slice(0, Math.min(chunk, file.size)).arrayBuffer();
      const headBytes = new Uint8Array(headBuf);
      let ascii = '';
      for (let i = 0; i < headBytes.length; i++) {
        const b = headBytes[i];
        ascii += (b >= 32 && b <= 126) ? String.fromCharCode(b) : ' ';
      }
      if (file.size > chunk) {
        const tailStart = Math.max(chunk, file.size - chunk);
        const tailBuf = await file.slice(tailStart, file.size).arrayBuffer();
        const tailBytes = new Uint8Array(tailBuf);
        ascii += ' ';
        for (let i = 0; i < tailBytes.length; i++) {
          const b = tailBytes[i];
          ascii += (b >= 32 && b <= 126) ? String.fromCharCode(b) : ' ';
        }
      }

      if (headBytes.length >= 4 && headBytes[0] === 0x1a && headBytes[1] === 0x45 && headBytes[2] === 0xdf && headBytes[3] === 0xa3) {
        return ascii.toLowerCase().includes('webm') ? 'WebM (Safari iOS hỗ trợ hạn chế)' : 'MKV (iOS Safari không hỗ trợ)';
      }
      if (ascii.startsWith('RIFF') && ascii.includes('AVI ')) {
        return 'AVI (iOS Safari không hỗ trợ)';
      }
      if (ascii.includes('ftyp')) {
        if (ascii.includes('avc1') || ascii.includes('avc3')) return 'MP4/MOV (H.264)';
        if (ascii.includes('hvc1')) return 'MP4/MOV (HEVC hvc1)';
        if (ascii.includes('hev1')) return 'MP4/MOV (HEVC hev1 — Safari thường từ chối hev1)';
        if (ascii.includes('vp09') || ascii.includes('vp08')) return 'MP4 (VP9/VP8 — iOS Safari không hỗ trợ)';
        if (ascii.includes('av01')) return 'MP4 (AV1 — iOS Safari không hỗ trợ)';
        return 'MP4/MOV (codec khác)';
      }
      return 'Không rõ định dạng';
    } catch {
      return 'Không rõ định dạng';
    }
  }

  function bindVideoEvents(v, loadId, onStageFail) {
    let stageFailed = false;
    const failOnce = (code) => {
      if (loadId !== activeLoadId || stageFailed) return;
      stageFailed = true;
      onStageFail(code);
    };

    v.addEventListener('loadedmetadata', () => {
      if (loadId !== activeLoadId) return;
      timeDisplay.textContent = `00:00 / ${formatTime(v.duration)}`;
      showToast(`Đã nạp: ${v.videoWidth}×${v.videoHeight} • ${formatTime(v.duration)}`, false, 3500);
    });

    ['loadeddata', 'canplay', 'seeked', 'playing'].forEach((evt) => {
      v.addEventListener(evt, () => {
        if (loadId !== activeLoadId) return;
        needsFrameUpload = true;
      });
    });

    v.addEventListener('timeupdate', () => {
      if (loadId !== activeLoadId) return;
      if (isSeeking || !Number.isFinite(v.duration) || v.duration <= 0) return;
      seekBar.value = String(Math.round((v.currentTime / v.duration) * 1000));
      timeDisplay.textContent = `${formatTime(v.currentTime)} / ${formatTime(v.duration)}`;
    });

    v.addEventListener('play', () => {
      if (loadId !== activeLoadId) return;
      centerPlayBtn.classList.add('hidden');
      updatePlayButton();
    });

    v.addEventListener('pause', () => {
      if (loadId !== activeLoadId) return;
      updatePlayButton();
      if (hasVideo && countdownOverlay.classList.contains('hidden')) {
        centerPlayBtn.classList.remove('hidden');
      }
    });

    v.addEventListener('error', () => {
      failOnce(v.error ? v.error.code : 4);
    });

    return failOnce;
  }

  function createFreshVideo(loadId, onStageFail) {
    const old = video;
    if (old) {
      try {
        old.pause();
        old.removeAttribute('src');
        old.innerHTML = '';
        old.remove();
      } catch {
        // Ignore cleanup errors
      }
    }

    const v = document.createElement('video');
    v.id = 'video';
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.preload = 'auto';
    v.loop = currentLoop;
    v.muted = currentMuted;
    canvas.insertAdjacentElement('afterend', v);
    video = v;

    texAllocatedW = 0;
    texAllocatedH = 0;
    lastUploadedTime = -1;
    hasRVFC = typeof v.requestVideoFrameCallback === 'function';
    if (hasRVFC) {
      const onVideoFrame = () => {
        if (loadId !== activeLoadId) return;
        needsFrameUpload = true;
        v.requestVideoFrameCallback(onVideoFrame);
      };
      v.requestVideoFrameCallback(onVideoFrame);
    }

    const failOnce = bindVideoEvents(v, loadId, onStageFail);
    return { v, failOnce };
  }

  async function registerFileInServiceWorker(key, file, mime) {
    if (!('serviceWorker' in navigator)) return false;

    let controller = navigator.serviceWorker.controller;
    if (!controller) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve();
        };
        const timer = setTimeout(finish, 1500);
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          clearTimeout(timer);
          finish();
        }, { once: true });
        navigator.serviceWorker.ready.then(() => {
          if (navigator.serviceWorker.controller) {
            clearTimeout(timer);
            finish();
          }
        }).catch(() => {});
      });
      controller = navigator.serviceWorker.controller;
    }

    if (!controller) return false;

    return new Promise((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(false), 2000);
      channel.port1.onmessage = (ev) => {
        clearTimeout(timer);
        resolve(Boolean(ev.data && ev.data.ok));
      };
      try {
        controller.postMessage({ type: 'SET_VIDEO', key, file, mime }, [channel.port2]);
      } catch {
        clearTimeout(timer);
        resolve(false);
      }
    });
  }

  setInterval(() => {
    if (hasVideo && usingServiceWorkerStream && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
      try {
        navigator.serviceWorker.controller.postMessage({ type: 'PING' });
      } catch {
        // Ignore keep-alive errors
      }
    }
  }, 20000);

  async function showFinalVideoError(file, mime, code, codecPromise) {
    centerPlayBtn.classList.add('hidden');
    let codecInfo = detectedCodecInfo;
    if (!codecInfo && codecPromise) {
      try {
        codecInfo = await codecPromise;
      } catch {
        codecInfo = '';
      }
    }
    const sizeMB = (file.size / 1048576).toFixed(1);
    const codecText = codecInfo ? ` • ${codecInfo}` : '';
    showToast(
      `Không phát được "${file.name}" (${sizeMB} MB, ${mime}${codecText}, mã ${code}). Hãy chuyển sang MP4 (H.264) hoặc mở file bằng app Aloha Browser.`,
      true,
      14000
    );
  }

  function loadFileWithFallback(file) {
    const loadId = ++activeLoadId;
    activeFile = file;
    detectedCodecInfo = '';
    const mime = inferVideoMime(file);
    const ext = mime === 'video/quicktime' ? '.mov' : (mime === 'video/webm' ? '.webm' : '.mp4');
    const swKey = `${loadId}${ext}`;

    const codecPromise = sniffVideoCodec(file).then((info) => {
      if (loadId === activeLoadId) {
        detectedCodecInfo = info;
      }
      return info;
    });

    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = null;
    }

    const typedBlob = (file.type && file.type.startsWith('video/'))
      ? file
      : new Blob([file], { type: mime });
    currentObjectUrl = URL.createObjectURL(typedBlob);

    const runStage = async (stage) => {
      if (loadId !== activeLoadId) return;
      checkedFirstUpload = false;
      needsFrameUpload = true;

      // Stage 0: Direct blob: URL via <source> (fastest for 4GB+ faststart MP4s, zero SW IPC)
      if (stage === 0) {
        usingServiceWorkerStream = false;
        const { v, failOnce } = createFreshVideo(loadId, () => {
          runStage(1);
        });
        const source = document.createElement('source');
        source.src = currentObjectUrl;
        source.type = mime;
        source.addEventListener('error', () => failOnce(4));
        v.appendChild(source);
        v.load();
        tryPlayVideo(false);
        return;
      }

      // Stage 1: Service Worker HTTP 206 Range streaming fallback
      if (stage === 1) {
        const swReady = await registerFileInServiceWorker(swKey, file, mime);
        if (loadId !== activeLoadId) return;

        if (swReady) {
          usingServiceWorkerStream = true;
          const { v, failOnce } = createFreshVideo(loadId, () => {
            runStage(2);
          });
          const streamUrl = new URL(`./__local_video__/${swKey}`, window.location.href).href;
          const source = document.createElement('source');
          source.src = streamUrl;
          source.type = mime;
          source.addEventListener('error', () => failOnce(4));
          v.appendChild(source);
          v.load();
          tryPlayVideo(false);
          return;
        }
        runStage(2);
        return;
      }

      // Stage 2: Alternate MIME blob fallback
      if (stage === 2) {
        usingServiceWorkerStream = false;
        const altMime = mime === 'video/quicktime' ? 'video/mp4' : 'video/quicktime';
        const { v, failOnce } = createFreshVideo(loadId, () => {
          runStage(3);
        });
        const source = document.createElement('source');
        source.src = currentObjectUrl;
        source.type = altMime;
        source.addEventListener('error', () => failOnce(4));
        v.appendChild(source);
        v.load();
        tryPlayVideo(false);
        return;
      }

      // Stage 3: Data URL fallback only for smaller files (<= 80 MB)
      if (stage === 3 && file.size <= 80 * 1024 * 1024) {
        usingServiceWorkerStream = false;
        showToast('Đang thử cách nạp dự phòng cho iOS Safari...', false, 4000);
        const reader = new FileReader();
        reader.onload = () => {
          if (loadId !== activeLoadId) return;
          const { v } = createFreshVideo(loadId, (errCode) => {
            showFinalVideoError(file, mime, errCode, codecPromise);
          });
          v.src = reader.result;
          v.load();
          tryPlayVideo(false);
        };
        reader.onerror = () => {
          if (loadId === activeLoadId) {
            showFinalVideoError(file, mime, 4, codecPromise);
          }
        };
        reader.readAsDataURL(typedBlob);
        return;
      }

      showFinalVideoError(file, mime, 4, codecPromise);
    };

    runStage(0);
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;

    cancelCountdown();
    hasVideo = true;
    fileNameEl.textContent = file.name;
    welcomeOverlay.classList.add('hidden');
    centerPlayBtn.classList.remove('hidden');
    showHud(true);

    const sizeMB = (file.size / 1048576).toFixed(1);
    showToast(`Đang nạp "${file.name}" (${sizeMB} MB)...`, false, 4000);

    loadFileWithFallback(file);
  });

  // --- UI Controls ---
  btnPickWelcome.addEventListener('click', openFilePicker);
  btnPick.addEventListener('click', openFilePicker);

  btnDemoMode.addEventListener('click', () => {
    welcomeOverlay.classList.add('hidden');
    isStereo = true;
    btnVR.classList.add('is-active');
    btnVR.setAttribute('aria-pressed', 'true');
    requestGyroPermission(true);
    requestWakeLock();
    showHud(true);
  });

  btnVR.addEventListener('click', () => {
    isStereo = !isStereo;
    btnVR.classList.toggle('is-active', isStereo);
    btnVR.setAttribute('aria-pressed', String(isStereo));
    if (isStereo) {
      if (!gyroEnabled) requestGyroPermission(true);
      requestWakeLock();
    }
    showHud(true);
  });

  btnGyro.addEventListener('click', () => {
    if (gyroEnabled) {
      stopGyroListener();
    } else {
      requestGyroPermission(false);
    }
    showHud(true);
  });

  btnRecenter.addEventListener('click', () => {
    recenterView();
    showHud(true);
  });

  btnSettings.addEventListener('click', () => {
    const isHidden = settingsPanel.classList.toggle('hidden');
    btnSettings.classList.toggle('is-active', !isHidden);
    btnSettings.setAttribute('aria-expanded', String(!isHidden));
    showHud(isHidden);
  });

  btnCloseSettings.addEventListener('click', () => {
    settingsPanel.classList.add('hidden');
    btnSettings.classList.remove('is-active');
    btnSettings.setAttribute('aria-expanded', 'false');
    showHud(true);
  });

  centerPlayBtn.addEventListener('click', () => {
    if (!hasVideo) {
      openFilePicker();
      return;
    }
    tryPlayVideo(true);
    showHud(true);
  });

  btnPlay.addEventListener('click', () => {
    if (!hasVideo) {
      openFilePicker();
      return;
    }
    if (video.paused) {
      tryPlayVideo(true);
    } else {
      video.pause();
    }
    showHud(true);
  });

  function cancelCountdown() {
    clearInterval(countdownTimer);
    countdownTimer = null;
    countdownOverlay.classList.add('hidden');
  }

  btnCancelCountdown.addEventListener('click', () => {
    cancelCountdown();
    if (hasVideo && video.paused) {
      centerPlayBtn.classList.remove('hidden');
    }
  });

  btnDelayPlay.addEventListener('click', () => {
    if (!hasVideo) {
      openFilePicker();
      return;
    }
    cancelCountdown();
    centerPlayBtn.classList.add('hidden');

    // Synchronously unlock <video> inside user gesture so post-countdown play() succeeds on iOS
    const unlockPromise = video.play();
    if (unlockPromise && typeof unlockPromise.then === 'function') {
      unlockPromise
        .then(() => {
          if (countdownTimer) video.pause();
        })
        .catch(() => {});
    }

    if (!isStereo) {
      isStereo = true;
      btnVR.classList.add('is-active');
      btnVR.setAttribute('aria-pressed', 'true');
    }
    if (!gyroEnabled) {
      requestGyroPermission(true);
    }
    requestWakeLock();

    let remain = 5;
    countdownNumber.textContent = String(remain);
    countdownOverlay.classList.remove('hidden');

    countdownTimer = setInterval(() => {
      remain -= 1;
      if (remain <= 0) {
        cancelCountdown();
        recenterView();
        tryPlayVideo(false);
        hud.classList.add('hud-hidden');
      } else {
        countdownNumber.textContent = String(remain);
      }
    }, 1000);
  });

  seekBar.addEventListener('input', () => {
    isSeeking = true;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      const target = (Number(seekBar.value) / 1000) * video.duration;
      timeDisplay.textContent = `${formatTime(target)} / ${formatTime(video.duration)}`;
    }
  });

  seekBar.addEventListener('change', () => {
    if (Number.isFinite(video.duration) && video.duration > 0) {
      video.currentTime = (Number(seekBar.value) / 1000) * video.duration;
    }
    isSeeking = false;
    showHud(true);
  });

  btnLoop.addEventListener('click', () => {
    currentLoop = !currentLoop;
    video.loop = currentLoop;
    btnLoop.classList.toggle('is-active', currentLoop);
    btnLoop.setAttribute('aria-pressed', String(currentLoop));
    showHud(true);
  });

  btnMute.addEventListener('click', () => {
    currentMuted = !currentMuted;
    video.muted = currentMuted;
    syncMuteButton();
    showHud(true);
  });

  // Settings bindings
  projectionSelect.addEventListener('change', () => {
    settings.projection = projectionSelect.value;
    saveSettings();
  });

  distortionRange.addEventListener('input', () => {
    settings.distortion = parseFloat(distortionRange.value);
    distortionVal.textContent = settings.distortion.toFixed(2);
    saveSettings();
  });

  ipdRange.addEventListener('input', () => {
    settings.ipd = parseFloat(ipdRange.value);
    ipdVal.textContent = settings.ipd.toFixed(3);
    saveSettings();
  });

  fovRange.addEventListener('input', () => {
    settings.fov = parseFloat(fovRange.value);
    fovVal.textContent = `${Math.round(settings.fov)}°`;
    saveSettings();
  });

  sensitivityRange.addEventListener('input', () => {
    settings.sensitivity = parseFloat(sensitivityRange.value);
    sensitivityVal.textContent = `${settings.sensitivity.toFixed(1)}x`;
    saveSettings();
  });

  btnResetSettings.addEventListener('click', () => {
    Object.assign(settings, DEFAULT_SETTINGS);
    saveSettings();
    syncSettingsUI();
    recenterView();
    setStatus('Đã khôi phục cài đặt mặc định.');
  });

  // Initialize
  syncSettingsUI();
  const glLabel = isWebGL2 ? 'WebGL2' : 'WebGL1';
  setStatus(window.isSecureContext
    ? `Sẵn sàng (v5 • ${glLabel} • maxTex ${maxTexSize})`
    : `Lưu ý: Cần mở qua HTTPS (GitHub Pages) để iPhone cấp quyền Gyro (v5 • ${glLabel}).`);
  requestAnimationFrame(renderFrame);

  // Register Service Worker for offline PWA usage & local range streaming
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js')
        .then((reg) => {
          if (reg && typeof reg.update === 'function') {
            reg.update().catch(() => {});
          }
        })
        .catch(() => {});
    });
  }
})();
