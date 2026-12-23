import { SignIn } from '@/components/SignIn';
import { getAccount } from '@/lib/server/auth';
import { listAgents } from '@/lib/server/views';
import { AgentPanel, NewAgent } from './parts';

export default async function Agents() {
  const account = await getAccount();
  if (!account) return <SignIn />;
  const agents = await listAgents(account.id);
  return (
    <>
      <div className="title"><h1>Agents</h1></div>
      <div className="stack">{agents.map((a) => <AgentPanel key={a.id} a={a} />)}<NewAgent /></div>
    </>
  );
}
