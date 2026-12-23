// AI lewat OpenRouter. Tidak ada receipt bertanda tangan, jadi ORNIT sendiri yang memanggil model dan melihat jawabannya.
// Key OpenRouter datang bersama permintaan agent dan tidak pernah disimpan atau dicatat.
import { createHash } from 'node:crypto';
import { INSTRUCTIONS, OrnitError, readAction, type Message } from '../../sdk/src/index.ts';
import type { Action } from '../engine.ts';
import { ApiError, Unavailable } from './errors.ts';
import { parseAction } from './parse.ts';
import type { SeenAi } from './receipt.ts';

export type Question = { model: string; messages: Message[]; reason: string | null };
export type Decided = { action: Action | null; text: string; ai: SeenAi };
const MAX_REPLY = 256 * 1024;

export function parseQuestion(body: unknown): Question {
  const bad = (m: string) => new ApiError(422, 'invalid_request', m);
  const b = body as Record<string, unknown> | null;
  if (typeof b !== 'object' || b === null || Array.isArray(b)) throw bad('Send a JSON object.');
  if (typeof b.model !== 'string' || !/^[\w.~:/-]{3,120}$/.test(b.model)) throw bad('model must be an OpenRouter model id.');
  if (!Array.isArray(b.messages) || !b.messages.length || b.messages.length > 100) throw bad('messages must hold 1 to 100 messages.');
  const messages = b.messages.map((m): Message => {
    if (!['system', 'user', 'assistant'].includes(m?.role) || typeof m.content !== 'string' || !m.content) throw bad('Each message needs a role and text content.');
    return { role: m.role, content: m.content };
  });
  if (b.reason !== undefined && typeof b.reason !== 'string') throw bad('reason must be text.');
  return { model: b.model, messages, reason: (b.reason as string | undefined)?.slice(0, 500) || null };
}
export function openRouterKey(request: Request) {
  const key = request.headers.get('x-openrouter-key');
  if (!key || !/^sk-or-[\w-]{20,200}$/.test(key)) throw new ApiError(422, 'openrouter_key_required', 'Send your OpenRouter key in the X-OpenRouter-Key header.');
  return key;
}

export async function askOpenRouter(q: Question, key: string, send: typeof fetch = fetch): Promise<Decided> {
  let status: number, raw: string;
  try {
    const r = await send('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(60_000),
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: q.model, stream: false, max_tokens: 4096, messages: [{ role: 'system', content: INSTRUCTIONS }, ...q.messages] }),
    });
    status = r.status;
    raw = await r.text();
  } catch { throw new Unavailable('ai_provider_unavailable', 'OpenRouter did not answer.'); }
  let body: any = null;
  try { body = JSON.parse(raw); } catch {}
  // OpenRouter kadang mengirim kegagalan penyedia dengan status 200.
  const code = status === 200 ? Number(body?.error?.code ?? body?.choices?.[0]?.error?.code ?? 0) : status;
  if (code === 401 || code === 403) throw new ApiError(422, 'openrouter_refused', 'OpenRouter refused this key or model.');
  if (code === 402) throw new ApiError(422, 'openrouter_refused', 'The OpenRouter account has no credit left.');
  if (code === 400 || code === 404) throw new ApiError(422, 'openrouter_refused', 'OpenRouter can’t run this model with these messages.');
  if (code || !body || raw.length > MAX_REPLY) throw new Unavailable('ai_provider_unavailable', `OpenRouter could not answer${code ? ` (HTTP ${code})` : ''}.`);
  const choice = body.choices?.[0], text = choice?.message?.content;
  if (typeof text !== 'string' || choice.finish_reason === 'length') throw new ApiError(422, 'no_decision', 'The model gave no complete answer.');
  let action: Action | null;
  try { const read = readAction(text); action = read && parseAction(read); }
  catch (e) { if (e instanceof OrnitError) throw new ApiError(422, e.code, e.message); throw e; }
  return {
    action, text,
    ai: { status: 'seen', provider: 'openrouter', model: typeof body.model === 'string' ? body.model : q.model, generation: typeof body.id === 'string' ? body.id : null, replyHash: `sha256:${createHash('sha256').update(raw).digest('hex')}` },
  };
}
