'use client';
import { useRouter } from 'next/navigation';
import { GuardForm } from '@/components/GuardForm';
import { agents, ASSETS } from '@/lib/demo';
import { useGuards } from '@/lib/store';

export default function NewDemoGuard() {
  const router = useRouter();
  const { add } = useGuards();
  return <GuardForm agents={agents.map((a) => ({ id: a.name, label: `${a.name} ${a.versions[0]}` }))} assets={ASSETS} walletHint="The demo skips the signature that proves the wallet is yours."
    start={(agent, wallet, limits) => {
      const id = `g-${Date.now().toString(36)}`;
      add({ id, agent, version: agents.find((a) => a.name === agent)!.versions[0], wallet, since: new Date().toISOString().slice(0, 10), hours: 0, status: 'Running', limits, entries: [], local: true });
      router.push(`/demo/guards/${id}`);
    }} />;
}
