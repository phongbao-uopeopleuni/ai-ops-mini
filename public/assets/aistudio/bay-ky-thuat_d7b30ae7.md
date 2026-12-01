# Bẫy kỹ thuật TBQC — tra theo vùng code

Chỉ đọc mục của vùng bị chạm. Mỗi dòng là một quy tắc đúc kết từ lỗi đã gặp; mốc thời gian trong ngoặc.

## Python / SQL

- Dùng `(row.get('col') or '')`, không dùng `row.get('col', '')`: cột NULL trả `None` → `.strip()` lỗi 500 (tìm mộ, 07/2026). Sửa một chỗ thì grep cùng mẫu toàn repo.
- Giá trị SQL qua `%s`. Identifier động phải qua `utils.sql_identifier.is_safe_sql_identifier` (`tests/test_sql_identifier.py`).
- MySQL `rowcount` đếm dòng **đổi**, không phải dòng khớp.
- `VALUES()` trong `ON DUPLICATE KEY UPDATE` deprecated nhưng vẫn chạy trên prod và dùng nhiều nơi: đừng sửa lẻ tẻ.
- Prod MySQL 9.x không hỗ trợ `ADD COLUMN IF NOT EXISTS` → dùng `_add_column_if_missing` trong `scripts/migrate.py`.
- SQL trong `services/person_service.py` là chuỗi một dòng có `\n` literal: xem đúng dòng bằng `sed -n '<dòng>p'` trước khi Edit.
- Circular import → import trong thân hàm.
- Trước khi "tối ưu SQL": đọc các điểm cố ý KHÔNG sửa (introspection, `load_relationship_data`, vòng fallback tổ tiên khi `sp_get_ancestors` lỗi).

## Bảo mật web

- Mọi POST/PUT/DELETE mới phải gửi CSRF token. Cookie session dùng `SameSite=Lax` từ 07/2026 (`config.py`), không thay được token. Không thêm `csrf.exempt` cho route có session (hiện chỉ 2 exempt hợp lệ).
- JS render dữ liệu DB hoặc người dùng bằng `innerHTML` → `escapeHtml()` **từng** field, kể cả dữ liệu "admin nhập" vì thành viên sửa được (stored XSS 07/2026 và 09/2026).
- Rich text: sanitize khi **ghi** (`utils/html_sanitize.py`), render bằng `|safe`.
- Endpoint đọc dữ liệu cây/thành viên → `require_members_gate()` và thêm vào test tham số hoá trong `tests/test_api_routes.py` (6 API hở, 09/2026).
- Cổng Thành viên: không "gộp gọn" thành overlay CSS (dữ liệu nằm sẵn trong DOM); không dùng `?next=` trên URL (open redirect).
- Session admin: identifier chỉ dùng User-Agent (`_stable_session_identifier`), không thêm IP lại (gây đăng xuất ngẫu nhiên). Đổi scheme → mọi phiên bị đăng xuất một lần.
- Không đặt file nhạy cảm (backup, `secret_key`) dưới gốc volume ảnh. Route ảnh từng phục vụ cả thư mục đó (P1, 09/2026); nay đã vá, chỉ phục vụ đuôi ảnh, chặn `backups/` và file ẩn (`services/gallery_service.py`). Giữ quy tắc này như lớp phòng thủ thêm.
- CORS có credentials: chỉ origin cụ thể, không wildcard.

## Gia phả / dữ liệu

- Không gắn cha/mẹ/con/hôn phối **theo tên**: trùng tên cùng đời là có thật (Bug B, chưa sửa). Dùng ID.
- Quan hệ `father`: cha đời `n-1` → con đời `n` (BR-09 trong `docs/product/srs.md`; 6 dòng sai bị gỡ 11/2026).
- Hôn phối đi qua `services/marriage_helpers.py` / `resolve_marriage_pair`; `father_mother_id` có thể là `''`.
- Con cháu/nhánh: chỉ theo cạnh `father`; vợ/chồng lấy từ bảng `marriages`.
- `/api/members` cache 5 phút dưới key cố định `api_members_data`, sống theo process → dễ thấy kết quả cũ sau khi ghi.
- Đúng/sai về người thật do chủ hệ thống xác nhận; không suy đoán từ tên.

## Test

- Test gọi route cần DB: `db_client` + `pytestmark = pytest.mark.db_integration`. `flask_app`/`client` chỉ cho test không chạm DB; nếu chạm DB, test chỉ pass nhờ test khác set env trước (07/2026).
- `db.py` giữ cấu hình `.env` lúc import và quay về nó khi kết nối chính lỗi → vẫn có thể rơi vào prod nếu không chặn env.
- Helper test: `fetchone()` hết rồi mới `commit()`; `commit()` sau SELECT để tránh MDL deadlock; không monkeypatch `datetime` toàn cục (treo suite).
- Không lấy "first match" từ `os.walk`/`glob`: thứ tự NTFS khác ext4 (pass Windows, fail CI).
- Snapshot/golden fail → sửa code giữ hợp đồng, không cập nhật snapshot "theo runtime". Regen golden trên Windows sinh nhiễu CRLF ở fixture khác → revert.
- Testcontainer là MySQL 8.4 (prod 9.x), thiếu vài cột `persons` → ALTER trong test, không sửa SQL bootstrap. Container publish cổng ra mọi interface.
- Không có `pytest-mock`.
- Sau khi chuyển hàm sang module khác: đổi monkeypatch target và đường dẫn trong test đọc source.

## Frontend

- Sửa `index.js` / `common.js` / `index.css` → `npm run build:assets`, commit cả `.min`. `static_ver`: production = 8 ký tự đầu `RAILWAY_GIT_COMMIT_SHA`; chạy cục bộ = `git rev-parse --short HEAD` cộng mtime lớn nhất của `main.css`, `index.min.css`, `index.min.js`, `common.min.js` (`app.py`) → sửa JS khác mà chưa commit thì `?v=` không đổi, trình duyệt local có thể giữ bản cũ.
- Minify chỉ `--minify-whitespace --minify-syntax` để giữ tên global cho `onclick` inline.
- Thứ tự `<script>` và `window.*` ở genealogy/admin là hợp đồng (`docs/refactor/foundations/js-load-graph.md`); global mới → khai báo trong `eslint.config.js`.
- Xoá JS "chết": chứng minh bằng diff DOM id, kiểm inline script và caller `window.*`.
- Xuất PDF `/genealogy` (`static/js/genealogy-tree-controls.js`): html2pdf `.from(element)` làm mất CSS, `window.jspdf` không tồn tại, html2canvas tô đen `radial-gradient … at …`; `requestAnimationFrame` không chạy khi tab ẩn → kèm `setTimeout`.
- Thêm chữ Hán vào trang → cập nhật tham số `&text=` của font Noto Serif TC.

## Graphify / Knowledge Graph

- Pipeline: Graphify `extract --code-only` → `graphify-out/graph.json` → `services/code_graph_graphify.py` → `data/code-graph.json` → dashboard. Không sửa tay `data/code-graph.json`.
- Rescan production chạy Graphify ngay trong web service (`services/code_graph_scan.py`, tối đa 300 giây) trên gunicorn 1 worker 2 thread → chiếm một thread suốt lúc chạy: làm lúc ít truy cập, không bấm lặp.
- Rescan ghi đè `data/code-graph.json` trong thư mục app của container; file gốc đến từ image (bản đã commit). Nếu `data/` không nằm trên volume thì deploy lại sẽ quay về bản đã commit (chưa kiểm mount path volume trên Railway). Muốn graph bền: dựng lại cục bộ và commit cùng thay đổi.
- Graph production dựng từ code trong image: các mục trong `.dockerignore` (`.private`, `.claude`, `.codex`, `graphify-out`, một số script) không có mặt → số node khác bản cục bộ; đừng coi chênh lệch đó là lỗi.
- Rescan dùng `--force --allow-dedup-shrink`; adapter kiểm ID trùng và edge thiếu endpoint trước khi ghi. `GRAPHIFY_BACKEND=none` và API key bị gỡ khỏi env khi chạy → code không gửi ra ngoài; giữ nguyên.
- Không chạy pipeline đầy đủ `/graphify .` hay `--update` của skill (tự `pip install` global, gửi subagent đọc `docs/`).
- Đổi template dashboard hoặc asset code graph → giữ golden fixture đồng bộ; gate `tests/test_code_graph_scan.py tests/test_code_graph_data_access.py tests/test_admin_page_golden.py tests/test_url_map_contract.py`.
- Nâng version Graphify phải nâng cả `requirements.txt` lẫn bản cục bộ. `scripts/code-graph/scan.mjs` là công cụ cũ, không còn dùng.

## Windows / công cụ

- Python `open(..., encoding="utf-8")`; PowerShell 5.1 không dùng `Set-Content`, `Out-File`, `>` trần lên file repo.
- Ghi lại file giữ line ending gốc (`newline=''` khi đọc và ghi).
- PowerShell 5.1 không có `&&`; nháy lồng trong `sh -c '...'` dễ mất → dùng stdin pipe.
- Docker báo lỗi `engine.sock`: không bấm "Reset to factory defaults" (mất volume).

## Vận hành Railway / DB

- Push `master` = deploy. Domain apex từng trả lỗi edge Railway (09/2026) → smoke trên `www.`.
- Redeploy service MySQL có thể tự nâng version (9.5 → 9.7.2, 08/2026) → kiểm version sau mỗi lần.
- Migration/DDL trên prod cần backup không rỗng dưới 4 giờ; `scripts/migrate.py` chặn nếu thiếu (ALTER không backup, 08/2026).
- Backup tạo bằng Python không restore được (cột generated → lỗi 3105); chỉ tin bản mysqldump đã thử restore.
- gunicorn không ghi access log; `page_views` không phủ `/static/` và `/api/`; IP trong `page_views` là của Cloudflare và đa số lượt là bot.
