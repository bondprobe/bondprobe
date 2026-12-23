// Regression: daily USDC caps are compared in exact base units (no IEEE-754 drift), and
// spending_report does not count unsent signatures. See the issue on @bondprobe/pay-mcp.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { jsonlHistory, type HistoryEntry } from '@bondprobe/pay-mcp/history';
import { evaluate, NETWORKS, policyFromEnv, type DayUsage, type RecipientUsage, type PolicyEnv } from '@bondprobe/pay-mcp/policy';
import { spendingReport } from '@bondprobe/pay-mcp/report';
import type { PaymentRequirements } from '@x402/core/types';

const TRUSTED = 'BUYER_RECIPIENT';
const USDC = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const BASE: PolicyEnv = { X402_NETWORK: 'devnet', X402_ALLOWED_DOMAINS: 'api.good.test', X402_TRUSTED_PAY_TO: TRUSTED };
const req = (amount: string): PaymentRequirements => ({
  scheme: 'exact', network: NETWORKS.devnet as never, asset: USDC, amount, payTo: TRUSTED, maxTimeoutSeconds: 60,
  extra: { feePayer: 'FEE', name: 'USDC', decimals: 6 },
});
const NO_RECIPIENT: RecipientUsage = { count: 0, usd: 0, preq: 0n };
const usage = (n: number, each: number): DayUsage => {
  // The float sum the old code compared: n * each accumulated one by one
  let usd = 0;
  for (let i = 0; i < n; i++) usd += each;
  return { count: n, usd, preq: 0n, a402: 0n };
};

describe('daily USDC cap: exact base units, not float sums', () => {
  it('50 x 0.02 USDC against the default 1.00 USD cap: the 50th payment is accepted', () => {
    const p = policyFromEnv(BASE); // default X402_MAX_USD_PER_DAY=1
    const u = usage(49, 0.02);
    expect(u.usd).not.toBe(0.98); // the drift is real: 0.9800000000000004
    expect(evaluate(p, req('20000'), u).reasons.filter((x) => x.startsWith('over_daily_usd_limit'))).toEqual([]);
  });
  it('100 x 0.01 USDC against 1.00 USD', () => {
    const p = policyFromEnv(BASE);
    expect(evaluate(p, req('10000'), usage(99, 0.01)).reasons.filter((x) => x.startsWith('over_daily_usd_limit'))).toEqual([]);
  });
  it('3 x 0.10 USDC against a 0.30 USD cap (daily and per-recipient)', () => {
    const p = policyFromEnv({ ...BASE, X402_MAX_USD_PER_DAY: '0.3', X402_MAX_USD_PER_RECIPIENT_PER_DAY: '0.3' });
    const u = usage(2, 0.1);
    const recipient: RecipientUsage = { count: 2, usd: 0.2, preq: 0n };
    const reasons = evaluate(p, req('100000'), u, recipient).reasons;
    expect(reasons.filter((x) => x.startsWith('over_daily_usd_limit'))).toEqual([]);
    expect(reasons.filter((x) => x.startsWith('over_daily_recipient_usd_limit'))).toEqual([]);
  });
  it('3 x 0.20 USDC against a 0.60 USD cap', () => {
    const p = policyFromEnv({ ...BASE, X402_MAX_USD_PER_DAY: '0.6' });
    expect(evaluate(p, req('200000'), usage(2, 0.2)).reasons.filter((x) => x.startsWith('over_daily_usd_limit'))).toEqual([]);
  });
  it('the atomic total from history is compared when present', () => {
    const p = policyFromEnv(BASE);
    const u: DayUsage = { count: 49, usd: 0.9800000000000004, usdAtomic: 980000n, preq: 0n, a402: 0n };
    expect(evaluate(p, req('20000'), u).reasons.filter((x) => x.startsWith('over_daily_usd_limit'))).toEqual([]);
    // one atomic unit over the cap is still refused
    const over: DayUsage = { ...u, usdAtomic: 980001n };
    expect(evaluate(p, req('20000'), over).reasons.join()).toContain('over_daily_usd_limit');
  });
  it('history.today() and recipientToday() sum in base units', () => {
    const p = policyFromEnv(BASE);
    const h = jsonlHistory(join(mkdtempSync(join(tmpdir(), 'exact-')), 'h.jsonl'), () => p.mints);
    const now = new Date('2026-12-23T12:00:00Z');
    for (let i = 0; i < 49; i++) {
      h.add({ at: now.toISOString(), url: 'https://a.example/x', host: 'a.example', result: 'paid', signed: true, sent: true, mint: USDC, amount: '20000', payTo: TRUSTED });
    }
    const t = h.today(now);
    expect(t.usdAtomic).toBe(980000n);
    expect(t.usd).toBe(0.98);
    expect(h.recipientToday(TRUSTED, now).usdAtomic).toBe(980000n);
  });
});

describe('spending_report: unsent signatures are not spent', () => {
  const policy = policyFromEnv({ X402_MAX_USD_PER_DAY: '1', X402_MAX_PAYMENTS_PER_DAY: '20' });
  const NOW = new Date('2026-11-24T05:00:00Z');
  const e = (o: Partial<HistoryEntry>): HistoryEntry => ({ at: '2026-11-24T01:00:00Z', url: 'https://a.example/x', host: 'a.example', result: 'refused', signed: true, mint: policy.mints.USDC, amount: '200000', payTo: 'SellerA', ...o });
  it('a signed but unsent entry is left out of totals and today\'s limits, as in history.today()', () => {
    const log = [e({ sent: false, reasons: ['signedButNotSent'] }), e({ result: 'paid', sent: true })];
    const r = spendingReport(log, policy, { from: '2026-11-01', to: '2026-11-24' }, NOW);
    expect(r.totals.payments).toBe(1);
    expect(r.totals.usdc).toBe('0.2 USDC');
    expect(r.todayLimits.usdc.used).toBe('0.2 USDC');
    expect(r.todayLimits.payments.used).toBe(1);
  });
});
