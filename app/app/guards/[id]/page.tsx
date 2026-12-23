import Link from 'next/link';
import { SignIn } from '@/components/SignIn';
import { getAccount } from '@/lib/server/auth';
import { liveGuard, waitingFor } from '@/lib/server/views';
import { LiveGuardView } from './view';

export default async function GuardPage({ params }: { params: Promise<{ id: string }> }) {
  const account = await getAccount();
  if (!account) return <SignIn />;
  const { id } = await params;
  const waiting = await waitingFor(account.id, id); // first: this closes requests that ran out of time
  const g = await liveGuard(id, account.id);
  if (!g) return <div className="empty"><h1>Guard not found</h1><p>It may belong to another account.</p><Link className="btn" href="/app">All guards</Link></div>;
  return <LiveGuardView g={g} waiting={waiting} />;
}
