'use client';
// Wallet browser (EIP-6963, dengan window.ethereum sebagai cadangan).
import { toHex } from 'viem';

type Provider = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> };
export type Wallet = { name: string; provider: Provider };

export async function findWallets(): Promise<Wallet[]> {
  const found = new Map<string, Wallet>();
  const hear = (e: Event) => { const { info, provider } = (e as CustomEvent).detail; found.set(info.uuid, { name: info.name, provider }); };
  addEventListener('eip6963:announceProvider', hear);
  dispatchEvent(new Event('eip6963:requestProvider'));
  await new Promise((r) => setTimeout(r, 150));
  removeEventListener('eip6963:announceProvider', hear);
  const legacy = (window as unknown as { ethereum?: Provider }).ethereum;
  if (!found.size && legacy) found.set('legacy', { name: 'Browser wallet', provider: legacy });
  return [...found.values()];
}
export const accountsOf = async (w: Wallet) => (await w.provider.request({ method: 'eth_requestAccounts' })) as `0x${string}`[];
export const sign = async (w: Wallet, address: string, message: string) => (await w.provider.request({ method: 'personal_sign', params: [toHex(message), address] })) as string;
export const walletError = (e: unknown) => ((e as { code?: number })?.code === 4001 ? 'You closed the wallet request.' : 'The wallet did not answer. Open it and try again.');
