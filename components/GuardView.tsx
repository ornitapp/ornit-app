'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { BadgeRules, LimitList, Stats } from '@/components/Record';
import { Tag } from '@/components/ui';
import { badgeOf, short, type Guard } from '@/lib/demo';

const PAGE = 10;
type Props = { g: Guard & { readAt?: string }; home: string; live?: boolean; busy?: boolean; onStop?: () => void; actions?: React.ReactNode; children?: React.ReactNode };

export function GuardView({ g, home, live, busy, onStop, actions, children }: Props) {
  const [page, setPage] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const pages = Math.max(1, Math.ceil(g.entries.length / PAGE));
  return (
    <>
      <div className="title">
        <div><Link className="link" href={home}>All guards</Link><h1>{g.agent} <small>{g.version}</small></h1><p className="tags"><Tag>{g.status}</Tag><Tag>{badgeOf(g)}</Tag><span className="mono wallet">{g.wallet}</span></p></div>
        <div className="tags">
          {actions}
          {onStop && g.status === 'Running' && <button className="btn quiet" disabled={busy} onClick={() => dialog.current?.showModal()}>Stop guard</button>}
        </div>
      </div>
      <Stats g={g} />
      <div className="two">
        <section className="panel pad"><h2>Limits</h2><LimitList limits={g.limits} /></section>
        <section className="panel pad"><h2>Badge</h2><BadgeRules g={g} /></section>
      </div>
      {children}
      <section className="panel">
        <div className="panel-bar"><h2>What the agent did</h2><span>{live ? `Wallet read ${g.readAt} UTC` : 'Times in UTC'}</span></div>
        {g.entries.length ? (
          <>
            <div className="scroll" tabIndex={0} role="region" aria-label="Actions table">
              <table>
                <thead><tr><th>Time</th><th>Action</th><th>Label</th><th>Agent’s reason</th><th>Answer</th><th>Transaction</th></tr></thead>
                <tbody>{g.entries.slice(page * PAGE, (page + 1) * PAGE).map((e) => (
                  <tr key={e.tx}><td className="mono">{e.time}</td><td><b>{e.what}</b></td><td><Tag>{e.label}</Tag></td><td>{e.reason ?? (e.answer ? 'None given' : e.label === 'not read' ? 'Unknown' : 'Never asked')}</td><td>{e.answer ?? 'None'}</td><td className="mono">{live && e.tx.startsWith('0x') ? <a className="link" href={`https://robinhoodchain.blockscout.com/tx/${e.tx}`} target="_blank" rel="noreferrer">{short(e.tx)}</a> : e.tx.startsWith('0x') ? short(e.tx) : 'Not found'}</td></tr>
                ))}</tbody>
              </table>
            </div>
            {pages > 1 && <div className="pager"><button className="btn quiet" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span>{page + 1} of {pages}</span><button className="btn quiet" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button></div>}
          </>
        ) : <p className="pad muted">{live ? 'No actions yet. The wallet is read every hour and at every check.' : 'No actions yet. In the live product, the wallet is read every hour.'}</p>}
      </section>
      <dialog ref={dialog} aria-labelledby="stop-title">
        <h2 id="stop-title">Stop this guard?</h2>
        <p>New checks will be refused. The record so far stays. It can’t be started again.</p>
        <div className="tags"><button className="btn quiet" onClick={() => dialog.current?.close()}>Keep running</button><button className="btn" onClick={() => { onStop?.(); dialog.current?.close(); }}>Stop guard</button></div>
      </dialog>
    </>
  );
}
