import type { Metadata } from 'next';
import { Dune } from '@/components/Dune';
import { SignOut } from '@/components/SignIn';
import { Nav } from '@/components/ui';
import { short } from '@/lib/demo';
import { getAccount } from '@/lib/server/auth';

export const metadata: Metadata = { title: 'App', robots: { index: false } };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const account = await getAccount();
  return (
    <div className="app">
      <div className="app-top"><Dune view={[0.02, 0.62]} /></div>
      <Nav area="app" />
      <main id="main" className="wrap">
        {children}
        {account && <p className="demo-note">Signed in as <span className="mono">{short(account.wallet)}</span>. <SignOut /></p>}
      </main>
    </div>
  );
}
