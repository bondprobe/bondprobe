"""CrewAI tool: check an x402 paid endpoint before anything pays for it.

The tool runs `npx -y @agent402-dev/pay-server check <url> --json` and
returns the CLI's JSON report to the agent: how many things need fixing
(`fixes`), the per-item `findings` (including the price of each payment
option) and `signedOrPaid` (always false — the check sends one request
without a payment header; nothing is signed or paid, and no key is read).

Only https URLs are checked. Every non-https URL is refused before the
CLI is even started.

The tool is bound to the origin (scheme, host and port) the operator
approved: text from a seller's 402 answer cannot make the agent check a
different host or port. The CLI runs at an exact version and gets only
the environment npx needs, not the LLM keys of this process.
"""

import json
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlparse

from crewai.tools import BaseTool
from pydantic import BaseModel, Field

# Exact version: a later release is not run until this line is changed on purpose
PAY_SERVER_PACKAGE = "@agent402-dev/pay-server@0.15.6"
# Only what npx needs to run; LLM provider keys and other secrets stay out of the child process
CHILD_ENV_KEYS = ("PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR",
                  # proxies, private registries and private CAs keep working
                  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy",
                  "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE")
CHILD_ENV_PREFIXES = ("npm_config_", "NPM_CONFIG_")
CHECK_TIMEOUT_SECONDS = 120


class PrepayCheckInput(BaseModel):
    url: str = Field(..., description="The full URL of the x402 paid endpoint to check.")


def _origin(url: str) -> tuple[str, str, int | None] | None:
    try:
        parsed = urlparse(url)
        port = parsed.port or {"https": 443, "http": 80}.get(parsed.scheme)
    except ValueError:  # bad port such as :99999 or :abc
        return None
    return (parsed.scheme, (parsed.hostname or "").lower(), port)


def _checkable(url: str) -> bool:
    try:
        parsed = urlparse(url)
    except ValueError:
        return False
    return parsed.scheme == "https" and bool(parsed.hostname)


class PrepayCheckTool(BaseTool):
    name: str = "x402 pre-pay check"
    description: str = (
        "Check an x402 paid endpoint BEFORE paying it. Runs the agent402 "
        "pay-server check and returns its JSON report: `fixes` (how many "
        "things are broken), `findings` (one entry per check, including "
        "the price of each payment option) and `signedOrPaid` (always "
        "false). The check sends one request without a payment header: "
        "nothing is signed or paid and no key is read. If `fixes` is "
        "greater than 0 the endpoint must not be paid."
    )
    args_schema: type[BaseModel] = PrepayCheckInput
    # The URL the operator approved; checks of any other origin are refused
    allowed_url: str = ""

    def _run(self, url: str) -> str:
        if not self.allowed_url or _origin(url) is None or _origin(url) != _origin(self.allowed_url):
            return json.dumps(
                {
                    "url": url,
                    "refused": True,
                    "reason": (
                        "This tool only checks the endpoint the operator gave "
                        "(same scheme, host and port). The check was not "
                        "started; nothing was requested, signed or paid."
                    ),
                }
            )
        if not _checkable(url):
            return json.dumps(
                {
                    "url": url,
                    "refused": True,
                    "reason": (
                        "Only https URLs are checked. The check was not "
                        "started; nothing was requested, signed or paid."
                    ),
                }
            )
        try:
            child_env = {
                k: v
                for k, v in os.environ.items()
                if k in CHILD_ENV_KEYS or k.startswith(CHILD_ENV_PREFIXES)
            }
            if (urlparse(url).hostname or "").lower() in {
                "localhost",
                "127.0.0.1",
                "::1",
            }:
                local_ca = Path(__file__).with_name(".local_tls") / "ca.pem"
                if local_ca.is_file():
                    child_env["NODE_EXTRA_CA_CERTS"] = str(local_ca)
            proc = subprocess.run(
                ["npx", "-y", PAY_SERVER_PACKAGE, "check", url, "--json"],
                capture_output=True,
                text=True,
                timeout=CHECK_TIMEOUT_SECONDS,
                # Run npx from a neutral directory: inside an npm
                # workspaces repo, npx would resolve the package to the
                # local workspace instead of the published one.
                cwd=tempfile.gettempdir(),
                env=child_env,
            )
        except FileNotFoundError:
            return json.dumps(
                {
                    "url": url,
                    "error": "npx not found: Node 18+ is required to run the check.",
                }
            )
        except subprocess.TimeoutExpired:
            return json.dumps(
                {"url": url, "error": f"Check timed out after {CHECK_TIMEOUT_SECONDS}s."}
            )
        # Exit code 1 from the CLI means "fixes found"; the JSON report is
        # still on stdout and is the result the agent needs.
        try:
            report = json.loads(proc.stdout)
        except json.JSONDecodeError:
            return json.dumps(
                {
                    "url": url,
                    "error": "The check produced no JSON report.",
                    "stderr": proc.stderr.strip()[-500:],
                }
            )
        return json.dumps(report)
