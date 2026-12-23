// Agent yang mendapat `wait` membaca jawaban pemilik di sini.
import { keyFrom } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/errors';
import { checkStatus, guardById } from '@/lib/server/guard';
import { respond } from '@/lib/server/respond';

export const GET = (request: Request, { params }: { params: Promise<{ id: string; check: string }> }) => respond(async () => {
  const key = await keyFrom(request);
  const { id, check } = await params;
  const guard = await guardById(id);
  if (!guard || guard.agent_id !== key.agent_id) throw new ApiError(404, 'not_found', 'No such guard for this key.');
  return Response.json(await checkStatus(guard, check, key.test));
});
