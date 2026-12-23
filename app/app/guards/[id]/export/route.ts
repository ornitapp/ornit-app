import { getAccount } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/errors';
import { expire, guardById } from '@/lib/server/guard';
import { csv, parseFilter } from '@/lib/server/history';
import { respond } from '@/lib/server/respond';
import { streamOf } from '@/lib/server/stream';

export const maxDuration = 60;

export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const account = await getAccount();
  if (!account) throw new ApiError(401, 'unauthorized', 'You are signed out. Sign in again.');
  const g = await guardById((await params).id);
  if (!g || g.account_id !== account.id) throw new ApiError(404, 'not_found', 'Guard not found.');
  const f = parseFilter(Object.fromEntries(new URL(request.url).searchParams));
  await expire();
  return new Response(streamOf(csv(g.id, f)), { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'private, no-store', 'content-disposition': `attachment; filename="ornit-${f.show}-${g.id}.csv"` } });
});
