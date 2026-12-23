import { exportAll } from '@/lib/server/account';
import { getAccount } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/errors';
import { respond } from '@/lib/server/respond';
import { streamOf } from '@/lib/server/stream';

export const maxDuration = 60;

export const GET = () => respond(async () => {
  const account = await getAccount();
  if (!account) throw new ApiError(401, 'unauthorized', 'You are signed out. Sign in again.');
  return new Response(streamOf(exportAll(account)), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', 'content-disposition': `attachment; filename="ornit-account-${new Date().toISOString().slice(0, 10)}.json"` } });
});
