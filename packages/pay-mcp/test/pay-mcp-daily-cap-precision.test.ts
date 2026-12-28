// Regression tests for issue #62: exact atomic USDC daily/recipient cap checks (no IEEE-754 drift),
// spending_report excluding sent:false entries, and EvmAuthorizationMismatch not consuming daily caps.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { encodePaymentRequiredHeader } from '@x402/core/http';
import type { PaymentRequirements } from '@x402/core/types';
import { generatePrivateKey } from 'viem/accounts';
import { createAgent } from '@bondprobe/pay-mcp/agent';
import { balanceFitsDaily, dailyCheck, type BondSignDeps } from '@bondprobe/pay-mcp/bond-sign';
import { evmConfigFromEnv } from '@bondprobe/pay-mcp/evm-config';
import { evmWalletFromKey } from '@bondprobe/pay-mcp/evm-wallet';
import { jsonlHistory, type HistoryEntry } from '@bondprobe/pay-mcp/history';
import { evaluate, NETWORKS, policyFromEnv, usdCapToAtomic, type PolicyEnv } from '@bondprobe/pay-mcp/policy';
import { spendingReport } from '@bondprobe/pay-mcp/report';

const PAY_TO = Keypair.generate().publicKey.toBase58();
const EVM_PAY_TO = '0x2222222222222222222222222222222222222222';
const SOL_USDC = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const SEPOLIA_USDC = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
const HOST = 'api.good.test';
const NOW = new Date('2026-12-21T12:00:00Z');

const solReq = (amount: string): PaymentRequirements => ({
  scheme: 'exact',
  network: NETWORKS.devnet as never,
  asset: SOL_USDC,
  amount,
  payTo: PAY_TO,
  maxTimeoutSeconds: 60,
  extra: { feePayer: 'FEE', name: 'USDC', decimals: 6 },
});

function makeHistory(env: PolicyEnv) {
  const policy = policyFromEnv({ X402_NETWORK: 'devnet', X402_ALLOWED_DOMAINS: HOST, X402_TRUSTED_PAY_TO: PAY_TO, ...env });
  const history = jsonlHistory(join(mkdtempSync(join(tmpdir(), 'paymcp-cap62-')), 'h.jsonl'), () => policy.mints);
  return { policy, history };
}

function addUsdc(history: ReturnType<typeof jsonlHistory>, amount: string, n: number, extra: Partial<HistoryEntry> = {}) {
  for (let i = 0; i < n; i++) {
    history.add({
      at: NOW.toISOString(),
      url: `https://${HOST}/paid`,
      host: HOST,
      network: NETWORKS.devnet,
      asset: 'USDC',
      mint: SOL_USDC,
      amount,
      payTo: PAY_TO,
      result: 'paid',
      signed: true,
      ...extra,
    });
  }
}

describe('daily USDC cap precision (issue #62)', () => {
  const cases: { label: string; amount: string; count: number; cap: string; maxPerPayment: string }[] = [
    { label: '50 x 0.02 USDC against default $1.00 cap', amount: '20000', count: 50, cap: '1', maxPerPayment: '0.05' },
    { label: '100 x 0.01 USDC against $1.00 cap', amount: '10000', count: 100, cap: '1', maxPerPayment: '0.05' },
    { label: '3 x 0.10 USDC against $0.30 cap', amount: '100000', count: 3, cap: '0.3', maxPerPayment: '0.1' },
    { label: '3 x 0.20 USDC against $0.60 cap', amount: '200000', count: 3, cap: '0.6', maxPerPayment: '0.2' },
  ];

  for (const c of cases) {
    it(`allows exact-cap payment and refuses 1 micro-USDC over: ${c.label}`, () => {
      const { policy, history } = makeHistory({
        X402_MAX_USD: c.maxPerPayment,
        X402_MAX_USD_PER_DAY: c.cap,
        X402_MAX_USD_PER_RECIPIENT_PER_DAY: c.cap,
        X402_MAX_PAYMENTS_PER_DAY: String(c.count + 5),
      });
      addUsdc(history, c.amount, c.count - 1);

      const usage = history.today(NOW);
      const recip = history.recipientToday(PAY_TO, NOW);
      const ok = evaluate(policy, solReq(c.amount), usage, recip);
      expect(ok.ok, ok.reasons.join('; ')).toBe(true);
      expect(ok.reasons).toEqual([]);

      // 1 micro-USDC over the cap must still be refused for both daily and per-recipient caps
      const overAmount = (BigInt(c.amount) + 1n).toString();
      const policyHigherSingle = { ...policy, maxUsdPerPayment: Number(c.cap) };
      const over = evaluate(policyHigherSingle, solReq(overAmount), usage, recip);
      expect(over.ok).toBe(false);
      expect(over.reasons.some((r) => r.startsWith('over_daily_usd_limit:'))).toBe(true);
      expect(over.reasons.some((r) => r.startsWith('over_daily_recipient_usd_limit:'))).toBe(true);
    });
  }

  it('does not under-floor caps like 0.58 USD (0.58 * 1e6 = 579999.9999999999) and does not loosen sub-micro caps', () => {
    expect(usdCapToAtomic(0.58)).toBe(580_000n);
    expect(usdCapToAtomic(0.0000009)).toBe(0n);

    const { policy, history } = makeHistory({ X402_MAX_USD: '0.58', X402_MAX_USD_PER_DAY: '0.58', X402_MAX_PAYMENTS_PER_DAY: '10' });
    expect(evaluate(policy, solReq('580000'), history.today(NOW), history.recipientToday(PAY_TO, NOW)).ok).toBe(true);
    expect(evaluate(policy, solReq('580001'), history.today(NOW), history.recipientToday(PAY_TO, NOW)).ok).toBe(false);

    const asset = { symbol: 'USDC' as const, mint: SOL_USDC, tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' };
    expect(balanceFitsDaily(policy, asset, 580_000n)).toEqual([]);
    expect(balanceFitsDaily(policy, asset, 580_001n)).toHaveLength(1);

    const deps = { policy, history, now: () => NOW } as unknown as BondSignDeps;
    expect(dailyCheck(deps, asset, 580_000n, PAY_TO)).toEqual([]);
    expect(dailyCheck(deps, asset, 580_001n, PAY_TO)).toHaveLength(1);
  });
});

describe('unsent signatures accounting (issue #62)', () => {
  it('spending_report excludes signed:true, sent:false entries just like history.today()', () => {
    const { policy, history } = makeHistory({ X402_MAX_USD_PER_DAY: '1', X402_MAX_PAYMENTS_PER_DAY: '20' });
    addUsdc(history, '20000', 2);
    addUsdc(history, '50000', 1, { result: 'refused', sent: false });

    expect(history.today(NOW)).toEqual({ count: 2, usd: 0.04, preq: 0n, a402: 0n });
    const rep = spendingReport([...history.list(100)].reverse(), policy, { from: '2026-12-01', to: '2026-12-21' }, NOW);
    expect(rep.totals).toEqual({ payments: 2, usdc: '0.04 USDC', preq: '0 PREQ' });
    expect(rep.byRecipient).toEqual([{ payTo: PAY_TO, payments: 2, usdc: '0.04 USDC', preq: '0 PREQ' }]);
    expect(rep.todayLimits.payments).toEqual({ used: 2, limit: 20, left: 18 });
    expect(rep.todayLimits.usdc).toEqual({ used: '0.04 USDC', limit: '1 USDC', left: '0.96 USDC' });
  });

  it('EvmAuthorizationMismatch records sent:false, returns signedButNotSent:true, and does not consume daily caps', async () => {
    const policy = policyFromEnv({ X402_NETWORK: 'devnet', X402_ALLOWED_DOMAINS: HOST, X402_TRUSTED_PAY_TO: EVM_PAY_TO });
    const history = jsonlHistory(join(mkdtempSync(join(tmpdir(), 'paymcp-evm62-')), 'h.jsonl'), () => policy.mints);
    const evm = evmConfigFromEnv({ X402_NETWORK: 'devnet', X402_ALLOWED_NETWORKS: 'solana,base', X402_EVM_KEY_PATH: '/unused' });
    // Skew clock by -2h so the signed EIP-3009 authorization fails post-sign validity check and throws EvmAuthorizationMismatch
    const evmWallet = evmWalletFromKey(generatePrivateKey(), evm.evmNetwork!, policy, { nowSeconds: () => Math.floor(Date.now() / 1000) - 7200 });
    const req: PaymentRequirements = {
      scheme: 'exact',
      network: 'eip155:84532' as never,
      asset: SEPOLIA_USDC,
      amount: '20000',
      payTo: EVM_PAY_TO,
      maxTimeoutSeconds: 300,
      extra: { name: 'USDC', version: '2' },
    };
    const pr = { x402Version: 2, resource: { url: `https://${HOST}/paid`, description: 'x' }, accepts: [req] };
    const sent: string[] = [];
    const f = (async (_u: unknown, init?: RequestInit) => {
      const sig = new Headers(init?.headers).get('payment-signature');
      if (sig) { sent.push(sig); return new Response('{"ok":true}', { status: 200 }); }
      return new Response('{}', { status: 402, headers: { 'payment-required': encodePaymentRequiredHeader(pr as never) } });
    }) as typeof fetch;

    const agent = createAgent({ policy, wallet: null, history, fetch: f, confirm: async () => 'accept', evm, evmWallet });
    const r = await agent.payAndFetch({ url: `https://${HOST}/paid` });
    expect(r.result).toBe('refused');
    expect(r.signedButNotSent).toBe(true);
    expect(r.reasons?.[0]).toMatch(/^evm_authorization_mismatch/);
    expect(sent).toHaveLength(0);
    expect(history.list(1)[0]).toMatchObject({ result: 'refused', signed: true, sent: false });
    expect(history.today().count).toBe(0);
    expect(history.today().usd).toBe(0);
    expect(history.recipientToday(EVM_PAY_TO).count).toBe(0);
  });
});
