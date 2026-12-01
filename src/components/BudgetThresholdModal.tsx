import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, SlidersHorizontal, X } from 'lucide-react';
import type { ProjectBudgetAlert } from '../shared/types.ts';
import { disambiguateProjectPaths, formatCompactMiddlePath, formatUsd, getProjectShortName } from '../utils/format.ts';

interface BudgetThresholdModalProps {
  open: boolean;
  onClose: () => void;
  availableProjects: string[];
  projectAlerts: ProjectBudgetAlert[];
  initialWarnRatio: number;
  initialDefaultBudgetUsd: number;
  initialProjectBudgets: Record<string, number>;
  onSaved: () => void;
}

export const BudgetThresholdModal: React.FC<BudgetThresholdModalProps> = ({
  open,
  onClose,
  availableProjects,
  projectAlerts,
  initialWarnRatio,
  initialDefaultBudgetUsd,
  initialProjectBudgets,
  onSaved,
}) => {
  const [warnPercent, setWarnPercent] = useState<number>(Math.round(initialWarnRatio * 100));
  const [defaultBudgetUsd, setDefaultBudgetUsd] = useState<string>(String(initialDefaultBudgetUsd));
  const [projectCapInputs, setProjectCapInputs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allProjects = useMemo(() => {
    const set = new Set<string>(availableProjects);
    for (const p of Object.keys(initialProjectBudgets || {})) {
      if (p) set.add(p);
    }
    return Array.from(set);
  }, [availableProjects, initialProjectBudgets]);

  const projectLabels = useMemo(() => disambiguateProjectPaths(allProjects), [allProjects]);

  const alertMap = useMemo(() => {
    const map = new Map<string, ProjectBudgetAlert>();
    for (const item of projectAlerts) {
      map.set(item.project_path, item);
    }
    return map;
  }, [projectAlerts]);

  useEffect(() => {
    if (!open) return;
    setWarnPercent(Math.min(99, Math.max(10, Math.round(initialWarnRatio * 100))));
    setDefaultBudgetUsd(String(initialDefaultBudgetUsd));
    const nextInputs: Record<string, string> = {};
    for (const proj of allProjects) {
      const cap = initialProjectBudgets[proj];
      nextInputs[proj] = cap && cap > 0 ? String(cap) : '';
    }
    setProjectCapInputs(nextInputs);
    setError(null);
  }, [open, initialWarnRatio, initialDefaultBudgetUsd, initialProjectBudgets, allProjects]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const clampedPct = Math.min(99, Math.max(10, Number(warnPercent) || 80));
      const nextBudgets: Record<string, number> = {};
      for (const [proj, rawVal] of Object.entries(projectCapInputs)) {
        const trimmed = rawVal.trim();
        if (!trimmed) continue;
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed) && parsed > 0) {
          nextBudgets[proj] = Number(parsed.toFixed(4));
        }
      }

      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          budget_warn_ratio: Number((clampedPct / 100).toFixed(2)),
          default_task_budget_usd: Math.max(0.05, Number(defaultBudgetUsd) || 0.5),
          project_budgets: nextBudgets,
        }),
      });
      if (!res.ok) {
        throw new Error('Không thể lưu cấu hình ngưỡng ngân sách.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi lưu cài đặt');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="budget-threshold-modal-title"
    >
      <div
        className="w-full max-w-xl bg-[#0C1426] border border-slate-700 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-sky-400" />
            <h2 id="budget-threshold-modal-title" className="font-display text-sm sm:text-base font-semibold text-slate-50">
              Cấu hình Ngưỡng cảnh báo ngân sách
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="p-1 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Warn Threshold % */}
          <div className="space-y-2.5 bg-slate-950/70 border border-slate-800 rounded-lg p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <label htmlFor="modal-warn-percent" className="block text-xs font-semibold text-slate-100">
                  Ngưỡng cảnh báo ngân sách (%)
                </label>
                <p className="text-xs text-slate-400 mt-0.5">
                  Hiển thị cảnh báo đỏ nổi bật trên Dashboard khi chi phí dự án hoặc slot API đạt/vượt tỷ lệ này.
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <input
                  id="modal-warn-percent"
                  type="number"
                  min={10}
                  max={99}
                  step={1}
                  value={warnPercent}
                  onChange={(e) => setWarnPercent(Math.min(99, Math.max(10, Number(e.target.value) || 80)))}
                  className="w-16 px-2 py-1.5 text-sm font-mono font-semibold text-right tabular-nums bg-slate-900 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
                />
                <span className="font-mono text-sm font-semibold text-slate-300">%</span>
              </div>
            </div>

            <input
              type="range"
              min={10}
              max={99}
              step={1}
              value={warnPercent}
              onChange={(e) => setWarnPercent(Number(e.target.value))}
              aria-label="Thanh trượt ngưỡng cảnh báo ngân sách"
              className="w-full accent-rose-500 cursor-pointer"
            />

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Nhanh:</span>
              <div className="flex items-center gap-1.5">
                {[70, 80, 90, 95].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setWarnPercent(pct)}
                    className={`px-2 py-0.5 font-mono rounded border cursor-pointer ${
                      warnPercent === pct
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/60'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Default per-request budget */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-800">
            <div>
              <label htmlFor="modal-default-budget" className="block text-xs font-semibold text-slate-100">
                Ngân sách mặc định mỗi yêu cầu mới (USD)
              </label>
              <p className="text-xs text-slate-400">Áp dụng sẵn khi mở form Giao việc cho Boss.</p>
            </div>
            <input
              id="modal-default-budget"
              type="number"
              min={0.05}
              step={0.05}
              value={defaultBudgetUsd}
              onChange={(e) => setDefaultBudgetUsd(e.target.value)}
              className="w-32 px-3 py-1.5 text-sm font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
            />
          </div>

          {/* Per-project budgets */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-100">
                Hạn mức ngân sách theo dự án code (USD)
              </h3>
              <span className="text-[11px] text-slate-400">
                Để trống = tự cộng tổng budget các task của dự án
              </span>
            </div>

            {allProjects.length === 0 ? (
              <div className="text-xs text-slate-400 bg-slate-950/60 border border-slate-800 rounded-lg p-3">
                Chưa có đường dẫn dự án nào được gắn vào Bot hoặc Task.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 border border-slate-800 bg-slate-950/50 rounded-lg max-h-60 overflow-y-auto">
                {allProjects.map((proj) => {
                  const shortLabel = projectLabels.get(proj) || getProjectShortName(proj);
                  const alert = alertMap.get(proj);
                  const capNum = Number(projectCapInputs[proj]);
                  const effectiveBudget = capNum > 0 ? capNum : (alert?.budget_usd ?? 0);
                  const spent = alert?.spent_usd ?? 0;
                  const livePct = effectiveBudget > 0 ? (spent / effectiveBudget) * 100 : 0;
                  const isOver = effectiveBudget > 0 && livePct >= warnPercent;

                  return (
                    <div key={proj} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-100 truncate">{shortLabel}</span>
                          {isOver && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-rose-300">
                              <AlertTriangle className="w-3 h-3" />
                              {livePct.toFixed(1)}%
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 truncate" title={proj}>
                          {formatCompactMiddlePath(proj, 44)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400 tabular-nums mt-0.5">
                          Đã dùng: <span className="text-slate-200 font-medium">{formatUsd(spent, 4)}</span>
                          {effectiveBudget > 0 ? ` / ${formatUsd(effectiveBudget, 2)} (${livePct.toFixed(1)}%)` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-xs text-slate-400">$</span>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          placeholder="Tự động"
                          value={projectCapInputs[proj] ?? ''}
                          onChange={(e) =>
                            setProjectCapInputs((prev) => ({
                              ...prev,
                              [proj]: e.target.value,
                            }))
                          }
                          aria-label={`Hạn mức USD cho dự án ${shortLabel}`}
                          className="w-28 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {error && (
            <div className="text-xs text-rose-200 bg-rose-950/70 border border-rose-500/50 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              {saving ? 'Đang lưu...' : 'Lưu ngưỡng cảnh báo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
