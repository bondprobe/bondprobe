#!/usr/bin/env node
// Entry point of the read-only Claude Desktop bundle (.mcpb). Static imports run before this module's body, so this file
// imports nothing: it first removes every wallet setting from the environment, then loads the server dynamically.
// The bundle therefore cannot load a wallet even if the user's system environment sets X402_KEYPAIR_PATH or X402_EVM_KEY_PATH.
export const READONLY_BUNDLE_VERSION = '0.26.0';
for (const k of Object.keys(process.env)) {
  if (k === 'X402_KEYPAIR_PATH' || k === 'X402_EVM_KEY_PATH' || /^X402_.*(KEY|KEYPAIR|SECRET)/.test(k)) delete process.env[k];
}
// A setting the installer left as a literal placeholder counts as unset
for (const k of ['X402_NETWORK', 'X402_RPC_URL', 'BONDPROBE_UPDATE_CHECK']) {
  if (/^\$\{user_config\.[^}]*\}$/.test((process.env[k] ?? '').trim())) delete process.env[k];
}
process.env.X402_READ_ONLY = '1';
const m = await import('./readonly-server.js');
await m.startReadonly(READONLY_BUNDLE_VERSION);
