// The read-only server used by the one-click Claude Desktop bundle (.mcpb). Loaded only through readonly.ts, after the
// wallet environment variables were removed. It registers an allowlist of read-only tools and nothing else: no wallet is
// loaded and no signing, payment or deposit tool exists in this server.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { bondV2Exposure, exposureRpc } from './bond-v2-exposure.js';
import { BOND_V2_PROGRAM } from './bond-v2.js';
import { NETWORKS, policyFromEnv } from './policy.js';
import { latestBundleFromGitHub, rpcConfig, setupCheck, type RpcConfig } from './readonly-setup.js';

/** Tools this server may offer. Anything else is a bug (a test checks the listed tools against this). */
export const READONLY_TOOLS = ['setup_check', 'bond_v2_exposure'] as const;

export interface ReadonlyDeps {
  env: Record<string, string | undefined>;
  fetch: typeof fetch;
  nodeVersion: string;
  platform: string;
  bundleVersion: string;
  /** false turns off the update lookup (tests, offline) */
  updateCheck: boolean;
}

const out = (obj: unknown, isError = false) => ({ content: [{ type: 'text' as const, text: JSON.stringify(obj, null, 2) }], ...(isError ? { isError } : {}) });

export function createReadonlyServer(d: ReadonlyDeps): McpServer {
  let network: string = NETWORKS.mainnet, networkName: 'mainnet' | 'devnet' = 'mainnet', networkProblem: string | undefined;
  let preqMint: string | undefined;
  try {
    const p = policyFromEnv({ X402_NETWORK: d.env.X402_NETWORK });
    network = p.network; networkName = p.network === NETWORKS.devnet ? 'devnet' : 'mainnet'; preqMint = p.mints.PREQ || undefined;
  } catch { networkProblem = 'expected "mainnet" or "devnet"'; }
  const rpc: RpcConfig = rpcConfig(d.env.X402_RPC_URL, network);

  const server = new McpServer({ name: 'bondprobe-readonly', version: d.bundleVersion });
  server.tool(
    'setup_check',
    'BondProbe read-only extension: check the setup and explain in plain words what works, what does not and what to do next (Node.js version, read-only mode, network and RPC settings, RPC reachability and rate limits, the Bond v2 program, and whether a newer version of this extension exists). Read only: never signs or moves funds. Makes at most 3 RPC requests and one lookup of the public GitHub releases list. The RPC address is never shown. Run this first after installing, or whenever a tool fails.',
    {},
    async () => out(await setupCheck({
      fetch: d.fetch, network, networkName, ...(networkProblem ? { networkProblem } : {}), rpc, v2Program: BOND_V2_PROGRAM!,
      bundleVersion: d.bundleVersion, nodeVersion: d.nodeVersion, platform: d.platform,
      ...(d.updateCheck ? { latestBundle: () => latestBundleFromGitHub(d.fetch) } : {}),
    })),
  );
  server.tool(
    'bond_v2_exposure',
    'BondProbe Bond v2, read-only and display only: how much the buyer of a deal could lose, path by path, at the current Solana clock, and per modeled incident the worst case the buyer cannot steer. Anything it cannot confirm is reported as not recognized or unavailable, never assumed. Figures only for the recorded mainnet deployment; the RPC network is checked on every call. The result expires at expiresAt. Never signs or moves funds. If it fails, run setup_check.',
    { deal: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'Solana base58 address').describe('Bond v2 deal account address (base58).') },
    async ({ deal }) => {
      if (networkProblem || !rpc.url) return out({ result: 'refused', reasons: ['the extension settings need fixing first: run setup_check'] }, true);
      const r = await bondV2Exposure({ rpc: exposureRpc(rpc.url, d.fetch), v2Program: BOND_V2_PROGRAM!, network, wallet: null, ...(preqMint ? { preqMint } : {}) }, deal);
      return out(r, r.result !== 'ok');
    },
  );
  return server;
}

export async function startReadonly(bundleVersion: string): Promise<void> {
  const server = createReadonlyServer({
    env: process.env, fetch, nodeVersion: process.versions.node, platform: process.platform, bundleVersion,
    updateCheck: !['off', 'false', '0'].includes((process.env.BONDPROBE_UPDATE_CHECK ?? '').trim().toLowerCase()),
  });
  await server.connect(new StdioServerTransport());
}
