/** An error with a code for the caller. */
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
/** An outside source can't be read. Nothing is saved, and the agent must not act. */
export class Unavailable extends ApiError {
  constructor(code: 'ai_provider_unavailable' | 'chain_unavailable', message: string) { super(503, code, message); }
}
