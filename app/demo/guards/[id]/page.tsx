'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { GuardView } from '@/components/GuardView';
import { useGuards, useReady } from '@/lib/store';

export default function DemoGuard() {
  const { id } = useParams<{ id: string }>();
  const { guards, stop, remove } = useGuards();
  const ready = useReady();
  const router = useRouter();
  const g = guards.find((x) => x.id === id);

  if (!g) return ready
    ? <div className="empty"><h1>Guard not found</h1><p>It may have been added in another browser.</p><Link className="btn" href="/demo">All guards</Link></div>
    : <p className="muted" role="status">Loading guard</p>;
  return <GuardView g={g} home="/demo" onStop={g.local ? () => stop(g.id) : undefined} actions={<>
    {!g.local && <Link className="btn quiet" href={`/badge/${g.id}`}>View badge</Link>}
    {g.local && g.status === 'Stopped' && <button className="btn quiet" onClick={() => { remove(g.id); router.push('/demo'); }}>Remove guard</button>}
  </>} />;
}
