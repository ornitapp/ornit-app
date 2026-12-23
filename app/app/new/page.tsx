import Link from 'next/link';
import { SignIn } from '@/components/SignIn';
import { getAccount } from '@/lib/server/auth';
import { getMarket } from '@/lib/server/chain';
import { listAgents } from '@/lib/server/views';
import { NewGuard } from './form';

export default async function New() {
  const account = await getAccount();
  if (!account) return <SignIn />;
  const agents = await listAgents(account.id);
  if (!agents.length) return <div className="empty"><h1>Add your agent first</h1><p>A guard belongs to one version of one agent.</p><Link className="btn" href="/app/agents">Add an agent</Link></div>;
  const market = await getMarket().catch(() => null);
  if (!market) return <div className="empty"><h1>Prices are not available</h1><p>The list of stock tokens could not be read. Reload in a minute.</p></div>;
  return <NewGuard agents={agents.map((a) => ({ id: a.versionId, label: `${a.name} ${a.versions[0]}` }))} assets={[...market.bySymbol.keys()].filter((s) => s !== 'USDG').sort()} />;
}
