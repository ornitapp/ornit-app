import type { Metadata } from 'next';
import { Dune } from '@/components/Dune';
import { Nav } from '@/components/ui';
import { getSite, isAdmin } from '@/lib/server/site';
import { AdminLogin, SiteForm } from './form';

export const metadata: Metadata = { title: 'Admin', robots: { index: false, follow: false } };

export default async function Admin() {
  const open = await isAdmin();
  return (
    <div className="app">
      <div className="app-top"><Dune view={[0.02, 0.62]} /></div>
      <Nav />
      <main id="main" className="wrap narrow">
        <div className="title"><h1>Admin</h1></div>
        {open ? <SiteForm saved={await getSite()} /> : <AdminLogin />}
      </main>
    </div>
  );
}
