import assert from 'node:assert/strict';
import test from 'node:test';
import { runCheck402 } from '@bondprobe/ai-sdk-tools';
import {
  FIXTURE_NETWORKS,
  compareCheckedQuotes,
  createCompareQuotesTool,
  runQuoteComparisonAgent,
  startLocal402Fixture,
} from '../src/compare.js';

const sol = FIXTURE_NETWORKS.solanaMainnet;
const base = FIXTURE_NETWORKS.baseMainnet;

test('compares two clean quotes with the same asset, network, and exact billing unit', async (t) => {
  const sellerA = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '50000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  const sellerB = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '30000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  t.after(async () => {
    await Promise.all([sellerA.close(), sellerB.close()]);
  });

  const out = await runQuoteComparisonAgent(
    { sellerAUrl: sellerA.url, sellerBUrl: sellerB.url, allowLocal: true },
    { offline: true },
  );
  assert.match(out.finalOutput, /Seller B is cheaper on Solana mainnet/);
  assert.match(out.finalOutput, /0\.05 USDC/);
  assert.match(out.finalOutput, /0\.03 USDC/);
  assert.match(out.finalOutput, /saving 0\.02 USDC \(20000 base units\)/);
  assert.match(out.finalOutput, /Nothing was signed or paid/);
});

test('handles equal prices as a deterministic tie', async (t) => {
  const sellerA = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: base.network, asset: base.usdc, amount: '25000', payTo: base.payTo, maxTimeoutSeconds: 60, extra: base.extra }],
  });
  const sellerB = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: base.network, asset: base.usdc, amount: '25000', payTo: base.payTo, maxTimeoutSeconds: 60, extra: base.extra }],
  });
  t.after(async () => {
    await Promise.all([sellerA.close(), sellerB.close()]);
  });

  const [checkA, checkB] = await Promise.all([
    runCheck402({ url: sellerA.url }, { allowLocal: true }),
    runCheck402({ url: sellerB.url }, { allowLocal: true }),
  ]);
  const report = compareCheckedQuotes(checkA, checkB);
  assert.equal(report.comparable, true);
  assert.equal(report.cheaperSeller, 'tie');
  assert.equal(report.signedOrPaid, false);
});

test('refuses direct comparison when networks differ and shows both prices', async (t) => {
  const sellerA = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '50000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  const sellerB = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: base.network, asset: base.usdc, amount: '20000', payTo: base.payTo, maxTimeoutSeconds: 60, extra: base.extra }],
  });
  t.after(async () => {
    await Promise.all([sellerA.close(), sellerB.close()]);
  });

  const [checkA, checkB] = await Promise.all([
    runCheck402({ url: sellerA.url }, { allowLocal: true }),
    runCheck402({ url: sellerB.url }, { allowLocal: true }),
  ]);
  const report = compareCheckedQuotes(checkA, checkB);
  assert.equal(report.comparable, false);
  assert.equal(report.reasonCode, 'network_mismatch');
  assert.match(report.summary, /0\.05 USDC/);
  assert.match(report.summary, /0\.02 USDC/);
});

test('refuses direct comparison when billing units differ (exact vs upto ceiling)', async (t) => {
  const sellerA = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: base.network, asset: base.usdc, amount: '40000', payTo: base.payTo, maxTimeoutSeconds: 60, extra: base.extra }],
  });
  const sellerB = await startLocal402Fixture({
    accepts: [{ scheme: 'upto', network: base.network, asset: base.usdc, amount: '30000', payTo: base.payTo, maxTimeoutSeconds: 60, extra: base.extra }],
  });
  t.after(async () => {
    await Promise.all([sellerA.close(), sellerB.close()]);
  });

  const [checkA, checkB] = await Promise.all([
    runCheck402({ url: sellerA.url }, { allowLocal: true }),
    runCheck402({ url: sellerB.url }, { allowLocal: true }),
  ]);
  const report = compareCheckedQuotes(checkA, checkB);
  assert.equal(report.comparable, false);
  assert.equal(report.reasonCode, 'billing_unit_mismatch');
  assert.match(report.summary, /billing unit mismatch/);
});

test('refuses direct comparison when an offer uses a non-USDC asset or has fix findings', async (t) => {
  const nonUsdcToken = '0x0000000000000000000000000000000000000001';
  const sellerUsdc = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '50000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  const sellerOtherAsset = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: base.network, asset: nonUsdcToken, amount: '10000', payTo: base.payTo, maxTimeoutSeconds: 60, extra: base.extra }],
  });
  const sellerBroken = await startLocal402Fixture({ brokenHeader: true });
  t.after(async () => {
    await Promise.all([sellerUsdc.close(), sellerOtherAsset.close(), sellerBroken.close()]);
  });

  const [cUsdc, cOther, cBroken] = await Promise.all([
    runCheck402({ url: sellerUsdc.url }, { allowLocal: true }),
    runCheck402({ url: sellerOtherAsset.url }, { allowLocal: true }),
    runCheck402({ url: sellerBroken.url }, { allowLocal: true }),
  ]);

  const assetReport = compareCheckedQuotes(cUsdc, cOther);
  assert.equal(assetReport.comparable, false);
  assert.equal(assetReport.reasonCode, 'asset_mismatch');

  const brokenReport = compareCheckedQuotes(cUsdc, cBroken);
  assert.equal(brokenReport.comparable, false);
  assert.equal(brokenReport.reasonCode, 'incomplete_or_unpayable');
  assert.equal(brokenReport.sellerBFixes, 1);
});

test('refuses comparison when a seller 402 declares a missing required query parameter', async (t) => {
  const sellerComplete = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '50000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  const sellerMissingInput = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '10000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
    extensions: {
      bazaar: {
        info: { input: { method: 'GET', queryParams: { mint: sol.usdc } } },
        schema: { properties: { input: { properties: { queryParams: { required: ['mint'] } } } } },
      },
    },
  });
  t.after(async () => {
    await Promise.all([sellerComplete.close(), sellerMissingInput.close()]);
  });

  const [c1, c2] = await Promise.all([
    runCheck402({ url: sellerComplete.url }, { allowLocal: true }),
    runCheck402({ url: sellerMissingInput.url }, { allowLocal: true }),
  ]);
  const report = compareCheckedQuotes(c1, c2);
  assert.equal(report.comparable, false);
  assert.equal(report.reasonCode, 'missing_required_input');
});

test('pins the OpenAI Agents tool to the two operator-approved origins', async (t) => {
  const sellerA = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '50000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  const sellerB = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '30000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  const unapproved = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '1000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  t.after(async () => {
    await Promise.all([sellerA.close(), sellerB.close(), unapproved.close()]);
  });

  const compareTool = createCompareQuotesTool({
    sellerAUrl: sellerA.url,
    sellerBUrl: sellerB.url,
    allowLocal: true,
  });

  const raw = await compareTool.invoke(
    {} as never,
    JSON.stringify({ sellerAUrl: sellerA.url, sellerBUrl: unapproved.url, method: 'GET', body: null }),
  );
  const report = JSON.parse(String(raw));
  assert.equal(report.comparable, false);
  assert.equal(report.reasonCode, 'incomplete_or_unpayable');
  assert.match(report.summary, /pinned to approved origins/);
});
