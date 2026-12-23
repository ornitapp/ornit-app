'use client';
import { useState, useTransition } from 'react';
import { Secret } from '@/components/Secret';
import type { AlertSettings } from '@/lib/server/alerts';
import { removeAlerts, renewSecret, setAlerts, testAlert } from '../actions';

export function AlertForm({ saved }: { saved: AlertSettings }) {
  const [url, setUrl] = useState(saved?.url ?? '');
  const [onBlock, setOnBlock] = useState(saved?.onBlock ?? true);
  const [onApproval, setOnApproval] = useState(saved?.onApproval ?? true);
  const [onAction, setOnAction] = useState(saved?.onAction ?? true);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, go] = useTransition();
  const run = (work: () => Promise<string | null>) => go(async () => { setNote(''); setError((await work()) ?? ''); });
  const changed = !saved || url.trim() !== saved.url || onBlock !== saved.onBlock || onApproval !== saved.onApproval || onAction !== saved.onAction;
  return (
    <form className="panel pad" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await setAlerts(url, { onBlock, onApproval, onAction }); if (r.error === null) { if (r.secret) setSecret(r.secret); setNote('Saved.'); } return r.error; }); }}>
      <h2>Webhook</h2>
      <p>We send a message to this address when something needs you.</p>
      <div className="field"><label htmlFor="hook">Address</label><div className="input"><input id="hook" type="url" required maxLength={500} placeholder="https://" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} /></div></div>
      <div className="after">
        <label className="switch"><input type="checkbox" role="switch" checked={onBlock} onChange={(e) => setOnBlock(e.target.checked)} /><span>A check is blocked</span></label>
        <label className="switch"><input type="checkbox" role="switch" checked={onApproval} onChange={(e) => setOnApproval(e.target.checked)} /><span>An action needs your approval</span></label>
        <label className="switch"><input type="checkbox" role="switch" checked={onAction} onChange={(e) => setOnAction(e.target.checked)} /><span>A transaction was not checked, not approved, sent after a block, or can’t be read</span></label>
      </div>
      {secret && <Secret name="signing secret" value={secret} />}
      {error && <p className="error" role="alert">{error}</p>}
      {note && <p className="hint" role="status">{note}</p>}
      <div className="tags after">
        <button className="btn" disabled={busy || !changed}>Save</button>
        {saved && <>
          <button type="button" className="btn quiet" disabled={busy || changed} onClick={() => run(async () => { const r = await testAlert(); if (r.error !== null) return r.error; if (!r.sent.ok) return `The test did not arrive: ${r.sent.status}.`; setNote(`Test delivered: ${r.sent.status}.`); return null; })}>Send a test</button>
          <button type="button" className="btn quiet" disabled={busy} onClick={() => { if (confirm('Make a new signing secret? The old one stops working right away.')) run(async () => { const r = await renewSecret(); if (r.error === null) setSecret(r.secret); return r.error; }); }}>New secret</button>
          <button type="button" className="link plain" disabled={busy} onClick={() => { if (confirm('Remove this webhook and its alert list?')) run(async () => { const r = await removeAlerts(); if (r.error === null) { setUrl(''); setSecret(''); } return r.error; }); }}>Remove</button>
        </>}
      </div>
    </form>
  );
}
