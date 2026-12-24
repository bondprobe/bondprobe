// setup_check for the read-only bundle (one-click .mcpb install): says in plain words what works, what does not, and what
// to do next. Read only: no wallet, no signing. Network checks run only when the tool is called, with a timeout and at most
// 3 RPC requests per call (plus one optional update lookup). The RPC URL is never printed (provider URLs often carry keys).
import { GENESIS, LOADER_UPGRADEABLE } from './bond-v2-exposure.js';

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'skipped';
export interface Check { id: string; status: CheckStatus; detail: string; next?: string }

/** Why an RPC request failed, without the URL or the raw error text */
export type RpcProblem =
  | 'dns' | 'tls' | 'timeout' | 'connect' | 'http_auth' | 'http_rate_limited' | 'http_error'
  | 'method_unsupported' | 'rpc_error' | 'bad_response';

export class RpcFailure extends Error {
  constructor(readonly problem: RpcProblem, readonly retryAfter?: number) { super(problem); }
}

export interface RpcConfig {
  /** 'default' = the public RPC of the chosen network; 'custom' = a URL the user entered */
  kind: 'default' | 'custom';
  /** null when the entered value is not a usable https URL */
  url: string | null;
  problem?: 'not_https' | 'not_a_url' | 'has_credentials';
}

export const DEFAULT_RPC: Record<string, string> = {
  'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp': 'https://api.mainnet-beta.solana.com',
  'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1': 'https://api.devnet.solana.com',
};

/** Empty or unset = the network's default public RPC; anything else must be an https URL (no silent fallback) */
export function rpcConfig(raw: string | undefined, network: string): RpcConfig {
  const v = (raw ?? '').trim();
  // An unfilled installer placeholder means the setting was left empty
  if (!v || /^\$\{user_config\.[^}]*\}$/.test(v)) return { kind: 'default', url: DEFAULT_RPC[network] ?? null };
  let u: URL;
  try { u = new URL(v); } catch { return { kind: 'custom', url: null, problem: 'not_a_url' }; }
  if (u.protocol !== 'https:') return { kind: 'custom', url: null, problem: 'not_https' };
  // fetch() refuses URLs with user:password@ and the error would be a confusing "connect" failure
  if (u.username || u.password) return { kind: 'custom', url: null, problem: 'has_credentials' };
  return { kind: 'custom', url: u.toString() };
}

/** Classify a fetch failure by error codes only (the message can contain the URL) */
export function classifyFetchError(e: unknown): RpcProblem {
  // Walk the error and up to 3 nested causes (undici and proxies wrap the real error)
  const names: string[] = [], codes: string[] = [];
  let cur = e as { name?: unknown; code?: unknown; cause?: unknown } | undefined;
  for (let i = 0; i < 4 && cur && typeof cur === 'object'; i++) {
    if (typeof cur.name === 'string') names.push(cur.name);
    if (typeof cur.code === 'string') codes.push(cur.code);
    cur = cur.cause as typeof cur;
  }
  const has = (re: RegExp) => codes.some((c) => re.test(c));
  if (names.some((n) => n === 'TimeoutError' || n === 'AbortError') || has(/^(UND_ERR_(CONNECT|HEADERS|BODY)_TIMEOUT|ETIMEDOUT)$/)) return 'timeout';
  if (has(/^(ENOTFOUND|EAI_AGAIN)$/)) return 'dns';
  if (has(/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY/i)) return 'tls';
  return 'connect';
}

/** Retry-After as whole seconds (delay-seconds or HTTP date); undefined when it cannot be read */
export function retryAfterSeconds(v: string | null, now = Date.now()): number | undefined {
  if (!v) return undefined;
  const t = v.trim();
  if (/^\d{1,6}$/.test(t)) return Number(t);
  // HTTP date form only (e.g. "Wed, 21 Oct 2015 07:28:00 GMT"); other strings Date.parse might accept are ignored
  if (!/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(t)) return undefined;
  const at = Date.parse(t);
  if (!Number.isFinite(at) || new Date(at).toUTCString() !== t) return undefined; // rejects impossible dates and wrong weekdays
  return Math.max(0, Math.ceil((at - now) / 1000));
}

/** One JSON-RPC call with a timeout; throws RpcFailure with a coded reason */
export async function rpcCall(f: typeof fetch, url: string, method: string, params: unknown[], timeoutMs = 8_000): Promise<unknown> {
  let r: Response;
  try {
    // redirect: 'error' keeps the request count exact and the request on the configured host
    r = await f(url, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) { throw new RpcFailure(classifyFetchError(e)); }
  if (r.status === 401 || r.status === 403) throw new RpcFailure('http_auth');
  if (r.status === 429) throw new RpcFailure('http_rate_limited', retryAfterSeconds(r.headers.get('retry-after')));
  if (!r.ok) throw new RpcFailure('http_error');
  let j: unknown;
  try { j = await r.json(); } catch (e) {
    const p = classifyFetchError(e);
    throw new RpcFailure(p === 'timeout' ? 'timeout' : 'bad_response');
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new RpcFailure('bad_response');
  const env = j as { jsonrpc?: unknown; id?: unknown; result?: unknown; error?: unknown };
  if (env.jsonrpc !== '2.0' || env.id !== 1) throw new RpcFailure('bad_response');
  if (env.error !== undefined) {
    const code = env.error && typeof env.error === 'object' ? (env.error as { code?: unknown }).code : undefined;
    throw new RpcFailure(code === -32601 ? 'method_unsupported' : 'rpc_error');
  }
  if (!('result' in env)) throw new RpcFailure('bad_response');
  return env.result;
}

const RPC_TEXT: Record<RpcProblem, { detail: string; next: string }> = {
  dns: { detail: 'The RPC host name could not be found (DNS).', next: 'Check the internet connection, or the RPC address in the extension settings.' },
  tls: { detail: 'The secure (TLS) connection to the RPC failed.', next: 'A proxy or security program may be intercepting HTTPS. Try another network or ask your administrator.' },
  timeout: { detail: 'The RPC did not answer in time.', next: 'Try again in a minute. If it keeps happening, set your own RPC address in the extension settings.' },
  connect: { detail: 'Could not connect to the RPC.', next: 'Check the internet connection. A firewall may block it.' },
  http_auth: { detail: 'The RPC refused the request (401/403): the address or its key is not accepted.', next: 'Check the RPC address from your provider in the extension settings.' },
  http_rate_limited: { detail: 'The RPC is rate limiting requests (429). Public RPCs have low limits.', next: 'Wait and try again, or set your own RPC address (for example from an RPC provider) in the extension settings.' },
  http_error: { detail: 'The RPC answered with an HTTP error.', next: 'Try again later, or use another RPC address.' },
  method_unsupported: { detail: 'The RPC does not support a method this tool needs.', next: 'Use a full Solana RPC endpoint.' },
  rpc_error: { detail: 'The RPC returned an error.', next: 'Try again later, or use another RPC address.' },
  bad_response: { detail: 'The RPC answer was not valid JSON-RPC.', next: 'Check that the address is a Solana RPC endpoint.' },
};

export interface SetupDeps {
  fetch: typeof fetch;
  network: string; // CAIP-2, from the policy
  networkName: 'mainnet' | 'devnet';
  networkProblem?: string; // X402_NETWORK could not be read
  rpc: RpcConfig;
  v2Program: string;
  bundleVersion: string;
  nodeVersion: string; // process.versions.node
  platform: string;
  /** Latest released bundle version (from the newest GitHub release that carries a .mcpb); null = could not tell. Optional. */
  latestBundle?: () => Promise<string | null>;
}

const ok = (id: string, detail: string): Check => ({ id, status: 'pass', detail });

export async function setupCheck(d: SetupDeps) {
  const checks: Check[] = [];
  let requests = 0;
  const major = Number(d.nodeVersion.split('.')[0]);
  checks.push(major >= 22 ? ok('runtime', `Node.js ${d.nodeVersion} (22 or newer needed).`)
    : { id: 'runtime', status: 'fail', detail: `Node.js ${d.nodeVersion} is too old (22 or newer needed).`, next: 'Update Claude Desktop. In Settings > Extensions > Advanced settings, keep "Use built-in Node.js for MCP" on.' });
  checks.push(ok('read_only', 'Read-only mode: no wallet is loaded and no signing or payment tool is offered.'));

  let config: Check;
  if (d.networkProblem) config = { id: 'config', status: 'fail', detail: `Network setting not understood (${d.networkProblem}).`, next: 'Choose mainnet or devnet in the extension settings.' };
  else if (!d.rpc.url) config = { id: 'config', status: 'fail', detail: d.rpc.problem === 'not_https' ? 'The RPC address must start with https://.' : d.rpc.problem === 'has_credentials' ? 'The RPC address contains a user name or password (user:pass@host), which is not supported. Use the provider\'s key-in-URL form instead.' : 'The RPC address is not a valid URL.', next: 'Fix the RPC address in the extension settings, or leave it empty to use the public RPC.' };
  else config = ok('config', `Network ${d.networkName}, ${d.rpc.kind === 'default' ? 'public RPC (default; low rate limits)' : 'custom RPC address (hidden)'}.`);
  checks.push(config);

  const skip = (id: string, why: string) => checks.push({ id, status: 'skipped', detail: `Not checked: ${why}.` });
  if (config.status !== 'pass' || !d.rpc.url) {
    skip('rpc', 'the settings above need fixing first'); skip('network', 'no RPC'); skip('bond_v2_program', 'no RPC');
  } else {
    const url = d.rpc.url;
    let genesis: string | null = null;
    try {
      requests++;
      const g = await rpcCall(d.fetch, url, 'getGenesisHash', []);
      if (typeof g !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(g)) throw new RpcFailure('bad_response');
      genesis = g;
      checks.push(ok('rpc', 'The RPC answered. (One answer does not show how much of its rate limit is left.)'));
    }
    catch (e) {
      const p = e instanceof RpcFailure ? e.problem : 'connect';
      const t = RPC_TEXT[p];
      checks.push({ id: 'rpc', status: 'fail', detail: t.detail + (e instanceof RpcFailure && e.retryAfter !== undefined ? ` (retry after ${e.retryAfter} s)` : ''), next: t.next });
    }
    if (genesis === null) { skip('network', 'the RPC did not answer'); skip('bond_v2_program', 'the RPC did not answer'); }
    else if (genesis !== GENESIS[d.network]) {
      checks.push({ id: 'network', status: 'fail', detail: `The RPC serves a different Solana network than ${d.networkName}.`, next: `Use an RPC for ${d.networkName}, or change the network setting.` });
      skip('bond_v2_program', 'wrong network');
    } else {
      checks.push(ok('network', `The RPC serves Solana ${d.networkName}.`));
      try {
        requests++;
        const r = await rpcCall(d.fetch, url, 'getAccountInfo', [d.v2Program, { encoding: 'base64', commitment: 'confirmed', dataSlice: { offset: 0, length: 0 } }]);
        if (!r || typeof r !== 'object' || !('value' in r)) throw new RpcFailure('bad_response');
        const v = (r as { value: unknown }).value as { owner?: unknown; executable?: unknown } | null;
        if (v !== null && (typeof v !== 'object' || typeof v.owner !== 'string' || typeof v.executable !== 'boolean')) throw new RpcFailure('bad_response');
        if (v && v.executable === true && v.owner === LOADER_UPGRADEABLE) checks.push(ok('bond_v2_program', 'The Bond v2 program is deployed on this network.'));
        else checks.push({ id: 'bond_v2_program', status: d.networkName === 'mainnet' ? 'fail' : 'warn', detail: 'The Bond v2 program was not found as a deployed program on this network.', next: d.networkName === 'mainnet' ? 'Check the network setting.' : 'bond_v2_exposure gives figures only for the recorded mainnet deployment.' });
      } catch (e) {
        const p = e instanceof RpcFailure ? e.problem : 'connect';
        checks.push({ id: 'bond_v2_program', status: 'warn', detail: `Could not read the program account: ${RPC_TEXT[p].detail}`, next: RPC_TEXT[p].next });
      }
    }
  }

  let update: Check;
  if (!d.latestBundle) update = { id: 'update', status: 'skipped', detail: 'Update check is off.' };
  else {
    let latest: string | null = null;
    let lookedUp = true;
    try { latest = await d.latestBundle(); } catch { latest = null; lookedUp = false; }
    if (!lookedUp) update = { id: 'update', status: 'skipped', detail: 'Could not look up the latest release (this does not affect the other checks).' };
    else if (!latest) update = ok('update', `No extension bundle was found in the releases checked (installed ${d.bundleVersion}).`);
    else if (newer(latest, d.bundleVersion)) update = { id: 'update', status: 'warn', detail: `A newer version (${latest}) is available; installed ${d.bundleVersion}.`, next: 'Download the new .mcpb from https://github.com/bondprobe/bondprobe/releases and install it the same way (it replaces this one).' };
    else update = ok('update', `No newer published version was found (installed ${d.bundleVersion}).`);
  }
  checks.push(update);

  const failed = checks.filter((c) => c.status === 'fail'), warned = checks.filter((c) => c.status === 'warn');
  const summary = failed.length
    ? `Not ready: ${failed.length} problem(s). First fix: ${failed[0]!.next ?? failed[0]!.detail}`
    : warned.length ? `Ready, with ${warned.length} note(s). ${warned[0]!.next ?? warned[0]!.detail}` : 'Ready: read-only tools can be used.';
  return {
    result: failed.length ? 'not_ready' as const : 'ready' as const,
    summary,
    checks,
    support: { bundleVersion: d.bundleVersion, node: d.nodeVersion, platform: d.platform, network: d.networkName, rpc: d.rpc.kind, rpcRequests: requests },
    notes: [
      'Read-only: this extension never signs, sends or moves funds.',
      d.latestBundle ? 'The update check reads the public GitHub releases list once (no personal data is sent). Failures are ignored.' : 'Update check is off.',
    ],
  };
}

/** a > b for dotted numeric versions (pre-release tags are not used) */
export function newer(a: string, b: string): boolean {
  const pa = a.split('.').map((x) => Number.parseInt(x, 10)), pb = b.split('.').map((x) => Number.parseInt(x, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (x !== y) return x > y;
  }
  return false;
}

/** Highest bundle version attached to a published GitHub release (one request, the 100 newest releases; releases
 *  without a .mcpb, drafts and pre-releases are skipped; the highest version wins, whatever the list order) */
export async function latestBundleFromGitHub(f: typeof fetch, repo = 'bondprobe/bondprobe'): Promise<string | null> {
  const r = await f(`https://api.github.com/repos/${repo}/releases?per_page=100`, { redirect: 'error', headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(5_000) });
  if (!r.ok) throw new Error('release list unavailable');
  const list = (await r.json()) as unknown;
  if (!Array.isArray(list)) throw new Error('release list unreadable');
  let best: string | null = null;
  for (const rel of list as { draft?: unknown; prerelease?: unknown; assets?: unknown }[]) {
    if (!rel || typeof rel !== 'object' || rel.draft === true || rel.prerelease === true || !Array.isArray(rel.assets)) continue;
    for (const a of rel.assets as { name?: unknown }[]) {
      const m = /^bondprobe-readonly-(\d{1,4}\.\d{1,4}\.\d{1,4})\.mcpb$/.exec(typeof a?.name === 'string' ? a.name : '');
      if (m && (best === null || newer(m[1]!, best))) best = m[1]!;
    }
  }
  return best;
}
