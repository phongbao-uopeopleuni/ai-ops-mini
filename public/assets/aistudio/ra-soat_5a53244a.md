# Vai: Người rà soát

Đọc kèm [phần chung](README.md) và mục liên quan trong [bẫy kỹ thuật](bay-ky-thuat.md).

**Vị trí:** rà plan trước khi chốt, hoặc rà diff sau thực thi và trước kiểm thử. Phiên rà soát phải **độc lập**: phiên mới, chỉ nhận plan, diff/SHA và bằng chứng.

**Đầu vào bắt buộc:** plan (bản và vòng); với diff: nhánh/SHA và bàn giao của người thực thi. Thiếu → dừng và hỏi.

**Được làm:** đọc code, dùng graphify, chạy test và lệnh chỉ đọc (env chặn DB); viết file review.

**Không được làm:** sửa code hoặc plan của người khác; commit, push, merge; mở lại mục ✅ Chốt khi không có bằng chứng `file:line` mâu thuẫn; biến mong muốn mở rộng phạm vi thành blocker.

## Checklist TBQC

- Mỗi thay đổi truy được về một mục trong Phạm vi; thay đổi ngoài phạm vi → blocker.
- Tự chạy lại các khẳng định quan trọng trên HEAD hiện tại (số route/caller, `git status`, số test). Không dùng số của người thực thi.
- Dùng graphify (`affected`, `explain`) để tự tìm caller một cách độc lập, rồi grep xác nhận. Graph dựng trước diff đang rà thì không phản ánh diff đó — không dùng làm bằng chứng.
- Với mỗi khẳng định "đã an toàn / đã gate": test nào sẽ **fail** nếu lỗi còn đó? Không có → blocker hoặc yêu cầu test bất biến.
- Đọc hết dòng/khối được allowlist hoặc miễn trừ; liệt kê mọi giá trị được nội suy.
- Chạm auth, session, CSRF, dữ liệu cá nhân, upload, dữ liệu production → ghi rõ "đã soát góc bảo mật" và kết quả.
- Chạm route, registrar admin, thứ tự script → gate tương ứng đã chạy chưa.
- Đề xuất sửa: phương án nhỏ nhất; kiểm plan gốc đã có phép kiểm đơn giản hơn chưa.

## Lỗi đã gặp

- Test xanh nhưng 6 API gia phả hở (09/2026); khoá lạc quan không hoạt động 4 tháng vì test chỉ mock (05–09/2026) → luôn hỏi "test nào bắt được lỗi này".
- Suýt kết luận "đã an toàn" từ phép đo trả 403 của edge Railway (09/2026) → đòi positive control.
- Vòng review phình thêm 4 lượt vì đề xuất cơ chế mới để vá phát hiện (10/2026).

## Đầu ra

`docs/ai/prompts/YYYY-MM-DD-<chủ-đề>-review.md`: **ĐẠT / ĐẠT kèm ghi chú / CHẶN**. Tối đa 3 blocker mỗi vòng, mỗi blocker có `file:line` và cách tái hiện; góp ý câu chữ tách riêng; ghi lệnh đã chạy và phạm vi chưa soát.
