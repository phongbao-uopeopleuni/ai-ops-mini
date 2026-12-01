# 04. Hướng dẫn sử dụng & Vận hành Dashboard

## 1. Bố cục Trang Tổng quan (Dashboard)

Trang Tổng quan được chia thành 3 khu vực chính theo trình tự thao tác:

1. **01. Tình hình nhiệm vụ & Ngân sách (`StatusStrip`):**
   - 4 nhóm trạng thái nhiệm vụ có thể bấm vào để lọc nhanh: **Đang làm** (`queued + running`), **Chờ phản hồi** (`waiting`), **Kẹt** (`blocked`), **Hoàn thành** (`done`).
   - Dải vòng tròn tiến độ ngân sách cho từng slot API đang hoạt động.
   - **Banner cảnh báo đỏ nổi bật:** Tự động xuất hiện ở đầu trang ngay khi có bất kỳ **dự án code** hoặc **slot API** nào chạm hoặc vượt ngưỡng cảnh báo đã cấu hình (mặc định `80%`). Bấm vào thẻ dự án trong banner để lọc nhanh dự án đó hoặc mở hộp thoại chỉnh ngưỡng.

2. **02. Bàn làm việc Giao việc & Theo dõi trực tiếp:**
   - **Cột trái — Giao việc cho Boss (`NewRequestPage`):**
     - Chọn Main Agent điều phối (nếu cấu hình nhiều Main Agent; mặc định ưu tiên `@lap-ke-hoach`).
     - Thanh chèn nhanh thẻ `@vai-tro` và gợi ý tự động khi gõ `@` trong ô prompt.
     - Nút **+ Khung prompt chuẩn** chèn cấu trúc gồm *Mục tiêu & Phạm vi*, *Non-Goals*, *Tệp tham chiếu*, *Phân công vai trò*, *Tiêu chí nghiệm thu*.
     - Ô **Đường dẫn dự án code trên máy (`project_path`)**: chọn từ danh sách gợi ý các dự án đã lưu hoặc nhập đường dẫn mới (nếu để trống, hệ thống tự lấy theo `project_path` của `@bot` được gắn thẻ đầu tiên).
     - Dải **Mẫu nhanh & Kịch bản kiểm thử**: gồm mẫu TBQC thực tế (`@thuc-thi · @ra-soat`, `@trien-khai · @giam-sat`) và các kịch bản kiểm thử (`[TEST_REVISE]`, `web_fetch`, `[TEST_FAIL_3X]`, `[TEST_OVER_BUDGET]`).
     - Tab **Tệp workspace/**: duyệt và xem trước nội dung các tệp trong sandbox `workspace/`.
   - **Cột phải — Tìm kiếm, Lọc, Biểu đồ & Giám sát:**
     - **Tìm kiếm nhanh** (phím `/`): lọc theo mã task, tiêu đề, tên bot hoặc `project_path`.
     - **Dropdown phạm vi thời gian:** `Mọi thời gian`, `24 giờ qua`, `7 ngày qua`, `30 ngày qua`.
     - **Dropdown bộ lọc dự án:** phân biệt rõ tên ngắn dự án kèm đường dẫn rút gọn (kể cả khi có nhiều thư mục trùng tên ở vị trí khác nhau trên máy).
     - **Biểu đồ đường Recharts (`ProjectBudgetChart`):** nằm ngay dưới khu vực lọc dự án, vẽ mức tiêu thụ ngân sách tích lũy (`USD`) theo thời gian cho từng dự án (hỗ trợ đa đường khi xem *Tất cả dự án* và bấm chọn từng dự án).
     - **3 Tab theo dõi:** **Sơ đồ việc** (cây 2 tầng), **Danh sách** (bảng tổng hợp), **Nhật ký** (luồng `task_events` realtime). Bấm vào bất kỳ task nào để mở **Ngăn kéo chi tiết (`TaskDetailDrawer`)** xem tiêu chí nghiệm thu, từng lần gọi model và nút **Hủy** / **Chạy lại**.

3. **03–05. Khu vực Vận hành nhúng (`OperationsPage`):**
   - **03. Kiến trúc:** Chế độ **Không gian Galaxy** hoặc **Nền sáng** hiển thị 4 lớp kết nối sống động bằng đường truyền SVG kèm số lượng API đã cắm thực tế. Có nút **Mở rộng toàn màn hình** (`Esc` để thu gọn) kèm thanh kiểm tra chi tiết node đang chọn ở cạnh dưới. Tab con gồm `1. Sơ đồ kết nối thực tế`, `2. Luồng điều phối TBQC (6 vai)` và `3. Vòng đời & Chặn 3 lớp`.
   - **04. Phê duyệt:** Hộp duyệt các hành động mức `ask`, vượt ngân sách, `need_input` hoặc `save_memory`. Hỗ trợ **Duyệt (1 lần)**, **Sửa tham số rồi duyệt** và **Từ chối**.
   - **05. Đội Bot:** Tạo Main Agent hoặc Sub-agent bằng nút **+ Thêm Agent**, chọn slot API và model; cấu hình 6 mục cho từng Agent (`Identity`, `Engine`, `Permissions`, `Channels`, `Skills`, `Memory`), áp dụng mẫu TBQC, xem **Thẻ vai TBQC** chi tiết và mở bảng **Tra cứu C1–C8 & Bẫy kỹ thuật** lọc theo vùng code.

---

## 2. Trang Kết nối API & Cài đặt (`ProvidersPage`)

Truy cập qua mục **Kết nối API** trên thanh điều hướng (hoặc phím `6` / `A`):
- **Gán API theo Role / Agent:** Ngay đầu trang **Kết nối API**, mỗi Main Agent hoặc Sub-agent có một cấu hình độc lập gồm **API thực thi** và **Model của role này**. Có thể chọn bất kỳ slot/model đã khai báo; Main Agent không mặc định dùng Anthropic/Claude và các role không phải dùng chung API với nhau. Nếu chọn slot chưa sẵn sàng, cấu hình vẫn được lưu nhưng Agent sẽ tạm dừng cho tới khi kết nối đạt trạng thái `ok`.
- **Quản lý Slot API:** Tạo mới hoặc chỉnh sửa slot (`anthropic`, `openai_compatible`, `mock`), nhập API key (được mã hóa ngay khi lưu), khai báo model kèm đơn giá `$ / 1M token`, bấm **Kiểm tra kết nối** để đưa trạng thái sang `ok`. Form tạo mới bắt đầu ở chế độ trung lập, không điền sẵn Claude hay một nhà cung cấp cụ thể.
  - Với slot trống, bấm **Cắm API key**, nhập khóa vào biểu mẫu được mở và chọn **Lưu slot API**. Với slot đã có khóa, bấm **Sửa** để thay khóa; để trống ô key nếu muốn giữ khóa cũ.
  - Để thêm nhà cung cấp khác, chọn **Thêm slot API mới**, điền tên, adapter, URL, model và API key. Adapter `mock` không cần key.
- **Quản lý Đội Bot:** Sau khi lưu slot, chọn **Quản lý Đội Bot** để đến nơi tạo và cấu hình Main Agent / Sub-agent.
- **Cài đặt Ngưỡng cảnh báo & Hạn mức dự án:**
  - Chỉnh **Ngưỡng cảnh báo ngân sách (%)** (`10%` – `99%`, mặc định `80%`) qua thanh trượt hoặc hộp thoại nhanh (phím `B`).
  - Đặt hạn mức USD riêng cho từng `project_path` (nếu để trống sẽ tự động cộng từ ngân sách các task thuộc dự án đó).
  - Bật/đổi/tắt **Mật khẩu đăng nhập cục bộ**.

---

## 3. Mini-Map & Phím tắt điều hướng

- **Mini-Map (`DashboardMiniMap`):** Nằm cố định ở góc dưới bên phải trang Dashboard, tự động đánh dấu khu vực bạn đang cuộn tới (`01. Overview`, `02. New Request`, `03. Architecture`, `04. Approvals`, `05. Bots`) và cho phép click để nhảy mượt tới khu vực đó.
- **Phím tắt điều hướng** (bấm `?` để mở bảng hướng dẫn):

| Phím | Chức năng |
| :--- | :--- |
| `1` | Nhảy tới `01. Overview` (Trạng thái & Ngân sách) |
| `2` | Nhảy tới `02. Giao việc cho Boss & Biểu đồ ngân sách` |
| `3` | Nhảy tới `03. Architecture` (Sơ đồ kiến trúc) |
| `4` | Nhảy tới `04. Approvals` (Hộp Phê duyệt) |
| `5` | Nhảy tới `05. Bots` (Đội Bot & TBQC) |
| `6` hoặc `A` | Mở trang **Kết nối API (Provider Slots & Cài đặt)** |
| `/` | Đưa con trỏ vào ô tìm nhanh task / bot / dự án |
| `B` | Mở nhanh hộp thoại cấu hình **Ngưỡng cảnh báo ngân sách (%)** |
| `?` | Bật/tắt bảng **Phím tắt điều hướng** |
| `Esc` | Đóng modal, ngăn kéo chi tiết, thoát toàn màn hình sơ đồ hoặc xóa/bỏ focus ô tìm kiếm |
