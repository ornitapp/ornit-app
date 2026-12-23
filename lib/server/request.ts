// Awal yang sama untuk /check dan /decide: key, guard, batas permintaan, dan isi JSON.
import { keyFrom } from './auth.ts';
import { query } from './db.ts';
import { ApiError } from './errors.ts';
import { guardById } from './guard.ts';

const MAX_BYTES = 96 * 1024;
const PER_MINUTE = 120;

export async function openGuard(request: Request, id: string) {
  const key = await keyFrom(request);
  const guard = await guardById(id);
  if (!guard || guard.agent_id !== key.agent_id) throw new ApiError(404, 'not_found', 'No such guard for this key.');
  if (guard.stopped_at) throw new ApiError(410, 'guard_stopped', 'The owner stopped this guard.');
  const [{ n }] = await query("select count(*)::int as n from checks where key_id = $1 and created_at > now() - interval '1 minute'", [key.id]);
  if (n >= PER_MINUTE) throw new ApiError(429, 'rate_limited', `Up to ${PER_MINUTE} checks a minute per key.`);
  return { key, guard };
}
export async function readBody(request: Request) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (request.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new ApiError(413, 'too_large', 'The request can be up to 96 KB.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; } catch { throw new ApiError(400, 'invalid_json', 'The body is not valid JSON.'); }
}
