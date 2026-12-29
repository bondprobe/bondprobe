import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { format as formatUrl } from 'node:url';
import { runCheck402, type Check402Result, type Check402ToolOptions } from '@bondprobe/ai-sdk-tools';
import {
  Agent,
  Usage,
  run,
  setTracingDisabled,
  tool,
  type AgentInputItem,
  type Model,
  type ModelRequest,
  type ModelResponse,
} from '@openai/agents';
import { z } from 'zod';

export type BillingUnit = 'exact_per_request' | 'upto_per_request';

export interface ParsedQuoteOption {
  optionIndex: number;
  network: string;
  asset: 'USDC';
  billingUnit: BillingUnit;
  amount: string;
  displayPrice: string;
}

export interface ParsedSellerInspection {
  url: string;
  fixes: number | null;
  error?: string;
  fixMessages: string[];
  noteCodes: string[];
  noteMessages: string[];
  options: ParsedQuoteOption[];
  hasNonUsdcOption: boolean;
  hasOtherNetworkOption: boolean;
  hasMissingRequiredInput: boolean;
}

export type NonComparableReason =
  | 'incomplete_or_unpayable'
  | 'missing_required_input'
  | 'asset_mismatch'
  | 'billing_unit_mismatch'
  | 'network_mismatch'
  | 'rail_dependent_winner';

export interface RailComparison {
  asset: 'USDC';
  network: string;
  billingUnit: 'exact_per_request';
  sellerAAmount: string;
  sellerADisplay: string;
  sellerBAmount: string;
  sellerBDisplay: string;
  cheaperSeller: 'seller_a' | 'seller_b' | 'tie';
  differenceBaseUnits: string;
  differenceDisplay: string;
}

export interface QuoteComparisonReport {
  comparable: boolean;
  cheaperSeller: 'seller_a' | 'seller_b' | 'tie' | null;
  reasonCode?: NonComparableReason;
  sharedComparisons: RailComparison[];
  sellerAPrices: string[];
  sellerBPrices: string[];
  sellerAFixes: number | null;
  sellerBFixes: number | null;
  summary: string;
  sellerA: Check402Result;
  sellerB: Check402Result;
  signedOrPaid: false;
}

const PRICE_RE = /^accepts\[(\d+)\]: ([^,]+), ([0-9.]+ USDC) \(amount "(\d+)"\)\.$/;
const OPTION_PREFIX_RE = /^accepts\[(\d+)\]:/;

export function formatUsdcUnits(baseUnits: bigint): string {
  const whole = baseUnits / 1_000_000n;
  const frac = (baseUnits % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return `${whole}${frac ? '.' + frac : ''} USDC`;
}

export function parseSellerInspection(result: Check402Result): ParsedSellerInspection {
  const brokenOptions = new Set<number>();
  const uptoOptions = new Set<number>();

  for (const f of result.findings) {
    const m = OPTION_PREFIX_RE.exec(f.message);
    if (!m) continue;
    const idx = Number(m[1]);
    if (f.level === 'fix') brokenOptions.add(idx);
    if (f.code === 'scheme_upto') uptoOptions.add(idx);
  }

  const options: ParsedQuoteOption[] = [];
  for (const f of result.findings) {
    if (f.level !== 'ok' || f.code !== 'price') continue;
    const m = PRICE_RE.exec(f.message);
    if (!m) continue;
    const optionIndex = Number(m[1]);
    if (brokenOptions.has(optionIndex)) continue;
    options.push({
      optionIndex,
      network: m[2]!.trim(),
      asset: 'USDC',
      billingUnit: uptoOptions.has(optionIndex) ? 'upto_per_request' : 'exact_per_request',
      displayPrice: m[3]!,
      amount: m[4]!,
    });
  }

  const fixMessages = result.findings.filter((x) => x.level === 'fix').map((x) => x.message);
  const notes = result.findings.filter((x) => x.level === 'note');

  return {
    url: result.url,
    fixes: result.fixes,
    error: result.error,
    fixMessages,
    noteCodes: notes.map((x) => x.code),
    noteMessages: notes.map((x) => x.message),
    options,
    hasNonUsdcOption: notes.some((x) => x.code === 'asset_not_usdc'),
    hasOtherNetworkOption: notes.some((x) => x.code === 'network_other'),
    hasMissingRequiredInput: notes.some((x) => x.code === 'input_required_missing'),
  };
}

function formatOptionList(p: ParsedSellerInspection): string[] {
  if (p.options.length > 0) {
    return p.options.map(
      (o) => `${o.displayPrice} (amount "${o.amount}") on ${o.network} [${o.billingUnit === 'exact_per_request' ? 'exact' : 'upto cap'}]`,
    );
  }
  if (p.hasNonUsdcOption) return ['non-USDC asset (needs review)'];
  if (p.hasOtherNetworkOption) return ['unsupported network option (needs review)'];
  return ['no payable USDC quote'];
}

export function compareCheckedQuotes(sellerA: Check402Result, sellerB: Check402Result): QuoteComparisonReport {
  const a = parseSellerInspection(sellerA);
  const b = parseSellerInspection(sellerB);
  const sellerAPrices = formatOptionList(a);
  const sellerBPrices = formatOptionList(b);

  const baseReport = (
    reasonCode: NonComparableReason,
    summary: string,
    sharedComparisons: RailComparison[] = [],
  ): QuoteComparisonReport => ({
    comparable: false,
    cheaperSeller: null,
    reasonCode,
    sharedComparisons,
    sellerAPrices,
    sellerBPrices,
    sellerAFixes: a.fixes,
    sellerBFixes: b.fixes,
    summary,
    sellerA,
    sellerB,
    signedOrPaid: false,
  });

  if (a.fixes === null || b.fixes === null || a.fixes > 0 || b.fixes > 0) {
    const reasons: string[] = [];
    if (a.fixes === null) reasons.push(`Seller A failed or was refused (${a.error ?? 'no response'})`);
    else if (a.fixes > 0) reasons.push(`Seller A has ${a.fixes} fix finding(s): ${a.fixMessages.join(' | ')}`);
    if (b.fixes === null) reasons.push(`Seller B failed or was refused (${b.error ?? 'no response'})`);
    else if (b.fixes > 0) reasons.push(`Seller B has ${b.fixes} fix finding(s): ${b.fixMessages.join(' | ')}`);
    return baseReport(
      'incomplete_or_unpayable',
      `Cannot compare quotes: ${reasons.join('; ')}. Seller A quotes: ${sellerAPrices.join(', ')}. Seller B quotes: ${sellerBPrices.join(', ')}. Needs review before any purchase.`,
    );
  }

  if (a.hasMissingRequiredInput || b.hasMissingRequiredInput) {
    return baseReport(
      'missing_required_input',
      `Cannot compare quotes: ${a.hasMissingRequiredInput ? 'Seller A' : 'Seller B'} answered 402 while missing a required input declared in its schema, so the quoted price may change or fail on retry. Seller A quotes: ${sellerAPrices.join(', ')}. Seller B quotes: ${sellerBPrices.join(', ')}.`,
    );
  }

  if (a.options.length === 0 || b.options.length === 0) {
    const isAsset = a.hasNonUsdcOption || b.hasNonUsdcOption;
    return baseReport(
      isAsset ? 'asset_mismatch' : 'incomplete_or_unpayable',
      isAsset
        ? `Cannot compare quotes: asset mismatch (one or both sellers do not quote USDC on a supported network). Seller A quotes: ${sellerAPrices.join(', ')}. Seller B quotes: ${sellerBPrices.join(', ')}.`
        : `Cannot compare quotes: one or both sellers returned no v2 USDC payment option (for example v1 body-only or non-x402 402). Seller A quotes: ${sellerAPrices.join(', ')}. Seller B quotes: ${sellerBPrices.join(', ')}.`,
    );
  }

  const aExact = a.options.filter((o) => o.billingUnit === 'exact_per_request');
  const bExact = b.options.filter((o) => o.billingUnit === 'exact_per_request');

  if (aExact.length === 0 || bExact.length === 0) {
    return baseReport(
      'billing_unit_mismatch',
      `Cannot compare quotes: billing unit mismatch ("upto" authorizes a maximum cap settled by actual usage, whereas "exact" is a fixed per-request price). Seller A quotes: ${sellerAPrices.join(', ')}. Seller B quotes: ${sellerBPrices.join(', ')}. Needs review.`,
    );
  }

  const lowestByNetwork = (opts: ParsedQuoteOption[]) => {
    const map = new Map<string, ParsedQuoteOption>();
    for (const opt of opts) {
      const prev = map.get(opt.network);
      if (!prev || BigInt(opt.amount) < BigInt(prev.amount)) map.set(opt.network, opt);
    }
    return map;
  };

  const aByNet = lowestByNetwork(aExact);
  const bByNet = lowestByNetwork(bExact);
  const sharedNetworks = [...aByNet.keys()].filter((net) => bByNet.has(net));

  if (sharedNetworks.length === 0) {
    return baseReport(
      'network_mismatch',
      `Cannot compare quotes: network mismatch (no shared network with USDC "exact" pricing). Seller A quotes: ${sellerAPrices.join(', ')}. Seller B quotes: ${sellerBPrices.join(', ')}. Needs review.`,
    );
  }

  const sharedComparisons: RailComparison[] = sharedNetworks.map((network) => {
    const optA = aByNet.get(network)!;
    const optB = bByNet.get(network)!;
    const amtA = BigInt(optA.amount);
    const amtB = BigInt(optB.amount);
    const diff = amtA >= amtB ? amtA - amtB : amtB - amtA;
    const cheaperSeller = amtA < amtB ? 'seller_a' : amtB < amtA ? 'seller_b' : 'tie';
    return {
      asset: 'USDC',
      network,
      billingUnit: 'exact_per_request',
      sellerAAmount: optA.amount,
      sellerADisplay: optA.displayPrice,
      sellerBAmount: optB.amount,
      sellerBDisplay: optB.displayPrice,
      cheaperSeller,
      differenceBaseUnits: diff.toString(),
      differenceDisplay: formatUsdcUnits(diff),
    };
  });

  const nonTieWinners = new Set(sharedComparisons.map((c) => c.cheaperSeller).filter((w) => w !== 'tie'));
  if (nonTieWinners.size > 1) {
    return baseReport(
      'rail_dependent_winner',
      `Cannot pick a single cheaper seller without knowing the settlement network: ${sharedComparisons.map((c) => `on ${c.network}, Seller A is ${c.sellerADisplay} vs Seller B ${c.sellerBDisplay}`).join('; ')}. Needs review.`,
      sharedComparisons,
    );
  }

  const overallWinner: 'seller_a' | 'seller_b' | 'tie' =
    nonTieWinners.size === 1 ? ([...nonTieWinners][0] as 'seller_a' | 'seller_b') : 'tie';
  const primary = sharedComparisons[0]!;
  const headline =
    overallWinner === 'tie'
      ? `Tie on ${primary.network} (USDC, exact): both Seller A and Seller B quote ${primary.sellerADisplay} (amount "${primary.sellerAAmount}").`
      : `${overallWinner === 'seller_a' ? 'Seller A' : 'Seller B'} is cheaper on ${primary.network} (USDC, exact): Seller A quotes ${primary.sellerADisplay} (amount "${primary.sellerAAmount}") vs Seller B ${primary.sellerBDisplay} (amount "${primary.sellerBAmount}"), saving ${primary.differenceDisplay} (${primary.differenceBaseUnits} base units).`;

  return {
    comparable: true,
    cheaperSeller: overallWinner,
    sharedComparisons,
    sellerAPrices,
    sellerBPrices,
    sellerAFixes: 0,
    sellerBFixes: 0,
    summary: `${headline} fixes: 0 on both sellers. Nothing was signed or paid.`,
    sellerA,
    sellerB,
    signedOrPaid: false,
  };
}

export interface BoundCompareOptions {
  sellerAUrl: string;
  sellerBUrl: string;
  allowLocal?: boolean;
  checkOptions?: Omit<Check402ToolOptions, 'allowLocal' | 'allowHosts'>;
}

function originOf(raw: string): string | null {
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

export function createCompareQuotesTool(bound: BoundCompareOptions) {
  const originA = originOf(bound.sellerAUrl);
  const originB = originOf(bound.sellerBUrl);
  if (!originA || !originB) throw new Error('Both approved seller URLs must be valid URLs.');

  const hostA = new URL(bound.sellerAUrl).hostname.toLowerCase();
  const hostB = new URL(bound.sellerBUrl).hostname.toLowerCase();
  const isLoopback = (h: string) => h === 'localhost' || h === '127.0.0.1';
  const allowLocal = bound.allowLocal ?? (isLoopback(hostA) && isLoopback(hostB));

  return tool({
    name: 'compare_x402_quotes',
    description:
      'Read-only pre-pay comparison of two x402 seller endpoints for the same request. ' +
      'Runs BondProbe runCheck402 on each URL without a payment header (nothing signed or paid, no wallet read) ' +
      'and deterministically compares prices only when asset, network, and billing unit match with fixes === 0.',
    parameters: z.object({
      sellerAUrl: z.string().describe('Full URL of Seller A (must match the first operator-approved origin).'),
      sellerBUrl: z.string().describe('Full URL of Seller B (must match the second operator-approved origin).'),
      method: z.enum(['GET', 'POST']).default('GET').describe('Shared HTTP method for both quotes.'),
      body: z.string().nullable().default(null).describe('Shared JSON request body when method is POST, or null for GET.'),
    }),
    execute: async ({ sellerAUrl, sellerBUrl, method, body }): Promise<string> => {
      if (originOf(sellerAUrl) !== originA || originOf(sellerBUrl) !== originB) {
        const refusedA: Check402Result = {
          url: sellerAUrl,
          method,
          fixes: null,
          findings: [],
          usdcAmounts: [],
          error: `Refused: tool is pinned to approved origins (${originA} and ${originB}).`,
          signedOrPaid: false,
        };
        const refusedB: Check402Result = { ...refusedA, url: sellerBUrl };
        return JSON.stringify(compareCheckedQuotes(refusedA, refusedB));
      }

      const reqBody = body ?? undefined;
      const [resA, resB] = await Promise.all([
        runCheck402({ url: sellerAUrl, method, body: reqBody }, { ...bound.checkOptions, allowLocal, allowHosts: [hostA] }),
        runCheck402({ url: sellerBUrl, method, body: reqBody }, { ...bound.checkOptions, allowLocal, allowHosts: [hostB] }),
      ]);
      return JSON.stringify(compareCheckedQuotes(resA, resB));
    },
  });
}

type ToolResultInputItem = Extract<AgentInputItem, { type: 'function_call_result' }>;

function isToolResultItem(item: AgentInputItem): item is ToolResultInputItem {
  return typeof item === 'object' && item !== null && 'type' in item && item.type === 'function_call_result';
}

export function createOfflineQuoteModel(bound: { sellerAUrl: string; sellerBUrl: string; method?: 'GET' | 'POST'; body?: string | null }): Model {
  return {
    async getResponse(request: ModelRequest): Promise<ModelResponse> {
      const items = Array.isArray(request.input) ? request.input : [];
      const toolResult = [...items].reverse().find(isToolResultItem);

      if (!toolResult) {
        return {
          usage: new Usage(),
          output: [
            {
              type: 'function_call',
              callId: 'call_compare_x402_1',
              name: 'compare_x402_quotes',
              status: 'completed',
              arguments: JSON.stringify({
                sellerAUrl: bound.sellerAUrl,
                sellerBUrl: bound.sellerBUrl,
                method: bound.method ?? 'GET',
                body: bound.body ?? null,
              }),
            },
          ],
        };
      }

      const outVal: unknown = toolResult.output;
      const rawText =
        typeof outVal === 'string'
          ? outVal
          : typeof outVal === 'object' && outVal !== null && 'text' in outVal
            ? String((outVal as { text: unknown }).text)
            : JSON.stringify(outVal);
      const parsed = JSON.parse(rawText) as QuoteComparisonReport;

      return {
        usage: new Usage(),
        output: [
          {
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text: parsed.summary }],
          },
        ],
      };
    },
    async *getStreamedResponse(): AsyncIterable<never> {
      throw new Error('Streaming is not used in offline quote comparison.');
    },
  };
}

export function createQuoteCompareAgent(bound: BoundCompareOptions, model?: string | Model) {
  return new Agent({
    name: 'x402 Quote Comparison Agent',
    instructions: [
      'Before any purchase, call compare_x402_quotes once to inspect Seller A and Seller B for the same request.',
      'Only rank a cheaper seller when comparable is true (same asset, network, and exact billing unit, with fixes === 0 on both).',
      'Always state both sellers\' quoted prices, fixes counts, and when comparable is false explain clearly why the offers need human review.',
      'Nothing is signed or paid by this check.',
    ].join('\n'),
    model: model ?? process.env.OPENAI_MODEL ?? 'gpt-4.1-mini',
    tools: [createCompareQuotesTool(bound)],
  });
}

export async function runQuoteComparisonAgent(
  bound: BoundCompareOptions & { method?: 'GET' | 'POST'; body?: string | null },
  options: { offline?: boolean; model?: string | Model } = {},
): Promise<{ finalOutput: string }> {
  const useOffline = Boolean(options.offline || !process.env.OPENAI_API_KEY);
  if (useOffline) setTracingDisabled(true);

  const chosenModel =
    options.model ??
    (useOffline
      ? createOfflineQuoteModel({
          sellerAUrl: bound.sellerAUrl,
          sellerBUrl: bound.sellerBUrl,
          method: bound.method,
          body: bound.body,
        })
      : process.env.OPENAI_MODEL ?? 'gpt-4.1-mini');

  const agent = createQuoteCompareAgent(bound, chosenModel);
  const result = await run(
    agent,
    `Compare ${bound.sellerAUrl} (Seller A) and ${bound.sellerBUrl} (Seller B) for the same ${bound.method ?? 'GET'} request. Report both prices, which quote is cheaper, or why they cannot be compared.`,
  );
  return { finalOutput: String(result.finalOutput ?? '') };
}

export const FIXTURE_NETWORKS = {
  solanaMainnet: {
    network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    usdc: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    payTo: '9hiCZZ6ddFG9oJBR1Su43Pj4JRFHeHC5cGiCgXtTuAaK',
    extra: { feePayer: 'Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev' },
  },
  baseMainnet: {
    network: 'eip155:8453',
    usdc: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    payTo: '0x1111111111111111111111111111111111111111',
    extra: { name: 'USD Coin', version: '2', facilitatorAddress: '0x2222222222222222222222222222222222222222' },
  },
} as const;

export interface LocalFixtureSpec {
  pathname?: string;
  brokenHeader?: boolean;
  accepts?: Record<string, unknown>[];
  extensions?: Record<string, unknown>;
}

export async function startLocal402Fixture(spec: LocalFixtureSpec): Promise<{ url: string; server: Server; close: () => Promise<void> }> {
  const pathname = spec.pathname ?? '/paid';
  let url = '';
  const server = createServer((_req, res) => {
    if (spec.brokenHeader) {
      res.writeHead(402, { 'content-type': 'application/json', 'connection': 'close', 'payment-required': 'not-valid-base64' });
      res.end('{"error":"payment required"}');
      return;
    }
    const payload: Record<string, unknown> = {
      x402Version: 2,
      resource: {
        url,
        description: 'Local x402 quote fixture',
        mimeType: 'application/json',
      },
      accepts: spec.accepts ?? [],
    };
    if (spec.extensions) payload.extensions = spec.extensions;
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    res.writeHead(402, { 'content-type': 'application/json', 'connection': 'close', 'payment-required': encoded });
    res.end('{}');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  url = formatUrl({ protocol: 'http', hostname: '127.0.0.1', port: addr.port, pathname });

  return {
    url,
    server,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
