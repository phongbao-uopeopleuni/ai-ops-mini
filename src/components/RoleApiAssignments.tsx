import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, PlugZap } from 'lucide-react';
import type { BotConfig, ProviderSlot } from '../shared/types.ts';
import { getAdapterDisplayLabel } from './ProviderConnectionUi.tsx';

interface RoleApiAssignmentsProps {
  bots: BotConfig[];
  providers: ProviderSlot[];
  onRefresh: () => void;
  onAddProvider: () => void;
}

interface AssignmentDraft {
  providerId: string;
  modelId: string;
}

export const RoleApiAssignments: React.FC<RoleApiAssignmentsProps> = ({
  bots,
  providers,
  onRefresh,
  onAddProvider,
}) => {
  const [drafts, setDrafts] = useState<Record<string, AssignmentDraft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ botId: string; type: 'ok' | 'err'; message: string } | null>(null);

  useEffect(() => {
    setDrafts((current) => {
      const next: Record<string, AssignmentDraft> = {};
      for (const bot of bots) {
        next[bot.id] = current[bot.id] ?? {
          providerId: bot.engine.provider_id,
          modelId: bot.engine.model,
        };
      }
      return next;
    });
  }, [bots]);

  const readyCount = useMemo(
    () => providers.filter((provider) => provider.status === 'ok').length,
    [providers],
  );

  const saveAssignment = async (bot: BotConfig) => {
    const draft = drafts[bot.id];
    const provider = providers.find((item) => item.id === draft?.providerId);
    const model = provider?.models.find((item) => item.id === draft?.modelId);
    if (!provider || !model) {
      setFeedback({ botId: bot.id, type: 'err', message: 'Hãy chọn một API slot và model hợp lệ.' });
      return;
    }

    setSavingId(bot.id);
    setFeedback(null);
    try {
      const response = await fetch(`/api/bots/${encodeURIComponent(bot.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          engine: {
            ...bot.engine,
            provider_id: provider.id,
            model: model.id,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Không thể cập nhật API cho Agent.');
      setFeedback({
        botId: bot.id,
        type: 'ok',
        message:
          provider.status === 'ok'
            ? `Đã chuyển sang ${provider.name} / ${model.id}.`
            : `Đã lưu ${provider.name} / ${model.id}; Agent sẽ tạm dừng tới khi API sẵn sàng.`,
      });
      onRefresh();
    } catch (error) {
      setFeedback({
        botId: bot.id,
        type: 'err',
        message: error instanceof Error ? error.message : 'Không thể cập nhật API cho Agent.',
      });
    } finally {
      setSavingId(null);
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0C1426]">
      <div className="flex flex-col gap-3 border-b border-slate-800 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <div className="flex items-center gap-2">
            <PlugZap className="h-4 w-4 text-sky-400" />
            <h2 className="font-display text-sm font-semibold text-slate-100">Gán API theo Role / Agent</h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Mỗi Agent chọn API slot và model độc lập; không có nhà cung cấp mặc định cho Main Agent.
          </p>
        </div>
        <span className="text-xs text-slate-400 tabular-nums">
          <span className="font-mono font-semibold text-emerald-300">{readyCount}</span>/{providers.length} API sẵn sàng
        </span>
      </div>

      {providers.length === 0 ? (
        <div className="px-5 py-8 text-center">
          <p className="text-sm font-medium text-slate-200">Chưa có API slot để gán cho Agent.</p>
          <button type="button" onClick={onAddProvider} className="mt-2 text-xs font-medium text-sky-300 underline">
            Thêm API slot đầu tiên
          </button>
        </div>
      ) : bots.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-slate-400">Chưa có Agent nào để cấu hình API.</div>
      ) : (
        <div className="divide-y divide-slate-800/80">
          {bots.map((bot) => {
            const draft = drafts[bot.id] ?? { providerId: bot.engine.provider_id, modelId: bot.engine.model };
            const provider = providers.find((item) => item.id === draft.providerId);
            const modelIsValid = Boolean(provider?.models.some((item) => item.id === draft.modelId));
            const hasChanged =
              draft.providerId !== bot.engine.provider_id || draft.modelId !== bot.engine.model;
            const rowFeedback = feedback?.botId === bot.id ? feedback : null;

            return (
              <div key={bot.id} className="px-4 py-4 sm:px-5">
                <div className="grid grid-cols-1 items-end gap-3 lg:grid-cols-[minmax(180px,1.2fr)_minmax(190px,1fr)_24px_minmax(220px,1.25fr)_auto]">
                  <div className="min-w-0 self-center">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${bot.status === 'ok' ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                      <span className="truncate text-sm font-semibold text-slate-100">{bot.name}</span>
                      <span className="shrink-0 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        {bot.role === 'boss' ? 'Main' : 'Worker'}
                      </span>
                    </div>
                    <div className="mt-1 truncate font-mono text-[11px] text-slate-500">@{bot.id}</div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-400">API thực thi</label>
                    <select
                      aria-label={`API thực thi cho ${bot.name}`}
                      value={draft.providerId}
                      onChange={(event) => {
                        const nextProvider = providers.find((item) => item.id === event.target.value);
                        setDrafts((current) => ({
                          ...current,
                          [bot.id]: {
                            providerId: event.target.value,
                            modelId: nextProvider?.models[0]?.id || '',
                          },
                        }));
                        setFeedback(null);
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                    >
                      {providers.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} · {getAdapterDisplayLabel(item.adapter)} · {item.status}
                        </option>
                      ))}
                    </select>
                  </div>

                  <ArrowRight className="mb-2 hidden h-4 w-4 text-slate-600 lg:block" aria-hidden="true" />

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-400">Model của role này</label>
                    <select
                      aria-label={`Model cho ${bot.name}`}
                      value={draft.modelId}
                      disabled={!provider || provider.models.length === 0}
                      onChange={(event) => {
                        setDrafts((current) => ({
                          ...current,
                          [bot.id]: { ...draft, modelId: event.target.value },
                        }));
                        setFeedback(null);
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 disabled:opacity-50 focus:border-sky-400 focus:outline-none"
                    >
                      {(provider?.models ?? []).map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.id}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={!hasChanged || !modelIsValid || savingId === bot.id}
                    onClick={() => void saveAssignment(bot)}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-sky-400 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {savingId === bot.id ? 'Đang lưu...' : hasChanged ? 'Áp dụng' : <><Check className="h-3.5 w-3.5" /> Đã gán</>}
                  </button>
                </div>

                {provider && provider.status !== 'ok' && (
                  <p className="mt-2 text-[11px] text-amber-300">
                    API “{provider.name}” chưa sẵn sàng; Agent sẽ ở trạng thái tạm dừng sau khi áp dụng.
                  </p>
                )}
                {provider && provider.models.length === 0 && (
                  <p className="mt-2 text-[11px] text-rose-300">API slot này chưa khai báo model.</p>
                )}
                {rowFeedback && (
                  <p className={`mt-2 text-xs ${rowFeedback.type === 'ok' ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {rowFeedback.message}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
