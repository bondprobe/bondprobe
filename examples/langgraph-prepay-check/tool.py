"""Run the agent402 pre-pay check on a URL and give back its JSON report.

One request, no payment header, nothing signed or paid. Only https is
accepted; plain http is let through on loopback hosts so the local
fixtures in this directory can be checked.
"""

import json
import os
import subprocess
from urllib.parse import urlparse

# Pinned on purpose: a newer CLI is only run once this line changes
PAY_SERVER = "@agent402-dev/pay-server@0.15.9"
TIMEOUT_SECONDS = 120
LOOPBACK = {"localhost", "127.0.0.1", "::1"}

# npx gets only what it needs to run; the LLM keys of this process stay out
CHILD_ENV = (
    "PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT",
    "TEMP", "TMP", "TMPDIR", "COMSPEC", "PATHEXT",
    "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy",
    "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE",
)
CHILD_ENV_PREFIXES = ("npm_config_", "NPM_CONFIG_")


def checkable(url: str) -> bool:
    try:
        p = urlparse(url)
    except ValueError:
        return False
    if p.scheme == "https" and p.hostname:
        return True
    return p.scheme == "http" and (p.hostname or "") in LOOPBACK


def _env() -> dict:
    out = {k: v for k, v in os.environ.items()
           if k in CHILD_ENV or k.startswith(CHILD_ENV_PREFIXES)}
    return out


def run_check(url: str) -> dict:
    """The CLI's report: `fixes`, `findings`, `signedOrPaid`.

    On a network failure the CLI answers with `fixes: null` and an
    `error`; a crash or non-JSON output is folded into the same shape
    so the graph only ever has one thing to decide on.
    """
    cmd = ["npx", "-y", PAY_SERVER, "check", url, "--json"]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True,
                              timeout=TIMEOUT_SECONDS, env=_env())
    except FileNotFoundError:
        return {"fixes": None, "error": "npx not found on PATH", "findings": []}
    except subprocess.TimeoutExpired:
        return {"fixes": None, "error": f"check timed out after {TIMEOUT_SECONDS}s", "findings": []}

    text = proc.stdout.strip()
    try:
        report = json.loads(text)
    except json.JSONDecodeError:
        detail = (proc.stderr or text or "").strip().splitlines()
        return {"fixes": None,
                "error": (detail[-1] if detail else f"check exited {proc.returncode} with no output"),
                "findings": []}
    if not isinstance(report, dict):
        return {"fixes": None, "error": "check printed something other than an object", "findings": []}
    return report
