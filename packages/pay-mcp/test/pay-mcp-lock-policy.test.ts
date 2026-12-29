// The seller-lock settings must fail closed, like every other limit in policy.ts:
// a value that is not understood must stop the server, never silently turn the lock requirement off.
import { describe, expect, it } from 'vitest';
import { policyFromEnv, needsLock } from '@bondprobe/pay-mcp/policy';
import { bondPolicyFromEnv } from '@bondprobe/pay-mcp/bond-sign';

const BASE = { X402_ALLOWED_DOMAINS: 'a.example.com', X402_MIN_LOCK_USDC_ATOMIC: '5000000' };
const policy = (env: Record<string, string>) => policyFromEnv({ ...BASE, ...env } as never);

describe('seller lock settings fail closed', () => {
  it('X402_REQUIRE_LOCK accepts yes/no and refuses anything else', () => {
    expect(policy({ X402_REQUIRE_LOCK: 'yes' }).lock.always).toBe(true);
    for (const v of ['no', '']) expect(policy({ X402_REQUIRE_LOCK: v }).lock.always).toBe(false);
    // A value meant to turn the lock on must never be read as "off"
    for (const v of ['true', '1', 'YES', 'Yes', 'on', 'y', 'maybe']) {
      expect(() => policy({ X402_REQUIRE_LOCK: v }), `X402_REQUIRE_LOCK=${v}`).toThrow(/X402_REQUIRE_LOCK/);
    }
  });

  it('X402_REQUIRE_LOCK_ABOVE_USD refuses a value that is not a positive number', () => {
    expect(policy({ X402_REQUIRE_LOCK_ABOVE_USD: '10' }).lock.aboveUsd).toBe(10);
    expect(policy({ X402_REQUIRE_LOCK_ABOVE_USD: '' }).lock.aboveUsd).toBeNull();
    expect(policy({ X402_REQUIRE_LOCK_ABOVE_USD: 'off' }).lock.aboveUsd).toBeNull();
    for (const v of ['$10', '10usd', '1,000', 'abc', '-5', '0']) {
      expect(() => policy({ X402_REQUIRE_LOCK_ABOVE_USD: v }), `X402_REQUIRE_LOCK_ABOVE_USD=${v}`).toThrow(/X402_REQUIRE_LOCK_ABOVE_USD/);
    }
  });

  it('a lock requirement that cannot be met still stops the server, whatever spelling asked for it', () => {
    // with no minimum set, "on" must be reported, not silently ignored
    expect(() => policyFromEnv({ X402_ALLOWED_DOMAINS: 'a.example.com', X402_REQUIRE_LOCK: 'yes' } as never)).toThrow(/X402_MIN_LOCK/);
    expect(() => policyFromEnv({ X402_ALLOWED_DOMAINS: 'a.example.com', X402_REQUIRE_LOCK: 'true' } as never)).toThrow();
  });

  it('X402_MIN_LOCK_DAYS refuses a value that is not a number of days', () => {
    expect(policy({ X402_REQUIRE_LOCK: 'yes', X402_MIN_LOCK_DAYS: '30' }).lock.minDays).toBe(30);
    expect(policy({ X402_REQUIRE_LOCK: 'yes' }).lock.minDays).toBe(90);
    for (const v of ['abc', '-1', '9d']) {
      expect(() => policy({ X402_REQUIRE_LOCK: 'yes', X402_MIN_LOCK_DAYS: v }), `X402_MIN_LOCK_DAYS=${v}`).toThrow(/X402_MIN_LOCK_DAYS/);
    }
  });

  it('a lock that is required is actually required for a large USDC payment', () => {
    const p = policy({ X402_REQUIRE_LOCK_ABOVE_USD: '10' });
    expect(needsLock(p, { asset: 'USDC', usd: 1000 })).toBe(true);
    expect(needsLock(p, { asset: 'USDC', usd: 1 })).toBe(false);
  });
});

describe('bond rules fail closed', () => {
  const bond = (env: Record<string, string>) => bondPolicyFromEnv({ X402_BOND_SELLERS: 'S', ...env } as never);

  it('X402_BOND_MIN_SELLER_BOND_BPS is trimmed and a bad value refuses to start', () => {
    expect(bond({}).minBondBps).toBe(500n);
    // a stray space must not silently halve a 10% minimum back to the 5% default
    expect(bond({ X402_BOND_MIN_SELLER_BOND_BPS: '1000' }).minBondBps).toBe(1000n);
    expect(bond({ X402_BOND_MIN_SELLER_BOND_BPS: ' 1000 ' }).minBondBps).toBe(1000n);
    for (const v of ['10%', '1_000', 'abc', '-100', '5.5']) {
      expect(() => bond({ X402_BOND_MIN_SELLER_BOND_BPS: v }), v).toThrow(/X402_BOND_MIN_SELLER_BOND_BPS/);
    }
  });

  it('X402_BOND_MAX_DAYS keeps its default only when unset', () => {
    expect(bond({}).maxDays).toBe(30);
    expect(bond({ X402_BOND_MAX_DAYS: '7' }).maxDays).toBe(7);
    expect(bond({ X402_BOND_MAX_DAYS: ' 7 ' }).maxDays).toBe(7);
    for (const v of ['7d', 'abc', '0', '-7']) {
      expect(() => bond({ X402_BOND_MAX_DAYS: v }), v).toThrow(/X402_BOND_MAX_DAYS/);
    }
  });

  it('X402_BOND_MAX_USD stays "not set" when empty, and refuses a bad value', () => {
    expect(bond({}).maxPriceUsd).toBeNull();
    expect(bond({ X402_BOND_MAX_USD: '' }).maxPriceUsd).toBeNull();
    expect(bond({ X402_BOND_MAX_USD: '50' }).maxPriceUsd).toBe(50);
    for (const v of ['$50', '50usd', 'abc']) {
      expect(() => bond({ X402_BOND_MAX_USD: v }), v).toThrow(/X402_BOND_MAX_USD/);
    }
  });
});
