'use client';
import { useState, useTransition } from 'react';
import { answerCheck } from '@/app/app/actions';
import type { WaitingRow } from '@/lib/server/views';

/** Permintaan yang menunggu jawaban pemilik. */
export function Waiting({ rows }: { rows: WaitingRow[] }) {
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const run = (r: WaitingRow, approve: boolean) => go(async () => {
    const a = await answerCheck(r.guardId, r.id, approve);
    setSaid(a.error !== null ? { text: a.error, bad: true }
      : a.decision === 'allow' ? { text: `${r.what}: approved. ${r.agent} has 15 minutes to act.`, bad: false }
      : { text: approve ? `${r.what}: not allowed. ${a.message}${a.rules.length ? ` Limits: ${a.rules.join(', ')}.` : ''}` : `${r.what}: declined.`, bad: approve });
  });
  if (!rows.length && !said) return null;
  return (
    <section className="panel gap waiting" aria-labelledby="waiting">
      <div className="panel-bar"><h2 id="waiting">Waiting for you</h2><span>No answer in an hour counts as no</span></div>
      {said && <p className={`pad ${said.bad ? 'error' : 'said'}`} role={said.bad ? 'alert' : 'status'}>{said.text}</p>}
      <ul>{rows.map((r) => (
        <li key={r.id}>
          <div>
            <p><b>{r.what}</b>{r.usd > 0 && <span className="muted"> about ${r.usd.toLocaleString('en-US', { maximumFractionDigits: 2 })}</span>}</p>
            {r.target && <p className="mono wallet">{r.target}</p>}
            <p className="wallet">{r.agent}{r.reason ? <> says: “{r.reason}”</> : ' gave no reason'}</p>
            <small>Until {r.until} UTC. Limits are checked again when you approve.</small>
          </div>
          <div className="tags"><button className="btn quiet" disabled={busy} onClick={() => run(r, false)}>Decline</button><button className="btn" disabled={busy} onClick={() => run(r, true)}>{busy ? 'Working' : 'Approve'}</button></div>
        </li>
      ))}</ul>
    </section>
  );
}
