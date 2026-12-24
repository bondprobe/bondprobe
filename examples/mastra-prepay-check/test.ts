import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { runCheck402 } from '@agent402-dev/ai-sdk-tools';

const SOLANA_MAINNET = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const SOLANA_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

/** An x402 v2 payment requirement for 0.05 USDC on Solana. The addresses are placeholders: nothing is paid. */
const validPayload = (url: string) => ({
  x402Version: 2,
  resource: { url, description: 'Offline test fixture', mimeType: 'application/json' },
  accepts: [
    {
      scheme: 'exact',
      network: SOLANA_MAINNET,
      asset: SOLANA_USDC,
      amount: '50000',
      payTo: '11111111111111111111111111111111',
      maxTimeoutSeconds: 60,
      extra: { feePayer: '2wKupLR9q6wXYppw8Gr2NvWxKBUqm4PPJKkQfoxHDBg4' },
    },
  ],
});

/** Same answer, but with nothing a buyer can pay. */
const brokenPayload = (url: string) => ({ ...validPayload(url), accepts: [] });

/** A server that answers every request with HTTP 402. x402 v2 clients read the base64 PAYMENT-REQUIRED header. */
function fixture(payload: (url: string) => object): Server {
  return createServer((req, res) => {
    const body = JSON.stringify(payload(`http://${req.headers.host}${req.url}`));
    res.writeHead(402, {
      'content-type': 'application/json',
      'payment-required': Buffer.from(body).toString('base64'),
    });
    res.end(body);
  });
}

/** Listen on a random free loopback port and return the URL to check. */
function listen(server: Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}/paid`);
    });
  });
}

function close(server: Server): Promise<void> {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
}

const check = (url: string) =>
  runCheck402({ url, method: 'GET' }, { allowLocal: true, allowHosts: ['127.0.0.1'] });

const validServer = fixture(validPayload);
const brokenServer = fixture(brokenPayload);

try {
  const valid = await check(await listen(validServer));
  assert.equal(valid.error, undefined);
  assert.equal(valid.fixes, 0, JSON.stringify(valid.findings, null, 2));
  assert.deepEqual(valid.usdcAmounts, ['50000']);
  assert.ok(
    valid.findings.some((f) => f.code === 'price' && f.message.includes('0.05 USDC')),
    'expected a parsed price of 0.05 USDC',
  );
  assert.equal(valid.signedOrPaid, false);
  console.log('ok - valid 402: fixes 0, price 0.05 USDC');

  const broken = await check(await listen(brokenServer));
  assert.equal(broken.error, undefined);
  assert.ok(broken.fixes !== null && broken.fixes > 0, `expected fixes > 0, got ${broken.fixes}`);
  assert.ok(broken.findings.some((f) => f.code === 'accepts_empty'), 'expected accepts_empty');
  assert.deepEqual(broken.usdcAmounts, []);
  assert.equal(broken.signedOrPaid, false);
  console.log(`ok - broken 402: fixes ${broken.fixes}`);
} finally {
  await Promise.all([close(validServer), close(brokenServer)]);
}
