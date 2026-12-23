import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BadgeRules, LimitList, Stats } from '@/components/Record';
import { Dune } from '@/components/Dune';
import { Decode } from '@/components/Motion';
import { Footer, Nav } from '@/components/ui';
import { badgeOf, guards } from '@/lib/demo';
import { publicGuard } from '@/lib/server/views';

type Props = { params: Promise<{ id: string }> };
const find = async ({ params }: Props) => { const { id } = await params; const demo = guards.find((g) => g.id === id); return { g: demo ?? (await publicGuard(id)), demo: !!demo }; };

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { g } = await find(props);
  return { title: g ? `${g.agent} ${g.version}` : 'Badge', robots: { index: false } };
}

export default async function BadgePage(props: Props) {
  const { g, demo } = await find(props);
  if (!g) notFound();
  return (
    <div className="badge-page">
      <header className="badge-top"><Dune view={[0.08, 0.9]} /><Nav /><div><p>{g.agent} {g.version}</p><h1><Decode ms={900}>{badgeOf(g)}</Decode></h1><p className="mono wallet">{g.wallet}</p></div></header>
      <main id="main" className="wrap">
        <Stats g={g} />
        <div className="two">
          <section className="panel pad"><h2>Limits it agreed to</h2><LimitList limits={g.limits} /></section>
          <section className="panel pad"><h2>What was met</h2><BadgeRules g={g} /></section>
        </div>
        <p className="demo-note">{demo && 'Sample page with an invented agent. '}A badge shows the agent asked first and kept its limits. It says nothing about profit.</p>
      </main>
      <Footer />
    </div>
  );
}
