'use client';
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { Secret } from '@/components/Secret';
import { Tag } from '@/components/ui';
import type { LiveAgent } from '@/lib/server/views';
import { addAgent, addKey, addVersion, revokeKey } from '../actions';

function Text({ id, label, value, set, max, placeholder }: { id: string; label: string; value: string; set: (v: string) => void; max: number; placeholder?: string }) {
  return <div className="field"><label htmlFor={id}>{label}</label><div className="input"><input id={id} value={value} maxLength={max} placeholder={placeholder} autoComplete="off" onChange={(e) => set(e.target.value)} /></div></div>;
}

export function NewAgent() {
  const [f, setF] = useState({ name: '', about: '', version: 'v0.1' });
  const [error, setError] = useState('');
  const [busy, go] = useTransition();
  return (
    <form className="panel pad" onSubmit={(e) => { e.preventDefault(); go(async () => { const r = await addAgent(f.name, f.about, f.version); setError(r.error ?? ''); if (r.error === null) setF({ name: '', about: '', version: 'v0.1' }); }); }}>
      <h2>Add an agent</h2>
      <div className="fields">
        <Text id="name" label="Name" value={f.name} max={40} set={(name) => setF({ ...f, name })} />
        <Text id="about" label="What it does" value={f.about} max={200} set={(about) => setF({ ...f, about })} />
        <Text id="version" label="Version" value={f.version} max={20} set={(version) => setF({ ...f, version })} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn after" disabled={busy}>Add agent</button>
    </form>
  );
}

export function AgentPanel({ a }: { a: LiveAgent }) {
  const [key, setKey] = useState('');
  const [version, setVersion] = useState('');
  const [error, setError] = useState('');
  const [busy, go] = useTransition();
  const make = (test: boolean) => go(async () => { const r = await addKey(a.id, test); setError(r.error ?? ''); if (r.error === null) setKey(r.key); });
  return (
    <section className="panel pad" aria-labelledby={`a-${a.id}`}>
      <div className="line"><h2 id={`a-${a.id}`}>{a.name} <small>{a.versions[0]}</small></h2>{a.guards.map((g) => <Link key={g.id} className="link" href={`/app/guards/${g.id}`}>Guard since {g.since}</Link>)}</div>
      {a.about && <p>{a.about}</p>}
      <dl className="facts after">
        {a.keys.map((k) => <div key={k.id}><dt>Key</dt><dd className="line"><span className="tags"><span className="mono">…{k.hint}, made {k.since}</span>{k.test && <Tag>Test</Tag>}</span><button className="link plain" disabled={busy} onClick={() => { if (confirm(`Revoke the key ending in ${k.hint}? The agent using it can no longer ask.`)) go(async () => setError((await revokeKey(k.id)).error ?? '')); }}>Revoke</button></dd></div>)}
      </dl>
      {key && <Secret name={key.includes('_test_') ? 'test key' : 'key'} value={key} />}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="tags after">
        <button className="btn quiet" disabled={busy} onClick={() => make(false)}>Create key</button>
        <button className="btn quiet" disabled={busy} onClick={() => make(true)}>Create test key</button>
        <form className="tags" onSubmit={(e) => { e.preventDefault(); go(async () => { const r = await addVersion(a.id, version); setError(r.error ?? ''); if (r.error === null) setVersion(''); }); }}>
          <div className="input"><input aria-label={`New version of ${a.name}`} placeholder="v0.2" maxLength={20} value={version} onChange={(e) => setVersion(e.target.value)} /></div>
          <button className="btn quiet" disabled={busy}>Add version</button>
        </form>
      </div>
    </section>
  );
}
