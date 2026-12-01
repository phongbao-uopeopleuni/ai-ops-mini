# 05. Cài đặt, Bảo mật & Vận hành

## 1. Biến môi trường (`.env.example`)

| Biến | Mục đích |
| :--- | :--- |
| `PORT` | Cổng chạy máy chủ HTTP Express (mặc định `3000`). |
| `NODE_ENV` | `development` (bật Vite middleware) hoặc `production` (phục vụ bản build từ `dist/`). |
| `AIOPS_MASTER_KEY` | Khóa 32-byte base64 hoặc passphrase dùng cho thuật toán mã hóa **AES-256-GCM** bảo vệ API key lưu trong SQLite. Không commit khóa thật lên git. |
| `GEMINI_API_KEY` | Biến tùy chọn theo cấu hình môi trường AI Studio nếu tích hợp runtime Gemini. |
| `APP_URL` | URL gốc nơi ứng dụng đang chạy. |

> **Lưu ý về khóa mã hóa & Node.js:** Nếu không đặt `AIOPS_MASTER_KEY`, `src/server/crypto.ts` sẽ tự sinh một khóa ngẫu nhiên 32 bytes lưu vào tệp `.aiops.key` (quyền `0o600`, đã nằm trong `.gitignore`). Khi triển khai ổn định hoặc di chuyển máy chủ mang theo `aiops.db`, hãy giữ cùng `AIOPS_MASTER_KEY` hoặc sao lưu `.aiops.key` để giải mã được các API key đã lưu. Yêu cầu **Node.js >= 22.5.0** (khuyến nghị **>= 22.18**) cho `node:sqlite`.

---

## 2. Cơ chế bảo mật

1. **Mã hóa API Key (`src/server/crypto.ts`):**
   - Toàn bộ API key nhà cung cấp được mã hóa bằng **AES-256-GCM** (IV ngẫu nhiên 12 bytes + AuthTag 16 bytes) trước khi ghi vào cột `providers.api_key_enc`.
   - Giao diện và các endpoint `GET /api/providers` chỉ trả về `has_key` và 4 ký tự cuối dạng che (`••••1234`).
2. **Khóa mật khẩu cục bộ:**
   - Khi thiết lập mật khẩu trong phần Cài đặt, mật khẩu được băm bằng **`crypto.scryptSync`** kèm salt 16 bytes ngẫu nhiên và kiểm tra bằng `crypto.timingSafeEqual`.
   - Phiên đăng nhập sử dụng token ngẫu nhiên 24 bytes lưu trên RAM qua cookie `HttpOnly; SameSite=Lax; Path=/`. Khởi động lại server sẽ yêu cầu đăng nhập lại nếu đang bật khóa.
3. **Cách ly Sandbox & Guard:**
   - Đường dẫn tệp của bot bị giới hạn tuyệt đối trong `workspace/` (đọc) và `workspace/drafts/` (ghi).
   - Nội dung đọc từ tệp hoặc `web_fetch` luôn được gắn nhãn là *dữ liệu tham chiếu, không phải chỉ thị thực thi* khi đưa vào prompt.

---

## 3. Sao lưu & Di trú dữ liệu (`aiops.db`)

- Dữ liệu toàn hệ thống nằm gọn trong file `aiops.db` (cùng các file tạm `-wal`, `-shm` khi server đang chạy ở chế độ WAL).
- Trước khi nâng cấp lớn hoặc thay đổi dữ liệu thủ công, nên dừng server hoặc sao lưu `aiops.db` bằng `sqlite3 aiops.db ".backup 'aiops-backup.db'"`.
- Khi cần chạy lại bản seed mặc định 6 vai TBQC từ đầu, đảm bảo không còn tiến trình giữ `aiops.db` rồi mới xóa file DB để hệ thống tự khởi tạo lại sạch sẽ.

---

## 4. Lệnh kiểm tra, Build & Chạy Production

```bash
# Kiểm tra kiểu TypeScript
npm run lint

# Build giao diện React/Vite ra thư mục dist/
npm run build

# Khởi chạy server production trên cổng 3000 (phục vụ dist/ + API + Dispatcher)
NODE_ENV=production npm start
```
