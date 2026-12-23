import { ApiError } from './errors.ts';

/** Kesalahan selalu berbentuk { error: { code, message } } dan tidak pernah berarti "boleh". */
export async function respond(work: () => Promise<Response>): Promise<Response> {
  try { return await work(); } catch (e) {
    const known = e instanceof ApiError ? e
      : (e as { code?: string }).code === '23505' ? new ApiError(409, 'conflict', 'This receipt is being used by another check.')
      : new ApiError(500, 'server_error', 'Something failed here. Do not act.');
    if (known.status === 500) console.error(e);
    return Response.json({ error: { code: known.code, message: known.message } }, { status: known.status });
  }
}
