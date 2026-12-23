'use client';
import { useState } from 'react';
import { LimitList } from '@/components/Record';
import type { Limits } from '@/lib/engine';

const isAddress = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s);
const words = (s: string) => s.split(/[\s,]+/).filter(Boolean);

function Num({ label, unit, value, set, error }: { label: string; unit: string; value: string; set: (v: string) => void; error?: string }) {
  const id = label.replace(/\W+/g, '-').toLowerCase();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input"><input id={id} inputMode="decimal" value={value} aria-invalid={!!error} aria-describedby={error ? `${id}-e` : undefined} onChange={(e) => set(e.target.value)} /><span>{unit}</span></div>
      {error && <p className="error" id={`${id}-e`}>{error}</p>}
    </div>
  );
}

export type Choice = { id: string; label: string };
type Props = { agents: Choice[]; assets: string[]; walletHint: string; busy?: boolean; error?: string; start: (agentId: string, wallet: string, limits: Limits) => void };

export function GuardForm({ agents, assets, walletHint, busy, error, start }: Props) {
  const [f, setF] = useState({
    agent: agents[0].id, wallet: '',
    trades: true, pos: '25', perDay: '6', loss: '4', assets: [] as string[],
    payments: false, pay: '100', payDay: '300', payCount: '5', to: '',
    calls: false, contracts: '', eth: '0', callCount: '10',
    ask: false, askAbove: '50', askCalls: true,
  });
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));

  const e: Record<string, string> = {};
  const num = (key: string, raw: string, min: number, max = Infinity, whole = false) => {
    const n = raw.trim() === '' ? NaN : Number(raw);
    if (!Number.isFinite(n) || n < min || n > max || (whole && !Number.isInteger(n)))
      e[key] = max < Infinity ? `Enter a number from ${min} to ${max}.` : `Enter a ${whole ? 'whole number' : 'number'}, ${min} or more.`;
    return n;
  };
  if (!isAddress(f.wallet.trim())) e.wallet = 'Enter a wallet address: 0x and 40 characters.';
  if (!f.trades && !f.payments && !f.calls) e.kinds = 'Switch on at least one kind of action.';

  const limits: Limits = { trades: null, payments: null, calls: null };
  if (f.trades) {
    limits.trades = { maxPositionPct: num('pos', f.pos, 0.1, 100), maxTradesPerDay: num('perDay', f.perDay, 1, Infinity, true), maxDailyLossPct: num('loss', f.loss, 0.1, 100), assets: f.assets };
    if (!f.assets.length) e.assets = 'Choose at least one asset.';
    const unknown = f.assets.filter((a) => !assets.includes(a));
    if (unknown.length) e.assets = `Not a stock token on this chain: ${unknown.join(', ')}.`;
  }
  if (f.payments) {
    const to = words(f.to);
    limits.payments = { maxPaymentUsd: num('pay', f.pay, 0.01), maxDailyUsd: num('payDay', f.payDay, 0.01), maxPerDay: num('payCount', f.payCount, 1, Infinity, true), tokens: ['USDG'], recipients: to.length ? to : null };
    if (!e.pay && !e.payDay && limits.payments.maxDailyUsd < limits.payments.maxPaymentUsd) e.payDay = 'Must be at least the largest payment.';
    if (!to.every(isAddress)) e.to = 'One of these is not a wallet address.';
  }
  if (f.calls) {
    const list = f.contracts.split('\n').map(words).filter((l) => l.length);
    limits.calls = { contracts: list.map(([address, ...s]) => ({ address, selectors: s.length ? s : null })), maxValueEth: num('eth', f.eth, 0), maxPerDay: num('callCount', f.callCount, 1, Infinity, true) };
    if (!list.length) e.contracts = 'Add at least one contract address.';
    else if (!list.every(([a, ...s]) => isAddress(a) && s.every((x) => /^0x[0-9a-fA-F]{8}$/.test(x)))) e.contracts = 'Use one contract per line, then any function ids such as 0xa9059cbb.';
  }
  const money = f.trades || f.payments;
  if (f.ask && (money || f.calls)) {
    const aboveUsd = money ? num('askAbove', f.askAbove, 0) : null;
    limits.approval = { aboveUsd, calls: f.calls && f.askCalls };
    if (!money && !f.askCalls) e.askCalls = 'Switch this on, or switch approval off.';
    if (!e.askAbove && !f.trades && limits.payments && aboveUsd! >= limits.payments.maxPaymentUsd) e.askAbove = 'Must be below the largest payment.';
  }
  const show = tried ? e : {};
  const numbersOk = !['pos', 'perDay', 'loss', 'pay', 'payDay', 'payCount', 'eth', 'callCount', 'askAbove'].some((k) => e[k]);

  const submit = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    if (Object.keys(e).length) {
      setTried(true);
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    start(f.agent, f.wallet.trim(), limits);
  };

  return (
    <>
      <div className="title"><h1>Set limits</h1></div>
      <form className="form" onSubmit={submit} noValidate>
        <div>
          <section className="panel pad">
            <h2>Agent and wallet</h2>
            <div className="field"><label htmlFor="agent">Agent</label><div className="input"><select id="agent" value={f.agent} onChange={(ev) => set({ agent: ev.target.value })}>{agents.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select></div></div>
            <div className="field"><label htmlFor="wallet">Wallet it acts from</label><div className="input"><input id="wallet" className="mono" placeholder="0x…" spellCheck={false} autoComplete="off" value={f.wallet} aria-invalid={!!show.wallet} aria-describedby="wallet-e" onChange={(ev) => set({ wallet: ev.target.value })} /></div><p id="wallet-e" className={show.wallet ? 'error' : 'hint'}>{show.wallet ?? walletHint}</p></div>
          </section>

          <section className="panel pad">
            <label className="switch"><input type="checkbox" checked={f.trades} onChange={(ev) => set({ trades: ev.target.checked })} /><h2>Trades</h2></label>
            {f.trades && <>
              <div className="fields"><Num label="Largest position" unit="%" value={f.pos} set={(pos) => set({ pos })} error={show.pos} /><Num label="Trades a day" unit="max" value={f.perDay} set={(perDay) => set({ perDay })} error={show.perDay} /><Num label="Daily loss" unit="%" value={f.loss} set={(loss) => set({ loss })} error={show.loss} /></div>
              {assets.length <= 8
                ? <fieldset className="field"><legend>Assets it may buy</legend><div className="chips">{assets.map((a) => <button key={a} type="button" aria-pressed={f.assets.includes(a)} onClick={() => set({ assets: f.assets.includes(a) ? f.assets.filter((x) => x !== a) : [...f.assets, a].sort() })}>{a}</button>)}</div>{show.assets && <p className="error" role="alert">{show.assets}</p>}</fieldset>
                : <div className="field"><label htmlFor="assets">Assets it may buy</label><div className="input"><input id="assets" className="mono" placeholder="AAPL, NVDA" spellCheck={false} autoComplete="off" aria-invalid={!!show.assets} aria-describedby="assets-e" onChange={(ev) => set({ assets: [...new Set(words(ev.target.value.toUpperCase()))] })} /></div><p id="assets-e" className={show.assets ? 'error' : 'hint'}>{show.assets ?? `Ticker symbols. ${assets.length} stock tokens are available.`}</p></div>}
            </>}
          </section>

          <section className="panel pad">
            <label className="switch"><input type="checkbox" checked={f.payments} onChange={(ev) => set({ payments: ev.target.checked })} /><h2>Payments</h2></label>
            {f.payments && <>
              <div className="fields"><Num label="Largest payment" unit="USD" value={f.pay} set={(pay) => set({ pay })} error={show.pay} /><Num label="Daily total" unit="USD" value={f.payDay} set={(payDay) => set({ payDay })} error={show.payDay} /><Num label="Payments a day" unit="max" value={f.payCount} set={(payCount) => set({ payCount })} error={show.payCount} /></div>
              <div className="field"><label htmlFor="to">Who it may pay</label><div className="input"><textarea id="to" className="mono" rows={3} spellCheck={false} value={f.to} aria-invalid={!!show.to} aria-describedby="to-e" onChange={(ev) => set({ to: ev.target.value })} /></div><p id="to-e" className={show.to ? 'error' : 'hint'}>{show.to ?? 'One address per line. Leave empty to allow anyone.'}</p></div>
            </>}
          </section>

          <section className="panel pad">
            <label className="switch"><input type="checkbox" checked={f.calls} onChange={(ev) => set({ calls: ev.target.checked })} /><h2>App calls</h2></label>
            {f.calls && <>
              <div className="field"><label htmlFor="contracts">Contracts it may call</label><div className="input"><textarea id="contracts" className="mono" rows={3} spellCheck={false} value={f.contracts} aria-invalid={!!show.contracts} aria-describedby="contracts-e" onChange={(ev) => set({ contracts: ev.target.value })} /></div><p id="contracts-e" className={show.contracts ? 'error' : 'hint'}>{show.contracts ?? 'One per line. Add function ids after an address to allow only those.'}</p></div>
              <div className="fields"><Num label="ETH per call" unit="ETH" value={f.eth} set={(eth) => set({ eth })} error={show.eth} /><Num label="Calls a day" unit="max" value={f.callCount} set={(callCount) => set({ callCount })} error={show.callCount} /></div>
            </>}
          </section>

          <section className="panel pad">
            <label className="switch"><input type="checkbox" checked={f.ask} onChange={(ev) => set({ ask: ev.target.checked })} /><h2>Your approval</h2></label>
            {f.ask && <>
              <p>These wait for you, up to an hour, even when they are inside the limits.</p>
              {money && <div className="fields"><Num label={f.trades && f.payments ? 'Trades and payments above' : f.trades ? 'Trades above' : 'Payments above'} unit="USD" value={f.askAbove} set={(askAbove) => set({ askAbove })} error={show.askAbove} /></div>}
              {f.calls && <label className="switch after"><input type="checkbox" role="switch" checked={f.askCalls} aria-invalid={!!show.askCalls} onChange={(ev) => set({ askCalls: ev.target.checked })} /><span>Every app call</span></label>}
              {show.askCalls && <p className="error" role="alert">{show.askCalls}</p>}
              {!money && !f.calls && <p className="hint">Switch on a kind of action first.</p>}
            </>}
          </section>
        </div>
        <aside className="panel pad summary">
          <h2>{agents.find((a) => a.id === f.agent)?.label}</h2>
          {numbersOk ? <LimitList limits={limits} /> : <p className="muted">Fix the highlighted numbers to see the summary.</p>}
          {show.kinds && <p className="error" role="alert">{show.kinds}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn" type="submit" disabled={busy} onClick={() => setTried(true)}>{busy ? 'Starting' : 'Start guard'}</button>
          <p className="hint">Limits are locked once the guard starts.</p>
        </aside>
      </form>
    </>
  );
}
