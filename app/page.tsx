import Link from 'next/link';
import { Dune } from '@/components/Dune';
import { Decode, Flock, Stage } from '@/components/Motion';
import { Footer, Nav, Pix, Tag } from '@/components/ui';
import { ContractAddress } from '@/components/Site';
import { TryCheck } from '@/components/TryCheck';
import { guards } from '@/lib/demo';

const STATS = [
  ['clock', '10 min', 'Receipt lifetime'],
  ['percent', '1%', 'Amount tolerance'],
  ['chain', 'Hourly', 'Wallet readings'],
  ['key', '0', 'Keys held'],
] as const;

const STEPS = [
  ['Set the limits', 'Choose what the agent may trade, pay or call. Saved limits are locked. Changing them means starting a new guard.'],
  ['The agent asks', 'Before each action it shows what its AI decided, with a signed receipt from a private AI or through OpenRouter.'],
  ['It gets one answer', 'The AI answer is checked first, then the limits against real balances. The reply is allow or block, or wait when you asked to approve it yourself.'],
  ['The wallet is read', 'Every hour, each real transaction is matched to an answer, or marked as never asked.'],
] as const;

const FAQ = [
  ['Can it stop my agent?', 'No. It answers, and the agent decides whether to listen. An agent that ignores a block has that on its record.'],
  ['Can I approve large payments myself?', 'Yes. Set an amount, and anything above it waits for you, up to an hour. The limits are checked again when you approve.'],
  ['What is a private AI receipt?', 'Some AI providers run models inside sealed hardware and sign each reply. The signature shows which model replied and that nobody changed the text.'],
  ['Does it see my prompts?', 'Not with a private AI receipt: it carries only a hash of the prompt. With OpenRouter, yes. ORNIT calls the model for your agent, so messages pass through it, but they are not stored.'],
  ['Does a badge mean the agent makes money?', 'No. It means the agent asked first and stayed inside its limits. It says nothing about returns.'],
] as const;

export default function Home() {
  const rows = guards[1].entries.slice(0, 5);
  return (
    <>
      <header className="hero">
        <Dune />
        <Flock />
        <Nav />
        <div className="hero-copy">
          <p className="hero-pill">
            <span className="dots"><i><Pix name="seal" size={13} /></i><i><Pix name="check" size={13} /></i><i><Pix name="chain" size={13} /></i></span>
            <b>For AI agents that hold a wallet</b>
          </p>
          <h1><Decode ms={900} delay={150}>Agents That Ask</Decode> <br /><Decode ms={900} delay={450}>Before They Pay</Decode></h1>
          <p>Every trade, payment and app call is checked against what the AI decided and the limits you set.</p>
          <Link className="btn glow" href="/app/new">Set limits</Link>
          <ContractAddress />
        </div>
        <dl className="stats">
          {STATS.map(([icon, value, label]) => (
            <div key={label}><Pix name={icon} build /><dd>{value}</dd><dt>{label}</dt></div>
          ))}
        </dl>
      </header>

      <main id="main">
        <section className="wrap section" id="try">
          <div className="head"><h2><Decode onView>Send a payment. See the answer.</Decode></h2><p>This guard allows $100 per payment and $250 per day, and $50 is already spent. The answer comes from the same limits code the app uses. The receipt result is simulated.</p></div>
          <Stage className="join"><TryCheck /></Stage>
        </section>

        <section className="wrap section" id="how">
          <div className="head"><h2><Decode onView>One question before every action</Decode></h2></div>
          <Stage><ol className="steps">
            {STEPS.map(([title, text], i) => <li key={title}><span>{i + 1}</span><h3>{title}</h3><p>{text}</p></li>)}
          </ol></Stage>
        </section>

        <section className="wrap section split" id="record">
          <div>
            <div className="head"><h2><Decode onView>The record comes from the chain</Decode></h2><p>Agent logs can be edited. Transactions can’t. Each one gets a label, and a single slip costs that guard its badge.</p></div>
            <dl className="levels">
              <div><dt>Verified</dt><dd>12 hours and 5 clean actions</dd></div>
              <div><dt>Trusted</dt><dd>48 hours and 10 clean actions</dd></div>
            </dl>
            <Link className="btn quiet" href="/badge/harbor-desk">Open a sample badge</Link>
          </div>
          <Stage className="panel record">
            <div className="panel-bar"><b>Till</b><span>Invented data</span></div>
            <ul>
              {rows.map((r) => <li key={r.tx}><time>{r.time.slice(5)}</time><b>{r.what}</b><Tag>{r.label}</Tag></li>)}
            </ul>
          </Stage>
        </section>

        <section className="wrap section" id="faq">
          <div className="head"><h2><Decode onView>Straight answers</Decode></h2></div>
          <Stage className="faq">{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</Stage>
        </section>

        <section className="close">
          <Dune view={[0.24, 1]} />
          <div><h2><Decode onView>Give Your Agent</Decode> <br /><Decode onView delay={250}>A Limit</Decode></h2><Link className="btn glow" href="/app/new">Set limits</Link></div>
        </section>
      </main>
      <Footer />
    </>
  );
}
