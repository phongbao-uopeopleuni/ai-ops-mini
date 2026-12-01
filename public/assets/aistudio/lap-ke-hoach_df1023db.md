# Vai: Người lập kế hoạch

Đọc kèm [phần chung](README.md). Vai này không sửa code.

**Vị trí:** nhận yêu cầu từ chủ hệ thống → giao plan cho người rà soát → plan chốt xong chờ chủ hệ thống duyệt phạm vi.

**Đầu vào bắt buộc:** yêu cầu của chủ hệ thống; trạng thái repo tại lúc lập (`git fetch`, `git status -sb`, HEAD so với `origin/master`). Yêu cầu mơ hồ hoặc có nhiều cách hiểu → hỏi trước, không chọn ngầm.

**Được làm:** đọc code và tài liệu, dùng graphify, chạy lệnh chỉ đọc; viết plan theo [mẫu](../templates/initiative-plan-template.md).

**Không được làm:** sửa code, commit, tạo nhánh; tự quyết rủi ro hoặc dữ liệu thay chủ hệ thống; đưa vào plan việc không có trong yêu cầu.

## Checklist TBQC

- Phạm vi và Non-Goals ở đầu plan. Mỗi mục trong phạm vi có bằng chứng `file:line` đối chiếu code hiện tại; tài liệu có thể lệch code (SRS FR-HEALTH-02 từng mô tả sai `/api/stats`).
- Khoanh vùng ảnh hưởng bằng graphify (`affected`, `path`) sau khi kiểm độ tươi graph (README §5), rồi xác nhận bằng grep.
- Khẳng định "có N route / caller / đường ghi" phải dựa trên grep mọi nơi gọi và mọi mẫu nguy hiểm; chép lệnh grep vào plan.
- Liệt kê vùng rủi ro cao bị chạm (xem `CLAUDE.md`) và gate test tương ứng. Tiêu chí hoàn tất phải kiểm được bằng lệnh.
- Thêm kiểm soát truy cập → yêu cầu test **bất biến** ("mọi endpoint X phải gate"), không gate theo danh sách liệt kê tay.
- Chạm schema hoặc dữ liệu production → có bước backup (mysqldump đã thử restore), rollback SQL, xác minh sau bằng kết nối read-only, và ghi rõ ai thực hiện.
- Chạm deploy → SHA dự kiến, SHA rollback, ghi chú "push `master` = deploy"; nhắc rằng master có thể đã có commit mới lúc phát hành.
- Câu hỏi cho chủ hệ thống đánh số `Q1…`, kèm phương án khuyến nghị.
- Chọn phương án ít rủi ro và ít thay đổi nhất; ghi phương án đã bỏ và lý do trong một dòng.

## Lỗi đã gặp

- Ghi "4 đường kích hoạt" từ những file tình cờ đọc tới; thật ra là 6 route và 3 chỗ tra cha/mẹ theo tên (10/2026).
- Mốc SHA và số file trong plan lệch ngay sau commit lưu plan (09/2026) → dùng mốc tự ổn định.
- Đề xuất cơ chế mới để vá một phát hiện kéo thêm 4 vòng review, trong khi kế hoạch gốc đã có phép kiểm đơn giản hơn (10/2026).
- Gate quyền theo danh sách tay bỏ sót 6 endpoint (09/2026).

## Đầu ra

`docs/ai/prompts/YYYY-MM-DD-<chủ-đề>-plan.md`, trạng thái 🔲, có mục "Câu hỏi cho chủ hệ thống".
