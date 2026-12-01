import type { Response } from 'express';

const clients = new Set<Response>();

export function registerSseClient(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: new Date().toISOString() })}\n\n`);
  clients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: keepalive\n\n`);
    } catch {
      clearInterval(heartbeat);
      clients.delete(res);
    }
  }, 15000);

  res.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(res);
  });
}

export type SseEventName =
  | 'task.updated'
  | 'task.event'
  | 'approval.created'
  | 'approval.updated'
  | 'budget.updated'
  | 'provider.updated'
  | 'bot.updated';

export function broadcastEvent(event: SseEventName, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    try {
      client.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}
