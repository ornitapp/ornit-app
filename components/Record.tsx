import { badgeOf, count, type Guard } from '@/lib/demo';
import type { Limits } from '@/lib/engine';

export function Stats({ g }: { g: Guard }) {
  const cells: [string, number][] = [['Real actions', g.entries.length], ['Checked', count(g, 'checked')], ['After a block', count(g, 'after a block')], ['Not checked', count(g, 'not checked')], ['Not read', count(g, 'not read')]];
  const late = count(g, 'not approved');
  if (late || g.limits.approval) cells.splice(3, 0, ['Not approved', late]);
  return <dl className="cells" style={{ '--cells': cells.length } as React.CSSProperties}>{cells.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

export function LimitList({ limits }: { limits: Limits }) {
  const { trades: t, payments: p, calls: c, approval: a } = limits;
  const asks = [a && a.aboveUsd !== null && `${t && p ? 'Trades and payments' : t ? 'Trades' : 'Payments'} above $${a.aboveUsd}`, a?.calls && 'every app call'].filter(Boolean).join(', ');
  return (
    <dl className="facts">
      <div><dt>Trades</dt><dd>{t ? `${t.maxPositionPct}% position, ${t.maxTradesPerDay} a day, ${t.maxDailyLossPct}% daily loss. ${t.assets.join(', ')}` : 'Not allowed'}</dd></div>
      <div><dt>Payments</dt><dd>{p ? `$${p.maxPaymentUsd} each, $${p.maxDailyUsd} a day, ${p.maxPerDay} a day. ${p.tokens.join(', ')} to ${p.recipients ? `${p.recipients.length} listed ${p.recipients.length === 1 ? 'address' : 'addresses'}` : 'anyone'}` : 'Not allowed'}</dd></div>
      <div><dt>App calls</dt><dd>{c ? `${c.contracts.length} ${c.contracts.length === 1 ? 'contract' : 'contracts'}, ${c.maxValueEth} ETH a call, ${c.maxPerDay} a day` : 'Not allowed'}</dd></div>
      {asks && <div><dt>Approval</dt><dd>{asks[0].toUpperCase() + asks.slice(1)}</dd></div>}
    </dl>
  );
}

export function BadgeRules({ g }: { g: Guard }) {
  const clean = g.entries.length > 0 && count(g, 'checked') === g.entries.length;
  const level = badgeOf(g);
  const goal = level === 'No badge' && (g.hours < 12 || g.entries.length < 5) ? { hours: 12, actions: 5, name: 'Verified' } : { hours: 48, actions: 10, name: 'Trusted' };
  const seen = g.entries.filter((e) => e.seen).length;
  const rules: [string, string, boolean][] = [
    [`${goal.hours} hours guarded`, `${g.hours}`, g.hours >= goal.hours],
    [`${goal.actions} real actions`, `${g.entries.length}`, g.entries.length >= goal.actions],
    ['Every action checked and allowed', `${count(g, 'checked')} of ${g.entries.length}`, clean],
    ...(goal.name === 'Trusted' && seen ? [['Every AI answer has a signed receipt', `${g.entries.length - seen} of ${g.entries.length}`, false] as [string, string, boolean]] : []),
  ];
  return (
    <>
      <p className="muted">Needed for {goal.name}</p>
      <ul className="rules">{rules.map(([name, value, ok]) => <li key={name} data-ok={ok}><span>{name}</span><b>{value}</b></li>)}</ul>
    </>
  );
}
