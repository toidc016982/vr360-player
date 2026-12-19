# VR 360° Player (PWA cho iPhone & Kính VR)

Ứng dụng web (PWA) **miễn phí 100%, không quảng cáo, chạy offline** giúp phát video VR 360° / 180° có sẵn trong **Ảnh (Photos)** hoặc **Tệp (Files)** trên iPhone và lắp vào kính **VR Box / Google Cardboard**.

Video được đọc trực tiếp từ bộ nhớ iPhone qua `URL.createObjectURL` — **không tải lên mạng**.

---

## Tính năng chính

- **Chế độ Kính VR (chia đôi 2 mắt):** Hỗ trợ hiệu chỉnh độ méo thấu kính và độ lệch 2 mắt (IPD) chống nhìn đôi.
- **Xoay theo cảm biến đầu (Gyroscope):** Xoay mượt khi gắn iPhone vào kính VR ở cả 2 chiều xoay ngang.
- **Hỗ trợ 4 định dạng VR phổ biến:**
  - `360° Thường (2D Mono)`
  - `360° 3D Trên-Dưới (Over-Under)`
  - `360° 3D Trái-Phải (Side-by-Side)`
  - `180° 3D Trái-Phải (VR180)`
- **Nút đếm ngược `⏱ 5s`:** Bật chế độ Kính VR, đếm ngược 5 giây để bạn kịp lắp iPhone vào kính rồi mới tự động phát.
- **Nút `Đặt lại góc`:** Đưa tâm video thẳng về phía trước mặt bạn.
- **Tự ẩn thanh điều khiển & giữ sáng màn hình (Wake Lock):** Chạm nhẹ vào màn hình để ẩn/hiện thanh điều khiển.

---

## Bước 1: Đưa lên GitHub Pages miễn phí (bắt buộc để có HTTPS)

> iOS Safari **bắt buộc trang web phải chạy qua HTTPS** mới cho phép cấp quyền cảm biến xoay đầu (Gyroscope). GitHub Pages cung cấp HTTPS miễn phí vĩnh viễn.

1. Đăng nhập GitHub và tạo một repository mới (ví dụ: `vr360-player`), để **Public**.
2. Tải toàn bộ 7 file trong thư mục này (`index.html`, `style.css`, `app.js`, `manifest.json`, `sw.js`, `icon.svg`, `README.md`) lên repository đó (bằng nút **Add file → Upload files** hoặc `git push`).
3. Vào **Settings → Pages** của repository:
   - Mục **Source**: chọn **Deploy from a branch**.
   - Mục **Branch**: chọn `main` (hoặc `master`) và thư mục `/ (root)` → bấm **Save**.
4. Chờ khoảng 1 phút, GitHub sẽ cấp đường dẫn dạng:
   `https://<ten-tai-khoan>.github.io/vr360-player/`

---

## Bước 2: Cài lên iPhone như một App thật

1. Mở **Safari** trên iPhone, truy cập vào đường dẫn GitHub Pages ở trên.
2. Bấm nút **Chia sẻ (biểu tượng mũi tên lên)** ở thanh dưới Safari → chọn **Thêm vào Màn hình chính (Add to Home Screen)** → bấm **Thêm**.
3. Mở biểu tượng **VR 360** vừa xuất hiện ngoài màn hình chính để chạy **toàn màn hình** (ẩn thanh địa chỉ Safari).

---

## Bước 3: Xem video VR 360° bằng kính VR

1. Bấm **Chọn video VR 360° trên iPhone** → chọn video từ **Thư viện ảnh** hoặc **Chọn tệp**.
2. Xoay ngang iPhone.
3. Bấm **Kính VR** (hoặc nút **`⏱ 5s`** ở góc dưới để có 5 giây lắp máy vào kính).
   - Lần đầu tiên Safari sẽ hỏi: *"Cho phép truy cập chuyển động và hướng"* → bấm **Cho phép (Allow)**.
4. Lắp iPhone vào kính VR sao cho **vạch chia đôi ở giữa màn hình** nằm đúng chính giữa 2 thấu kính.

---

## Mẹo xử lý khi hình bị mờ, nhìn đôi hoặc lệch góc

- **Nhìn thấy 2 hình không chập lại (nhìn đôi):** Mở **Cài đặt** → kéo thanh **Độ lệch 2 mắt (IPD)** sang trái hoặc phải cho đến khi 2 mắt chập thành 1 hình 3D rõ nét.
- **Viền hình bị cong quá hoặc chưa khớp thấu kính:** Chỉnh thanh **Độ méo thấu kính** (mặc định `0.18`; đặt `0.00` nếu muốn tắt bo méo).
- **Video không đúng chiều / bị tách đôi sai:** Vào **Cài đặt → Định dạng video** để đổi giữa `360° Thường`, `360° 3D Trên-Dưới`, `360° 3D Trái-Phải`, hoặc `180° 3D`.
- **Mở lên thấy hướng nhìn quay ra sau lưng:** Bấm **Đặt lại góc**.
- **Định dạng file khuyên dùng trên iPhone:** `.mp4` (H.264 / HEVC) hoặc `.mov`. Các file `.mkv` / `.avi` không được trình phát chuẩn của iOS hỗ trợ trực tiếp.
