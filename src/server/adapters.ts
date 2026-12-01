import { decryptApiKey } from './crypto.ts';
import {
  db,
  getProviderMonthlySpent,
  getProviderRawRow,
  listBots,
  safeJsonParse,
  syncBotStatusesForProvider,
} from './db.ts';
import { broadcastEvent } from './sse.ts';
import type { AdapterType, BossPlan, BossVerdict, ProviderModelConfig, WorkerOutput } from '../shared/types.ts';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  text: string;
  tool_calls: Array<Record<string, unknown>>;
  input_tokens: number;
  output_tokens: number;
  model: string;
  latency_ms: number;
}

export class AdapterHttpError extends Error {
  statusCode?: number;
  constructor(message: string, statusCode?: number) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface ProviderAdapter {
  chat(params: {
    model: string;
    system: string;
    messages: ChatMessage[];
    max_tokens?: number;
    temperature?: number;
    json_mode?: boolean;
  }): Promise<ChatResult>;
  test(cheapestModel: string): Promise<{ ok: boolean; message: string; result?: ChatResult }>;
}

export function calculateCallCost(modelCfg: ProviderModelConfig | undefined, inputTokens: number, outputTokens: number): number {
  if (!modelCfg) return 0;
  const cost = (inputTokens * modelCfg.input_price_per_mtok + outputTokens * modelCfg.output_price_per_mtok) / 1_000_000;
  return Number(cost.toFixed(6));
}

function mapProviderErrorMessage(err: unknown): string {
  if (err instanceof AdapterHttpError) {
    if (err.statusCode === 401 || err.statusCode === 403) return 'Key sai';
    if (err.statusCode === 429) return 'Vượt giới hạn tốc độ hoặc hết tiền';
    return err.message;
  }
  if (err instanceof Error) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError' || err.message.toLowerCase().includes('timeout')) {
      return 'Không kết nối được';
    }
    if (err.message.includes('fetch failed') || err.message.includes('ENOTFOUND') || err.message.includes('ECONNREFUSED')) {
      return 'Không kết nối được';
    }
    return err.message;
  }
  return 'Lỗi không xác định khi gọi API';
}

export class MockAdapter implements ProviderAdapter {
  async chat(params: {
    model: string;
    system: string;
    messages: ChatMessage[];
    max_tokens?: number;
    temperature?: number;
    json_mode?: boolean;
  }): Promise<ChatResult> {
    const start = Date.now();
    await new Promise((r) => setTimeout(r, 380 + Math.floor(Math.random() * 260)));

    const userContent = params.messages.map((m) => m.content).join('\n');
    const systemLower = params.system.toLowerCase();

    let text = '';

    // 1. Boss Planning prompt
    if (userContent.includes('[MODE:BOSS_PLAN]')) {
      const reqMatch = userContent.match(/YÊU CẦU GỐC:\n([\s\S]*?)\n\n(?:DỰ ÁN CODE TRÊN MÁY|DANH SÁCH WORKER)/);
      const reqText = reqMatch ? reqMatch[1].trim() : userContent;
      const projectMatch = userContent.match(/DỰ ÁN CODE TRÊN MÁY \(PROJECT PATH\):\s*(.*)/);
      const projectPathRaw = projectMatch ? projectMatch[1].trim() : '';
      const projectPath = projectPathRaw && !projectPathRaw.includes('chưa chỉ định') ? projectPathRaw : '';

      const workerMatches = [...userContent.matchAll(/id="([^"]+)" \| name="([^"]+)"/g)];
      const workers = workerMatches.map((m) => ({ id: m[1], name: m[2] }));
      const pickWorker = (preferred: string) =>
        workers.find((w) => w.id === preferred)?.id || workers[0]?.id || 'thuc-thi';

      const mentionedIds = Array.from(
        new Set(
          [...reqText.matchAll(/@([a-z0-9-]+)/gi)]
            .map((m) => m[1].toLowerCase())
            .filter((id) => workers.some((w) => w.id === id)),
        ),
      );

      const hasFailTest = reqText.includes('[TEST_FAIL_3X]');
      const hasReviseTest = reqText.includes('[TEST_REVISE]');
      const hasUrl = /https?:\/\/\S+/.test(reqText) || reqText.toLowerCase().includes('web_fetch');
      const isOverBudgetTest = reqText.includes('[TEST_OVER_BUDGET]');

      const subtasks: BossPlan['subtasks'] = [];
      const projectSuffix = projectPath ? ` (Dự án: ${projectPath})` : '';

      if (mentionedIds.length > 0 && !hasFailTest && !hasReviseTest && !hasUrl) {
        mentionedIds.forEach((botId, idx) => {
          const workerInfo = workers.find((w) => w.id === botId);
          const key = `t${idx + 1}`;
          const prevKey = idx > 0 ? [`t${idx}`] : [];
          const isExec = botId.includes('thuc-thi') || botId.includes('ky-su') || botId.includes('code');
          const isReview = botId.includes('ra-soat') || botId.includes('kiem-duyet') || botId.includes('review');
          const isTest = botId.includes('kiem-thu') || botId.includes('qa');
          const isDeploy = botId.includes('trien-khai') || botId.includes('deploy');
          const isMonitor = botId.includes('giam-sat') || botId.includes('monitor');

          const title = isExec
            ? `Thực thi thay đổi theo phạm vi plan (${workerInfo?.name || botId})`
            : isReview
              ? `Rà soát độc lập plan/diff & góc bảo mật (${workerInfo?.name || botId})`
              : isTest
                ? `Kiểm thử chặn DB, positive control & smoke (${workerInfo?.name || botId})`
                : isDeploy
                  ? `Chuẩn bị triển khai, backup & rollback (${workerInfo?.name || botId})`
                  : isMonitor
                    ? `Giám sát tín hiệu vận hành & kiểm truy cập (${workerInfo?.name || botId})`
                    : `Thực hiện phần việc cho @${botId} (${workerInfo?.name || botId})`;

          subtasks.push({
            key,
            title,
            bot: botId,
            input: `Vai trò được chỉ định: @${botId}${projectSuffix}. Thực hiện theo checklist TBQC cho yêu cầu: "${reqText}".${prevKey.length ? ` Kiểm tra bàn giao từ ${prevKey.join(', ')}.` : ''}`,
            acceptance: isExec
              ? ['Sửa đúng phạm vi, đã grep mọi caller (C1)', 'Kèm danh sách file và lệnh test chặn DB (C5)']
              : isReview
                ? ['Kết luận ĐẠT / ĐẠT kèm ghi chú / CHẶN', 'Xác nhận test bất biến và đã soát góc bảo mật']
                : isTest
                  ? ['Chạy gate hẹp với env chặn DB, test lẻ phải pass', 'Kiểm HTTP kèm positive control & content-type (C3)']
                  : isDeploy
                    ? ['Đủ SHA duyệt, SHA rollback và backup mysqldump < 4h', 'Smoke trên host www. và khớp static_ver']
                    : isMonitor
                      ? ['Phân biệt log bot Cloudflare vs user thật', 'Báo trạng thái kèm bằng chứng hoặc đề xuất chuyển @lap-ke-hoach']
                      : ['Bám sát dữ liệu nguồn trong workspace/', 'Trình bày rõ ràng theo đúng phạm vi'],
            depends_on: prevKey,
            max_cost_usd: 0.04,
          });
        });
      } else {
        const wExec = pickWorker('thuc-thi');
        const wReview = pickWorker('ra-soat');
        const wTest = pickWorker('kiem-thu');

        subtasks.push({
          key: 't1',
          title: hasUrl ? 'Thu thập tín hiệu web & đối chiếu workspace' : 'Thực thi thay đổi đúng phạm vi plan',
          bot: wExec,
          input: hasUrl
            ? `Sử dụng web_fetch để đọc nội dung từ URL trong yêu cầu: "${reqText}". Kết hợp đọc workspace/sanpham.md.`
            : `${hasFailTest ? '[TEST_FAIL_3X] ' : ''}${hasReviseTest ? '[TEST_REVISE] ' : ''}Đọc workspace/sanpham.md và workspace/thuonghieu.md, thực thi yêu cầu đúng phạm vi: "${reqText}".`,
          acceptance: ['Đúng phạm vi plan, không sửa ngoài phạm vi', 'Ghi rõ tệp chạm và lệnh kiểm tra'],
          depends_on: [],
          max_cost_usd: 0.04,
        });

        if (!hasFailTest) {
          subtasks.push({
            key: 't2',
            title: 'Rà soát diff độc lập (ĐẠT / CHẶN)',
            bot: wReview,
            input: `Rà soát độc lập bàn giao của t1, kiểm tra C1–C8, góc bảo mật và test bất biến.`,
            acceptance: ['Mọi thay đổi khớp Phạm vi', 'Không còn blocker về bảo mật hay test giả'],
            depends_on: ['t1'],
            max_cost_usd: 0.04,
          });

          if (workers.some((w) => w.id === wTest) && wTest !== wReview) {
            subtasks.push({
              key: 't3',
              title: 'Kiểm thử chặn DB & xác nhận positive control',
              bot: wTest,
              input: `Chạy kiểm thử độc lập sau khi t2 ĐẠT, xác nhận env chặn DB và đầu ra hợp lệ.`,
              acceptance: ['Test pass khi chạy lẻ với env chặn DB', 'Ghi rõ đã kiểm / chưa kiểm'],
              depends_on: ['t2'],
              max_cost_usd: 0.04,
            });
          }
        }
      }

      const plan: BossPlan = {
        goal: reqText.slice(0, 120),
        subtasks,
        estimated_cost_usd: isOverBudgetTest ? 1.25 : Number((subtasks.length * 0.025).toFixed(3)),
      };
      text = JSON.stringify(plan, null, 2);
    }
    // 2. Boss Review prompt
    else if (userContent.includes('[MODE:BOSS_REVIEW]')) {
      const keyMatch = userContent.match(/TASK_KEY:\s*(\S+)/);
      const taskKey = keyMatch ? keyMatch[1] : 't1';
      const attemptMatch = userContent.match(/ATTEMPT:\s*(\d+)/);
      const attempt = attemptMatch ? Number(attemptMatch[1]) : 1;

      const isReviseTrigger = userContent.includes('[TRIGGER_BOSS_REVISE]') && attempt === 1;
      const verdict: BossVerdict = isReviseTrigger
        ? {
            task_key: taskKey,
            verdict: 'revise',
            feedback: 'Bản nháp lần 1 dài 182 chữ (vượt ngưỡng 150 chữ) và thiếu lệnh grep chứng minh caller (C1). Hãy rút gọn dưới 150 chữ và bổ sung lệnh kiểm tra.',
          }
        : {
            task_key: taskKey,
            verdict: 'accept',
            feedback: 'Kết quả đáp ứng đầy đủ các tiêu chí nghiệm thu & checklist TBQC.',
          };
      text = JSON.stringify(verdict);
    }
    // 3. Boss Summary / Compression prompt
    else if (userContent.includes('[MODE:BOSS_FINAL_REPORT]')) {
      const goalMatch = userContent.match(/MỤC TIÊU:\s*(.*)/);
      const goal = goalMatch ? goalMatch[1] : 'Yêu cầu';
      const projectMatch = userContent.match(/DỰ ÁN CODE TRÊN MÁY \(PROJECT PATH\):\s*(.*)/);
      const projectRaw = projectMatch ? projectMatch[1].trim() : '';
      const projectLine = projectRaw && !projectRaw.includes('chưa chỉ định') ? `\n- Dự án trên máy: ${projectRaw}` : '';
      const costMatch = userContent.match(/TỔNG CHI PHÍ:\s*(.*)/);
      const cost = costMatch ? costMatch[1] : '$0.0000';
      const revisedMatch = userContent.match(/VIỆC PHẢI LÀM LẠI:\s*(.*)/);
      const revised = revisedMatch ? revisedMatch[1] : 'Không có';
      const resultsMatch = userContent.match(/KẾT QUẢ TỪNG VIỆC:\n([\s\S]*)/);
      const results = resultsMatch ? resultsMatch[1].trim() : '';

      text = `Báo cáo tổng hợp Người lập kế hoạch:\n- Mục tiêu: ${goal}${projectLine}\n- Tổng chi phí: ${cost}\n- Việc đã phải làm lại: ${revised}\n\nChi tiết từng việc con:\n${results}`;
    }
    // 4. Boss Dependency Compression
    else if (userContent.includes('[MODE:COMPRESS_CONTEXT]')) {
      text = userContent.replace('[MODE:COMPRESS_CONTEXT]', '').trim().slice(0, 1200) + '\n[Đã được Người lập kế hoạch tóm tắt gọn dưới 4.000 ký tự]';
    }
    // 5. Worker Execution
    else {
      if (userContent.includes('[TEST_FAIL_3X]')) {
        throw new Error('Lỗi giả lập từ sub-agent để kiểm thử cơ chế Kẹt sau 3 lần thử.');
      }

      const projectMatch = userContent.match(/DỰ ÁN CODE TRÊN MÁY \(PROJECT PATH\):\s*(.*)/);
      const projectRaw = projectMatch ? projectMatch[1].trim() : '';
      const projectLine = projectRaw && !projectRaw.includes('chưa chỉ định') ? `[Dự án: ${projectRaw}]\n` : '';

      const isReviseScenario = userContent.includes('[TEST_REVISE]') && !userContent.includes('PHẢN HỒI SỬA TỪ BOSS');
      const isExecutor = systemLower.includes('người thực thi') || userContent.toLowerCase().includes('@thuc-thi');
      const isReviewer = systemLower.includes('người rà soát') || userContent.toLowerCase().includes('@ra-soat');
      const isTester = systemLower.includes('người kiểm thử') || userContent.toLowerCase().includes('@kiem-thu');
      const isDeployer = systemLower.includes('người triển khai') || userContent.toLowerCase().includes('@trien-khai');
      const isMonitor = systemLower.includes('người giám sát') || userContent.toLowerCase().includes('@giam-sat');

      let outputText = '';
      if (isReviseScenario) {
        outputText =
          `[TRIGGER_BOSS_REVISE] Bản nháp lần 1 (đang hơi dài, 182 chữ, chưa kèm lệnh grep):\n` +
          `1. Bình giữ nhiệt Inox 316 ThermoPure 750ml giúp bạn giữ cà phê đá mát lạnh suốt 24 giờ đồng hồ liên tục tại văn phòng mà không lo đọng nước ra bàn làm việc, sản phẩm có thiết kế tinh tế, màu sắc sang trọng và độ bền cao theo thời gian với mức giá ưu đãi chỉ 349.000 VND, hãy nhắn tin ngay cho shop nhé!\n` +
          `2. Đồng hành cùng mọi chuyến đi xa với nắp khóa 2 nấc chống tràn và dây xách silicone tiện lợi. Giá 349.000 VND.`;
      } else if (isReviewer) {
        outputText =
          `${projectLine}Báo cáo Người rà soát độc lập — Kết luận: ĐẠT\n` +
          `- Phạm vi: Mọi thay đổi truy xuất khớp mục tiêu plan, không phát sinh sửa ngoài phạm vi.\n` +
          `- Bảo mật: Đã soát góc bảo mật (CSRF token, escapeHtml từng field, require_members_gate, không lộ file nhạy cảm).\n` +
          `- Test bất biến & bằng chứng: Đã kiểm chứng caller/route độc lập, 0 blocker.`;
      } else if (isTester) {
        outputText =
          `${projectLine}Báo cáo Người kiểm thử:\n` +
          `- Môi trường: Local env đã chặn DB production (C5), không ghi dữ liệu thật.\n` +
          `- Kết quả: Gate hẹp pass 100%, test chạy lẻ không phụ thuộc thứ tự (C4).\n` +
          `- HTTP & UI: Đọc content-type + body kèm positive control (C3) đạt; chưa kiểm lane Docker prod 9.x nếu không yêu cầu.`;
      } else if (isDeployer) {
        outputText =
          `${projectLine}Báo cáo Người triển khai (chờ Chủ hệ thống duyệt hành động):\n` +
          `- Điều kiện tiên quyết: Kiểm tra SHA candidate, SHA rollback, changelog [Unreleased] và backup mysqldump < 4h đã thử restore.\n` +
          `- Sau phát hành: Đối chiếu static_ver khớp SHA duyệt, /api/health ổn và smoke host www. có positive control.\n` +
          `- Bàn giao mốc theo dõi tiếp theo cho @giam-sat.`;
      } else if (isMonitor) {
        outputText =
          `${projectLine}Báo cáo Người giám sát vận hành:\n` +
          `- Tín hiệu: /api/health bình thường, tách bạch IP bot Cloudflare khỏi người dùng thật, lọc log 127.0.0.1 cục bộ.\n` +
          `- Bảo mật: Đã thực hiện phép thử truy cập ẩn danh kèm positive control.\n` +
          `- Chi phí dự kiến giữ trong hạn mức; không tự ý sửa cấu hình hay redeploy.`;
      } else if (isExecutor) {
        outputText =
          `${projectLine}Bàn giao Người thực thi:\n` +
          `- Plan đã dùng: Thực hiện đúng trong phạm vi, không chỉnh sửa ngoài phạm vi.\n` +
          `- Đối chiếu C1–C7: Đã grep mọi caller và mẫu lỗi tương tự toàn repo; giữ nguyên UTF-8 và line ending gốc.\n` +
          `- Kiểm thử: Chạy gate với env chặn DB pass, sẵn sàng chuyển @ra-soat kiểm diff độc lập.`;
      } else {
        outputText =
          `${projectLine}Hoàn thành nhiệm vụ đúng phạm vi TBQC:\n` +
          `- Đã đọc dữ liệu tham chiếu từ workspace/ và đối chiếu quy chuẩn kỹ thuật.\n` +
          `- Đã hoàn tất đầu ra theo đầy đủ tiêu chí nghiệm thu được giao.`;
      }

      const payload: WorkerOutput = {
        status: 'done',
        output: outputText,
        self_check: [
          { criterion: 'Hoàn thành đúng phạm vi và quy tắc TBQC', met: true },
          { criterion: 'Đầy đủ bằng chứng và danh sách đã kiểm / chưa kiểm', met: true },
        ],
        notes_for_boss: isReviseScenario ? 'Đã hoàn thành nháp lần 1, chờ kiểm tra lại.' : 'Đã hoàn tất đúng vai trò và checklist TBQC.',
        memory_suggestion: null,
      };
      text = JSON.stringify(payload);
    }

    const inputTokens = Math.max(40, Math.ceil((params.system.length + userContent.length) / 3.8));
    const outputTokens = Math.max(25, Math.ceil(text.length / 3.8));

    return {
      text,
      tool_calls: [],
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      model: params.model,
      latency_ms: Date.now() - start,
    };
  }

  async test(cheapestModel: string): Promise<{ ok: boolean; message: string; result?: ChatResult }> {
    const start = Date.now();
    await new Promise((r) => setTimeout(r, 180));
    return {
      ok: true,
      message: 'Kết nối mock sẵn sàng',
      result: {
        text: 'OK',
        tool_calls: [],
        input_tokens: 8,
        output_tokens: 4,
        model: cheapestModel,
        latency_ms: Date.now() - start,
      },
    };
  }
}

export class AnthropicAdapter implements ProviderAdapter {
  private apiKey: string;
  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async chat(params: {
    model: string;
    system: string;
    messages: ChatMessage[];
    max_tokens?: number;
    temperature?: number;
    json_mode?: boolean;
  }): Promise<ChatResult> {
    const start = Date.now();
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: params.model,
        system: params.system,
        max_tokens: params.max_tokens ?? 2048,
        temperature: params.temperature ?? 0.3,
        messages: params.messages.map((m) => ({ role: m.role, content: m.content })),
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new AdapterHttpError(`Anthropic HTTP ${res.status}: ${errBody.slice(0, 160)}`, res.status);
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      model?: string;
    };

    const text = (data.content || [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('\n');

    return {
      text,
      tool_calls: [],
      input_tokens: data.usage?.input_tokens ?? 0,
      output_tokens: data.usage?.output_tokens ?? 0,
      model: data.model || params.model,
      latency_ms: Date.now() - start,
    };
  }

  async test(cheapestModel: string): Promise<{ ok: boolean; message: string; result?: ChatResult }> {
    try {
      const result = await this.chat({
        model: cheapestModel,
        system: 'Reply OK.',
        messages: [{ role: 'user', content: 'Ping' }],
        max_tokens: 20,
        temperature: 0,
      });
      return { ok: true, message: 'Kết nối thành công', result };
    } catch (err) {
      return { ok: false, message: mapProviderErrorMessage(err) };
    }
  }
}

export class OpenAICompatibleAdapter implements ProviderAdapter {
  private apiKey: string;
  private baseUrl: string;
  constructor(apiKey: string, baseUrl: string) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async chat(params: {
    model: string;
    system: string;
    messages: ChatMessage[];
    max_tokens?: number;
    temperature?: number;
    json_mode?: boolean;
  }): Promise<ChatResult> {
    const start = Date.now();
    const endpoint = this.baseUrl.endsWith('/chat/completions')
      ? this.baseUrl
      : `${this.baseUrl}/chat/completions`;

    const body: Record<string, unknown> = {
      model: params.model,
      max_tokens: params.max_tokens ?? 2048,
      temperature: params.temperature ?? 0.3,
      messages: [
        { role: 'system', content: params.system },
        ...params.messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    };
    if (params.json_mode) {
      body.response_format = { type: 'json_object' };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new AdapterHttpError(`OpenAI-compatible HTTP ${res.status}: ${errBody.slice(0, 160)}`, res.status);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      model?: string;
    };

    const text = data.choices?.[0]?.message?.content ?? '';
    return {
      text,
      tool_calls: [],
      input_tokens: data.usage?.prompt_tokens ?? 0,
      output_tokens: data.usage?.completion_tokens ?? 0,
      model: data.model || params.model,
      latency_ms: Date.now() - start,
    };
  }

  async test(cheapestModel: string): Promise<{ ok: boolean; message: string; result?: ChatResult }> {
    try {
      const result = await this.chat({
        model: cheapestModel,
        system: 'Reply OK.',
        messages: [{ role: 'user', content: 'Ping' }],
        max_tokens: 20,
        temperature: 0,
      });
      return { ok: true, message: 'Kết nối thành công', result };
    } catch (err) {
      return { ok: false, message: mapProviderErrorMessage(err) };
    }
  }
}

export function createAdapterForProviderRow(row: Record<string, unknown>): ProviderAdapter {
  const adapter = String(row.adapter) as AdapterType;
  if (adapter === 'mock') {
    return new MockAdapter();
  }
  const rawKey = decryptApiKey(String(row.api_key_enc || ''));
  if (!rawKey) {
    throw new AdapterHttpError('Key sai', 401);
  }
  if (adapter === 'anthropic') {
    return new AnthropicAdapter(rawKey);
  }
  const baseUrl = String(row.base_url || 'https://api.openai.com/v1');
  return new OpenAICompatibleAdapter(rawKey, baseUrl);
}

export async function testProviderConnection(providerId: string): Promise<{
  ok: boolean;
  status: string;
  message: string;
  cost_usd: number;
}> {
  const row = getProviderRawRow(providerId);
  if (!row) {
    return { ok: false, status: 'error', message: 'Không tìm thấy slot', cost_usd: 0 };
  }

  const adapterType = String(row.adapter) as AdapterType;
  const models = safeJsonParse<ProviderModelConfig[]>(String(row.models_json || '[]'), []);
  if (models.length === 0) {
    return { ok: false, status: 'error', message: 'Slot chưa khai báo model', cost_usd: 0 };
  }

  // Choose cheapest model by combined input+output price
  const cheapest = [...models].sort(
    (a, b) => a.input_price_per_mtok + a.output_price_per_mtok - (b.input_price_per_mtok + b.output_price_per_mtok),
  )[0];

  const monthlyBudget = Number(row.monthly_budget_usd ?? 0);
  const spent = getProviderMonthlySpent(providerId);
  if (monthlyBudget > 0 && spent >= monthlyBudget) {
    const now = new Date().toISOString();
    db.prepare('UPDATE providers SET status = ?, last_error = ?, last_checked_at = ? WHERE id = ?').run(
      'paused',
      'Đã chạm ngưỡng ngân sách tháng 100%',
      now,
      providerId,
    );
    syncBotStatusesForProvider(providerId, 'paused');
    broadcastEvent('provider.updated', { id: providerId, status: 'paused' });
    return { ok: false, status: 'paused', message: 'Đã chạm ngưỡng ngân sách tháng 100%', cost_usd: 0 };
  }

  if (adapterType !== 'mock' && !row.api_key_enc) {
    const now = new Date().toISOString();
    db.prepare('UPDATE providers SET status = ?, last_error = ?, last_checked_at = ? WHERE id = ?').run(
      'empty',
      'Chưa cắm API key',
      now,
      providerId,
    );
    syncBotStatusesForProvider(providerId, 'empty');
    broadcastEvent('provider.updated', { id: providerId, status: 'empty' });
    return { ok: false, status: 'empty', message: 'Chưa cắm API key', cost_usd: 0 };
  }

  let adapter: ProviderAdapter;
  try {
    adapter = createAdapterForProviderRow(row);
  } catch (err) {
    const msg = mapProviderErrorMessage(err);
    const now = new Date().toISOString();
    db.prepare('UPDATE providers SET status = ?, last_error = ?, last_checked_at = ? WHERE id = ?').run(
      'error',
      msg,
      now,
      providerId,
    );
    syncBotStatusesForProvider(providerId, 'error');
    broadcastEvent('provider.updated', { id: providerId, status: 'error' });
    return { ok: false, status: 'error', message: msg, cost_usd: 0 };
  }

  const testOutcome = await adapter.test(cheapest.id);
  const now = new Date().toISOString();

  if (testOutcome.ok && testOutcome.result) {
    const cost = calculateCallCost(cheapest, testOutcome.result.input_tokens, testOutcome.result.output_tokens);
    db.prepare(`
      INSERT INTO model_calls (task_id, bot_id, provider_id, model, input_tokens, output_tokens, cost_usd, latency_ms, ok, error, ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'connection-test',
      'system',
      providerId,
      testOutcome.result.model,
      testOutcome.result.input_tokens,
      testOutcome.result.output_tokens,
      cost,
      testOutcome.result.latency_ms,
      1,
      null,
      now,
    );

    db.prepare('UPDATE providers SET status = ?, last_error = ?, last_checked_at = ? WHERE id = ?').run(
      'ok',
      null,
      now,
      providerId,
    );
    syncBotStatusesForProvider(providerId, 'ok');
    broadcastEvent('provider.updated', { id: providerId, status: 'ok' });
    broadcastEvent('budget.updated', { provider_id: providerId });
    for (const bot of listBots()) {
      if (bot.engine.provider_id === providerId) {
        broadcastEvent('bot.updated', { id: bot.id, status: 'ok' });
      }
    }
    return { ok: true, status: 'ok', message: testOutcome.message, cost_usd: cost };
  } else {
    db.prepare('UPDATE providers SET status = ?, last_error = ?, last_checked_at = ? WHERE id = ?').run(
      'error',
      testOutcome.message,
      now,
      providerId,
    );
    syncBotStatusesForProvider(providerId, 'error');
    broadcastEvent('provider.updated', { id: providerId, status: 'error' });
    return { ok: false, status: 'error', message: testOutcome.message, cost_usd: 0 };
  }
}
