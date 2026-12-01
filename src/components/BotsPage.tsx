import React, { useEffect, useMemo, useState } from 'react';
import {
  ROLE_PRESETS,
  TBQC_COMMON_ERRORS,
  TBQC_SHARED_DOCS,
  TBQC_TECHNICAL_PITFALLS,
  type RolePreset,
} from '../shared/rolePresets.ts';
import type { BotConfig, BotRole, PermissionLevel, ProviderSlot } from '../shared/types.ts';
import { getActionLabel, getProjectShortName } from '../utils/format.ts';

interface BotsPageProps {
  bots: BotConfig[];
  providers: ProviderSlot[];
  savedProjects?: string[];
  onRefresh: () => void;
  onOpenProviders: () => void;
}

const ALL_ACTIONS = [
  'create_subtask',
  'call_model',
  'read_file',
  'write_draft',
  'web_fetch',
  'overwrite_file',
  'exceed_task_budget',
  'send_message',
];

const ALL_SKILLS = ['create_subtask', 'read_file', 'write_draft', 'web_fetch'];

export const BotsPage: React.FC<BotsPageProps> = ({ bots, providers, savedProjects = [], onRefresh, onOpenProviders }) => {
  const [selectedId, setSelectedId] = useState<string>(bots[0]?.id || '');
  const [draft, setDraft] = useState<BotConfig | null>(null);
  const [creating, setCreating] = useState(false);
  const [newRole, setNewRole] = useState<BotRole>('worker');
  const [newProviderId, setNewProviderId] = useState<string>(
    () => (providers.find((p) => p.status === 'ok') || providers[0])?.id || '',
  );
  const [newModelId, setNewModelId] = useState<string>(
    () => (providers.find((p) => p.status === 'ok') || providers[0])?.models[0]?.id || '',
  );
  const [newPresetId, setNewPresetId] = useState<string>('custom');
  const [newName, setNewName] = useState('');
  const [newProjectPath, setNewProjectPath] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const [selectedPresetForDraft, setSelectedPresetForDraft] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [showTbqcDocs, setShowTbqcDocs] = useState(false);
  const [activePitfallArea, setActivePitfallArea] = useState<string>('all');

  useEffect(() => {
    if (!selectedId && bots.length > 0) {
      setSelectedId(bots[0].id);
    }
  }, [bots, selectedId]);

  useEffect(() => {
    if (!providers.some((p) => p.id === newProviderId) && providers.length > 0) {
      const def = providers.find((p) => p.status === 'ok') || providers[0];
      setNewProviderId(def.id);
      setNewModelId(def.models[0]?.id || '');
    } else {
      const selected = providers.find((p) => p.id === newProviderId);
      if (selected && !selected.models.some((model) => model.id === newModelId)) {
        setNewModelId(selected.models[0]?.id || '');
      }
    }
  }, [providers, newProviderId, newModelId]);

  useEffect(() => {
    const found = bots.find((b) => b.id === selectedId);
    if (found) {
      setDraft(JSON.parse(JSON.stringify(found)) as BotConfig);
      setSelectedPresetForDraft('');
      setConfirmDeleteId(null);
      setFeedback(null);
    }
  }, [selectedId, bots]);

  const selectedProvider = providers.find((p) => p.id === draft?.engine.provider_id);
  const newSelectedProvider = providers.find((p) => p.id === newProviderId);
  const bossCount = bots.filter((b) => b.role === 'boss').length;

  const activeRolePreset = useMemo(() => {
    if (!draft) return undefined;
    if (selectedPresetForDraft) {
      return ROLE_PRESETS.find((p) => p.id === selectedPresetForDraft);
    }
    return ROLE_PRESETS.find((p) => p.id === draft.id);
  }, [draft, selectedPresetForDraft]);

  const applyPresetToDraft = (preset: RolePreset) => {
    if (!draft) return;
    setDraft({
      ...draft,
      identity_prompt: preset.identity_prompt,
      skills: [...preset.skills],
      permissions: { ...draft.permissions, ...preset.permissions },
      memory_text: draft.memory_text.trim() ? draft.memory_text : preset.memory_hint,
    });
    setFeedback({
      type: 'ok',
      msg: `Đã áp dụng mẫu "${preset.label}" vào bản nháp. Nhấn "Lưu cấu hình bot" để lưu.`,
    });
  };

  const handleSaveBot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    setFeedback(null);
    try {
      const chosenProvider = providers.find((provider) => provider.id === draft.engine.provider_id);
      if (!chosenProvider || !chosenProvider.models.some((model) => model.id === draft.engine.model)) {
        throw new Error('Hãy chọn một API slot và model hợp lệ cho Agent trước khi lưu.');
      }
      const res = await fetch(`/api/bots/${encodeURIComponent(draft.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: draft.name,
          project_path: draft.project_path,
          identity_prompt: draft.identity_prompt,
          engine: draft.engine,
          permissions: draft.permissions,
          skills: draft.skills,
          channels: draft.channels,
          memory_text: draft.memory_text.slice(0, 4000),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu cấu hình bot');
      setFeedback({ type: 'ok', msg: 'Đã lưu cấu hình 6 mục & đường dẫn dự án của bot.' });
      onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Lỗi lưu cấu hình' });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const chosenProv = providers.find((p) => p.id === newProviderId);
      if (!chosenProv || !chosenProv.models.some((model) => model.id === newModelId)) {
        throw new Error('Vui lòng chọn slot API và model hợp lệ trước khi tạo Agent.');
      }
      const chosenModel = newModelId;
      const preset = ROLE_PRESETS.find((p) => p.id === newPresetId && p.role === newRole);
      const res = await fetch('/api/bots', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          role: newRole,
          project_path: newProjectPath.trim(),
          identity_prompt:
            newPrompt.trim() ||
            preset?.identity_prompt ||
            (newRole === 'boss'
              ? `Main Agent ${newName.trim()}: điều phối, chia tối đa 6 việc con cho Sub-agent và nghiệm thu kết quả.`
              : `Sub-agent ${newName.trim()}: thực hiện nhiệm vụ chính xác theo tiêu chí.`),
          skills: preset
            ? preset.skills
            : newRole === 'boss'
              ? ['create_subtask', 'read_file', 'write_draft']
              : ['read_file'],
          permissions: preset ? preset.permissions : undefined,
          memory_text: preset ? preset.memory_hint : '',
          engine: {
            provider_id: chosenProv.id,
            model: chosenModel,
            temperature: newRole === 'boss' ? 0.2 : 0.3,
            max_tokens: newRole === 'boss' ? 1800 : 1500,
            max_steps: newRole === 'boss' ? 6 : 4,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể tạo Agent');
      setNewPresetId('custom');
      setNewName('');
      setNewProjectPath('');
      setNewPrompt('');
      setCreating(false);
      setSelectedId(data.bot.id);
      setFeedback({
        type: 'ok',
        msg: `Đã tạo ${newRole === 'boss' ? 'Main Agent (điều phối)' : 'Sub-agent (làm việc)'} "${data.bot.name}".`,
      });
      onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Lỗi tạo Agent' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBot = async (botId: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bots/${encodeURIComponent(botId)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể xóa bot');
      setConfirmDeleteId(null);
      const nextBot = bots.find((b) => b.id !== botId);
      setSelectedId(nextBot?.id || '');
      onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof Error ? err.message : 'Lỗi xóa bot' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Bot List Sidebar */}
      <div className="lg:col-span-4 bg-[#0C1426] border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-base font-semibold text-slate-50">Đội Bot ({bots.length})</h1>
            <p className="text-xs text-slate-400">
              {bossCount} Main Agent điều phối · {bots.length - bossCount} Sub-agent làm việc
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
          >
            {creating ? 'Đóng' : '+ Thêm Agent'}
          </button>
        </div>

        {creating && (
          <form onSubmit={handleCreateBot} className="p-4 bg-slate-950/70 border-b border-slate-800 space-y-2.5">
            {feedback?.type === 'err' && (
              <div role="alert" className="text-xs px-3 py-2 rounded-lg border bg-rose-950/70 border-rose-500/50 text-rose-200">
                {feedback.msg}
              </div>
            )}
            {(!newSelectedProvider || newSelectedProvider.models.length === 0) && (
              <p className="text-xs text-amber-200">
                Cần có slot API với ít nhất một model.{' '}
                <button type="button" onClick={onOpenProviders} className="text-sky-300 underline cursor-pointer">
                  Mở Kết nối API
                </button>
              </p>
            )}
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">Loại Agent</label>
              <div className="grid grid-cols-2 gap-1.5 p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    const bossPreset = ROLE_PRESETS.find((p) => p.role === 'boss');
                    setNewRole('boss');
                    setNewPresetId(bossPreset?.id || 'custom');
                    if (bossPreset) {
                      if (!newName.trim()) setNewName(bossPreset.defaultName);
                      setNewPrompt(bossPreset.identity_prompt);
                    }
                  }}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    newRole === 'boss'
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Main Agent (Điều phối)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewRole('worker');
                    setNewPresetId('custom');
                    setNewPrompt('');
                  }}
                  className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    newRole === 'worker'
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Sub-agent (Làm việc)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">Slot API</label>
                <select
                  value={newProviderId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setNewProviderId(pid);
                    const prov = providers.find((p) => p.id === pid);
                    setNewModelId(prov?.models[0]?.id || '');
                  }}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-700 rounded-lg bg-slate-950 text-slate-100 focus:outline-none focus:border-sky-400"
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.status})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">Model</label>
                <select
                  value={newModelId}
                  onChange={(e) => setNewModelId(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-700 rounded-lg bg-slate-950 text-slate-100 focus:outline-none focus:border-sky-400"
                >
                  {(newSelectedProvider?.models || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">Chọn mẫu vai trò nhanh</label>
              <select
                value={newPresetId}
                onChange={(e) => {
                  const pid = e.target.value;
                  setNewPresetId(pid);
                  const preset = ROLE_PRESETS.find((p) => p.id === pid);
                  if (preset) {
                    if (!newName.trim()) setNewName(preset.defaultName);
                    setNewPrompt(preset.identity_prompt);
                  }
                }}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-700 rounded-lg bg-slate-950 text-slate-100 focus:outline-none focus:border-sky-400"
              >
                <option value="custom">Tùy chỉnh từ đầu</option>
                {ROLE_PRESETS.filter((p) => p.role === newRole).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={
                newRole === 'boss'
                  ? 'Tên Main Agent (vd: Tech Lead Điều phối)'
                  : 'Tên Sub-agent (vd: Kỹ sư Backend)'
              }
              className="w-full px-3 py-1.5 text-xs border border-slate-700 rounded-lg bg-slate-950 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            <input
              type="text"
              list="bot-saved-projects"
              value={newProjectPath}
              onChange={(e) => setNewProjectPath(e.target.value)}
              placeholder="Đường dẫn dự án code (vd: /Users/dev/backend-api)"
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-700 rounded-lg bg-slate-950 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            <textarea
              rows={3}
              value={newPrompt}
              onChange={(e) => setNewPrompt(e.target.value)}
              placeholder="Mô tả vai trò / system prompt..."
              className="w-full px-3 py-1.5 text-xs border border-slate-700 rounded-lg bg-slate-950 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={saving || !newSelectedProvider || !newSelectedProvider.models.some((model) => model.id === newModelId)}
              className="w-full py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg cursor-pointer transition-colors"
            >
              {newRole === 'boss' ? 'Tạo Main Agent điều phối' : 'Tạo Sub-agent làm việc'}
            </button>
          </form>
        )}

        <datalist id="bot-saved-projects">
          {savedProjects.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>

        <div className="divide-y divide-slate-800/80">
          {bots.map((b) => {
            const active = b.id === selectedId;
            const prov = providers.find((p) => p.id === b.engine.provider_id);
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedId(b.id)}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  active ? 'bg-slate-800/80' : 'hover:bg-slate-900/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        b.status === 'ok' ? 'bg-emerald-400' : 'bg-rose-500'
                      }`}
                    />
                    <span className="text-sm font-semibold text-slate-100 truncate">{b.name}</span>
                  </div>
                  <span className="text-xs font-mono text-slate-400 shrink-0">
                    @{b.id} · {b.role === 'boss' ? 'Main' : 'Sub'}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-400 truncate font-mono">
                  {prov?.name || b.engine.provider_id} / {b.engine.model}
                </div>
                {b.project_path && (
                  <div
                    className="mt-0.5 text-[11px] font-mono text-sky-300/90 truncate"
                    title={`Dự án mặc định: ${b.project_path}`}
                  >
                    Dự án: {getProjectShortName(b.project_path)} ({b.project_path})
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 6-Section Bot Card Editor */}
      <div className="lg:col-span-8 bg-[#0C1426] border border-slate-800 rounded-xl p-5 sm:p-6">
        {!draft ? (
          <div className="text-sm text-slate-400 py-8 text-center">Chọn một bot để cấu hình 6 mục.</div>
        ) : (
          <form onSubmit={handleSaveBot} className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      draft.status === 'ok' ? 'bg-emerald-400' : 'bg-rose-500'
                    }`}
                  />
                  <h2 className="font-display text-lg font-semibold text-slate-50">{draft.name}</h2>
                  <span className="text-xs text-slate-400 font-mono">
                    · @{draft.id} · {draft.role}
                  </span>
                </div>
                {draft.status !== 'ok' && (
                  <p className="text-xs text-rose-300 mt-1">
                    Bot đang tạm dừng (paused) vì slot API đang trỏ tới chưa ở trạng thái ok. Boss sẽ không giao việc cho bot này.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!(draft.role === 'boss' && bossCount <= 1) && (
                  confirmDeleteId === draft.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleDeleteBot(draft.id)}
                        className="px-2.5 py-1.5 text-xs font-medium text-white bg-rose-600 hover:bg-rose-500 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Xác nhận xóa
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 text-xs text-slate-300 hover:text-slate-100 cursor-pointer whitespace-nowrap"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(draft.id)}
                      className="px-3 py-2 text-xs font-medium text-rose-300 border border-rose-500/50 hover:bg-rose-950/60 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
                    >
                      Xóa Agent
                    </button>
                  )
                )}

                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
                >
                  {saving ? 'Đang lưu...' : 'Lưu cấu hình bot'}
                </button>
              </div>
            </div>

            {feedback && !(creating && feedback.type === 'err') && (
              <div
                className={`text-xs px-3.5 py-2.5 rounded-lg border ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
                    : 'bg-rose-950/70 border-rose-500/50 text-rose-200'
                }`}
              >
                {feedback.msg}
              </div>
            )}

            {/* 1. Identity */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-sky-300">01. Identity — Tên, vai trò & system prompt</h3>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Áp dụng mẫu vai trò"
                    value={selectedPresetForDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedPresetForDraft(val);
                      const preset = ROLE_PRESETS.find((p) => p.id === val);
                      if (preset) applyPresetToDraft(preset);
                    }}
                    className="px-2.5 py-1 text-xs border border-slate-700 rounded-lg bg-slate-950 text-slate-200 focus:outline-none focus:border-sky-400"
                  >
                    <option value="">Áp dụng mẫu vai trò...</option>
                    {ROLE_PRESETS.filter((p) => p.role === draft.role).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Tên hiển thị</label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Vai trò (Role)</label>
                  <input
                    type="text"
                    disabled
                    value={draft.role === 'boss' ? 'Boss (Bot chính phân việc)' : 'Worker (Bot phụ thực thi)'}
                    className="w-full px-3 py-2 text-sm border border-slate-800 rounded-lg bg-slate-900/70 text-slate-400"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Thẻ gọi trong prompt</label>
                  <input
                    type="text"
                    disabled
                    value={`@${draft.id}`}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-800 rounded-lg bg-slate-900/70 text-sky-300"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="bot-project-path" className="block text-xs text-slate-300 mb-1">
                  Đường dẫn dự án code trên máy (mặc định của bot)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="bot-project-path"
                    type="text"
                    list="bot-saved-projects"
                    value={draft.project_path || ''}
                    onChange={(e) => setDraft({ ...draft, project_path: e.target.value })}
                    placeholder="Ví dụ: /Users/dev/my-app hoặc D:\\Projects\\shop-api"
                    className="flex-1 px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                  {savedProjects.length > 0 && (
                    <select
                      aria-label="Chọn nhanh đường dẫn dự án đã lưu"
                      value={savedProjects.includes(draft.project_path) ? draft.project_path : ''}
                      onChange={(e) => {
                        if (e.target.value) setDraft({ ...draft, project_path: e.target.value });
                      }}
                      className="px-2.5 py-2 text-xs border border-slate-700 rounded-lg bg-slate-950 text-slate-200 max-w-[240px] focus:outline-none focus:border-sky-400"
                    >
                      <option value="">Chọn dự án đã lưu...</option>
                      {savedProjects.map((p) => (
                        <option key={p} value={p}>
                          {getProjectShortName(p)} — {p}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">System prompt & giọng văn</label>
                <textarea
                  rows={4}
                  value={draft.identity_prompt}
                  onChange={(e) => setDraft({ ...draft, identity_prompt: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-700 text-slate-100 rounded-lg leading-relaxed focus:outline-none focus:border-sky-400"
                />
              </div>
            </section>

            {/* 2. Engine */}
            <section className="space-y-3 pt-4 border-t border-slate-800">
              <div>
                <h3 className="text-xs font-semibold text-sky-300">02. Engine — API riêng của role, model & tham số chạy</h3>
                <p className="mt-1 text-[11px] text-slate-400">
                  Role này có thể dùng bất kỳ API slot đã khai báo; không phụ thuộc API của Main Agent hay role khác.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">API thực thi cho role này</label>
                  <select
                    value={draft.engine.provider_id}
                    onChange={(e) => {
                      const nextProv = providers.find((p) => p.id === e.target.value);
                      setDraft({
                        ...draft,
                        engine: {
                          ...draft.engine,
                          provider_id: e.target.value,
                          model: nextProv?.models[0]?.id || '',
                        },
                      });
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-700 rounded-lg bg-slate-950 text-slate-100 focus:outline-none focus:border-sky-400"
                  >
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.adapter} · {p.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Model</label>
                  <select
                    value={draft.engine.model}
                    onChange={(e) =>
                      setDraft({ ...draft, engine: { ...draft.engine, model: e.target.value } })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-700 rounded-lg bg-slate-950 text-slate-100 focus:outline-none focus:border-sky-400"
                  >
                    {(selectedProvider?.models || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id} (${m.input_price_per_mtok}/${m.output_price_per_mtok} /1M)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Temperature</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="1"
                    value={draft.engine.temperature}
                    onChange={(e) =>
                      setDraft({ ...draft, engine: { ...draft.engine, temperature: Number(e.target.value) } })
                    }
                    className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Max tokens</label>
                  <input
                    type="number"
                    step="100"
                    min="100"
                    value={draft.engine.max_tokens}
                    onChange={(e) =>
                      setDraft({ ...draft, engine: { ...draft.engine, max_tokens: Number(e.target.value) } })
                    }
                    className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Max steps</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={draft.engine.max_steps}
                    onChange={(e) =>
                      setDraft({ ...draft, engine: { ...draft.engine, max_steps: Number(e.target.value) } })
                    }
                    className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>
            </section>

            {/* 3. Permissions */}
            <section className="space-y-3 pt-4 border-t border-slate-800">
              <h3 className="text-xs font-semibold text-sky-300">03. Permissions — Phân quyền allow / ask / deny</h3>
              <div className="border border-slate-800 rounded-lg divide-y divide-slate-800/80 bg-slate-950/40">
                {ALL_ACTIONS.map((action) => {
                  const val = (draft.permissions[action] || 'ask') as PermissionLevel;
                  return (
                    <div key={action} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-200 font-mono">{getActionLabel(action)}</span>
                      <div className="inline-flex p-0.5 bg-slate-950 border border-slate-800 rounded-md shrink-0">
                        {(['allow', 'ask', 'deny'] as PermissionLevel[]).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                permissions: { ...draft.permissions, [action]: lvl },
                              })
                            }
                            className={`px-2.5 py-1 text-xs font-mono rounded transition-colors cursor-pointer ${
                              val === lvl
                                ? lvl === 'allow'
                                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                                  : lvl === 'ask'
                                    ? 'bg-amber-400 text-slate-950 font-semibold'
                                    : 'bg-rose-500 text-white font-semibold'
                                : 'text-slate-400 hover:text-slate-100'
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 4. Channels & 5. Skills */}
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-slate-800">
              <div>
                <h3 className="text-xs font-semibold text-sky-300 mb-2">04. Channels — Kênh nhận & trả việc</h3>
                <div className="space-y-1.5 text-xs text-slate-200">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked readOnly className="rounded border-slate-600 accent-sky-400" />
                    <span className="font-mono">dashboard</span>
                    <span className="text-slate-400">(MVP)</span>
                  </label>
                  <label className="flex items-center gap-2 text-slate-500">
                    <input type="checkbox" disabled className="rounded border-slate-700" />
                    <span className="font-mono">telegram</span>
                    <span>(Giai đoạn 2)</span>
                  </label>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-sky-300 mb-2">05. Skills — Công cụ được gọi</h3>
                <div className="flex flex-wrap gap-2">
                  {ALL_SKILLS.map((sk) => {
                    const checked = draft.skills.includes(sk);
                    return (
                      <label key={sk} className="inline-flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...draft.skills, sk]
                              : draft.skills.filter((s) => s !== sk);
                            setDraft({ ...draft, skills: next });
                          }}
                          className="rounded border-slate-600 accent-sky-400"
                        />
                        <span className="font-mono">{sk}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* 6. Memory */}
            <section className="space-y-2 pt-4 border-t border-slate-800">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-sky-300">
                  06. Memory — Ghi chú dài hạn (tối đa 4.000 ký tự)
                </h3>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {draft.memory_text.length} / 4000
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={4000}
                value={draft.memory_text}
                onChange={(e) => setDraft({ ...draft, memory_text: e.target.value })}
                placeholder="Ví dụ: Luôn grep mọi caller trước khi sửa (C1), không động .env prod (C5)..."
                className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
              />
            </section>

            {/* TBQC Role Card Summary */}
            {activeRolePreset && (
              <section className="space-y-4 pt-5 border-t border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-100">
                      Thẻ vai TBQC · {activeRolePreset.defaultName} (@{activeRolePreset.id})
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">{activeRolePreset.summary}</p>
                  </div>
                  <a
                    href={activeRolePreset.sourceDocPath}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-mono text-sky-300 hover:text-sky-200 underline shrink-0"
                  >
                    Xem tài liệu vai (.md)
                  </a>
                </div>

                <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-slate-950/60 text-xs">
                  <div className="px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <span className="sm:col-span-3 font-semibold text-slate-200">Vị trí trong luồng</span>
                    <span className="sm:col-span-9 text-slate-300 leading-relaxed">{activeRolePreset.position}</span>
                  </div>
                  <div className="px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <span className="sm:col-span-3 font-semibold text-slate-200">Đầu vào bắt buộc</span>
                    <span className="sm:col-span-9 text-slate-300 leading-relaxed">{activeRolePreset.requiredInputs}</span>
                  </div>
                  <div className="px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <span className="sm:col-span-3 font-semibold text-emerald-300">Được làm</span>
                    <span className="sm:col-span-9 text-slate-300 leading-relaxed">{activeRolePreset.allowed}</span>
                  </div>
                  <div className="px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <span className="sm:col-span-3 font-semibold text-rose-300">Không được làm</span>
                    <span className="sm:col-span-9 text-slate-300 leading-relaxed">{activeRolePreset.forbidden}</span>
                  </div>
                  <div className="px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <span className="sm:col-span-3 font-semibold text-slate-200">Đầu ra bàn giao</span>
                    <span className="sm:col-span-9 text-slate-300 leading-relaxed">{activeRolePreset.outputs}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="border border-slate-800 bg-slate-950/50 rounded-lg p-3.5 space-y-2">
                    <div className="font-semibold text-slate-100">
                      Checklist TBQC ({activeRolePreset.checklist.length})
                    </div>
                    <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                      {activeRolePreset.checklist.map((item, idx) => (
                        <li key={idx} className="flex gap-2">
                          <span className="font-mono text-sky-400 shrink-0 tabular-nums">
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="border border-slate-800 bg-slate-950/50 rounded-lg p-3.5 space-y-2">
                    <div className="font-semibold text-rose-300">
                      Lỗi đã từng gặp ({activeRolePreset.pastErrors.length})
                    </div>
                    <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                      {activeRolePreset.pastErrors.map((err, idx) => (
                        <li key={idx} className="flex gap-2">
                          <span className="font-mono text-rose-400 shrink-0">!</span>
                          <span>{err}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>
            )}
          </form>
        )}

        {/* Shared TBQC Common Errors (C1-C8) & Technical Pitfalls Reference */}
        <div className="mt-6 pt-5 border-t border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-100">
                Quy tắc chung TBQC (C1–C8) & Bẫy kỹ thuật theo vùng code
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Dùng chung cho cả 6 vai ·{' '}
                <a
                  href={TBQC_SHARED_DOCS.common}
                  target="_blank"
                  rel="noreferrer"
                  className="underline text-sky-300 hover:text-sky-200 font-mono"
                >
                  README.md
                </a>{' '}
                ·{' '}
                <a
                  href={TBQC_SHARED_DOCS.pitfalls}
                  target="_blank"
                  rel="noreferrer"
                  className="underline text-sky-300 hover:text-sky-200 font-mono"
                >
                  bay-ky-thuat.md
                </a>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTbqcDocs((v) => !v)}
              className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              {showTbqcDocs ? 'Thu gọn tra cứu' : 'Mở tra cứu C1–C8 & Bẫy kỹ thuật'}
            </button>
          </div>

          {showTbqcDocs && (
            <div className="mt-4 space-y-5">
              <div>
                <div className="text-xs font-semibold text-slate-200 mb-2">
                  8 lỗi lặp lại phổ biến (C1–C8)
                </div>
                <div className="divide-y divide-slate-800/80 border border-slate-800 bg-slate-950/60 rounded-lg text-xs">
                  {TBQC_COMMON_ERRORS.map((err) => (
                    <div key={err.code} className="px-3.5 py-2.5 grid grid-cols-1 md:grid-cols-12 gap-2">
                      <div className="md:col-span-4 font-semibold text-slate-100">
                        <span className="font-mono text-rose-400 mr-1.5">{err.code}</span>
                        {err.title}
                      </div>
                      <div className="md:col-span-4 text-slate-400">{err.example}</div>
                      <div className="md:col-span-4 text-slate-300">{err.prevention}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-200">
                    Bẫy kỹ thuật theo vùng code ({TBQC_TECHNICAL_PITFALLS.length} nhóm)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setActivePitfallArea('all')}
                      className={`px-2 py-1 text-[11px] rounded border cursor-pointer transition-colors ${
                        activePitfallArea === 'all'
                          ? 'bg-sky-500/20 text-sky-200 border-sky-400/60 font-medium'
                          : 'bg-slate-950 text-slate-300 border-slate-700 hover:text-slate-100'
                      }`}
                    >
                      Tất cả
                    </button>
                    {TBQC_TECHNICAL_PITFALLS.map((grp) => (
                      <button
                        key={grp.id}
                        type="button"
                        onClick={() => setActivePitfallArea(grp.id)}
                        className={`px-2 py-1 text-[11px] rounded border cursor-pointer transition-colors ${
                          activePitfallArea === grp.id
                            ? 'bg-sky-500/20 text-sky-200 border-sky-400/60 font-medium'
                            : 'bg-slate-950 text-slate-300 border-slate-700 hover:text-slate-100'
                        }`}
                      >
                        {grp.area}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-slate-800/80 border border-slate-800 bg-slate-950/60 rounded-lg text-xs">
                  {TBQC_TECHNICAL_PITFALLS.filter(
                    (grp) => activePitfallArea === 'all' || grp.id === activePitfallArea,
                  ).map((grp) => (
                    <div key={grp.id} className="px-3.5 py-3 space-y-1.5">
                      <div className="font-semibold text-slate-100">{grp.area}</div>
                      <ul className="space-y-1 text-slate-300 leading-relaxed">
                        {grp.rules.map((rule, idx) => (
                          <li key={idx} className="flex gap-2">
                            <span className="font-mono text-sky-400 shrink-0">·</span>
                            <span>{rule}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
