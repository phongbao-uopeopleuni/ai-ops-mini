# 01. Kiến trúc hệ thống & Vòng đời nhiệm vụ

## Tổng quan 4 lớp

AI Ops Mini vận hành theo kiến trúc 4 lớp khép kín để tách biệt khâu điều phối, lớp kiểm soát an toàn và hạ tầng gọi mô hình:

```text
┌────────────────────────┐     ┌──────────────────────────────┐     ┌───────────────────────┐     ┌───────────────────────┐
│ Lớp 1: Giao diện & SSE │ ──▶ │ Lớp 2: Điều phối & Guard     │ ──▶ │ Lớp 3: Sub-agent TBQC │ ──▶ │ Lớp 4: API Slots      │
│ · Dashboard / Mini-Map │     │ · Dispatcher nền (1s/tick)   │     │ · @thuc-thi           │     │ · mock-thu-nghiem     │
│ · Main Agent           │     │ · Phân quyền allow/ask/deny  │     │ · @ra-soat            │     │ · anthropic           │
│   (@lap-ke-hoach)      │     │ · Chặn chi phí 3 tầng        │     │ · @kiem-thu           │     │ · openai_compatible   │
│                        │ ◀── │ · Hộp Phê duyệt & Sandbox    │ ◀── │ · @trien-khai         │     │   (AES-256-GCM keys)  │
│                        │     │                              │     │ · @giam-sat           │     │                       │
└────────────────────────┘     └──────────────────────────────┘     └───────────────────────┘     └───────────────────────┘
```

1. **Lớp 1 — Giao diện & Main Agent:** Chủ hệ thống nhập yêu cầu (kèm `project_path` và ngân sách dự kiến). Main Agent (`@lap-ke-hoach`) chịu trách nhiệm lập kế hoạch JSON ≤ 6 việc con, không tự ý sửa code và không tự quyết thay Chủ hệ thống.
2. **Lớp 2 — Dispatcher & Guard:** Vòng lặp chạy nền mỗi `1000ms` (`src/server/dispatcher.ts`), giới hạn tối đa **3 tác vụ chạy song song** (`MAX_CONCURRENT = 3`). Mọi lệnh gọi LLM, đọc/ghi tệp hay truy cập mạng đều đi qua `src/server/guard.ts`.
3. **Lớp 3 — Đội Sub-agent:** Các bot chuyên trách chỉ nhận việc từ kế hoạch của Main Agent, không tự giao việc cho nhau (`create_subtask: deny`) và không giao tiếp ngang hàng trực tiếp; dữ liệu giữa các bước được truyền theo đồ thị `depends_on` (tối đa 4.000 ký tự mỗi output, dài hơn do Main Agent tóm tắt trước).
4. **Lớp 4 — Provider Slots:** Lưu trữ khóa API đã mã hóa AES-256-GCM, khai báo danh sách model kèm đơn giá (`input_price_per_mtok`, `output_price_per_mtok`) và hạn mức chi tiêu theo tháng.

---

## Cơ sở dữ liệu SQLite (`aiops.db`)

Hệ thống dùng `node:sqlite` với chế độ `WAL` và ràng buộc khóa ngoại (`PRAGMA foreign_keys = ON`). Các bảng chính gồm:

| Bảng | Vai trò |
| :--- | :--- |
| `providers` | Lưu cấu hình các slot API (`id`, `name`, `adapter`, `base_url`, `api_key_enc`, `api_key_last4`, `models_json`, `monthly_budget_usd`, `status`, `last_error`, `last_checked_at`). |
| `bots` | Lưu cấu hình 6 mục của từng Agent (`id`, `name`, `role`, `project_path`, `identity_prompt`, `engine_json`, `permissions_json`, `skills_json`, `channels_json`, `memory_text`, `status`). |
| `tasks` | Lưu cây việc 2 tầng (`parent_id = NULL` cho root, `parent_id = root_id` cho việc con), trạng thái, `depends_on_json`, `acceptance_json`, `project_path`, `budget_usd`, `cost_usd`, `attempts`, `plan_json`. |
| `task_events` | Nhật ký từng sự kiện vòng đời (`request.created`, `plan.created`, `subtask.queued`, `tool.*`, `model_call.ok`, `boss.review`, `approval.*`, `budget.*`, `task.done`, `task.blocked`). |
| `model_calls` | Ghi chi tiết mọi lần gọi model (`input_tokens`, `output_tokens`, `cost_usd`, `latency_ms`, `ok`, `error`, `ts`) phục vụ thống kê theo slot và biểu đồ dự án. |
| `approvals` | Hàng đợi phê duyệt thủ công (`action`, `params_json`, `est_cost_usd`, `status`, `note`, `created_at`, `decided_at`). |
| `settings` | Lưu cấu hình dạng key-value (`budget_warn_ratio`, `default_task_budget_usd`, `project_budgets`, `saved_projects`, `password_hash`, các cờ migration như `migrated_tbqc_roles_v1`). |

---

## Vòng đời nhiệm vụ (6 trạng thái → 4 nhóm hiển thị)

| Trạng thái DB | Nhóm Dashboard | Ý nghĩa & điều kiện chuyển trạng thái |
| :--- | :--- | :--- |
| `queued` | **Đang làm** | Việc mới tạo, việc con đang chờ phụ thuộc `depends_on` hoàn tất, hoặc việc `blocked`/`cancelled` được người dùng bấm **Chạy lại** (`attempts` đặt lại về `0`). |
| `running` | **Đang làm** | Dispatcher đang thực thi (tối đa 3 việc song song). Nếu quá **10 phút** không phát sinh sự kiện mới → tự động chuyển `blocked`. |
| `waiting` | **Chờ phản hồi** | Đang tạm dừng tại Hộp Phê duyệt (`web_fetch`, vượt ngân sách, `need_input`). Duyệt 1 lần sẽ chuyển lại `queued`; Từ chối hoặc quá **24 giờ** → chuyển `blocked`. |
| `blocked` | **Kẹt** | Thất bại 3 lần liên tiếp (`attempts >= 3`), Main Agent lập JSON sai schema 2 lần liên tiếp, timeout 10 phút, hết hạn duyệt 24 giờ, hoặc slot API chạm 100% ngân sách tháng. |
| `done` | **Hoàn thành** | Việc con được Main Agent nghiệm thu `accept`, hoặc việc gốc đã sinh báo cáo tổng hợp cuối cùng. Không thể hủy sau khi `done`. |
| `cancelled` | *(Ẩn mặc định)* | Hủy được ở mọi trạng thái chưa `done`. Hủy việc gốc tự động hủy toàn bộ việc con chưa `done` và từ chối các phê duyệt đang treo. |

---

## Kiểm soát an toàn & ngân sách 3 tầng

### 1. Chặn chi phí 3 lớp (`src/server/guard.ts` & `dispatcher.ts`)
- **Lớp 1 — Theo yêu cầu gốc (`budget_usd`, mặc định `$0.50`):** Ngay sau khi `@lap-ke-hoach` sinh kế hoạch JSON, nếu `estimated_cost_usd > ngân sách còn lại` thì buộc qua Hộp Phê duyệt (`exceed_task_budget`) hoặc chặn nếu quyền là `deny`.
- **Lớp 2 — Theo slot API hàng tháng (`monthly_budget_usd`):**
  - Đạt ngưỡng cảnh báo (`budget_warn_ratio`, mặc định `80%`) → phát sự kiện `budget.warning` và bật cảnh báo đỏ trên Dashboard.
  - Chạm `100%` → chuyển slot sang `paused`, đồng bộ các bot gắn slot sang `paused`, chuyển các task `queued`/`waiting` của slot sang `blocked`.
- **Lớp 3 — Ước tính trước mỗi lần gọi (`pre-flight check`):** Trước khi gọi adapter, hệ thống tính chi phí tối đa từ `input_tokens` ước tính + `max_tokens`. Nếu vượt phần ngân sách còn lại của việc con hoặc việc gốc → chặn hoặc mở yêu cầu duyệt `exceed_task_budget`.

### 2. Phân quyền hành động (`allow` / `ask` / `deny`)
- `create_subtask`, `call_model`, `read_file`, `write_draft`, `web_fetch`, `overwrite_file`, `exceed_task_budget`, `send_message`.
- Quyền mức `ask` tạo bản ghi hiệu lực **1 lần duy nhất** (`[used]` sau khi tiêu thụ) trong bảng `approvals`.
- Đề xuất ghi nhớ dài hạn (`memory_suggestion`) từ Sub-agent luôn đi qua Hộp Phê duyệt (`save_memory`) trước khi nối vào `bots.memory_text` (giới hạn 4.000 ký tự).

### 3. Sandbox `workspace/`
- Mọi thao tác đọc file của bot bị khóa chặt trong `workspace/` qua `checkWorkspacePath()`.
- Mọi thao tác ghi nháp bị khóa chặt trong `workspace/drafts/` với tên file được chuẩn hóa an toàn. Đường dẫn thoát khỏi sandbox (ví dụ `../`) bị từ chối với lỗi HTTP `403`.
