import Link from 'next/link';
import { GuardRows } from '@/components/GuardRows';
import { SignIn } from '@/components/SignIn';
import { Waiting } from '@/components/Waiting';
import { getAccount } from '@/lib/server/auth';
import { listAgents, listGuards, waitingFor } from '@/lib/server/views';

export default async function Guards() {
  const account = await getAccount();
  if (!account) return <SignIn />;
  const [guards, waiting] = await Promise.all([listGuards(account.id), waitingFor(account.id)]);
  if (!guards.length) {
    const agents = await listAgents(account.id);
    return agents.length
      ? <div className="empty"><h1>No guards yet</h1><p>Set the limits for the wallet your agent acts from.</p><Link className="btn" href="/app/new">Set limits</Link></div>
      : <div className="empty"><h1>Add your agent first</h1><p>A guard belongs to one version of one agent.</p><Link className="btn" href="/app/agents">Add an agent</Link></div>;
  }
  return <><div className="title"><h1>Guards</h1><Link className="btn" href="/app/new">Set limits</Link></div><Waiting rows={waiting} /><GuardRows guards={guards} home="/app" /></>;
}
