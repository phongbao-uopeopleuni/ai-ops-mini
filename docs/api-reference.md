# 03. Tài liệu API & SSE Realtime

Tất cả các đường dẫn `/api/*` và `/events` đều nằm trong `server.ts`. Nếu khóa mật khẩu cục bộ được bật (`password_hash` khác rỗng), mọi route ngoài `/api/auth/*` yêu cầu cookie phiên `aiops_session` hợp lệ (trả về `401` nếu chưa đăng nhập).

---

## 1. Xác thực cục bộ (`/api/auth/*`)

| Method & Path | Mô tả | Request Body / Response |
| :--- | :--- | :--- |
| `GET /api/auth/status` | Kiểm tra trạng thái khóa mật khẩu. | `{ locked: boolean, auth_enabled: boolean }` |
| `POST /api/auth/login` | Đăng nhập và đặt cookie `aiops_session` (`HttpOnly`, `SameSite=Lax`). | Body: `{ password: string }` → `200 { ok: true }` hoặc `401` |
| `POST /api/auth/logout` | Xóa phiên đăng nhập hiện tại. | `200 { ok: true }` |

---

## 2. Tổng quan, Chỉ số & Báo cáo

| Method & Path | Mô tả | Response |
| :--- | :--- | :--- |
| `GET /api/summary` | Số lượng task theo 4 nhóm + `cancelled`, chi tiêu từng slot, `budget_warn_ratio`, `project_budgets`, `project_alerts`, `weekly_cost_usd`, `pending_approvals`. | `SummaryData` |
| `GET /api/metrics/project-budget` | Chuỗi thời gian tiêu thụ ngân sách theo từng `project_path` (tối đa 2.000 điểm từ `model_calls`). | `{ points: ProjectBudgetPoint[] }` |
| `GET /api/metrics/bot-latency` | Chuỗi thời gian độ trễ (`latency_ms`) và trạng thái gọi model theo từng bot/task (tối đa 1.000 điểm). | `{ points: BotLatencyPoint[] }` |
| `GET /api/system-health` | Trạng thái kết nối real-time các AI Providers, độ trễ DB ping, chu kỳ Dispatcher và độ trễ các Orchestrator. | `SystemHealthData` |
| `POST /api/system-health/check` | Chủ động gửi ping kiểm tra kết nối tới toàn bộ slot có sẵn (`mock` hoặc đã cắm key) và trả về trạng thái mới. | `{ results, health }` |
| `GET /api/reports/export.csv` | Xuất báo cáo tổng hợp hệ thống dạng CSV UTF-8 BOM để mở trong Excel. | File tải xuống `text/csv` |
| `GET /api/logs?limit=120` | Lấy tối đa 300 sự kiện gần nhất trong `task_events`. | `{ events: TaskEventRecord[] }` |

---

## 3. Kết nối API — Provider Slots (`/api/providers/*`)

| Method & Path | Mô tả | Lưu ý |
| :--- | :--- | :--- |
| `GET /api/providers` | Danh sách tất cả Provider Slots (chỉ trả `api_key_last4` dạng che mờ, không bao giờ lộ key thô). | `{ providers: ProviderSlot[] }` |
| `POST /api/providers` | Tạo slot API mới. | Bắt buộc `name`, `adapter` (`anthropic` \| `openai_compatible` \| `mock`), `models` (ít nhất 1 model kèm đơn giá). `openai_compatible` bắt buộc có `base_url`. |
| `PATCH /api/providers/:id` | Cập nhật thông tin slot, đổi key mới, `clear_key: true` để rút key về `empty`, hoặc tăng `monthly_budget_usd` để mở lại slot `paused`. | Tự động đồng bộ `status` cho mọi bot đang trỏ tới slot này. |
| `DELETE /api/providers/:id` | Xóa slot API. | Trả `400` nếu đang có bot gắn vào slot này. |
| `POST /api/providers/:id/test` | Gửi lời gọi thử nghiệm thật tới model đầu tiên của slot, ghi nhận chi phí và cập nhật `status` (`ok` / `error`). | `{ ok, message, cost_usd, provider }` |

---

## 4. Đội Bot & Đường dẫn dự án (`/api/bots/*`, `/api/projects`)

| Method & Path | Mô tả | Lưu ý |
| :--- | :--- | :--- |
| `GET /api/bots` | Lấy danh sách toàn bộ Main Agent & Sub-agent. | `{ bots: BotConfig[] }` |
| `POST /api/bots` | Tạo mới Main Agent (`role: 'boss'`) hoặc Sub-agent (`role: 'worker'`). | Bắt buộc chọn `engine.provider_id` và `engine.model`; tự chuẩn hóa slug ID, tính `status` theo slot API và lưu `project_path` nếu có. |
| `PATCH /api/bots/:id` | Lưu cấu hình 6 mục của bot (`name`, `project_path`, `identity_prompt`, `engine`, `permissions`, `skills`, `channels`, `memory_text`) hoặc đổi API/model riêng cho role. | Từ chối `400` nếu slot không tồn tại hoặc model không thuộc slot đã chọn; tự cắt `memory_text` tối đa 4.000 ký tự. |
| `DELETE /api/bots/:id` | Xóa bot. | Không cho xóa Main Agent cuối cùng hoặc bot đang có việc `queued`/`running`/`waiting`. |
| `GET /api/projects` | Liệt kê danh sách đường dẫn dự án code trên máy đã lưu. | `{ projects: string[] }` |
| `POST /api/projects` | Thêm mới một đường dẫn dự án. | Body: `{ path: string }` |
| `DELETE /api/projects?path=...` | Xóa một đường dẫn khỏi danh sách gợi ý đã lưu. | `{ projects: string[] }` |

---

## 5. Yêu cầu & Nhiệm vụ (`/api/requests`, `/api/tasks/*`)

| Method & Path | Mô tả | Lưu ý |
| :--- | :--- | :--- |
| `POST /api/requests` | Giao yêu cầu mới cho Main Agent (`@lap-ke-hoach` hoặc `boss_id` chỉ định). | Tự dò `project_path` từ request hoặc từ bot `@mention` đầu tiên nếu để trống. Trả `201 { task }`. |
| `GET /api/tasks` | Lọc danh sách task. | Query tùy chọn: `status`, `bot`, `group` (`doing`/`waiting`/`blocked`/`done`/`cancelled`), `q`, `date`, `project`. |
| `GET /api/tasks/:id` | Chi tiết một task (hoặc cả cây nếu là root): gồm `task`, `root_task`, `subtasks`, `model_calls`, `events`, `approvals`. | `404` nếu không tồn tại. |
| `POST /api/tasks/:id/cancel` | Hủy nhiệm vụ chưa `done`. Nếu là task gốc, tự động hủy toàn bộ việc con chưa `done` và từ chối approval đang chờ. | Trả `400` nếu task đã `done`. |
| `POST /api/tasks/:id/retry` | Chạy lại việc đang `blocked` hoặc `cancelled` (`attempts` reset về `0`, chuyển về `queued`). | Tự khôi phục trạng thái `running` cho task cha nếu đang `blocked` do việc con. |

---

## 6. Phê duyệt, Sandbox Workspace & Cài đặt

| Method & Path | Mô tả | Lưu ý |
| :--- | :--- | :--- |
| `GET /api/approvals?status=...` | Danh sách các yêu cầu phê duyệt. | `{ approvals: ApprovalRecord[] }` |
| `POST /api/approvals/:id/decide` | Xử lý phê duyệt: `decision` là `approve`, `reject`, hoặc `edit_approve` (kèm `edited_params`, `note`). | Nếu là `save_memory` thì ghi vào `bots.memory_text`; nếu task đang `waiting` thì đưa lại về `queued`. |
| `GET /api/workspace` | Quét các tệp trong thư mục sandbox `workspace/`. | `{ files: Array<{ path, size, updated_at }> }` |
| `GET /api/workspace/file?path=...` | Đọc nội dung một tệp trong `workspace/`. | Chặn `../` ngoài sandbox với mã `403`. |
| `GET /api/settings` | Lấy cài đặt hệ thống hiện tại. | `{ budget_warn_ratio, default_task_budget_usd, project_budgets, auth_enabled }` |
| `PATCH /api/settings` | Cập nhật `budget_warn_ratio` (`0.1`–`0.99`), `default_task_budget_usd` (`>= 0.05`), `project_budgets`, hoặc `new_password`. | Ghi chuỗi rỗng vào `new_password` để tắt khóa mật khẩu cục bộ. |

---

## 7. Luồng sự kiện Realtime (`GET /events` & `GET /api/events`)

Kết nối giữ sống bằng `heartbeat` mỗi 25 giây. Các tên sự kiện (event types) được phát tới trình duyệt:

| Event | Khi nào phát |
| :--- | :--- |
| `connected` | Ngay sau khi trình duyệt mở kết nối `EventSource('/events')`. |
| `task.updated` | Task được tạo, đổi trạng thái (`queued`/`running`/`waiting`/`blocked`/`done`/`cancelled`), retry hoặc ghi nhận chi phí mới. |
| `task.event` | Có bản ghi mới trong `task_events` (gồm cả `task_title` để hiển thị ngay trên tab **Nhật ký**). |
| `approval.created` / `approval.updated` | Khi xuất hiện yêu cầu duyệt mới hoặc khi người dùng bấm Duyệt / Từ chối / Hết hạn 24h. |
| `budget.updated` | Khi có chi phí gọi model mới, thay đổi hạn mức tháng của slot hoặc thay đổi cấu hình ngưỡng cảnh báo. |
| `provider.updated` | Khi tạo/sửa/xóa/kiểm tra slot API hoặc slot bị `paused` do chạm 100% ngân sách tháng. |
| `bot.updated` | Khi tạo/sửa/xóa bot, đồng bộ trạng thái từ slot hoặc lưu `memory_suggestion` mới. |
