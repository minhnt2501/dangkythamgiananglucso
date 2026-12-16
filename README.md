# Năng lực số | Vercel + Google Sheets

## Cấu trúc
- `public/index.html`: giao diện Liquid Glass và form đăng ký.
- `public/background.mp4`: video nền H.264 1600x1600, tải độc lập và được cache.
- `public/background.webp`: ảnh dự phòng.
- `api/register.js`: Vercel Function kiểm tra dữ liệu và ghi Google Sheets.

## Chuẩn bị Google Sheets
1. Tạo Google Sheet, tạo tab có tên **DangKy**.
2. Hàng đầu gồm: `Thời gian | Họ và tên | Giới tính | Ngày sinh | Lớp | Email | SĐT | Bảng thi | Ngôn ngữ`.
3. Trên Google Cloud Console, tạo/chọn project, bật **Google Sheets API**.
4. Tạo **Service Account**, tạo JSON key (bảo quản riêng tư). Chia sẻ Sheet cho email `client_email` trong JSON, quyền **Editor**.
5. Lấy Sheet ID từ URL giữa `/d/` và `/edit`.

## Triển khai Vercel
1. Giải nén, đưa cả thư mục lên GitHub repository riêng.
2. Vào https://vercel.com/new, import repository, chọn **Other** / không cần build command. Output Directory để mặc định.
3. Project Settings > Environment Variables (Production):
   - `GOOGLE_SHEET_ID`: ID Google Sheet.
   - `GOOGLE_SHEET_TAB`: `DangKy`.
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL`: `client_email` của service account.
   - `GOOGLE_PRIVATE_KEY`: `private_key` từ JSON (giữ nguyên các ký tự `\n` hoặc xuống dòng thực).
4. Redeploy sau khi lưu biến môi trường.
5. Đăng ký thử bằng thông tin giả, kiểm tra dữ liệu xuất hiện trong Sheet. Sau đó xóa hàng thử.

## Bảo mật / vận hành
- Không đưa khóa JSON vào HTML hoặc GitHub. API chỉ nhận POST, kiểm tra dữ liệu ở server và dùng `RAW` để hạn chế spreadsheet formula injection.
- Đây là form công khai; trước khi triển khai cho nhiều học sinh, nên bổ sung chống spam (Cloudflare Turnstile), rate limiting và chính sách bảo vệ dữ liệu học sinh.
- Các thông tin liên hệ và ngày sinh là dữ liệu cá nhân: chỉ cấp quyền Google Sheet cho người phụ trách và có thông báo về mục đích thu thập.
- `GOOGLE_SHEET_TAB` phải trùng tên tab có sẵn.
- Dữ liệu bảng B được ghi cho THCS; THPT ghi C, D hoặc C, D.
- Video có thể được thay bằng video riêng từ Cloudinary sau này: sửa `public/index.html` thành URL MP4 CDN.
