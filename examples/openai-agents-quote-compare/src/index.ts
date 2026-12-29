import {
  FIXTURE_NETWORKS,
  runQuoteComparisonAgent,
  startLocal402Fixture,
} from './compare.js';

async function runLocalDemo(): Promise<void> {
  const sol = FIXTURE_NETWORKS.solanaMainnet;
  const base = FIXTURE_NETWORKS.baseMainnet;

  const sellerA1 = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '50000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  const sellerB1 = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: sol.network, asset: sol.usdc, amount: '30000', payTo: sol.payTo, maxTimeoutSeconds: 60, extra: sol.extra }],
  });
  const sellerB2 = await startLocal402Fixture({
    accepts: [{ scheme: 'exact', network: base.network, asset: base.usdc, amount: '20000', payTo: base.payTo, maxTimeoutSeconds: 60, extra: base.extra }],
  });

  try {
    console.log('=== Scenario 1: Same asset, network, and billing unit (Solana mainnet USDC, exact) ===');
    const first = await runQuoteComparisonAgent(
      { sellerAUrl: sellerA1.url, sellerBUrl: sellerB1.url, allowLocal: true },
      { offline: !process.argv.includes('--live') },
    );
    console.log(first.finalOutput);

    console.log('\n=== Scenario 2: Mismatched networks (Solana mainnet USDC vs Base USDC) ===');
    const second = await runQuoteComparisonAgent(
      { sellerAUrl: sellerA1.url, sellerBUrl: sellerB2.url, allowLocal: true },
      { offline: !process.argv.includes('--live') },
    );
    console.log(second.finalOutput);
  } finally {
    await Promise.all([sellerA1.close(), sellerB1.close(), sellerB2.close()]);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--demo')) {
    await runLocalDemo();
    return;
  }

  const urls = args.filter((a) => !a.startsWith('--'));
  if (urls.length !== 2) {
    console.error('Usage:\n  npm run demo\n  npm start -- <seller-a-url> <seller-b-url> [--offline]');
    process.exit(1);
  }

  const offline = args.includes('--offline');
  if (!offline && !process.env.OPENAI_API_KEY) {
    console.error('Set OPENAI_API_KEY for live model runs, or pass --offline / run `npm run demo` for deterministic offline execution.');
    process.exit(1);
  }

  const res = await runQuoteComparisonAgent(
    { sellerAUrl: urls[0]!, sellerBUrl: urls[1]! },
    { offline },
  );
  console.log(res.finalOutput);
}

await main();
