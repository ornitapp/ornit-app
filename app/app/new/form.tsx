'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { GuardForm, type Choice } from '@/components/GuardForm';
import type { Limits } from '@/lib/engine';
import { accountsOf, findWallets, sign, walletError } from '@/lib/wallet';
import { startGuard, startProof } from '../actions';

export function NewGuard({ agents, assets }: { agents: Choice[]; assets: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [manual, setManual] = useState<{ message: string; limits: Limits } | null>(null);
  const [pasted, setPasted] = useState('');

  const finish = async (limits: Limits, message: string, signature: string) => {
    const r = await startGuard(limits, message, signature);
    if (r.error !== null) setError(r.error); else router.push(`/app/guards/${r.id}`);
  };
  const start = async (versionId: string, wallet: string, limits: Limits) => {
    setBusy(true); setError(''); setManual(null); setPasted('');
    try {
      const proof = await startProof(versionId, wallet);
      if (proof.error !== null) { setError(proof.error); return; }
      for (const w of await findWallets()) {
        const account = (await accountsOf(w).catch(() => [])).find((a) => a.toLowerCase() === wallet.toLowerCase());
        if (account) { await finish(limits, proof.message, await sign(w, account, proof.message)); return; }
      }
      setManual({ message: proof.message, limits }); // The agent's wallet is often not in the browser.
    } catch (e) { setError(walletError(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <GuardForm agents={agents} assets={assets} walletHint="You sign one message with this wallet to prove it is yours." busy={busy} error={manual ? "" : error} start={start} />
      {manual && (
        <section className="panel pad after" aria-labelledby="manual">
          <h2 id="manual">Sign with the agent’s wallet</h2>
          <p>That wallet isn’t in this browser. Sign this exact message where its key lives, for example with <code>cast wallet sign</code>, and paste the result. It works for 10 minutes. Never paste the private key.</p>
          <pre className="message" tabIndex={0}>{manual.message}</pre>
          <button className="link plain" onClick={() => navigator.clipboard.writeText(manual.message)}>Copy message</button>
          <div className="field"><label htmlFor="signature">Signature</label><div className="input"><textarea id="signature" className="mono" rows={3} placeholder="0x…" spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)} /></div></div>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn after" disabled={busy || !pasted.trim()} onClick={async () => { setBusy(true); setError(''); try { await finish(manual.limits, manual.message, pasted.trim()); } finally { setBusy(false); } }}>Start guard</button>
        </section>
      )}
    </>
  );
}
