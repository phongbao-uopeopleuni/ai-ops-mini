# 02. Quy trình 6 vai trò TBQC, Lỗi chung (C1–C8) & Bẫy kỹ thuật

Hệ thống Agent trong AI Ops Mini được chuẩn hóa theo bộ **6 vai trò TBQC** (`src/shared/rolePresets.ts`), đồng bộ từ tài liệu gốc tại `public/assets/aistudio/`.

---

## Sơ đồ luồng phối hợp chuẩn

```text
Chủ hệ thống (yêu cầu)
   │
   ▼
[1] @lap-ke-hoach (Main Agent) ──▶ [2] @ra-soat (rà soát plan độc lập)
                                         │
                                         ▼ (ĐẠT)
                              ┌──────────────────────┐
                              │ CỔNG DUYỆT 1 (Người) │ Chủ hệ thống duyệt phạm vi & phương án
                              └──────────────────────┘
                                         │
                                         ▼
[3] @thuc-thi (sửa đúng phạm vi, test chặn DB)
   │
   ▼
[4] @ra-soat (rà soát diff độc lập, tối đa 3 blocker có file:line)
   │
   ▼ (ĐẠT)
[5] @kiem-thu (gate hẹp -> full suite chặn DB -> Docker DB -> smoke trình duyệt & HTTP)
   │
   ▼
                              ┌──────────────────────┐
                              │ CỔNG DUYỆT 2 (Người) │ Chủ hệ thống duyệt merge / push / deploy
                              └──────────────────────┘
                                         │
                                         ▼
[6] @trien-khai (kiểm SHA, backup mysqldump < 4h, phát hành, smoke www.)
   │
   ▼
[7] @giam-sat (đọc log, /api/health, Cloudflare, báo sự cố -> chuyển @lap-ke-hoach)
```

> **Nguyên tắc độc lập:** Cấm một phiên vừa thực thi vừa tự rà soát. Chỉ **Chủ hệ thống (con người)** được quyền duyệt ở Cổng 1 (phạm vi) và Cổng 2 (merge/deploy/thao tác DB prod).

---

## Chi tiết 6 vai trò

| ID Bot | Tên hiển thị | Loại | Quyền trọng yếu | Kỹ năng mặc định | Tài liệu gốc |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `lap-ke-hoach` | Người lập kế hoạch | `boss` (Main) | `create_subtask: allow`, `overwrite_file: deny`, `web_fetch: ask` | `create_subtask`, `read_file`, `write_draft` | `/assets/aistudio/lap-ke-hoach_df1023db.md` |
| `thuc-thi` | Người thực thi | `worker` (Sub) | `create_subtask: deny`, `overwrite_file: ask`, `web_fetch: ask` | `read_file`, `write_draft` | `/assets/aistudio/thuc-thi_373f6475.md` |
| `ra-soat` | Người rà soát | `worker` (Sub) | `create_subtask: deny`, `overwrite_file: deny`, `web_fetch: deny` | `read_file`, `write_draft` | `/assets/aistudio/ra-soat_5a53244a.md` |
| `kiem-thu` | Người kiểm thử | `worker` (Sub) | `create_subtask: deny`, `overwrite_file: deny`, `web_fetch: ask` | `read_file`, `web_fetch` | `/assets/aistudio/kiem-thu_9c0b708f.md` |
| `trien-khai` | Người triển khai | `worker` (Sub) | `create_subtask: deny`, `overwrite_file: ask`, `send_message: ask` | `read_file`, `web_fetch` | `/assets/aistudio/trien-khai_d5daf34c.md` |
| `giam-sat` | Người giám sát | `worker` (Sub) | `create_subtask: deny`, `overwrite_file: deny`, `web_fetch: ask` | `read_file`, `web_fetch` | `/assets/aistudio/giam-sat_89e7dda6.md` |

### Tóm tắt ranh giới từng vai
1. **`@lap-ke-hoach` (Người lập kế hoạch):**
   - *Được làm:* Đọc code/tài liệu, tra `graphify` + `grep` mọi caller, lập plan có Phạm vi / Non-Goals / bằng chứng `file:line`, chia tối đa 6 việc con, đánh số câu hỏi `Q1…` cho Chủ hệ thống.
   - *Cấm làm:* Sửa code, commit, tạo nhánh, tự quyết rủi ro hoặc dữ liệu người thật.
2. **`@thuc-thi` (Người thực thi):**
   - *Được làm:* Sửa code & tài liệu đúng phạm vi plan đã duyệt, chạy test chặn DB, cập nhật changelog `[Unreleased]` & tài liệu liên quan.
   - *Cấm làm:* Commit/push/merge khi chưa hỏi Chủ hệ thống; sửa "tiện tay" ngoài phạm vi; xóa code chết có sẵn; sửa snapshot để ép test xanh; tự tuyên bố "đã review".
3. **`@ra-soat` (Người rà soát):**
   - *Được làm:* Rà độc lập plan/diff trên `HEAD`, tự chạy lại lệnh grep/test, kiểm góc bảo mật và xuất báo cáo `ĐẠT` / `ĐẠT kèm ghi chú` / `CHẶN` (tối đa 3 blocker kèm `file:line` và cách tái hiện).
   - *Cấm làm:* Sửa code/plan của người khác; mở lại mục đã `✅ Chốt` khi không có bằng chứng mâu thuẫn; biến ý muốn mở rộng phạm vi thành blocker.
4. **`@kiem-thu` (Người kiểm thử):**
   - *Được làm:* Chạy gate hẹp → full suite (env chặn DB), Docker testcontainer, smoke trình duyệt bằng tài khoản giả, đo HTTP có positive control.
   - *Cấm làm:* Chạy lệnh import app khi chưa chặn `.env` production; ghi dữ liệu prod; tự sửa code để test xanh.
5. **`@trien-khai` (Người triển khai):**
   - *Được làm:* Chỉ sau khi Chủ hệ thống duyệt: merge/push `master`, chạy migration khi có backup `mysqldump` < 4 giờ đã thử restore + rollback SQL, kiểm `static_ver` & smoke host `www.`.
   - *Cấm làm:* Push `master` khi chưa duyệt, gộp 2 thay đổi prod cùng lúc, sửa code trực tiếp trên prod, dùng backup tạo bằng Python (lỗi 3105).
6. **`@giam-sat` (Người giám sát):**
   - *Được làm:* Đọc log Railway, `/admin/operations`, `/api/health`, Cloudflare, PR/CI; phân biệt IP Cloudflare/bot với người dùng thật; kiểm truy cập ẩn danh sau đổi quyền.
   - *Cấm làm:* Tự sửa code, redeploy, xóa log hoặc thêm cảnh báo tốn phí khi chưa được duyệt.

---

## 8 lỗi lặp lại phổ biến (C1–C8)

| Mã | Tên lỗi | Cách phòng tránh bắt buộc |
| :--- | :--- | :--- |
| **C1** | Kiểm một phần rồi khẳng định cả phạm vi | Grep mọi caller và mọi mẫu nguy hiểm cùng loại toàn repo; chép nguyên văn lệnh grep vào bàn giao; nêu rõ phần đã kiểm và chưa kiểm. |
| **C2** | Mốc bị chính hành động của mình làm lệch | Ghi mốc (`git status`, `SHA`, số file) sau cùng; dùng mốc tự ổn định; chạy lại kiểm tra sau commit. |
| **C3** | Phép đo sai cho kết quả trấn an | Luôn có **positive control**; đọc cả `content-type`, header và body (tránh soft-404 trả HTML 200 hoặc edge Railway trả 403 trên apex domain). |
| **C4** | Test xanh nhưng sai | Viết test bất biến ("mọi endpoint đọc cây phải gate"), không dùng danh sách tay; test phụ thuộc DB chạy với DB thật; UI phải kiểm trên trình duyệt thật. |
| **C5** | Chạy test/script trên `.env` production | Luôn áp dụng công thức chặn DB trước mọi lệnh import app. |
| **C6** | Vòng review phình vì cơ chế vá mới | Kiểm plan gốc đã có phép kiểm đơn giản hơn chưa; lùi lại nếu cơ chế mới lại cần thêm vòng review riêng. |
| **C7** | Windows làm hỏng file | Dùng UTF-8 không BOM, giữ line ending gốc (`CRLF`/`LF`), kiểm `git diff --stat` trước bàn giao. |
| **C8** | Dùng đường dẫn / SHA đã chết | Chạy `git fetch` và kiểm tra tồn tại trước khi dùng; không tin SHA cũ từ tài liệu trước đó. |

---

## 8 nhóm bẫy kỹ thuật theo vùng code

Danh sách đầy đủ được tích hợp trực tiếp vào tab **Đội Bot → Tra cứu C1–C8 & Bẫy kỹ thuật** (`src/shared/rolePresets.ts` và `/assets/aistudio/bay-ky-thuat_d7b30ae7.md`):

1. **Python / SQL:** Dùng `(row.get('col') or '')` để tránh `None.strip()` khi cột NULL; identifier động qua `is_safe_sql_identifier`; MySQL `rowcount` đếm dòng đổi; Prod MySQL 9.x không hỗ trợ `ADD COLUMN IF NOT EXISTS`.
2. **Bảo mật web:** Bắt buộc CSRF token cho mọi POST/PUT/DELETE có session; `escapeHtml()` từng field khi render `innerHTML`; mọi endpoint đọc thành viên dùng `require_members_gate()`; không dùng `?next=` gây open redirect.
3. **Gia phả / dữ liệu:** Tuyệt đối gắn quan hệ cha/mẹ/con/hôn phối theo **ID**, không theo tên; `/api/members` có cache 5 phút theo process.
4. **Test:** Dùng `db_client + pytest.mark.db_integration`; helper test phải `fetchone()` hết rồi mới `commit()`; testcontainer là MySQL 8.4 (prod 9.x).
5. **Frontend:** Sửa JS/CSS phải chạy `npm run build:assets` và commit bản `.min`; giữ tên hàm global cho `onclick`; cập nhật `&text=` Noto Serif TC nếu thêm chữ Hán.
6. **Graphify / Knowledge Graph:** Chỉ dùng pipeline chuẩn (`Graphify extract --code-only` → `code_graph_graphify.py` → `data/code-graph.json`), giữ `GRAPHIFY_BACKEND=none`.
7. **Windows / công cụ:** Mở file Python với `encoding='utf-8'`, giữ `newline=''`, tránh `Set-Content`/`Out-File` trên PowerShell 5.1; không bấm *Reset to factory defaults* khi Docker báo lỗi `engine.sock`.
8. **Vận hành Railway / DB:** Push `master` = deploy; luôn smoke trên host `www.`; kiểm tra lại phiên bản MySQL sau redeploy; migration/DDL bắt buộc có backup `mysqldump` không rỗng < 4 giờ.

---

## Cơ chế di trú CSDL sang TBQC (`migrated_tbqc_roles_v1`)

Khi khởi động, `src/server/db.ts` kiểm tra cờ `migrated_tbqc_roles_v1` trong bảng `settings`:
- Tự động tạo/cập nhật 6 bot TBQC (`lap-ke-hoach`, `thuc-thi`, `ra-soat`, `kiem-thu`, `trien-khai`, `giam-sat`).
- Kế thừa `engine_json`, `project_path`, `status` từ các bot mặc định cũ (`boss` → `lap-ke-hoach`, `ky-su/viet` → `thuc-thi`, `kiem-duyet` → `ra-soat`, `nghien-cuu` → `kiem-thu`), sau đó xóa 5 ID mặc định cũ.
- Mọi bot do người dùng tự tạo thêm đều được giữ nguyên toàn vẹn.
