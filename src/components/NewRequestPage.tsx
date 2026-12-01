import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BotConfig } from '../shared/types.ts';
import {
  disambiguateProjectPaths,
  formatCompactMiddlePath,
  formatGmt7,
  getProjectShortName,
} from '../utils/format.ts';

interface NewRequestPageProps {
  bots: BotConfig[];
  savedProjects?: string[];
  defaultBudgetUsd: number;
  onSubmitted: (taskId: string) => void;
}

interface WorkspaceFileItem {
  path: string;
  size: number;
  updated_at: string;
}

const REQUEST_TEMPLATES = [
  {
    shortLabel: 'Thực thi & Rà soát (@thuc-thi · @ra-soat)',
    title: 'Thực thi phạm vi & Rà soát diff độc lập (@thuc-thi · @ra-soat · @kiem-thu)',
    budget: 0.5,
    prompt:
      'Yêu cầu @thuc-thi đọc workspace/sanpham.md, triển khai thay đổi đúng phạm vi với đầy đủ grep mọi caller (C1) và test chặn DB (C5). Sau đó @ra-soat kiểm diff độc lập (tối đa 3 blocker có file:line) và @kiem-thu chạy gate hẹp + positive control.',
  },
  {
    shortLabel: 'Phát hành & Giám sát (@trien-khai · @giam-sat)',
    title: 'Kiểm thử, Phát hành có backup & Giám sát (@kiem-thu · @trien-khai · @giam-sat)',
    budget: 0.5,
    prompt:
      'Giao @kiem-thu kiểm thử đầy đủ bằng chứng + positive control trên host www., chuẩn bị @trien-khai kiểm SHA candidate, SHA rollback và backup mysqldump (< 4h nếu chạm DB), sau đó @giam-sat theo dõi /api/health và log sau phát hành.',
  },
  {
    shortLabel: 'Test revise',
    title: 'Kiểm thử vòng lặp Người lập kế hoạch yêu cầu làm lại (revise)',
    budget: 0.5,
    prompt: '[TEST_REVISE] Giao @thuc-thi soạn tài liệu thay đổi trong workspace/drafts/ và yêu cầu kiểm tra chặt từng tiêu chí nghiệm thu.',
  },
  {
    shortLabel: 'Test web_fetch (ask)',
    title: 'Kiểm thử hành động mức ask (web_fetch)',
    budget: 0.5,
    prompt: 'Giao @kiem-thu dùng web_fetch kiểm tra positive control từ https://example.com (đọc cả content-type và body) rồi đối chiếu với workspace/sanpham.md.',
  },
  {
    shortLabel: 'Test lỗi 3 lần (Kẹt)',
    title: 'Kiểm thử worker lỗi 3 lần liên tiếp -> Kẹt',
    budget: 0.5,
    prompt: '[TEST_FAIL_3X] Giao @thuc-thi chạy tác vụ kiểm thử xử lý lỗi 3 lần liên tiếp ở sub-agent.',
  },
  {
    shortLabel: 'Test vượt ngân sách',
    title: 'Kiểm thử chặn vượt ngân sách yêu cầu (ask)',
    budget: 0.04,
    prompt: '[TEST_OVER_BUDGET] Lập kế hoạch đa bước gồm @thuc-thi, @ra-soat, @kiem-thu và @trien-khai cho thay đổi quy mô lớn.',
  },
];

export const NewRequestPage: React.FC<NewRequestPageProps> = ({
  bots,
  savedProjects = [],
  defaultBudgetUsd,
  onSubmitted,
}) => {
  const [innerTab, setInnerTab] = useState<'compose' | 'workspace'>('compose');
  const [prompt, setPrompt] = useState('');
  const [projectPath, setProjectPath] = useState('');
  const [budgetUsd, setBudgetUsd] = useState(String(defaultBudgetUsd || 0.5));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFileItem[]>([]);
  const [previewFile, setPreviewFile] = useState<{ path: string; content: string } | null>(null);
  const [mentionQuery, setMentionQuery] = useState<{ start: number; end: number; query: string } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const workerBots = useMemo(() => bots.filter((b) => b.role === 'worker'), [bots]);
  const bossBots = useMemo(() => bots.filter((b) => b.role === 'boss'), [bots]);
  const [selectedBossId, setSelectedBossId] = useState<string>('');
  const activeBossBot = useMemo(
    () =>
      bossBots.find((b) => b.id === selectedBossId) ||
      bossBots.find((b) => b.id === 'lap-ke-hoach') ||
      bossBots.find((b) => b.id === 'boss') ||
      bossBots[0],
    [bossBots, selectedBossId],
  );

  const projectSuggestions = useMemo(() => {
    const set = new Set<string>();
    for (const p of savedProjects) {
      if (p.trim()) set.add(p.trim());
    }
    for (const b of bots) {
      if (b.project_path?.trim()) set.add(b.project_path.trim());
    }
    return Array.from(set);
  }, [savedProjects, bots]);

  const projectLabels = useMemo(() => disambiguateProjectPaths(projectSuggestions), [projectSuggestions]);

  const mentionSuggestions = useMemo(() => {
    if (!mentionQuery) return [];
    const q = mentionQuery.query.toLowerCase();
    return workerBots.filter(
      (b) => b.status === 'ok' && (b.id.toLowerCase().includes(q) || b.name.toLowerCase().includes(q)),
    );
  }, [workerBots, mentionQuery]);

  useEffect(() => {
    void fetch('/api/workspace')
      .then((r) => r.json())
      .then((d) => setWorkspaceFiles(d.files || []))
      .catch(() => {});
  }, []);

  const detectMentionTrigger = (text: string, cursor: number) => {
    const before = text.slice(0, cursor);
    const match = before.match(/(?:^|\s)@([a-z0-9-]*)$/i);
    if (match) {
      const token = match[1] || '';
      const atIdx = before.lastIndexOf('@');
      setMentionQuery({ start: atIdx, end: cursor, query: token });
    } else {
      setMentionQuery(null);
    }
  };

  const insertRoleAtCursor = (botId: string, replaceRange?: { start: number; end: number }) => {
    const el = textareaRef.current;
    const tag = `@${botId} `;
    const matchedBot = workerBots.find((b) => b.id === botId);
    if (!projectPath.trim() && matchedBot?.project_path) {
      setProjectPath(matchedBot.project_path);
    }
    if (replaceRange) {
      const next = prompt.slice(0, replaceRange.start) + tag + prompt.slice(replaceRange.end);
      const nextCursor = replaceRange.start + tag.length;
      setPrompt(next);
      setMentionQuery(null);
      requestAnimationFrame(() => {
        el?.focus();
        el?.setSelectionRange(nextCursor, nextCursor);
      });
      return;
    }

    const start = el ? el.selectionStart : prompt.length;
    const end = el ? el.selectionEnd : prompt.length;
    const prefix = start > 0 && !/\s$/.test(prompt.slice(0, start)) ? ' ' : '';
    const next = prompt.slice(0, start) + prefix + tag + prompt.slice(end);
    const nextCursor = start + prefix.length + tag.length;
    setPrompt(next);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const insertStructuredScaffold = () => {
    const scaffold =
      'Mục tiêu & Phạm vi: \n' +
      'Non-Goals (ngoài phạm vi): \n' +
      'Tệp tham chiếu: workspace/sanpham.md\n' +
      'Phân công vai trò: @thuc-thi thực thi phạm vi · @ra-soat rà soát diff · @kiem-thu kiểm thử chặn DB\n' +
      'Tiêu chí nghiệm thu:\n' +
      '- ';
    const next = prompt.trim() ? `${prompt.trim()}\n\n${scaffold}` : scaffold;
    setPrompt(next);
    setInnerTab('compose');
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const handleOpenFile = async (filePath: string) => {
    try {
      const res = await fetch(`/api/workspace/file?path=${encodeURIComponent(filePath)}`);
      const data = await res.json();
      if (res.ok) {
        setPreviewFile({ path: data.path, content: data.content });
      }
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) {
      setError('Vui lòng nhập nội dung yêu cầu cho Boss.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          project_path: projectPath.trim(),
          budget_usd: Number(budgetUsd) || 0.5,
          ...(activeBossBot ? { boss_id: activeBossBot.id } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tạo yêu cầu');
      setPrompt('');
      setMentionQuery(null);
      onSubmitted(data.task.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi gửi yêu cầu');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-5">
      {/* Header & Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-50">Giao việc cho Boss</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {activeBossBot ? `${activeBossBot.name} (@${activeBossBot.id})` : 'Main Agent'} chia ≤ 6 việc con · ưu tiên thẻ{' '}
            <span className="font-mono text-sky-300">@bot</span>
          </p>
        </div>

        <div className="inline-flex p-0.5 bg-slate-950 border border-slate-800 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setInnerTab('compose')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              innerTab === 'compose' ? 'bg-slate-800 text-slate-50 shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Soạn yêu cầu
          </button>
          <button
            type="button"
            onClick={() => setInnerTab('workspace')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              innerTab === 'workspace' ? 'bg-slate-800 text-slate-50 shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Tệp workspace/ ({workspaceFiles.length})
          </button>
        </div>
      </div>

      {innerTab === 'compose' ? (
        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {bossBots.length > 1 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <label htmlFor="req-boss-select" className="text-xs font-semibold text-slate-300 shrink-0">
                Main Agent điều phối ({bossBots.length})
              </label>
              <select
                id="req-boss-select"
                value={activeBossBot?.id || ''}
                onChange={(e) => setSelectedBossId(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-700 rounded-lg bg-slate-950 text-slate-100 focus:outline-none focus:border-sky-400"
              >
                {bossBots.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} (@{b.id}) — {b.engine.provider_id} / {b.engine.model}
                    {b.status !== 'ok' ? ' (paused)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Quick @role mention bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300">Gắn thẻ vai trò (@mention)</span>
              <button
                type="button"
                onClick={insertStructuredScaffold}
                className="text-xs font-medium text-sky-300 hover:text-sky-200 underline cursor-pointer whitespace-nowrap"
              >
                + Khung prompt chuẩn
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {workerBots.map((w) => {
                const isOk = w.status === 'ok';
                return (
                  <button
                    key={w.id}
                    type="button"
                    disabled={!isOk}
                    onClick={() => insertRoleAtCursor(w.id)}
                    title={
                      isOk
                        ? `Chèn @${w.id} (${w.name}) vào prompt`
                        : `${w.name} đang tạm dừng vì slot API chưa sẵn sàng`
                    }
                    className={`px-2 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                      isOk
                        ? 'bg-slate-950/80 border-slate-700 text-slate-200 hover:bg-sky-500/20 hover:text-sky-100 hover:border-sky-400/60 cursor-pointer'
                        : 'bg-slate-950/40 border-slate-800 text-slate-500 opacity-60 cursor-not-allowed'
                    }`}
                  >
                    <span className="font-mono text-sky-300">@{w.id}</span> · {w.name}
                    {!isOk && ' (paused)'}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="req-prompt" className="sr-only">
              Nội dung yêu cầu
            </label>
            <textarea
              ref={textareaRef}
              id="req-prompt"
              rows={5}
              value={prompt}
              onChange={(e) => {
                const val = e.target.value;
                setPrompt(val);
                detectMentionTrigger(val, e.target.selectionStart ?? val.length);
              }}
              onClick={(e) => {
                const target = e.currentTarget;
                detectMentionTrigger(target.value, target.selectionStart ?? target.value.length);
              }}
              onKeyUp={(e) => {
                const target = e.currentTarget;
                detectMentionTrigger(target.value, target.selectionStart ?? target.value.length);
              }}
              placeholder="Ví dụ: Giao @thuc-thi sửa theo phạm vi trong workspace/sanpham.md, sau đó @ra-soat kiểm diff độc lập và @kiem-thu chạy test chặn DB..."
              className="w-full px-3.5 py-2.5 text-sm bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
            />

            {mentionQuery && mentionSuggestions.length > 0 && (
              <div className="mt-1.5 p-2 bg-slate-950 border border-slate-700 rounded-lg flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-slate-400 mr-1">Gợi ý @vai-tro:</span>
                {mentionSuggestions.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => insertRoleAtCursor(w.id, { start: mentionQuery.start, end: mentionQuery.end })}
                    className="px-2 py-1 text-xs bg-slate-900 border border-slate-700 hover:border-sky-400 rounded-md text-slate-100 cursor-pointer"
                  >
                    <span className="font-mono font-semibold text-sky-300">@{w.id}</span> · {w.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Local Code Project Path */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="req-project-path" className="text-xs font-semibold text-slate-300">
                Đường dẫn dự án code trên máy
              </label>
              {projectPath && (
                <button
                  type="button"
                  onClick={() => setProjectPath('')}
                  className="text-[11px] text-sky-300 hover:text-sky-200 underline cursor-pointer"
                >
                  Xóa đường dẫn
                </button>
              )}
            </div>
            <input
              id="req-project-path"
              type="text"
              list="req-project-suggestions"
              value={projectPath}
              onChange={(e) => setProjectPath(e.target.value)}
              placeholder="Ví dụ: /Users/dev/shop-backend (để trống nếu tự lấy theo @bot)"
              className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
            />
            <datalist id="req-project-suggestions">
              {projectSuggestions.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
            {projectSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {projectSuggestions.slice(0, 6).map((p) => {
                  const active = projectPath.trim() === p;
                  const shortLabel = projectLabels.get(p) || getProjectShortName(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      title={p}
                      onClick={() => setProjectPath(active ? '' : p)}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded-md border transition-colors cursor-pointer truncate max-w-[240px] ${
                        active
                          ? 'bg-sky-500/20 text-sky-200 border-sky-400/60'
                          : 'bg-slate-950/70 text-slate-300 border-slate-700 hover:bg-slate-800 hover:text-slate-100'
                      }`}
                    >
                      {shortLabel} · {formatCompactMiddlePath(p, 22)}
                    </button>
                  );
                })}
                {projectSuggestions.length > 6 && (
                  <span className="text-[11px] text-slate-400">
                    +{projectSuggestions.length - 6} dự án (gõ để gợi ý)
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-36">
              <label htmlFor="req-budget" className="block text-xs font-semibold text-slate-300 mb-1">
                Ngân sách (USD)
              </label>
              <input
                id="req-budget"
                type="number"
                step="0.01"
                min="0.01"
                value={budgetUsd}
                onChange={(e) => setBudgetUsd(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex-1 sm:flex-none px-5 py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting ? 'Đang gửi cho Boss...' : 'Gửi yêu cầu cho Boss'}
            </button>
          </div>

          {error && (
            <div className="text-xs text-rose-200 bg-rose-950/70 border border-rose-500/50 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          {/* Quick Templates Strip */}
          <div className="pt-3.5 border-t border-slate-800">
            <div className="text-xs font-semibold text-slate-400 mb-2">Mẫu nhanh & Kịch bản kiểm thử</div>
            <div className="flex flex-wrap gap-1.5">
              {REQUEST_TEMPLATES.map((tpl, i) => (
                <button
                  key={i}
                  type="button"
                  title={tpl.title}
                  onClick={() => {
                    setPrompt(tpl.prompt);
                    setBudgetUsd(String(tpl.budget));
                    setMentionQuery(null);
                    requestAnimationFrame(() => textareaRef.current?.focus());
                  }}
                  className="px-2.5 py-1 text-xs text-slate-300 bg-slate-950/80 hover:bg-slate-800 hover:text-slate-100 border border-slate-700 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {tpl.shortLabel}
                </button>
              ))}
            </div>
          </div>
        </form>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="text-xs text-slate-400">
            Bot chỉ được phép đọc trong <span className="font-mono text-sky-300">workspace/</span> và ghi nháp vào{' '}
            <span className="font-mono text-sky-300">workspace/drafts/</span>.
          </p>

          <div className="divide-y divide-slate-800/80 border border-slate-800 bg-slate-950/50 rounded-lg max-h-60 overflow-y-auto">
            {workspaceFiles.length === 0 ? (
              <div className="p-3 text-xs text-slate-400">Thư mục trống.</div>
            ) : (
              workspaceFiles.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => handleOpenFile(f.path)}
                  className="w-full text-left px-3 py-2.5 hover:bg-slate-800/70 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-mono text-xs text-slate-200 truncate">{f.path}</span>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
                    {f.size}B · {formatGmt7(f.updated_at, false)}
                  </span>
                </button>
              ))
            )}
          </div>

          {previewFile && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-mono text-xs font-semibold text-slate-200 truncate">{previewFile.path}</span>
                <button
                  type="button"
                  onClick={() => setPreviewFile(null)}
                  className="text-xs text-sky-300 hover:text-sky-200 underline cursor-pointer"
                >
                  Đóng
                </button>
              </div>
              <pre className="text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg p-3 whitespace-pre-wrap max-h-56 overflow-y-auto text-slate-200">
                {previewFile.content}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
