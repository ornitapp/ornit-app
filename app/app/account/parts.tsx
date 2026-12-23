'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { accountsOf, findWallets, sign, walletError } from '@/lib/wallet';
import { leaveAll, removeAccount, startRemoval } from '../actions';

export function SignOutAll() {
  const router = useRouter();
  const [busy, go] = useTransition();
  const [error, setError] = useState('');
  return (
    <>
      <button className="btn quiet after" disabled={busy} onClick={() => go(async () => { const r = await leaveAll(); if (r.error !== null) return setError(r.error); router.push('/app'); router.refresh(); })}>Sign out everywhere</button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

export function DeleteAccount({ wallet }: { wallet: string }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const remove = async () => {
    setBusy(true); setError('');
    try {
      const ask = await startRemoval();
      if (ask.error !== null) return setError(ask.error);
      for (const w of await findWallets()) {
        const account = (await accountsOf(w).catch(() => [])).find((a) => a.toLowerCase() === wallet);
        if (!account) continue;
        const r = await removeAccount(ask.message, await sign(w, account, ask.message));
        if (r.error !== null) return setError(r.error);
        router.push('/'); router.refresh();
        return;
      }
      setError('Choose the wallet of this account in your browser wallet, then try again.');
    } catch (e) { setError(walletError(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <button className="btn quiet danger after" onClick={() => dialog.current?.showModal()}>Delete account</button>
      <dialog ref={dialog} aria-labelledby="delete-title">
        <h2 id="delete-title">Delete this account?</h2>
        <p>Everything ORNIT holds for this wallet is erased. It can’t be undone, so download your data first if you need it.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="tags"><button className="btn quiet" disabled={busy} onClick={() => dialog.current?.close()}>Keep account</button><button className="btn danger" disabled={busy} onClick={remove}>{busy ? 'Check your wallet' : 'Sign and delete'}</button></div>
      </dialog>
    </>
  );
}
