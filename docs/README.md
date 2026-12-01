# Tài liệu AI Ops Mini

**AI Ops Mini** là bảng điều khiển điều phối hệ thống đa tác nhân (Multi-Agent Control Plane) chạy cục bộ / tự host, nơi **Main Agent (`@lap-ke-hoach`)** tiếp nhận yêu cầu từ Chủ hệ thống, phân rã tối đa 6 việc con cho đội **Sub-agent TBQC**, thực thi dưới lớp kiểm soát quyền & ngân sách 3 tầng, và cập nhật tiến độ theo thời gian thực qua SSE.

---

## Mục lục tài liệu

| Tài liệu | Nội dung chính |
| :--- | :--- |
| [01. Kiến trúc hệ thống & Vòng đời nhiệm vụ](./architecture.md) | Kiến trúc 4 lớp, cơ sở dữ liệu SQLite (`aiops.db`), Dispatcher nền 1 giây, máy trạng thái 5 bước và hàng rào bảo vệ 3 tầng. |
| [02. Quy trình 6 vai trò TBQC & Bẫy kỹ thuật](./tbqc-roles-workflow.md) | Chi tiết 6 vai trò (`@lap-ke-hoach`, `@thuc-thi`, `@ra-soat`, `@kiem-thu`, `@trien-khai`, `@giam-sat`), 2 cổng duyệt con người, lỗi lặp lại C1–C8 và bẫy kỹ thuật theo vùng code. |
| [03. Tài liệu API & SSE Realtime](./api-reference.md) | Toàn bộ REST endpoints (`/api/*`), định dạng tham số, mã trạng thái và luồng sự kiện Server-Sent Events (`/events`). |
| [04. Hướng dẫn sử dụng Dashboard](./user-guide.md) | Thao tác giao việc với `@mention`, gắn `project_path`, đọc biểu đồ Recharts, chế độ Galaxy toàn màn hình, cấu hình ngưỡng cảnh báo ngân sách, Mini-Map và phím tắt điều hướng. |
| [05. Cài đặt, Bảo mật & Vận hành](./deployment-and-security.md) | Biến môi trường, mã hóa API key AES-256-GCM, khóa mật khẩu scrypt, sandbox `workspace/`, build & chạy production. |

---

## Ngăn xếp công nghệ (Tech Stack)

- **Frontend:** React 19, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), Recharts (`^3.11.0`), Lucide Icons.
- **Backend:** Express (`server.ts`) tích hợp Vite Middleware trong môi trường dev và phục vụ bản build `dist/` khi chạy production.
- **Cơ sở dữ liệu:** SQLite tích hợp sẵn của Node.js (`node:sqlite`, file `aiops.db`, chế độ `WAL` + `foreign_keys = ON`).
- **Realtime:** Server-Sent Events (`GET /events` và `GET /api/events`).
- **Adapters LLM:** `anthropic`, `openai_compatible` (DeepSeek, OpenAI, v.v.) và `mock` (kiểm thử nội bộ miễn phí).

---

## Cấu trúc thư mục dự án

```text
.
├── server.ts                  # Express entrypoint, API routes, Vite dev / static prod, khởi chạy Dispatcher
├── aiops.db                   # Cơ sở dữ liệu SQLite (tự tạo khi khởi động)
├── workspace/                 # Sandbox đọc/ghi tài liệu của bot (chỉ cho phép ghi vào workspace/drafts/)
├── public/assets/aistudio/    # Bộ tài liệu gốc quy trình 6 vai TBQC & bay-ky-thuat.md
├── docs/                      # Bộ tài liệu kỹ thuật & vận hành dự án
└── src/
    ├── App.tsx                # Khung Dashboard chính, SSE listener, Scroll-Spy Mini-Map, Phím tắt
    ├── shared/
    │   ├── types.ts           # Định nghĩa TypeScript dùng chung Client & Server
    │   └── rolePresets.ts     # Bộ 6 vai TBQC, TBQC_PIPELINE_STEPS, TBQC_COMMON_ERRORS (C1-C8), bẫy kỹ thuật
    ├── utils/
    │   └── format.ts          # Format GMT+7, USD, lọc phạm vi thời gian, rút gọn/phân biệt project_path
    ├── server/
    │   ├── db.ts              # Khởi tạo schema SQLite, seed & migration sang 6 vai TBQC, truy vấn tổng hợp
    │   ├── dispatcher.ts      # Vòng lặp nền 1s: lập kế hoạch, thực thi song song, review & timeout
    │   ├── guard.ts           # Kiểm tra quyền allow/ask/deny, dự toán chi phí 3 lớp, sandbox workspace/
    │   ├── adapters.ts        # AnthropicAdapter, OpenAICompatibleAdapter, MockAdapter
    │   ├── crypto.ts          # Mã hóa AES-256-GCM cho API key & hash scrypt cho mật khẩu
    │   ├── report.ts          # Xuất báo cáo hệ thống dạng CSV UTF-8 BOM
    │   └── sse.ts             # Quản lý kết nối & broadcast sự kiện SSE
    └── components/
        ├── TopBar.tsx               # Thanh điều hướng trên cùng (Overview, Architecture, Approvals, Bots, API)
        ├── StatusStrip.tsx          # Dải KPI 4 nhóm trạng thái + vòng ngân sách slot API
        ├── SystemHealth.tsx         # Trạng thái kết nối AI Providers & độ trễ Core Orchestrators
        ├── ProviderConnectionUi.tsx # Nhận diện provider + nút kết nối dùng chung giữa Tổng quan và Kết nối API
        ├── NewRequestPage.tsx       # Soạn yêu cầu, gợi ý @mention, gắn project_path, mẫu TBQC & xem workspace/
        ├── ProjectBudgetChart.tsx   # Biểu đồ đường Recharts theo dõi chi phí tích lũy theo dự án
        ├── TreeTab.tsx              # Sơ đồ cây 2 tầng (Yêu cầu gốc -> Việc con)
        ├── ListTab.tsx              # Bảng danh sách chi tiết & lọc nhóm trạng thái
        ├── LogsTab.tsx              # Luồng nhật ký sự kiện thời gian thực + Performance Trend
        ├── PerformanceTrendChart.tsx # Biểu đồ Recharts độ trễ bot theo thời gian & phát hiện điểm nghẽn
        ├── TaskDetailDrawer.tsx     # Ngăn kéo chi tiết việc: tiêu chí nghiệm thu, model calls, retry/cancel
        ├── OperationsPage.tsx       # Khối nhúng Kiến trúc, Hộp Phê duyệt & Đội Bot trên Dashboard
        ├── ArchitecturePage.tsx     # Sơ đồ 4 lớp Galaxy View (+ Mở rộng toàn màn hình), Luồng TBQC, Vòng đời
        ├── ApprovalsPage.tsx        # Hộp Phê duyệt thủ công (Duyệt / Sửa rồi duyệt / Từ chối)
        ├── BotsPage.tsx             # Cấu hình 6 mục cho từng Agent + Thẻ vai TBQC + Tra cứu C1-C8
        ├── ProvidersPage.tsx        # Cắm API slot, gắn nhanh Main/Sub-agent, cài đặt ngưỡng & hạn mức dự án
        ├── DashboardMiniMap.tsx     # Mini-map góc dưới phải hiển thị vị trí cuộn & nhảy nhanh khu vực
        ├── BudgetThresholdModal.tsx # Hộp thoại cấu hình nhanh ngưỡng cảnh báo % (phím B)
        └── ShortcutsHelpModal.tsx   # Bảng tra cứu phím tắt điều hướng (phím ?)
```

---

## Khởi chạy nhanh (Local)

> **Yêu cầu môi trường:** **Node.js >= 22.5.0** (bắt buộc cho module `node:sqlite`; khuyến nghị **Node.js >= 22.18** hoặc **v24** để chạy `npm start` trực tiếp với `node server.ts`).

```bash
# 1. Cài đặt phụ thuộc
npm install

# 2. (Tùy chọn) Tạo file .env từ mẫu và đặt khóa mã hóa cố định
cp .env.example .env

# 3. Khởi chạy môi trường phát triển (Express + Vite trên cổng 3000)
npm run dev

# 4. Kiểm tra kiểu TypeScript & biên dịch bản production
npm run lint
npm run build

# 5. Chạy bản production
NODE_ENV=production npm start
```
