'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { GuardView } from '@/components/GuardView';
import { Tag } from '@/components/ui';
import { Waiting } from '@/components/Waiting';
import type { LiveGuard, WaitingRow } from '@/lib/server/views';
import { readNow, shareGuard, stopGuard } from '../../actions';

export function LiveGuardView({ g, waiting }: { g: LiveGuard; waiting: WaitingRow[] }) {
  const [busy, go] = useTransition();
  const [error, setError] = useState('');
  const run = (work: () => Promise<{ error: string | null }>) => go(async () => setError((await work()).error ?? ''));
  return (
    <GuardView g={g} home="/app" live busy={busy} onStop={() => run(() => stopGuard(g.id))} actions={<>
      {g.status === 'Running' && <button className="btn quiet" disabled={busy} onClick={() => run(() => readNow(g.id))}>{busy ? 'Working' : 'Read wallet now'}</button>}
      {g.publicId && <Link className="btn quiet" href={`/badge/${g.publicId}`}>View badge</Link>}
      <button className="btn quiet" disabled={busy} onClick={() => run(() => shareGuard(g.id, !g.publicId))}>{g.publicId ? 'Stop sharing' : 'Share badge'}</button>
    </>}>
      {error && <p className="error gap" role="alert">{error}</p>}
      <Waiting rows={waiting} />
      <section className="panel gap">
        <div className="panel-bar"><h2>Latest checks</h2><Link className="link" href={`/app/guards/${g.id}/history`}>Full history</Link></div>
        {g.checks.length
          ? <div className="scroll" tabIndex={0} role="region" aria-label="Checks table"><table><thead><tr><th>Time</th><th>Asked for</th><th>Answer</th><th>Why</th><th>AI proof</th></tr></thead><tbody>{g.checks.map((c) => <tr key={c.id}><td className="mono">{c.time}</td><td><b>{c.what}</b></td><td><span className="tags"><Tag>{c.decision}</Tag>{c.test && <Tag>Test</Tag>}</span></td><td>{c.why}</td><td>{c.proof}</td></tr>)}</tbody></table></div>
          : <p className="pad muted">No checks yet. Try the limits with a test key from <Link className="link" href="/app/agents">Agents</Link>. The guard id is <code className="wallet">{g.id}</code>. See <Link className="link" href="/docs">Docs</Link>.</p>}
      </section>
    </GuardView>
  );
}
