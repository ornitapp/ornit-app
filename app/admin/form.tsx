'use client';
import { useState, useTransition } from 'react';
import type { Site } from '@/lib/server/site';
import { enterAdmin, leaveAdmin, updateSite } from './actions';

export function AdminLogin() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, go] = useTransition();
  return (
    <form className="panel pad" onSubmit={(e) => { e.preventDefault(); go(async () => { const r = await enterAdmin(password); setError(r.error ?? ''); }); }}>
      <h2>Sign in</h2>
      <div className="field"><label htmlFor="password">Password</label><div className="input"><input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div></div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn after" disabled={busy}>Sign in</button>
    </form>
  );
}

const FIELDS = [
  ['ca', 'Contract address (CA)', '0x…', 'Shown on the home page.'],
  ['x', 'X', 'https://x.com/name', 'Top right on every page.'],
  ['github', 'GitHub', 'https://github.com/name', 'Top right on every page.'],
] as const;
export function SiteForm({ saved }: { saved: Site }) {
  const [site, setSite] = useState(saved);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, go] = useTransition();
  return (
    <form className="panel pad" onSubmit={(e) => { e.preventDefault(); go(async () => { setNote(''); const r = await updateSite(site); setError(r.error ?? ''); if (r.error === null) { setSite(r.site); setNote('Saved. The site shows it now.'); } }); }}>
      <h2>Links and CA</h2>
      <p>Leave a field empty to hide it from the site.</p>
      {FIELDS.map(([key, label, placeholder, hint]) => (
        <div className="field" key={key}><label htmlFor={key}>{label}</label><div className="input"><input id={key} className={key === 'ca' ? 'mono' : undefined} placeholder={placeholder} spellCheck={false} autoComplete="off" aria-describedby={`${key}-h`} value={site[key]} onChange={(e) => setSite({ ...site, [key]: e.target.value })} /></div><p className="hint" id={`${key}-h`}>{hint}</p></div>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      {note && <p className="hint" role="status">{note}</p>}
      <div className="tags after"><button className="btn" disabled={busy}>Save</button><button type="button" className="btn quiet" disabled={busy} onClick={() => go(async () => { await leaveAdmin(); })}>Sign out</button></div>
    </form>
  );
}
