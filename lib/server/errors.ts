/** Kesalahan dengan kode untuk pemanggil. */
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}
/** Sumber luar tidak bisa dibaca. Tidak ada yang disimpan, dan agent tidak boleh bertindak. */
export class Unavailable extends ApiError {
  constructor(code: 'ai_provider_unavailable' | 'chain_unavailable', message: string) { super(503, code, message); }
}
