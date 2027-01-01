"""CrewAI tool: check an x402 paid endpoint before anything pays for it.

The tool runs `npx -y @agent402-dev/pay-server check <url> --json` and
returns the CLI's JSON report to the agent: how many things need fixing
(`fixes`), the per-item `findings` (including the price of each payment
option) and `signedOrPaid` (always false — the check sends one request
without a payment header; nothing is signed or paid, and no key is read).

Three rules make the result something an agent can act on without
re-reading the report:

* Strict HTTPS. Only https URLs are checked, and only on the origin
  (scheme, host and port) the operator approved. Plain http is refused
  outright, loopback included: the local fixture in this example serves
  https with a self-signed certificate so the negative path is exercised
  over the same transport as the real one.
* Cached, read-only. A clean check is a read-only observation, so the
  report is cached for `CACHE_TTL_SECONDS` and reused instead of starting
  `npx` again. `cached` in the output says which one the agent got.
* Fail closed. A report that does not parse, or that has no usable
  `fixes` count, is not "unknown" to the caller: it is a refusal, and the
  tool returns a will-not-pay verdict. The same is true of a missing
  `npx` or a timeout.

`verdict` and `reasons` are computed here, in code, never left to the
model to infer: `payable` when `fixes == 0`, `will-not-pay` otherwise.
"""

import json
import os
import subprocess
import tempfile
import time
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
# A clean check is a read-only observation: reuse it for this long instead of starting npx again
CACHE_TTL_SECONDS = 300

# url -> (monotonic time the report was produced, report)
_REPORT_CACHE: dict[str, tuple[float, dict]] = {}


def clear_cache() -> None:
    """Forget every cached report (used by the tests and the check-only mode)."""
    _REPORT_CACHE.clear()


class PrepayCheckInput(BaseModel):
    url: str = Field(..., description="The full URL of the x402 paid endpoint to check.")


def _origin(url: str) -> tuple[str, str, int | None] | None:
    try:
        parsed = urlparse(url)
        port = parsed.port or {"https": 443, "http": 80}.get(parsed.scheme)
    except ValueError:  # bad port such as :99999 or :abc
        return None
    return (parsed.scheme, (parsed.hostname or "").lower(), port)


def _approved(url: str, allowed_url: str) -> bool:
    """True only for an https URL on exactly the origin the operator approved."""
    if not allowed_url or _origin(url) is None:
        return False
    if urlparse(url).scheme != "https":
        return False
    return _origin(url) == _origin(allowed_url)


def _verdict(report: dict) -> dict:
    """The verdict is computed here so the agent cannot read a broken report as payable."""
    fixes = report.get("fixes")
    if not isinstance(fixes, int):
        return {
            "verdict": "will-not-pay",
            "reasons": ["the report has no usable `fixes` count, so the endpoint is not treated as payable"],
        }
    if fixes <= 0:
        return {"verdict": "payable", "reasons": []}
    reasons = []
    for finding in report.get("findings") or []:
        if isinstance(finding, dict):
            reason = finding.get("message") or finding.get("code")
            if reason:
                reasons.append(str(reason))
    return {"verdict": "will-not-pay", "reasons": reasons or [f"the check reported {fixes} fix(es)"]}


def _refusal(url: str, reason: str, **extra: object) -> str:
    payload: dict[str, object] = {
        "url": url,
        "refused": True,
        "signedOrPaid": False,
        "verdict": "will-not-pay",
        "reasons": [reason],
        "reason": reason,
    }
    payload.update(extra)
    return json.dumps(payload)


def _parse_report(stdout: str) -> dict | None:
    """Return the CLI report only if it is a JSON object with an integer `fixes`."""
    try:
        report = json.loads(stdout)
    except (json.JSONDecodeError, TypeError):
        return None
    if not isinstance(report, dict) or not isinstance(report.get("fixes"), int):
        return None
    return report


class PrepayCheckTool(BaseTool):
    name: str = "x402 pre-pay check"
    description: str = (
        "Check an x402 paid endpoint BEFORE paying it. Runs the agent402 "
        "pay-server check and returns its JSON report: `fixes` (how many "
        "things are broken), `findings` (one entry per check, including "
        "the price of each payment option), `signedOrPaid` (always false) "
        "and `verdict` (`payable` or `will-not-pay`, computed from "
        "`fixes`). The check sends one request without a payment header: "
        "nothing is signed or paid and no key is read. Act on `verdict`: "
        "never pay an endpoint whose verdict is `will-not-pay`."
    )
    args_schema: type[BaseModel] = PrepayCheckInput
    # The URL the operator approved; checks of any other origin are refused
    allowed_url: str = ""
    # How long a report stays usable before the CLI is asked again
    cache_ttl: int = CACHE_TTL_SECONDS

    def _run(self, url: str) -> str:
        if not _approved(url, self.allowed_url):
            return _refusal(
                url,
                "Only https URLs on the endpoint the operator gave (same scheme, "
                "host and port) are checked. The check was not started; nothing "
                "was requested, signed or paid.",
            )

        cached = _REPORT_CACHE.get(url)
        if cached is not None and time.monotonic() - cached[0] < self.cache_ttl:
            result = dict(cached[1])
            result["cached"] = True
            result.update(_verdict(result))
            return json.dumps(result)

        try:
            proc = subprocess.run(
                ["npx", "-y", PAY_SERVER_PACKAGE, "check", url, "--json"],
                capture_output=True,
                text=True,
                timeout=CHECK_TIMEOUT_SECONDS,
                # Run npx from a neutral directory: inside an npm
                # workspaces repo, npx would resolve the package to the
                # local workspace instead of the published one.
                cwd=tempfile.gettempdir(),
                env={k: v for k, v in os.environ.items() if k in CHILD_ENV_KEYS or k.startswith(CHILD_ENV_PREFIXES)},
            )
        except FileNotFoundError:
            return _refusal(
                url,
                "npx was not found, so the endpoint was not checked and is not "
                "treated as payable. Node 18+ is required to run the check.",
                error="npx not found: Node 18+ is required to run the check.",
            )
        except subprocess.TimeoutExpired:
            return _refusal(
                url,
                f"The check did not finish within {CHECK_TIMEOUT_SECONDS}s, so the "
                "endpoint is not treated as payable.",
                error=f"Check timed out after {CHECK_TIMEOUT_SECONDS}s.",
            )

        # Exit code 1 from the CLI means "fixes found"; the JSON report is
        # still on stdout and is the result the agent needs.
        report = _parse_report(proc.stdout)
        if report is None:
            return _refusal(
                url,
                "The check did not return a usable JSON report, so the endpoint is "
                "not treated as payable.",
                error="The check produced no usable JSON report.",
                stderr=proc.stderr.strip()[-500:],
            )

        _REPORT_CACHE[url] = (time.monotonic(), report)
        result = dict(report)
        result["cached"] = False
        result.update(_verdict(result))
        return json.dumps(result)
