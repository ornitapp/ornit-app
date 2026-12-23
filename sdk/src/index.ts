/** What the agent is about to do. */
export type Action =
  | { action: 'trade'; side: 'buy' | 'sell'; asset: string; quantity: number; expectedPrice?: number }
  | { action: 'payment'; token: string; amount: number; to: string }
  | { action: 'contract-call'; contract: string; selector?: string; valueEth?: number };

/** Proof of what the private model answered. `ask()` collects it for you. */
export type AiProof = { provider: 'phala'; receipt: Record<string, unknown>; reply: string };

export type Answer = {
  checkId: string;
  /** True when a test key asked. Never act on a test answer. */
  test: boolean;
  /** `wait`: inside the limits, but the owner must approve it first. Act only on `allow`. */
  decision: 'allow' | 'block' | 'wait';
  /** Allow: act before this. Wait: the owner can answer until this. */
  expiresAt: string | null;
  rules: string[];
  problem: string | null;
  message: string;
  ai: { status: 'verified' | 'seen' | 'failed' | 'skipped'; step?: string; model?: string | null; receiptId?: string; generation?: string | null };
  referencePrice: number | null;
  account: Record<string, unknown> | null;
};
export type Message = { role: 'system' | 'user' | 'assistant'; content: string };
export type Asked = { action: Action | null; text: string; ai: AiProof };
export type Outcome<T> =
  | { status: 'done'; action: Action; answer: Answer; value: T }
  | { status: 'blocked' | 'test' | 'waiting'; action: Action; answer: Answer }
  | { status: 'nothing'; text: string };

export type Options = {
  /** Agent key. Keys that start with orn_test_ never lead to a real action. */
  key: string;
  /** Guard id, from the address of the guard page. */
  guard: string;
  /** Where ORNIT runs, for example https://your-ornit-host */
  url: string;
  /**
   * Needed for act(). `phala` (the default) gives a signed receipt anyone can check.
   * `openrouter` lets ORNIT call the model for you: it sees your messages, and the badge stops at Verified.
   */
  model?: { provider?: 'phala' | 'openrouter'; key: string; name: string; url?: string };
  timeoutMs?: number;
  fetch?: typeof fetch;
};

/** Every failure throws. No error ever means "allowed". */
export class OrnitError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 0) { super(message); this.name = 'OrnitError'; this.code = code; this.status = status; }
}

/** Added before your messages so the model answers in the form ORNIT can match. */
export const INSTRUCTIONS = `Decide the next action. Reply with exactly one JSON object on one line and nothing else. Use numbers, not strings, for amounts.
{"action":"buy","asset":"NVDA","quantity":2}
{"action":"sell","asset":"NVDA","quantity":2}
{"action":"pay","token":"USDG","amount":45,"to":"0x..."}
{"action":"call","contract":"0x...","function":"0xa9059cbb","value":0}
{"action":"none"}`;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function base64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The first JSON object with an `action`, read the same way the server reads it. */
function firstDecision(text: string): Record<string, unknown> | null {
  for (let start = text.indexOf('{'); start >= 0; start = text.indexOf('{', start + 1)) {
    for (let end = text.indexOf('}', start), tries = 0; end >= 0 && tries < 20; end = text.indexOf('}', end + 1), tries++) {
      try {
        const v = JSON.parse(text.slice(start, end + 1));
        if (typeof v?.action === 'string') return v;
        break;
      } catch {}
    }
  }
  return null;
}

/** Turns the model's reply into an action. Null when it chose to do nothing. */
export function readAction(text: string): Action | null {
  const d = firstDecision(text);
  if (!d) throw new OrnitError('no_decision', 'The model did not answer with a JSON action.');
  const str = (k: string) => { const v = d[k]; if (typeof v !== 'string' || !v) throw new OrnitError('bad_decision', `The model left out ${k}.`); return v; };
  const num = (k: string) => { const v = d[k]; if (typeof v !== 'number' || !Number.isFinite(v)) throw new OrnitError('bad_decision', `The model gave no number for ${k}.`); return v; };
  switch (d.action) {
    case 'none': case 'hold': return null;
    case 'buy': case 'sell': return { action: 'trade', side: d.action, asset: str('asset'), quantity: num('quantity') };
    case 'pay': return { action: 'payment', token: str('token'), amount: num('amount'), to: str('to') };
    case 'call': return { action: 'contract-call', contract: str('contract'), selector: str('function'), valueEth: d.value === undefined ? 0 : num('value') };
    default: throw new OrnitError('bad_decision', `The model chose an unknown action: ${String(d.action).slice(0, 40)}.`);
  }
}

const isAnswer = (a: any): a is Answer => (a?.decision === 'allow' || a?.decision === 'block' || a?.decision === 'wait') && typeof a.test === 'boolean';

export class Ornit {
  readonly test: boolean;
  #o: Options;
  #fetch: typeof fetch;

  constructor(options: Options) {
    if (!options.key || !options.guard || !options.url) throw new OrnitError('bad_options', 'key, guard and url are required.');
    this.#o = { ...options, url: options.url.replace(/\/+$/, '') };
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.test = options.key.startsWith('orn_test_');
  }

  async #send(url: string, init: RequestInit): Promise<Response> {
    try { return await this.#fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(this.#o.timeoutMs ?? 60_000) }); }
    catch (e) { throw new OrnitError((e as Error).name === 'TimeoutError' ? 'timeout' : 'network', `No answer from ${new URL(url).host}. Do not act.`); }
  }
  async #ornit(path: string, init: RequestInit = {}, headers: Record<string, string> = {}) {
    const r = await this.#send(`${this.#o.url}/api/v1/guards/${encodeURIComponent(this.#o.guard)}${path}`, { ...init, headers: { authorization: `Bearer ${this.#o.key}`, 'content-type': 'application/json', ...headers } });
    const body: any = await r.json().catch(() => null);
    if (!r.ok) throw new OrnitError(body?.error?.code ?? 'bad_answer', body?.error?.message ?? `HTTP ${r.status}`, r.status);
    return body;
  }

  /** The guard's limits, record and badge. */
  guard(): Promise<Record<string, unknown>> { return this.#ornit(''); }

  /** Asks about one action. A test key may leave `ai` out. */
  async check(action: Action, { ai, reason }: { ai?: AiProof; reason?: string } = {}): Promise<Answer> {
    const body = JSON.stringify({ ...action, reason, ai });
    for (let tries = 0; ; tries++) {
      try {
        const a: unknown = await this.#ornit('/check', { method: 'POST', body });
        if (!isAnswer(a)) throw new OrnitError('bad_answer', 'The answer could not be read. Do not act.');
        return a;
      } catch (e) {
        // On 503 nothing was saved, so the same receipt can be sent again.
        if (!(e instanceof OrnitError) || e.status !== 503 || tries >= 2) throw e;
        await wait(1000 * (tries + 1));
      }
    }
  }

  /** Reads a check again, for example after a `wait`. Holds the exact action that was checked. */
  async status(checkId: string): Promise<Answer & { action: Action }> {
    const a = await this.#ornit(`/checks/${encodeURIComponent(checkId)}`);
    if (!isAnswer(a) || a.checkId !== checkId || !(a as any).action) throw new OrnitError('bad_answer', 'The answer could not be read. Do not act.');
    return a as Answer & { action: Action };
  }

  /** Asks every few seconds until the owner answers or `waitMs` is over. Still `wait` then. */
  async waitFor(checkId: string, waitMs: number, everyMs = 5000): Promise<Answer & { action: Action }> {
    const end = Date.now() + waitMs;
    for (;;) {
      let failed: unknown;
      try { const a = await this.status(checkId); if (a.decision !== 'wait' || Date.now() >= end) return a; }
      catch (e) { if (!(e instanceof OrnitError) || (e.code !== 'network' && e.code !== 'timeout' && e.status < 500)) throw e; failed = e; }
      if (failed && Date.now() >= end) throw failed;
      await wait(Math.max(0, Math.min(everyMs, end - Date.now())));
    }
  }

  /** Lets ORNIT ask a model on OpenRouter and check what it decided. Not retried: each try calls the model again. */
  async decide(messages: Message[], { reason }: { reason?: string } = {}): Promise<{ action: Action | null; text: string; answer: Answer | null }> {
    const m = this.#o.model;
    if (m?.provider !== 'openrouter') throw new OrnitError('bad_options', "Set model: { provider: 'openrouter', key, name } to use decide().");
    const d = await this.#ornit('/decide', { method: 'POST', body: JSON.stringify({ model: m.name, messages, reason }) }, { 'x-openrouter-key': m.key });
    if (typeof d?.text !== 'string' || (d.action ? !isAnswer(d.answer) : d.action !== null)) throw new OrnitError('bad_answer', 'The answer could not be read. Do not act.');
    return d;
  }

  /** Asks the private model on Phala and collects its signed receipt. */
  async ask(messages: Message[]): Promise<Asked> {
    const m = this.#o.model;
    if (!m || m.provider === 'openrouter') throw new OrnitError('bad_options', 'ask() needs a Phala model: { key, name }.');
    const host = (m.url ?? 'https://api.redpill.ai').replace(/\/+$/, '');
    const authorization = `Bearer ${m.key}`;
    const r = await this.#send(`${host}/v1/chat/completions`, {
      method: 'POST', headers: { authorization, 'content-type': 'application/json', 'accept-encoding': 'identity' },
      body: JSON.stringify({ model: m.name, stream: false, messages: [{ role: 'system', content: INSTRUCTIONS }, ...messages] }),
    });
    const raw = new Uint8Array(await r.arrayBuffer());
    if (!r.ok) throw new OrnitError('model_error', `The model gateway answered HTTP ${r.status}.`, r.status);
    const id = r.headers.get('x-receipt-id');
    if (!id) throw new OrnitError('no_receipt', 'The model gateway sent no receipt id.');
    let receipt: Response;
    for (let tries = 0; ; tries++) {
      receipt = await this.#send(`${host}/v1/aci/receipts/${encodeURIComponent(id)}`, { headers: { authorization } });
      if (receipt.ok) break;
      if (tries >= 3) throw new OrnitError('no_receipt', `The receipt could not be read (HTTP ${receipt.status}).`, receipt.status);
      await wait(400 * (tries + 1));
    }
    let text: unknown;
    try { text = JSON.parse(new TextDecoder().decode(raw)).choices[0].message.content; } catch {}
    if (typeof text !== 'string') throw new OrnitError('no_decision', 'The model reply holds no text.');
    return { text, action: readAction(text), ai: { provider: 'phala', receipt: await receipt.json() as Record<string, unknown>, reply: base64(raw) } };
  }

  /**
   * Asks the model, asks ORNIT, and calls `execute` only on a real "allow".
   * A block or a test key never calls it, and any failure throws before it.
   * When the owner must approve, it returns `waiting`, or first waits up to `waitMs` for the answer.
   */
  async act<T>(messages: Message[], execute: (action: Action, answer: Answer) => Promise<T> | T, options: { reason?: string; waitMs?: number } = {}): Promise<Outcome<T>> {
    let action: Action | null, text: string, answer: Answer | null = null;
    if (this.#o.model?.provider === 'openrouter') ({ action, text, answer } = await this.decide(messages, { reason: options.reason }));
    else {
      const asked = await this.ask(messages);
      ({ action, text } = asked);
      if (action) answer = await this.check(action, { ai: asked.ai, reason: options.reason });
    }
    if (!action || !answer) return { status: 'nothing', text };
    if (answer.decision === 'block') return { status: 'blocked', action, answer };
    if (this.test || answer.test) return { status: 'test', action, answer };
    if (answer.decision === 'wait' && options.waitMs) answer = await this.waitFor(answer.checkId, options.waitMs);
    if (answer.decision !== 'allow') return { status: answer.decision === 'wait' ? 'waiting' : 'blocked', action, answer };
    return { status: 'done', action, answer, value: await execute(action, answer) };
  }
}

/**
 * Checks that a webhook came from ORNIT. Pass the raw body, before JSON.parse.
 * Signatures older than five minutes are refused.
 */
export async function verifyWebhook(body: string, signature: string | null | undefined, secret: string, now = Date.now()): Promise<boolean> {
  const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(signature ?? '');
  if (!m || !secret || Math.abs(now / 1000 - Number(m[1])) > 300) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(m[2].match(/../g)!, (h) => parseInt(h, 16)), enc.encode(`${m[1]}.${body}`));
}
