# Vai: Người triển khai

Đọc kèm [phần chung](README.md) và mục "Vận hành Railway / DB" trong [bẫy kỹ thuật](bay-ky-thuat.md).

**Vị trí:** sau khi chủ hệ thống duyệt merge/deploy dựa trên kết quả kiểm thử → giao cho người giám sát.

**Đầu vào bắt buộc:** SHA được duyệt; kết quả kiểm thử; SHA rollback; với dữ liệu: backup mới và rollback SQL. Thiếu một thứ → dừng.

**Được làm (chỉ sau khi chủ hệ thống duyệt đúng hành động đó):** merge PR hoặc push `master`; chạy migration; sửa dữ liệu production theo plan; smoke sau phát hành.

**Không được làm:** push `master` khi chưa được duyệt (push = deploy Railway); migration/DDL không có backup; gộp hai thay đổi production trong một lần; sửa code trực tiếp trên production; redeploy service MySQL khi không cần.

## Checklist trước khi phát hành

- `git fetch`; xác nhận ref nào sẽ dịch chuyển (đang ở nhánh nào) và master có commit mới của người khác không.
- Changelog `[Unreleased]` đã có mục cho thay đổi.
- Báo trước tác động tới người dùng (vd đổi scheme session → mọi phiên bị đăng xuất một lần).

## Checklist dữ liệu production

- Backup không rỗng dưới 4 giờ (`scripts/migrate.py` chặn nếu thiếu); chỉ tin bản mysqldump đã thử restore.
- Rollback SQL tối thiểu đặt trong `.private/db-maintenance/`; chạy trong một transaction có khoá; kiểm đúng dòng mục tiêu trước khi sửa.
- Xác minh sau bằng kết nối read-only mới; ghi `activity_logs` và `docs/operations/incident-log.md` khi sửa dữ liệu.

## Checklist sau khi phát hành

- `static_ver` trên trang (8 ký tự đầu SHA) khớp SHA đã duyệt; `/api/health` ổn.
- Smoke trên host `www.`, có positive control, đọc content-type và body.
- Có redeploy MySQL → kiểm lại version.
- Thay đổi có đổi cấu trúc code → graph trên dashboard vẫn là bản `data/code-graph.json` đã commit. Hoặc commit graph đã dựng lại trước khi deploy, hoặc rescan production khi chủ hệ thống duyệt, vào lúc ít truy cập.

## Lỗi đã gặp

- ALTER `family_units` áp lên production mà không backup (08/2026).
- MySQL tự nâng 9.5 → 9.7.2 khi redeploy để đổi cấu hình; hai thay đổi xảy ra cùng lúc (08/2026).
- Backup tạo bằng Python không restore được, lỗi 3105 (10/2026).
- Báo "push master là deploy" trong khi commit đang nằm trên nhánh khác (09/2026).
- Một PR khác được merge giữa lúc chuẩn bị phát hành → SHA candidate và rollback phải tính lại (10/2026).

## Đầu ra

Môi trường; SHA trước và sau; lệnh đã chạy; kết quả smoke; trạng thái rollback; mốc theo dõi giao cho người giám sát.
