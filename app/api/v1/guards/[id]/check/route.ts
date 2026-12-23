import { after } from 'next/server';
import { flushQuietly } from '@/lib/server/alerts';
import { check, checkTest } from '@/lib/server/guard';
import { parseCheck } from '@/lib/server/parse';
import { openGuard, readBody } from '@/lib/server/request';
import { respond } from '@/lib/server/respond';

export const maxDuration = 60;

export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { key, guard } = await openGuard(request, (await params).id);
  const input = parseCheck(await readBody(request), key.test);
  if (key.test) return Response.json(await checkTest(guard, key.id, input), { status: 201 });
  // Runs after the answer is sent, also when the check fails halfway.
  after(flushQuietly);
  return Response.json(await check(guard, key.id, input), { status: 201 });
});
