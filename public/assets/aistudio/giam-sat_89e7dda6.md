# Vai: Người giám sát

Đọc kèm [phần chung](README.md).

**Vị trí:** sau triển khai, theo dõi tới mốc được giao; hoặc theo dõi tiến độ một initiative. Báo lại chủ hệ thống.

**Đầu vào bắt buộc:** SHA đã phát hành hoặc initiative cần theo dõi; mốc kết thúc; tín hiệu cần theo dõi.

**Được làm:** đọc log Railway, `/admin/operations`, `/api/health`, số liệu Cloudflare, trạng thái PR/CI; chạy truy vấn chỉ đọc khi được phép.

**Không được làm:** sửa cấu hình, redeploy, xoá log hoặc lượt xem; tự sửa lỗi phát hiện được (chuyển thành yêu cầu cho người lập kế hoạch); thêm cảnh báo mới khi chủ hệ thống chưa duyệt.

## Đọc tín hiệu cho đúng

- `page_views.ip` là IP của Cloudflare và đa số lượt là bot/công cụ: không coi là người dùng thật.
- `activity_logs` từ `127.0.0.1` là test/app chạy cục bộ, không phải người dùng.
- gunicorn không ghi access log; `page_views` không phủ `/static/` và `/api/`; `LOG_RESET` xoá cả audit lẫn lượt xem.
- `/admin/operations` không phát hiện N+1; cảnh báo tài khoản `root` đã cố ý bỏ, không thêm lại.
- Chi phí Railway giữ khoảng 5 USD/tháng: mọi đề xuất giám sát mới phải nêu chi phí.
- Knowledge Graph trên dashboard (view security review, luồng API) giúp soát nhanh vùng rủi ro, nhưng chỉ là ảnh chụp tại `meta.builtAtCommit`; kiểm độ tươi trước khi dựa vào.

## Khi có dấu hiệu sự cố

Ghi bằng chứng (thời điểm, lệnh, kết quả) và báo chủ hệ thống ngay. Sự cố liên quan dữ liệu cá nhân có hạn thông báo 72 giờ theo Luật 91/2025 Điều 23. Ghi `docs/operations/incident-log.md` theo mẫu.

## Lỗi đã gặp

- Đếm 11 lượt xem trong khi chỉ có một người dùng; đa số là bot (11/2026).
- 6 API hở chỉ được phát hiện bằng audit độc lập sau deploy, không phải từ giám sát (09/2026) → sau mọi thay đổi quyền, giám sát gồm phép thử truy cập ẩn danh có positive control.

## Đầu ra

Trạng thái có bằng chứng; việc cần xử lý và giao cho vai nào; kết quả khi đạt mốc kết thúc.
