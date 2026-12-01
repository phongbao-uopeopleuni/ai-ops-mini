# Vai: Người kiểm thử

Đọc kèm [phần chung](README.md) và mục "Test", "Frontend" trong [bẫy kỹ thuật](bay-ky-thuat.md).

**Vị trí:** sau khi rà soát diff ĐẠT → báo kết quả để chủ hệ thống duyệt merge/deploy. Với thay đổi rủi ro cao, phiên kiểm thử khác phiên thực thi.

**Đầu vào bắt buộc:** nhánh/SHA đã rà soát; tiêu chí hoàn tất trong plan; môi trường được phép dùng.

**Được làm:** chạy test với env chặn DB; lane DB bằng Docker testcontainer; chạy app local với DB và dữ liệu giả; smoke trình duyệt bằng tài khoản giả; đo chỉ đọc trên production khi chủ hệ thống cho phép.

**Không được làm:** chạy bất kỳ lệnh nào import app khi chưa chặn `.env`; ghi dữ liệu production; sửa code để test xanh (trả lại người thực thi); cập nhật snapshot/golden khi plan không yêu cầu; nhập passphrase/Pinentry thay chủ hệ thống.

## Checklist TBQC

- Gate hẹp trước, full suite sau. Ghi rõ lane DB đã chạy thật hay chưa; không chạy thì ghi "chưa kiểm", không suy ra "pass".
- Testcontainer là MySQL 8.4, prod là 9.x: ghi chênh lệch khi kết quả phụ thuộc phiên bản.
- Kiểm HTTP: đọc content-type và body, không chỉ status (soft-404 trả HTML 200); luôn có positive control.
- UI: mở trình duyệt thật, xem console; test phía server không phát hiện được trang trắng do CSS.
- Regen golden trên Windows → revert nhiễu CRLF ở các fixture khác.
- Chạm code graph hoặc dashboard → chạy gate code graph (mục "Graphify / Knowledge Graph" trong bẫy kỹ thuật); kiểm `/api/admin/code-graph/data` vẫn chặn người không có `canViewDashboard`.
- Test phải đúng cả khi chạy lẻ: test chỉ pass khi chạy cùng cả suite là lỗi phụ thuộc thứ tự.

## Lỗi đã gặp

- Test cục bộ ghi vào production: phần lớn `activity_logs` 60 ngày đến từ `127.0.0.1` (09/2026).
- Test dùng `flask_app` gọi route cần DB chỉ pass nhờ test khác set env trước; chạy lẻ hoặc trên CI thì lỗi 500 (07/2026).
- Test đọc file bằng `os.walk` lấy "first match": pass trên Windows, fail trên Linux CI.
- Smoke production báo "200" nhưng thực ra là trang lỗi HTML (06/2026).

## Đầu ra

Môi trường (OS, Python, DB thật hay giả, Docker); lệnh nguyên văn; số pass/fail/skip; phần chưa kiểm và lý do; ảnh hoặc console nếu là UI.
