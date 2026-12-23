import { SignIn } from '@/components/SignIn';
import { Tag } from '@/components/ui';
import { alertsOf } from '@/lib/server/alerts';
import { getAccount } from '@/lib/server/auth';
import { AlertForm } from './form';

export default async function Alerts() {
  const account = await getAccount();
  if (!account) return <SignIn />;
  const { settings, deliveries } = await alertsOf(account.id);
  return (
    <>
      <div className="title"><h1>Alerts</h1></div>
      <div className="stack">
        <AlertForm saved={settings} />
        {settings && (
          <section className="panel">
            <div className="panel-bar"><h2>Latest alerts</h2><span>Times in UTC</span></div>
            {deliveries.length
              ? <div className="scroll" tabIndex={0} role="region" aria-label="Alerts table"><table><thead><tr><th>Time</th><th>Alert</th><th>Delivery</th><th>Last answer</th></tr></thead><tbody>{deliveries.map((d) => <tr key={d.id}><td className="mono">{d.time}</td><td className="long"><b>{d.text}</b></td><td><Tag>{d.state}</Tag></td><td>{d.status}</td></tr>)}</tbody></table></div>
              : <p className="pad muted">No alerts yet. Send a test to see one here.</p>}
          </section>
        )}
      </div>
    </>
  );
}
