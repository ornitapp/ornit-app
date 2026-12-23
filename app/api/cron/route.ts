// Dipanggil penjadwal setiap jam: membaca semua wallet yang dijaga.
import { flushQuietly, tidy } from '@/lib/server/alerts';
import { sha256 } from '@/lib/server/auth';
import { query } from '@/lib/server/db';
import { ApiError } from '@/lib/server/errors';
import { expire, GUARD, sync, type GuardRow } from '@/lib/server/guard';
import { respond } from '@/lib/server/respond';

export const maxDuration = 300;

export const GET = (request: Request) => respond(async () => {
  const secret = process.env.CRON_SECRET;
  if (!secret || sha256(request.headers.get('authorization') ?? '') !== sha256(`Bearer ${secret}`)) throw new ApiError(401, 'unauthorized', 'Wrong cron secret.');
  const guards = await query<GuardRow>(`${GUARD} where g.stopped_at is null order by g.read_at`);
  const failed: string[] = [];
  // Satu per satu, agar RPC tidak menolak karena terlalu banyak permintaan.
  for (const g of guards) await sync(g).catch((e) => { console.error('sync', g.id, (e as Error).message); failed.push(g.id); });
  await expire();
  await flushQuietly();
  await tidy();
  return Response.json({ read: guards.length - failed.length, failed: failed.length }, { status: failed.length ? 503 : 200 });
});
