import type { Metadata } from 'next';
import { SignIn } from '@/components/SignIn';
import { accountInfo } from '@/lib/server/account';
import { getAccount } from '@/lib/server/auth';
import { DeleteAccount, SignOutAll } from './parts';

export const metadata: Metadata = { title: 'Account' };

export default async function Account() {
  const account = await getAccount();
  if (!account) return <SignIn />;
  const info = await accountInfo(account.id);
  return (
    <>
      <div className="title"><h1>Account</h1></div>
      <div className="stack">
        <section className="panel pad">
          <h2>Sign-in</h2>
          <dl className="facts after">
            <div><dt>Wallet</dt><dd className="mono wallet">{account.wallet}</dd></div>
            <div><dt>Since</dt><dd>{info.since}</dd></div>
            <div><dt>Signed in on</dt><dd>{info.sessions} {info.sessions === 1 ? 'browser' : 'browsers'}</dd></div>
          </dl>
          <SignOutAll />
        </section>
        <section className="panel pad">
          <h2>Your data</h2>
          <p>One JSON file with your {info.agents} {info.agents === 1 ? 'agent' : 'agents'}, {info.guards} {info.guards === 1 ? 'guard' : 'guards'}, every check, transaction and alert. Keys and secrets are left out.</p>
          <a className="btn quiet after" href="/app/account/export" download>Download my data</a>
        </section>
        <section className="panel pad">
          <h2>Delete account</h2>
          <p>Removes your agents, keys, guards, records and badges for good. {info.running > 0 && `${info.running} running ${info.running === 1 ? 'guard stops' : 'guards stop'} answering. `}You sign one message to confirm.</p>
          <DeleteAccount wallet={account.wallet} />
        </section>
      </div>
    </>
  );
}
