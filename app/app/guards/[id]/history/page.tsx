import type { Metadata } from 'next';
import Link from 'next/link';
import { SignIn } from '@/components/SignIn';
import { Tag } from '@/components/ui';
import { short } from '@/lib/demo';
import { getAccount } from '@/lib/server/auth';
import { expire, guardById } from '@/lib/server/guard';
import { history, parseFilter, PERIODS, SHOWS, type Filter } from '@/lib/server/history';

export const metadata: Metadata = { title: 'History' };
const PERIOD_NAMES: Record<keyof typeof PERIODS, string> = { all: 'All time', '30d': '30 days', '7d': '7 days', '24h': '24 hours' };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default async function History({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const account = await getAccount();
  if (!account) return <SignIn />;
  const g = await guardById((await params).id);
  if (!g || g.account_id !== account.id) return <div className="empty"><h1>Guard not found</h1><p>It may belong to another account.</p><Link className="btn" href="/app">All guards</Link></div>;
  await expire();
  const f = parseFilter(await searchParams);
  const { rows, total, page, pages } = await history(g.id, f);
  const base = `/app/guards/${g.id}`;
  const to = (change: Partial<Filter & { page: number }>, path = 'history') => {
    const n = { ...f, page: 1, ...change };
    const q = new URLSearchParams({ show: n.show, ...(n.only === 'all' ? {} : { only: n.only }), ...(n.period === 'all' ? {} : { period: n.period }), ...(n.page > 1 ? { page: String(n.page) } : {}) });
    return `${base}/${path}?${q}`;
  };
  const chips = <T extends string>(label: string, all: readonly T[], now: string, name: (v: T) => string, change: (v: T) => Partial<Filter>) => (
    <nav className="chips" aria-label={label}>{all.map((v) => <Link key={v} href={to(change(v))} scroll={false} aria-current={v === now ? 'true' : undefined}>{name(v)}</Link>)}</nav>
  );
  const checks = f.show === 'checks';
  return (
    <>
      <div className="title">
        <div><Link className="link" href={base}>{g.agent} {g.version}</Link><h1>History</h1></div>
        {total > 0 && <a className="btn quiet" href={to({}, 'export')} download>Download CSV</a>}
      </div>
      <div className="filters">
        {chips('Record', ['checks', 'actions'] as const, f.show, (v) => (v === 'checks' ? 'Checks' : 'Transactions'), (show) => ({ show, only: 'all' }))}
        {chips('Result', SHOWS[f.show], f.only, (v) => (v === 'test' ? 'Test key' : cap(v)), (only) => ({ only }))}
        {chips('Period', Object.keys(PERIODS) as (keyof typeof PERIODS)[], f.period, (v) => PERIOD_NAMES[v], (period) => ({ period }))}
      </div>
      <section className="panel">
        <div className="panel-bar"><h2>{total} {checks ? (total === 1 ? 'check' : 'checks') : total === 1 ? 'transaction' : 'transactions'}</h2><span>Times in UTC</span></div>
        {rows.length ? (
          <div className="scroll" tabIndex={0} role="region" aria-label="History table">
            <table>
              <thead><tr><th>Time</th><th>{checks ? 'Asked for' : 'Action'}</th><th>{checks ? 'Answer' : 'Label'}</th><th>{checks ? 'Why' : 'Answer'}</th><th>AI proof</th><th>Agent’s reason</th>{!checks && <th>Transaction</th>}</tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.time}</td><td><b>{r.what}</b></td><td><span className="tags"><Tag>{r.tag}</Tag>{r.test && <Tag>Test</Tag>}</span></td><td>{r.detail}</td><td>{r.proof}</td><td className="long">{r.reason ?? 'None given'}</td>
                  {!checks && <td className="mono">{r.tx?.startsWith('0x') ? <a className="link" href={`https://robinhoodchain.blockscout.com/tx/${r.tx}`} target="_blank" rel="noreferrer">{short(r.tx)}</a> : 'Not found'}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="pad muted">Nothing here for this filter.</p>}
        {pages > 1 && <div className="pager">{page > 1 && <Link className="btn quiet" href={to({ page: page - 1 })} scroll={false}>Newer</Link>}<span>{page} of {pages}</span>{page < pages && <Link className="btn quiet" href={to({ page: page + 1 })} scroll={false}>Older</Link>}</div>}
      </section>
    </>
  );
}
