// Build the read-only Claude Desktop bundle (.mcpb) from the pay-mcp npm build (run scripts/prepare-npm.ts first).
// Output: out/mcpb/bondprobe-readonly-<version>.mcpb and its SHA-256. Solana only, no wallet, read-only tools.
// Packing uses the official CLI pinned below (npx @anthropic-ai/mcpb@<pin>); nothing is published.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const MCPB_CLI = '@anthropic-ai/mcpb@2.1.2';
const root = fileURLToPath(new URL('..', import.meta.url));
const npmOut = join(root, 'out/npm/pay-mcp');
const src = readFileSync(join(root, 'packages/pay-mcp/src/readonly.ts'), 'utf8');
const version = /READONLY_BUNDLE_VERSION = '(\d+\.\d+\.\d+)'/.exec(src)?.[1];
if (!version) throw new Error('READONLY_BUNDLE_VERSION not found in readonly.ts');
if (!existsSync(join(npmOut, 'dist/readonly.js'))) throw new Error('run scripts/prepare-npm.ts first (dist/readonly.js missing)');
// The compiled entry must carry the same version as the source (a stale npm build would ship old code under a new name)
if (!readFileSync(join(npmOut, 'dist/readonly.js'), 'utf8').includes(`READONLY_BUNDLE_VERSION = "${version}"`)) throw new Error(`dist/readonly.js is not built from the current source (version ${version}): run scripts/prepare-npm.ts again`);

const stage = join(root, 'out/mcpb/stage');
rmSync(join(root, 'out/mcpb'), { recursive: true, force: true });
mkdirSync(join(stage, 'server'), { recursive: true });
cpSync(join(npmOut, 'dist'), join(stage, 'server/dist'), { recursive: true });
for (const f of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES']) cpSync(join(npmOut, f), join(stage, f));
writeFileSync(join(stage, 'server/package.json'), JSON.stringify({ type: 'module', private: true }, null, 2) + '\n');
// .d.ts files are not needed at run time
const drop = (d: string) => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) drop(p); else if (p.endsWith('.d.ts') || p.endsWith('.map')) rmSync(p); } };
drop(join(stage, 'server/dist'));

const manifest = {
  manifest_version: '0.3',
  name: 'bondprobe-readonly',
  display_name: 'BondProbe (read-only)',
  version,
  description: 'Read-only BondProbe tools for Solana: setup_check and the Bond v2 exposure view. No wallet; never signs or moves funds.',
  long_description: 'Run setup_check first: it explains in plain words what works and what to do next. bond_v2_exposure shows, for one Bond v2 deal, what the buyer could lose path by path. Base (EVM) payments and all signing tools are not included. Internal review only, not independently audited.',
  author: { name: 'BondProbe', url: 'https://github.com/bondprobe/bondprobe' },
  repository: { type: 'git', url: 'https://github.com/bondprobe/bondprobe' },
  homepage: 'https://github.com/bondprobe/bondprobe',
  license: 'Apache-2.0',
  server: {
    type: 'node',
    entry_point: 'server/dist/readonly.js',
    mcp_config: {
      command: 'node',
      args: ['${__dirname}/server/dist/readonly.js'],
      env: {
        X402_NETWORK: '${user_config.network}',
        X402_RPC_URL: '${user_config.rpc_url}',
        BONDPROBE_UPDATE_CHECK: '${user_config.update_check}',
        X402_KEYPAIR_PATH: '',
        X402_EVM_KEY_PATH: '',
      },
    },
  },
  tools: [
    { name: 'setup_check', description: 'Checks the setup and explains what to do next.' },
    { name: 'bond_v2_exposure', description: 'Read-only exposure view of one Bond v2 deal.' },
  ],
  user_config: {
    network: { type: 'string', title: 'Solana network', description: 'mainnet or devnet', default: 'mainnet', required: false },
    rpc_url: { type: 'string', title: 'RPC address (optional)', description: 'Leave empty to use the public Solana RPC (low rate limits). Must start with https://. Kept in the system keychain; never shown by the tools.', sensitive: true, required: false, default: '' },
    update_check: { type: 'boolean', title: 'Check for a newer version', description: 'setup_check reads the public GitHub releases list once.', default: true, required: false },
  },
  compatibility: { platforms: ['win32', 'darwin'], runtimes: { node: '>=22.0.0' } },
  keywords: ['solana', 'x402', 'bond', 'read-only'],
};
writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

// No secrets in the archive: refuse key-like files and private-key-looking strings
const files: string[] = [];
const walk = (d: string) => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
walk(stage);
for (const f of files) {
  const rel = relative(stage, f).split('\\').join('/'); // Windows separators → / for the checks below
  if (/(^|\/)(\.env|.*\.pem|.*keypair.*\.json|id\.json|.*\.key)$/i.test(rel)) throw new Error(`refusing to pack ${rel}`);
  if (!/\.(js|mjs|cjs|json|md|txt)$|(^|\/)(LICENSE|NOTICE|THIRD_PARTY_NOTICES)$/.test(rel)) continue; // binary assets are not scanned as text
  const s = readFileSync(f, 'utf8');
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(s)) throw new Error(`private key block in ${rel}`);
}

const outFile = join(root, `out/mcpb/bondprobe-readonly-${version}.mcpb`);
// The CLI runs from the repo root with fixed relative paths (no spaces), so the Windows shell needed for npx.cmd
// never has to quote a path, whatever folder the checkout is in.
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const cli = (...args: string[]) => execFileSync(npx, ['-y', MCPB_CLI, ...args], { stdio: 'inherit', cwd: root, shell: process.platform === 'win32' });
const relOut = `out/mcpb/bondprobe-readonly-${version}.mcpb`;
cli('validate', 'out/mcpb/stage/manifest.json');
cli('pack', 'out/mcpb/stage', relOut);
// Validate the manifest exactly as packed (unzip it back and run validate on that copy), then remove the copy
const check = join(root, 'out/mcpb/packed-check');
mkdirSync(check, { recursive: true });
try {
  cli('unpack', relOut, 'out/mcpb/packed-check');
  cli('validate', 'out/mcpb/packed-check/manifest.json');
} finally {
  rmSync(check, { recursive: true, force: true });
}
const sha = createHash('sha256').update(readFileSync(outFile)).digest('hex');
writeFileSync(outFile + '.sha256', `${sha}  bondprobe-readonly-${version}.mcpb\n`);
console.log(`mcpb: ${outFile} (${files.length} files) sha256 ${sha}`);
