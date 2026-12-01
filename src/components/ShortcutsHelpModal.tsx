import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsHelpModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  heading: string;
  items: Array<{ keys: string[]; description: string }>;
}> = [
  {
    heading: 'Nhảy nhanh giữa các khu vực Dashboard',
    items: [
      { keys: ['1'], description: '01. Overview — Tình hình trạng thái & Ngân sách' },
      { keys: ['2'], description: '02. Giao việc cho Boss & Biểu đồ ngân sách' },
      { keys: ['3'], description: '03. Architecture — Kiến trúc Galaxy & Đường truyền' },
      { keys: ['4'], description: '04. Approvals — Cổng phê duyệt thủ công' },
      { keys: ['5'], description: '05. Bots — Đội Bot & Cấu hình dự án code' },
    ],
  },
  {
    heading: 'Trang & Thao tác nhanh',
    items: [
      { keys: ['6', 'A'], description: 'Mở trang Kết nối API (Provider Slots & Cài đặt)' },
      { keys: ['/'], description: 'Đưa con trỏ vào ô tìm nhanh task / bot / dự án' },
      { keys: ['B'], description: 'Mở nhanh cài đặt Ngưỡng cảnh báo ngân sách' },
      { keys: ['?'], description: 'Mở hoặc đóng bảng phím tắt điều hướng' },
      { keys: ['Esc'], description: 'Đóng hộp thoại, ngăn kéo chi tiết hoặc bỏ focus ô tìm kiếm' },
    ],
  },
];

export const ShortcutsHelpModal: React.FC<ShortcutsHelpModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
    >
      <div
        className="w-full max-w-lg bg-[#0C1426] border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-sky-400" />
            <h2 id="shortcuts-modal-title" className="font-display text-sm sm:text-base font-semibold text-slate-50">
              Phím tắt điều hướng nhanh
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng phím tắt"
            className="p-1 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.heading} className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                {group.heading}
              </h3>
              <div className="divide-y divide-slate-800/80 border border-slate-800 bg-slate-950/50 rounded-lg">
                {group.items.map((item) => (
                  <div key={item.description} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-200">{item.description}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k, idx) => (
                        <React.Fragment key={k}>
                          {idx > 0 && <span className="text-[11px] text-slate-500">/</span>}
                          <kbd className="font-mono text-xs font-semibold px-2 py-0.5 bg-slate-900 border border-slate-700 rounded text-sky-200">
                            {k}
                          </kbd>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <p className="text-[11px] text-slate-400">
            Lưu ý: Các phím tắt ký tự tự động tạm dừng khi bạn đang gõ trong ô nhập liệu hoặc khung soạn prompt.
          </p>
        </div>
      </div>
    </div>
  );
};
