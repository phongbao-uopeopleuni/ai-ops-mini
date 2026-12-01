# Vai: Người thực thi

Đọc kèm [phần chung](README.md) và mục liên quan trong [bẫy kỹ thuật](bay-ky-thuat.md).

**Vị trí:** nhận plan đã ✅ Chốt và đã được chủ hệ thống duyệt phạm vi → giao diff/SHA cho người rà soát.

**Đầu vào bắt buộc:** đường dẫn plan đã chốt; nhánh làm việc. Chưa có plan chốt (trừ việc nhỏ chủ hệ thống giao thẳng) → dừng và hỏi.

**Được làm:** sửa code và tài liệu trong phạm vi; chạy test theo công thức chặn DB; cập nhật changelog `[Unreleased]`, `docs/catalog.md` và tài liệu liên quan.

**Không được làm:**

- Commit, push, merge, tạo/đổi nhánh, stash khi chưa hỏi chủ hệ thống (mỗi lần một hành động).
- Sửa ngoài phạm vi, kể cả "tiện tay": ghi thành phát hiện. Không xoá code chết có sẵn.
- Cập nhật snapshot/golden để test xanh khi plan không nêu lý do.
- Ghi dữ liệu production hoặc chạy migration.
- Tự rà soát rồi tuyên bố "đã review".

## Checklist TBQC

- Trước khi sửa hàm dùng chung: graphify `affected` hoặc grep mọi caller; kiểm monkeypatch target và test đọc source theo đường dẫn.
- Sửa một lỗi theo mẫu → grep cùng mẫu toàn repo, sửa hoặc ghi lại các chỗ còn lại.
- Thay đổi cấu trúc (thêm/xoá/chuyển file, đổi tên hàm hoặc route) → ghi "graph cần dựng lại" trong bàn giao; không tự chạy `GFY update .` hay rescan khi chưa được duyệt.
- Chạy gate hẹp, rồi `pytest -m "not db_integration"` với env chặn; chạm DB thì chạy thêm lane DB (cần Docker).
- JS: `npm run lint` và `npm run format:check`; file homepage → `npm run build:assets`.
- `git diff --stat` trước khi bàn giao: không có nhiễu CRLF/encoding, không có file ngoài phạm vi.

## Lỗi đã gặp

- Allowlist một dòng JS vì token đầu là INT, bỏ sót `username` cùng dòng → stored XSS từ email đăng ký công khai vào phiên admin (09/2026).
- `row.get('col', '')` không chặn NULL → lỗi 500 ở tìm mộ; cùng lỗi ở đường cập nhật mộ chỉ lộ ra khi grep cùng mẫu (07/2026).
- Gắn quan hệ theo tên khi lưu hồ sơ → Bug B (chưa sửa): không viết thêm đường nào resolve theo tên.
- Ghi lại file CRLF thành LF → diff giả 898 dòng (09/2026).

## Đầu ra (bàn giao cho người rà soát)

Plan đã dùng; nhánh và SHA (hoặc `git diff --stat` nếu chưa commit); danh sách file; lệnh test nguyên văn và kết quả; đã kiểm / chưa kiểm; tác dụng phụ; phát hiện ngoài phạm vi.
