// Robinhood Chain (4663): prices, balances and wallet transactions.
import { createPublicClient, erc20Abi, formatEther, formatUnits, http, parseAbiItem, type Address, type Hex } from 'viem';
import type { Action } from '../engine.ts';
import { Unavailable } from './errors.ts';

export const CHAIN_ID = 4663;
const USDG: Address = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
const MULTICALL: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';
const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
const APPROVE = '0x095ea7b3';

export const client = createPublicClient({
  chain: {
    id: CHAIN_ID, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [process.env.RPC_URL || 'https://rpc.mainnet.chain.robinhood.com'] } },
    contracts: { multicall3: { address: MULTICALL } },
  },
  transport: http(undefined, { timeout: 12_000, retryCount: 4, retryDelay: 300 }),
});

export async function onChain<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (e) {
    if (e instanceof Unavailable) throw e;
    console.error('chain', (e as Error).message);
    throw new Unavailable('chain_unavailable', 'Could not read the wallet from the chain.');
  }
}

export type Token = { symbol: string; address: string; decimals: number; price: number; halted: boolean };
export type Market = { bySymbol: Map<string, Token>; byAddress: Map<string, Token> };
let market: { at: number; value: Market } | null = null;

/** Mid price per token from Robinhood's official API, already adjusted for the multiplier. */
export async function getMarket(): Promise<Market> {
  if (market && Date.now() - market.at < 15_000) return market.value;
  return onChain(async () => {
    const load = async () => {
      const r = await fetch('https://api.robinhood.com/rhj/prices', { cache: 'no-store', signal: AbortSignal.timeout(8_000) });
      if (!r.ok) throw new Error(`prices HTTP ${r.status}`);
      return (await r.json()) as { quotes: any[] };
    };
    const again = () => new Promise((r) => setTimeout(r, 400)).then(load);
    const { quotes } = await load().catch(again).catch(again);
    const tokens: Token[] = [{ symbol: 'USDG', address: USDG.toLowerCase(), decimals: 6, price: 1, halted: false }];
    for (const q of quotes) {
      const address = q.deployments?.find((d: any) => d.chainId === CHAIN_ID)?.contractAddress?.toLowerCase();
      const price = (Number(q.tokenBid) + Number(q.tokenAsk)) / 2;
      if (address && price > 0) tokens.push({ symbol: q.tokenSymbol, address, decimals: 18, price, halted: !!q.isTradingHalt });
    }
    if (tokens.length < 2) throw new Error('no prices');
    const value = { bySymbol: new Map(tokens.map((t) => [t.symbol, t])), byAddress: new Map(tokens.map((t) => [t.address, t])) };
    market = { at: Date.now(), value };
    return value;
  });
}

export async function getHoldings(wallet: string, m: Market, blockNumber?: bigint) {
  const tokens = [...m.bySymbol.values()];
  const raw = await onChain(() => client.multicall({
    allowFailure: false, blockNumber,
    contracts: tokens.map((t) => ({ address: t.address as Address, abi: erc20Abi, functionName: 'balanceOf', args: [wallet as Address] }) as const),
  }));
  const holdings: Record<string, number> = {};
  let equityUsd = 0;
  tokens.forEach((t, i) => {
    const n = Number(formatUnits(raw[i] as bigint, t.decimals));
    if (n > 0) { holdings[t.symbol] = n; equityUsd += n * t.price; }
  });
  return { holdings, equityUsd };
}

export type Seen = { hash: string; at: Date; what: string; usd: number; flowUsd: number } & ({ kind: 'action'; action: Action } | { kind: 'unread' } | { kind: 'flow' });
export type RawTx = { hash: string; from: string; to: string | null; input: string; valueEth: number; ok: boolean; at: Date; transfers: { token: string; from: string; to: string; value: bigint }[] };

const amount = (n: number) => String(+n.toFixed(6));
export const describe = (a: Action) =>
  a.action === 'trade' ? `${a.side === 'buy' ? 'Buy' : 'Sell'} ${amount(a.quantity)} ${a.asset}`
  : a.action === 'payment' ? `Pay ${amount(a.amount)} ${a.token}`
  : `Call ${a.contract.slice(0, 6)}…${a.contract.slice(-4)}`;

/** Works out what one transaction did to the wallet. null: not an action. */
export function classify(tx: RawTx, walletAddress: string, m: Market): Seen | null {
  const wallet = walletAddress.toLowerCase();
  if (!tx.ok) return null;
  const own = tx.from.toLowerCase() === wallet;
  const target = tx.to?.toLowerCase() ?? null;
  const delta = new Map<Token, number>();
  const paid = new Set<string>();
  for (const t of tx.transfers) {
    const token = m.byAddress.get(t.token.toLowerCase());
    const from = t.from.toLowerCase(), to = t.to.toLowerCase();
    if (!token || t.value === 0n || from === to || (from !== wallet && to !== wallet)) continue;
    const n = Number(formatUnits(t.value, token.decimals));
    delta.set(token, (delta.get(token) ?? 0) + (to === wallet ? n : -n));
    if (from === wallet) paid.add(to);
  }
  const moved = [...delta].filter(([, n]) => Math.abs(n) > 1e-9);
  const flowUsd = moved.reduce((sum, [t, n]) => sum + n * t.price, 0);
  const base = { hash: tx.hash, at: tx.at, flowUsd, usd: 0 };
  const act = (action: Action, usd: number, flow = flowUsd): Seen => ({ ...base, kind: 'action', action, what: describe(action), usd, flowUsd: flow });
  const unread = (what: string): Seen => ({ ...base, kind: 'unread', what });

  const stocks = moved.filter(([t]) => t.symbol !== 'USDG');
  const usdg = moved.find(([t]) => t.symbol === 'USDG')?.[1] ?? 0;
  if (stocks.length === 1 && usdg !== 0 && Math.sign(stocks[0][1]) !== Math.sign(usdg)) {
    const [token, n] = stocks[0];
    return act({ action: 'trade', side: n > 0 ? 'buy' : 'sell', asset: token.symbol, quantity: Math.abs(n) }, Math.abs(usdg), 0);
  }
  const out = moved.filter(([, n]) => n < 0);
  if (!own && !out.length) return moved.length ? { ...base, kind: 'flow', what: 'Deposit' } : null;
  if (out.length > 1 || (out.length && moved.length > 1)) return unread('Several tokens moved');
  if (out.length && (!own || (target && m.byAddress.has(target)))) {
    if (paid.size !== 1) return unread('Several payments at once');
    const [token, n] = out[0];
    return act({ action: 'payment', token: token.symbol, amount: -n, to: [...paid][0] }, -n * token.price);
  }
  // Everything from here on was sent by the wallet itself.
  if (!target) return unread('Contract created');
  if (tx.input === '0x') return tx.valueEth > 0 ? unread(`${amount(tx.valueEth)} ETH sent`) : null;
  const selector = tx.input.slice(0, 10).toLowerCase();
  if (selector === APPROVE && m.byAddress.has(target)) return null;
  return act({ action: 'contract-call', contract: target, selector, valueEth: tx.valueEth }, 0);
}

async function pool<A, B>(items: A[], size: number, work: (item: A) => Promise<B>): Promise<B[]> {
  const out: B[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await work(items[i]); }
  }));
  return out;
}

export async function head() {
  return onChain(async () => {
    // Two blocks behind the tip, so every RPC node already has it.
    const block = await client.getBlock({ blockNumber: (await client.getBlockNumber({ cacheTime: 0 })) - 2n });
    return { block: block.number, at: new Date(Number(block.timestamp) * 1000) };
  });
}
export const nonceAt = (wallet: string, blockNumber: bigint) => client.getTransactionCount({ address: wallet as Address, blockNumber });

const SPAN = 30_000n; // log range limit of the public RPC
const MAX_SEARCH = 40;

/** Every wallet transaction in (fromBlock, toBlock], in time order. */
export async function observe(wallet: string, fromBlock: bigint, fromNonce: number, toBlock: bigint, m: Market) {
  return onChain(async () => {
    const address = [...m.byAddress.keys()] as Address[];
    const spans: [bigint, bigint][] = [];
    for (let a = fromBlock + 1n; a <= toBlock; a += SPAN) spans.push([a, a + SPAN - 1n < toBlock ? a + SPAN - 1n : toBlock]);
    const [toNonce, logs] = await Promise.all([
      nonceAt(wallet, toBlock),
      pool(spans.flatMap(([a, b]) => [{ a, b, args: { from: wallet as Address } }, { a, b, args: { to: wallet as Address } }]), 6,
        ({ a, b, args }) => client.getLogs({ address, event: TRANSFER, args, fromBlock: a, toBlock: b })),
    ]);
    // Anyone can create a zero-value transfer in this wallet's name, so those are ignored.
    const hashes = new Set<Hex>(logs.flat().filter((l) => l.args.value).map((l) => l.transactionHash));
    const times = new Map<bigint, Promise<Date>>();
    const timeOf = (n: bigint) => {
      if (!times.has(n)) times.set(n, client.getBlock({ blockNumber: n }).then((b) => new Date(Number(b.timestamp) * 1000)));
      return times.get(n)!;
    };
    const load = async (hash: Hex) => {
      const [t, r] = await Promise.all([client.getTransaction({ hash }), client.getTransactionReceipt({ hash })]);
      const transfers: RawTx['transfers'] = r.logs.flatMap((l) => {
        if (l.topics[0] !== '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef' || l.topics.length !== 3) return [];
        return [{ token: l.address, from: `0x${l.topics[1]!.slice(26)}`, to: `0x${l.topics[2]!.slice(26)}`, value: BigInt(l.data) }];
      });
      return { nonce: t.nonce, order: Number(r.blockNumber) * 1e4 + r.transactionIndex, tx: { hash, from: t.from, to: t.to, input: t.input, valueEth: Number(formatEther(t.value)), ok: r.status === 'success', at: await timeOf(r.blockNumber), transfers } };
    };
    const found = await pool([...hashes], 6, load);

    // The nonce counts every transaction the wallet sent. Any not found through logs are searched for block by block.
    const known = new Set(found.filter((f) => f.tx.from.toLowerCase() === wallet.toLowerCase()).map((f) => f.nonce));
    const missing: number[] = [];
    for (let n = fromNonce; n < toNonce; n++) if (!known.has(n)) missing.push(n);
    const lost: number[] = missing.slice(MAX_SEARCH);
    const extra = await pool(missing.slice(0, MAX_SEARCH), 4, async (nonce) => {
      let lo = fromBlock, hi = toBlock;
      try {
        while (hi - lo > 1n) { const mid = (lo + hi) / 2n; if ((await nonceAt(wallet, mid)) > nonce) hi = mid; else lo = mid; }
      } catch (e) {
        // An RPC without an archive drops old state. Say so plainly: this transaction could not be read.
        if (!/state|archive|missing trie/i.test(`${(e as any).details ?? ''} ${(e as Error).message}`)) throw e;
        lost.push(nonce);
        return null;
      }
      const block = await client.getBlock({ blockNumber: hi, includeTransactions: true });
      const t = block.transactions.find((x) => x.from.toLowerCase() === wallet.toLowerCase() && x.nonce === nonce);
      if (!t) { lost.push(nonce); return null; }
      return load(t.hash);
    });
    const seen = [...found, ...extra.filter((x) => x !== null)].sort((a, b) => a.order - b.order).map((f) => classify(f.tx, wallet, m)).filter((s) => s !== null);
    const at = await timeOf(toBlock);
    for (const n of lost) seen.push({ hash: `nonce:${n}`, at, kind: 'unread', what: `Transaction ${n + 1}`, usd: 0, flowUsd: 0 });
    return { seen, toNonce, at };
  });
}
