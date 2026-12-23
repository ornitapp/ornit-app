import type { Metadata } from 'next';
import { Dune } from '@/components/Dune';
import { Nav } from '@/components/ui';

export const metadata: Metadata = { title: 'Demo', robots: { index: false } };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <div className="app-top"><Dune view={[0.02, 0.62]} /></div>
      <Nav area="demo" />
      <main id="main" className="wrap">
        {children}
        <p className="demo-note">Demo. Agents, wallets and transactions are invented. Guards you add stay in this browser.</p>
      </main>
    </div>
  );
}
