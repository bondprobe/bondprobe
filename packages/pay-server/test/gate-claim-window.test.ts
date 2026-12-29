// A gated request must finish inside one in-progress claim. Past IN_PROGRESS_TTL_MS the same payment is
// reclaimed as a new payment, so the handler would run a second time for one payment.
import { describe, expect, it, vi } from 'vitest';
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from '@x402/core/http';
import { ledgerClaim, memoryX402Ledger, IN_PROGRESS_TTL_MS } from '@bondprobe/pay-server/x402';
import { createPaymentGate, SOLANA_MAINNET, USDC_MAINNET } from '@bondprobe/pay-server/gate';
import { BASE_MAINNET, createEvmPaymentGate, evmRecheckBudgetMs, rpcEvmChain } from '@bondprobe/pay-server/evm';
import type { ChainReader } from '@bondprobe/pay-server/chain';

describe('in-progress claim window', () => {
  it('a duplicate is refused inside the window and claimed as new past it', () => {
    const at = { state: 'in_progress', at: 0 } as const;
    expect(ledgerClaim(at, IN_PROGRESS_TTL_MS - 1).result).toEqual({ ok: false, state: 'in_progress' });
    expect(ledgerClaim(at, IN_PROGRESS_TTL_MS).result).toEqual({ ok: true, state: 'new' });
  });

  it('a settle_unknown claim keeps the earlier attempt, a stale in_progress does not', () => {
    expect(ledgerClaim({ state: 'settle_unknown', at: 0, tx: 'TX1' }, 300_000).result).toEqual({ ok: true, state: 'settle_unknown', since: 0, tx: 'TX1' });
    // the stale claim loses both the time and the transaction of the attempt that may already be on chain
    expect(ledgerClaim({ state: 'in_progress', at: 0 }, 300_000).result).toEqual({ ok: true, state: 'new' });
  });

  it('release and fulfill carry no claim owner, so a duplicate overwrites the original claim', async () => {
    const L = memoryX402Ledger();
    expect(await L.claim('k', 0)).toEqual({ ok: true, state: 'new' });                       // worker A
    expect(await L.claim('k', IN_PROGRESS_TTL_MS + 1)).toEqual({ ok: true, state: 'new' });  // worker B, A still running
    await L.release('k');                                                                     // B gives up
    expect(await L.claim('k', IN_PROGRESS_TTL_MS + 2)).toEqual({ ok: true, state: 'new' });  // A's claim went with it
  });

  const gate = (handlerTimeoutMs: number | undefined, warn: (m: string) => void) => createPaymentGate({
    network: SOLANA_MAINNET, payTo: 'So11111111111111111111111111111111111111112', priceUsd: 0.01, usdc: USDC_MAINNET,
    facilitators: [{ name: 'f', url: 'https://example.invalid', assets: ['USDC'] }],
    chain: {} as ChainReader, warn, ...(handlerTimeoutMs === undefined ? {} : { handlerTimeoutMs }),
  });

  it('createPaymentGate warns when a request can outlive one claim, and stays quiet by default', () => {
    const quiet: string[] = [];
    gate(undefined, (m) => quiet.push(m));
    expect(quiet.filter((m) => m.includes('replay-protection window'))).toEqual([]);

    const loud: string[] = [];
    gate(150_000, (m) => loud.push(m));
    expect(loud.filter((m) => m.includes('replay-protection window'))).toHaveLength(1);
  });
});

describe('Base gate: the on-chain decision stays inside one claim', () => {
  it('handler plus recheck budget never reaches the replay-protection window', () => {
    for (const h of [undefined, 1_000, 40_000, 90_000, 110_000, 150_000, 600_000]) {
      const handler = h ?? 40_000;
      const budget = evmRecheckBudgetMs(h);
      expect(budget, `handlerTimeoutMs=${handler}`).toBeGreaterThanOrEqual(5_000);
      // either the pair fits inside the window, or the handler alone already exceeds it (createPaymentGate warns there)
      expect(handler + budget < IN_PROGRESS_TTL_MS || handler + 5_000 >= IN_PROGRESS_TTL_MS, `handlerTimeoutMs=${handler}`).toBe(true);
    }
    expect(evmRecheckBudgetMs()).toBe(IN_PROGRESS_TTL_MS - 40_000 - 10_000);
  });

  it('one authorizationPaid decision costs about 20 RPC round trips, so it must be bounded', async () => {
    const calls: string[] = [];
    const f = (async (_u: string, init: { body: string }) => {
      const { method } = JSON.parse(init.body) as { method: string };
      calls.push(method);
      const result = method === 'eth_call' ? `0x${'0'.repeat(63)}1` : method === 'eth_blockNumber' ? '0x1312d00' : method === 'eth_getLogs' ? [] : null;
      return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) } as unknown as Response;
    }) as unknown as typeof fetch;
    const chain = rpcEvmChain('https://rpc.invalid', f);
    const verdict = await chain.authorizationPaid!(`0x${'a'.repeat(40)}`, `0x${'b'.repeat(40)}`, `0x${'1'.repeat(64)}`, `0x${'c'.repeat(40)}`, '10000');
    expect(verdict).toBeNull();                               // used, but the event was not found: cannot tell
    expect(calls.filter((m) => m === 'eth_getLogs').length).toBe(18);
    expect(calls.length).toBe(20);
  });
});

// End to end: the same PAYMENT-SIGNATURE is sent again 121 s after the first request, while the first one may still be running.
// The facilitator here accepts a used nonce on /verify, so only the claim stops a second delivery.
describe('Base gate: a retry past the window after a slow recheck', () => {
  const tick = () => new Promise<void>((r) => setImmediate(r));
  const until = async (done: () => boolean) => { for (let i = 0; i < 20_000 && !done(); i++) await tick(); expect(done()).toBe(true); };

  async function retryAfterWindow(ms: { handler: number; settle: number; recheck: number }) {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const url = 'https://seller.example/x402/csv', payTo = `0x${'1'.repeat(40)}`, buyer = `0x${'2'.repeat(40)}`;
      const sleep = (t: number) => new Promise<void>((r) => setTimeout(r, t));
      let handlers = 0, settles = 0, checks = 0, claims = 0, used = false;
      const inner = memoryX402Ledger();
      const client = {
        getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: 'exact', network: BASE_MAINNET }], extensions: [], signers: {} }),
        verify: async () => ({ isValid: true, payer: buyer }),
        settle: async () => { if (++settles === 1) await sleep(ms.settle); used = true; return { success: true, transaction: '0xabc', network: BASE_MAINNET, payer: buyer }; },
      };
      const gate = createEvmPaymentGate({
        network: BASE_MAINNET, payTo, priceUsd: 0.01, facilitators: [{ name: 'f', client }], now: () => Date.now(), resource: { description: 'csv' },
        chain: { authorizationUsed: async () => { if (++checks === 1) await sleep(ms.recheck); return used; } },
        ledger: { ...inner, claim: (k: string, n: number) => { claims++; return inner.claim(k, n); } },
      } as unknown as Parameters<typeof createEvmPaymentGate>[0]);
      const h = gate.withPayment(async () => { if (++handlers === 1) await sleep(ms.handler); return Response.json({ ok: true }); });
      const accepted = decodePaymentRequiredHeader((await h(new Request(url))).headers.get('payment-required')!).accepts[0]!;
      const authorization = { from: buyer, to: accepted.payTo, value: accepted.amount, validAfter: '0', validBefore: String(Date.now() / 1000 + 3600), nonce: `0x${'1'.repeat(64)}` };
      const header = encodePaymentSignatureHeader({ x402Version: 2, resource: { url }, accepted, payload: { signature: `0x${'1'.repeat(130)}`, authorization } } as unknown as Parameters<typeof encodePaymentSignatureHeader>[0]);
      const statuses: number[] = [];
      const send = (i: number) => void h(new Request(url, { headers: { 'payment-signature': header } })).then((r) => { statuses[i] = r.status; });
      const pass = async (seconds: number) => { for (let i = 0; i < seconds; i++) { await vi.advanceTimersByTimeAsync(1000); for (let j = 0; j < 5; j++) await tick(); } };
      send(0); await until(() => handlers === 1);
      await pass(121);
      send(1); await until(() => claims === 2);
      await pass(300); await until(() => statuses[0] !== undefined && statuses[1] !== undefined);
      return { handlers, settles, first: statuses[0], retry: statuses[1] };
    } finally { vi.useRealTimers(); }
  }

  it('a slow recheck alone does not deliver twice', async () => {
    expect(await retryAfterWindow({ handler: 1_000, settle: 1_000, recheck: 167_000 })).toEqual({ handlers: 1, settles: 1, first: 200, retry: 409 });
  }, 60_000);

  it('time spent in the handler and in settle counts against the recheck', async () => {
    expect(await retryAfterWindow({ handler: 39_000, settle: 40_000, recheck: 167_000 })).toEqual({ handlers: 1, settles: 1, first: 200, retry: 409 });
  }, 60_000);
});
