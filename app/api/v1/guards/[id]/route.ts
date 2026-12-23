import { badgeOf, count } from '@/lib/demo';
import { keyFrom } from '@/lib/server/auth';
import { ApiError } from '@/lib/server/errors';
import { guardById } from '@/lib/server/guard';
import { respond } from '@/lib/server/respond';
import { liveGuard } from '@/lib/server/views';

export const GET = (request: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const key = await keyFrom(request);
  const row = await guardById((await params).id);
  if (!row || row.agent_id !== key.agent_id) throw new ApiError(404, 'not_found', 'No such guard for this key.');
  const g = (await liveGuard(row.id, row.account_id))!;
  return Response.json({
    id: g.id, wallet: g.wallet, status: g.status.toLowerCase(), limits: g.limits, hours: g.hours, badge: badgeOf(g), readAt: row.read_at,
    actions: { total: g.entries.length, checked: count(g, 'checked'), afterBlock: count(g, 'after a block'), notApproved: count(g, 'not approved'), notChecked: count(g, 'not checked'), notRead: count(g, 'not read') },
  });
});
