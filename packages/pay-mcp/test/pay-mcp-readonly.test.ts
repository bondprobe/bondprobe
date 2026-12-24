// Read-only bundle (.mcpb): setup_check diagnostics, RPC secret redaction, update lookup, tool allowlist, and that the
// entry point never reads a wallet key even when the environment points at one.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { GENESIS, LOADER_UPGRADEABLE } from '@bondprobe/pay-mcp/bond-v2-exposure';
import { classifyFetchError, latestBundleFromGitHub, newer, retryAfterSeconds, rpcConfig, setupCheck, type SetupDeps } from '@bondprobe/pay-mcp/readonly-setup';
import { createReadonlyServer, READONLY_TOOLS } from '@bondprobe/pay-mcp/readonly-server';

const MAIN = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
const PROGRAM = 'Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev';
const SECRET = 'SeCrEtKey0123456789abcdefXYZ';
const SECRET_URL = `https://rpc.example.com/${SECRET}/?api-key=${SECRET}`;

type Handler = (method: string) => Response | Promise<Response> | Error;
const rpcOk = (result: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200 });
function mockFetch(h: Handler): typeof fetch {
  return (async (_u: unknown, init?: RequestInit) => {
    const method = JSON.parse(String(init?.body ?? '{}')).method as string;
    const r = await h(method);
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;
}
const healthy: Handler = (m) => m === 'getGenesisHash' ? rpcOk(GENESIS[MAIN]) : rpcOk({ value: { owner: LOADER_UPGRADEABLE, executable: true } });
const deps = (over: Partial<SetupDeps> = {}): SetupDeps => ({
  fetch: mockFetch(healthy), network: MAIN, networkName: 'mainnet', rpc: rpcConfig(undefined, MAIN), v2Program: PROGRAM,
  bundleVersion: '0.26.0', nodeVersion: '24.23.0', platform: 'win32', ...over,
});
const status = (r: Awaited<ReturnType<typeof setupCheck>>, id: string) => r.checks.find((c) => c.id === id)?.status;
const errWithCode = (code: string, name = 'TypeError') => Object.assign(new Error(`fetch failed ${SECRET_URL}`), { name, cause: { code } });

describe('rpcConfig', () => {
  it('empty = default public RPC, https only, no silent fallback', () => {
    expect(rpcConfig('', MAIN)).toEqual({ kind: 'default', url: 'https://api.mainnet-beta.solana.com' });
    expect(rpcConfig('  ', MAIN).kind).toBe('default');
    expect(rpcConfig('http://x.example', MAIN)).toEqual({ kind: 'custom', url: null, problem: 'not_https' });
    expect(rpcConfig('not a url', MAIN)).toEqual({ kind: 'custom', url: null, problem: 'not_a_url' });
    expect(rpcConfig(SECRET_URL, MAIN).kind).toBe('custom');
  });
});

describe('setup_check', () => {
  it('healthy setup: ready, 2 RPC requests, update skipped without lookup', async () => {
    const r = await setupCheck(deps());
    expect(r.result).toBe('ready');
    expect(r.checks.map((c) => [c.id, c.status])).toEqual([['runtime', 'pass'], ['read_only', 'pass'], ['config', 'pass'], ['rpc', 'pass'], ['network', 'pass'], ['bond_v2_program', 'pass'], ['update', 'skipped']]);
    expect(r.support.rpcRequests).toBe(2);
  });
  it('old Node fails runtime', async () => {
    expect(status(await setupCheck(deps({ nodeVersion: '20.11.0' })), 'runtime')).toBe('fail');
  });
  it('bad settings: later checks skipped, no request made', async () => {
    let calls = 0;
    const r = await setupCheck(deps({ rpc: rpcConfig('http://plain.example', MAIN), fetch: mockFetch(() => { calls++; return rpcOk(null); }) }));
    expect(r.result).toBe('not_ready');
    expect(status(r, 'config')).toBe('fail');
    expect(['rpc', 'network', 'bond_v2_program'].map((id) => status(r, id))).toEqual(['skipped', 'skipped', 'skipped']);
    expect(calls).toBe(0);
    expect(status(await setupCheck(deps({ networkProblem: 'x' })), 'config')).toBe('fail');
  });
  it.each([
    ['dns', () => errWithCode('ENOTFOUND')],
    ['tls', () => errWithCode('UNABLE_TO_VERIFY_LEAF_SIGNATURE')],
    ['timeout', () => Object.assign(new Error('t'), { name: 'TimeoutError' })],
    ['http 401', () => new Response('no', { status: 401 })],
    ['http 429', () => new Response('slow', { status: 429, headers: { 'retry-after': '30' } })],
    ['method missing', () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: SECRET } }), { status: 200 })],
    ['not json', () => new Response('<html>', { status: 200 })],
  ])('RPC failure (%s): fails rpc, skips the rest, never prints the RPC URL or key', async (_n, make) => {
    const r = await setupCheck(deps({ rpc: rpcConfig(SECRET_URL, MAIN), fetch: mockFetch(() => make()) }));
    expect(status(r, 'rpc')).toBe('fail');
    expect(status(r, 'network')).toBe('skipped');
    const text = JSON.stringify(r);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('rpc.example.com');
    expect(r.support.rpc).toBe('custom');
  });
  it('429 reports the Retry-After hint', async () => {
    const r = await setupCheck(deps({ fetch: mockFetch(() => new Response('', { status: 429, headers: { 'retry-after': '30' } })) }));
    expect(r.checks.find((c) => c.id === 'rpc')!.detail).toContain('retry after 30');
  });
  it('wrong network fails network and skips the program', async () => {
    const r = await setupCheck(deps({ fetch: mockFetch(() => rpcOk(GENESIS['solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1'])) }));
    expect([status(r, 'network'), status(r, 'bond_v2_program')]).toEqual(['fail', 'skipped']);
  });
  it('program missing on mainnet fails', async () => {
    const r = await setupCheck(deps({ fetch: mockFetch((m) => m === 'getGenesisHash' ? rpcOk(GENESIS[MAIN]) : rpcOk({ value: null })) }));
    expect(status(r, 'bond_v2_program')).toBe('fail');
  });
  it('update: newer release warns, failure is ignored', async () => {
    expect(status(await setupCheck(deps({ latestBundle: async () => '0.27.0' })), 'update')).toBe('warn');
    expect(status(await setupCheck(deps({ latestBundle: async () => '0.26.0' })), 'update')).toBe('pass');
    const r = await setupCheck(deps({ latestBundle: async () => { throw new Error('offline'); } }));
    expect(status(r, 'update')).toBe('skipped');
    expect(r.result).toBe('ready');
    const n = await setupCheck(deps({ latestBundle: async () => null }));
    expect(status(n, 'update')).toBe('pass');
    expect(n.checks.find((c) => c.id === 'update')!.detail).toContain('No extension bundle was found');
  });
  it.each([
    ['null envelope', () => new Response('null', { status: 200 })],
    ['no jsonrpc field', () => new Response(JSON.stringify({ result: GENESIS[MAIN] }), { status: 200 })],
    ['wrong id', () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 7, result: GENESIS[MAIN] }), { status: 200 })],
    ['error without jsonrpc', () => new Response(JSON.stringify({ id: 1, error: { code: -32601 } }), { status: 200 })],
    ['genesis not a string', () => rpcOk(12345)],
    ['genesis not base58', () => rpcOk('not a hash!')],
  ])('malformed answer (%s) is bad_response, not a network mismatch', async (_n, make) => {
    const r = await setupCheck(deps({ fetch: mockFetch(() => make()) }));
    expect(status(r, 'rpc')).toBe('fail');
    expect(r.checks.find((c) => c.id === 'rpc')!.detail).toContain('not valid JSON-RPC');
    expect(status(r, 'network')).toBe('skipped');
  });
  it('a timeout while reading the body is a timeout', async () => {
    const body = new ReadableStream({ start(c) { c.error(Object.assign(new Error('x'), { name: 'TimeoutError' })); } });
    const r = await setupCheck(deps({ fetch: mockFetch(() => new Response(body, { status: 200 })) }));
    expect(r.checks.find((c) => c.id === 'rpc')!.detail).toContain('did not answer in time');
  });
  it('program account with a malformed shape is not taken as deployed', async () => {
    const r = await setupCheck(deps({ fetch: mockFetch((m) => m === 'getGenesisHash' ? rpcOk(GENESIS[MAIN]) : rpcOk({ value: { owner: LOADER_UPGRADEABLE, executable: 'yes' } })) }));
    expect(status(r, 'bond_v2_program')).toBe('warn');
  });
  it('RPC requests refuse redirects', async () => {
    const seen: (RequestRedirect | undefined)[] = [];
    const f = (async (_u: unknown, init?: RequestInit) => { seen.push(init?.redirect); return healthy(JSON.parse(String(init?.body)).method) as Response; }) as typeof fetch;
    await setupCheck(deps({ fetch: f }));
    expect(seen).toEqual(['error', 'error']);
  });
  it('Retry-After: seconds, HTTP date, junk', () => {
    expect(retryAfterSeconds('30')).toBe(30);
    expect(retryAfterSeconds(new Date(1_000_000 + 45_000).toUTCString(), 1_000_000)).toBe(45);
    expect(retryAfterSeconds('soon')).toBeUndefined();
    expect(retryAfterSeconds('2026-12-24')).toBeUndefined(); // not the HTTP date form
    expect(retryAfterSeconds(new Date(1_045_000).toUTCString(), 1_000_750)).toBe(45); // 44.25 s rounds up
    expect(retryAfterSeconds('Mon, 31 Feb 2026 10:00:00 GMT')).toBeUndefined(); // impossible date
    expect(retryAfterSeconds(null)).toBeUndefined();
  });
  it('installed version newer than the published one: no false "latest" claim', async () => {
    const r = await setupCheck(deps({ latestBundle: async () => '0.25.0' }));
    expect(r.checks.find((c) => c.id === 'update')!.detail).toContain('No newer published version');
  });
  it('RPC address: credentials refused, unfilled placeholder means default', async () => {
    expect(rpcConfig('https://u:p@rpc.example.com/', MAIN)).toEqual({ kind: 'custom', url: null, problem: 'has_credentials' });
    expect(rpcConfig('${user_config.rpc_url}', MAIN).kind).toBe('default');
    const r = await setupCheck(deps({ rpc: rpcConfig('https://u:p@rpc.example.com/', MAIN) }));
    expect(status(r, 'config')).toBe('fail');
    expect(JSON.stringify(r)).not.toContain('u:p@');
  });
  it('classifyFetchError walks nested causes', () => {
    expect(classifyFetchError({ name: 'TypeError', cause: { name: 'Error', cause: { code: 'ENOTFOUND' } } })).toBe('dns');
    expect(classifyFetchError({ cause: { code: 'UND_ERR_BODY_TIMEOUT' } })).toBe('timeout');
    expect(classifyFetchError({ cause: { code: 'ETIMEDOUT' } })).toBe('timeout');
  });
  it('classifyFetchError uses codes only', () => {
    expect(classifyFetchError(errWithCode('EAI_AGAIN'))).toBe('dns');
    expect(classifyFetchError(errWithCode('ECONNREFUSED'))).toBe('connect');
  });
});

describe('update lookup', () => {
  it('newer()', () => {
    expect(newer('0.27.0', '0.26.0')).toBe(true);
    expect(newer('0.26.0', '0.26.0')).toBe(false);
    expect(newer('0.25.9', '0.26.0')).toBe(false);
    expect(newer('x', '0.26.0')).toBe(false);
  });
  it('skips a newer release without a .mcpb (npm only) and drafts', async () => {
    const list = [
      { tag_name: 'release-3', assets: [] },
      { tag_name: 'release-2', draft: true, assets: [{ name: 'bondprobe-readonly-0.28.0.mcpb' }] },
      { tag_name: 'release-1', assets: [{ name: 'other.zip' }, { name: 'bondprobe-readonly-0.26.1.mcpb' }] },
    ];
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = (async (url: string, init?: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify(list), { status: 200 }); }) as unknown as typeof fetch;
    expect(await latestBundleFromGitHub(f)).toBe('0.26.1');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toContain('per_page=100');
    expect(calls[0]!.init?.redirect).toBe('error');
    // pre-releases skipped; the highest version wins whatever the order
    const list2 = [
      { assets: [{ name: 'bondprobe-readonly-0.26.2.mcpb' }] },
      { prerelease: true, assets: [{ name: 'bondprobe-readonly-0.30.0.mcpb' }] },
      { assets: [{ name: 'bondprobe-readonly-0.27.0.mcpb' }] },
      { assets: 'not a list' },
    ];
    const f2 = (async () => new Response(JSON.stringify(list2), { status: 200 })) as unknown as typeof fetch;
    expect(await latestBundleFromGitHub(f2)).toBe('0.27.0');
    const bad = (async () => new Response('x', { status: 403 })) as unknown as typeof fetch;
    await expect(latestBundleFromGitHub(bad)).rejects.toThrow();
    const none = (async () => new Response(JSON.stringify([{ assets: [] }]), { status: 200 })) as unknown as typeof fetch;
    expect(await latestBundleFromGitHub(none)).toBeNull();
    for (const body of ['null', '{}']) {
      const odd = (async () => new Response(body, { status: 200 })) as unknown as typeof fetch;
      await expect(latestBundleFromGitHub(odd)).rejects.toThrow();
    }
  });
});

describe('read-only server', () => {
  it('lists exactly the allowlisted tools', async () => {
    const server = createReadonlyServer({ env: { X402_KEYPAIR_PATH: '/nope' }, fetch: mockFetch(healthy), nodeVersion: '24.23.0', platform: 'win32', bundleVersion: '0.26.0', updateCheck: false });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: 't', version: '0' });
    await client.connect(b);
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(tools).toEqual([...READONLY_TOOLS].sort());
    const r = await client.callTool({ name: 'setup_check', arguments: {} });
    expect(JSON.parse((r.content as { text: string }[])[0]!.text).result).toBe('ready');
    await client.close();
  });
  it('bad network setting: exposure refuses and points to setup_check', async () => {
    const server = createReadonlyServer({ env: { X402_NETWORK: 'Devnet' }, fetch: mockFetch(healthy), nodeVersion: '24.23.0', platform: 'win32', bundleVersion: '0.26.0', updateCheck: false });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: 't', version: '0' });
    await client.connect(b);
    const r = await client.callTool({ name: 'bond_v2_exposure', arguments: { deal: PROGRAM } });
    expect(r.isError).toBe(true);
    expect((r.content as { text: string }[])[0]!.text).toContain('setup_check');
    await client.close();
  });
});

describe('read-only entry point (process)', () => {
  it('never opens a wallet key file and offers only the allowlist, even with wallet variables set', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ro-'));
    const key = join(dir, 'fake-key.json');
    writeFileSync(key, '[1,2,3]');
    const log = join(dir, 'fs.log');
    // Records every fs open/read of the fake key path (sync, async and promise APIs) before any module loads
    const hook = join(dir, 'hook.cjs');
    writeFileSync(hook, `const fs=require('fs'),fsp=require('fs/promises');const K=${JSON.stringify(key)},L=${JSON.stringify(log)};
const w=(n,o,obj)=>{const f=obj[n];obj[n]=function(p,...a){try{if(String(p)===K)fs.appendFileSync(L,n+'\\n')}catch{}return f.call(this,p,...a)}};
for(const n of ['readFileSync','openSync','readFile','open','createReadStream','statSync','existsSync','accessSync'])w(n,0,fs);
for(const n of ['readFile','open','stat','access'])w(n,0,fsp);`);
    writeFileSync(log, '');
    // A local port that was just closed: connection refused (port 1 would be rejected by fetch before connecting)
    const port = await new Promise<number>((res) => { const sv = createServer().listen(0, '127.0.0.1', () => { const p = (sv.address() as { port: number }).port; sv.close(() => res(p)); }); });
    const entry = fileURLToPath(new URL('../src/readonly.ts', import.meta.url));
    const child = spawn(process.execPath, ['--require', hook, '--import', 'tsx', entry], {
      env: { ...process.env, X402_KEYPAIR_PATH: key, X402_EVM_KEY_PATH: key, X402_READ_ONLY: '0', BONDPROBE_UPDATE_CHECK: 'off', X402_RPC_URL: `https://127.0.0.1:${port}/` },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let outBuf = '';
    child.stdout.on('data', (c) => { outBuf += c; });
    const send = (m: unknown) => child.stdin.write(JSON.stringify(m) + '\n');
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'setup_check', arguments: {} } });
    const deadline = Date.now() + 30_000;
    while (!outBuf.includes('"id":3') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    child.kill();
    const lines = outBuf.trim().split('\n').map((l) => JSON.parse(l));
    for (const l of lines) expect(l.jsonrpc).toBe('2.0'); // stdout carries MCP messages only
    const list = lines.find((l) => l.id === 2);
    expect(list.result.tools.map((t: { name: string }) => t.name).sort()).toEqual([...READONLY_TOOLS].sort());
    expect(lines.find((l) => l.id === 1).result.serverInfo.name).toBe('bondprobe-readonly');
    const sc = JSON.parse(lines.find((l) => l.id === 3).result.content[0].text);
    expect(sc.checks.find((c: { id: string }) => c.id === 'rpc').status).toBe('fail'); // closed port refuses
    expect(JSON.stringify(sc)).not.toContain('127.0.0.1');
    expect(readFileSync(log, 'utf8')).toBe('');
    // Control: the same hook does see the full server (server.ts) reading that key, so an empty log above means something
    const full = spawn(process.execPath, ['--require', hook, '--import', 'tsx', fileURLToPath(new URL('../src/server.ts', import.meta.url))], {
      env: { ...process.env, X402_KEYPAIR_PATH: key, X402_RPC_URL: 'https://127.0.0.1:1/', X402_TRUST_FILE: 'off', X402_HISTORY_PATH: join(dir, 'h.jsonl') }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const until = Date.now() + 30_000;
    while (!readFileSync(log, 'utf8') && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
    full.kill();
    expect(readFileSync(log, 'utf8')).not.toBe('');
  }, 70_000);
});
