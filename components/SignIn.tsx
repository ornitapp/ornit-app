'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { getAddress } from 'viem';
import { createSiweMessage } from 'viem/siwe';
import { enter, getNonce, leave } from '@/app/app/actions';
import { accountsOf, findWallets, sign, walletError, type Wallet } from '@/lib/wallet';
import { brand } from '@/lib/brand';

export function SignIn() {
  const router = useRouter();
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const use = async (w: Wallet) => {
    setBusy(true); setError('');
    try {
      const [account] = await accountsOf(w);
      const fresh = await getNonce();
      if (fresh.error !== null) { setError(fresh.error); return; }
      const message = createSiweMessage({ address: getAddress(account), chainId: 4663, domain: location.host, uri: location.origin, version: '1', nonce: fresh.nonce, issuedAt: new Date(), statement: `Sign in to ${brand.name}. This costs nothing and moves nothing.` });
      const done = await enter(message, await sign(w, account, message));
      if (done.error !== null) setError(done.error); else router.refresh();
    } catch (e) { setError(walletError(e)); } finally { setBusy(false); }
  };
  const begin = async () => {
    setError('');
    const list = await findWallets();
    if (list.length === 1) return use(list[0]);
    setWallets(list);
    if (!list.length) setError('No wallet found in this browser. Install one, such as MetaMask, then reload.');
  };
  return (
    <div className="empty">
      <h1>Sign in with your wallet</h1>
      <p>You sign one message. It costs nothing and gives no access to funds.</p>
      <div className="tags">
        {wallets.length > 1 ? wallets.map((w) => <button key={w.name} className="btn" disabled={busy} onClick={() => use(w)}>{w.name}</button>) : <button className="btn" disabled={busy} onClick={begin}>{busy ? 'Check your wallet' : 'Sign in'}</button>}
        <Link className="btn quiet" href="/demo">Open demo</Link>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
export function SignOut() {
  const router = useRouter();
  return <button className="link plain" onClick={async () => { await leave(); router.push('/app'); router.refresh(); }}>Sign out</button>;
}
