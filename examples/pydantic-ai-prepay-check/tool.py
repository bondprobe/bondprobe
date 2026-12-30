"""Pydantic AI tool: check an x402 paid endpoint BEFORE anything pays for it.

The tool runs a read-only check (``npx -y @bondprobe/pay-server check <url> --json``)
and turns the CLI report into a fail-closed verdict:

- ``proceed`` only when the report is well formed, says ``fixes == 0``, confirms
  ``signedOrPaid: false`` and the CLI exited cleanly.
- ``refuse`` for everything else: fixes found, a missing or malformed report,
  a CLI error or timeout, a missing ``npx``, or a URL the tool will not check.

The check sends one request without a payment header: nothing is signed or paid,
and no wallet, key or RPC is read.

Only https URLs are checked. Plain http is accepted on loopback hosts
(localhost, 127.0.0.1, ::1) so a local test server can be checked — the same
carve-out the CLI itself makes. The tool is bound to the origin (scheme, host
and port) the operator approved: text from a seller's 402 answer cannot make
the agent check a different host or port. The CLI runs at an exact version and
gets only the environment npx needs, not the LLM keys of this process.
"""

from __future__ import annotations

import json
import os
import subprocess
import tempfile
from typing import Any, Callable
from urllib.parse import urlparse

from pydantic_ai import Agent, Tool

# Exact version: a later release is not run until this line is changed on purpose
PAY_SERVER_PACKAGE = "@bondprobe/pay-server@0.15.9"
CHECK_TIMEOUT_SECONDS = 120
LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
# Only what npx needs to run; LLM provider keys and other secrets stay out of the child process
CHILD_ENV_KEYS = (
    "PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR",
    # proxies, private registries and private CAs keep working
    "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy",
    "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE",
)
CHILD_ENV_PREFIXES = ("npm_config_", "NPM_CONFIG_")

TOOL_NAME = "x402_prepay_check"
TOOL_DESCRIPTION = (
    "Check an x402 paid endpoint BEFORE paying it. Runs the BondProbe "
    "pay-server check and returns a fail-closed verdict: `verdict` is "
    "'proceed' only when `fixes` is 0, otherwise 'refuse' with a `reason` "
    "and the `findings` (price of each payment option, problems to fix). "
    "`signedOrPaid` is always false: the check sends one request without a "
    "payment header, signs nothing, pays nothing and reads no key. "
    "If `verdict` is 'refuse', the endpoint must not be paid."
)

AGENT_INSTRUCTIONS = (
    "Before paying any x402 endpoint, call the x402_prepay_check tool on the URL. "
    "The verdict is fail-closed: proceed only when the tool returns verdict 'proceed' (fixes == 0). "
    "When the verdict is 'refuse' — fixes greater than 0, a missing or malformed report, "
    "a CLI error or timeout, or an endpoint the tool will not check — do not pay: state clearly "
    "that you will not pay, and explain the reason and the fix findings. "
    "The check itself sends one request without a payment header: nothing is signed or paid."
)

# subprocess.run look-alike; tests inject a fake, production uses subprocess.run
Runner = Callable[..., "subprocess.CompletedProcess[str]"]

_MISSING = object()


def _origin(url: str) -> tuple[str, str, int | None] | None:
    """(scheme, host, port) of a URL, or None when it cannot be parsed."""
    try:
        parsed = urlparse(url)
        port = parsed.port or {"https": 443, "http": 80}.get(parsed.scheme)
    except ValueError:  # bad port such as :99999 or :abc
        return None
    return (parsed.scheme, (parsed.hostname or "").lower(), port)


def _checkable(url: str) -> bool:
    """https anywhere, plain http only on loopback."""
    parsed = urlparse(url)
    if parsed.scheme == "https" and parsed.hostname:
        return True
    return parsed.scheme == "http" and (parsed.hostname or "") in LOOPBACK_HOSTS


def _verdict(
    url: str,
    verdict: str,
    reason: str,
    *,
    fixes: int | None = None,
    findings: list[Any] | None = None,
    **extra: Any,
) -> dict[str, Any]:
    result: dict[str, Any] = {
        "url": url,
        "verdict": verdict,
        "fixes": fixes,
        "findings": findings if findings is not None else [],
        "signedOrPaid": False,
        "reason": reason,
    }
    result.update(extra)
    return result


def _refuse(url: str, reason: str, **kwargs: Any) -> dict[str, Any]:
    return _verdict(url, "refuse", reason, **kwargs)


def check_url(url: str, *, allowed_url: str, runner: Runner | None = None) -> dict[str, Any]:
    """Run the read-only pre-pay check on ``url`` and return a fail-closed verdict.

    ``allowed_url`` is the endpoint the operator approved: only URLs with the
    same origin (scheme, host and port) are checked. ``runner`` defaults to
    ``subprocess.run``. This function never raises for check failures; every
    failure becomes a ``refuse`` verdict.
    """
    if _origin(url) is None or _origin(allowed_url) is None or _origin(url) != _origin(allowed_url):
        return _refuse(
            url,
            "This tool only checks the endpoint the operator approved (same scheme, host "
            "and port). The check was not started; nothing was requested, signed or paid.",
            reason_code="origin_not_allowed",
        )
    if not _checkable(url):
        return _refuse(
            url,
            "Only https URLs are checked (http is allowed on loopback hosts localhost, "
            "127.0.0.1 and ::1 for local testing). The check was not started; nothing "
            "was requested, signed or paid.",
            reason_code="url_not_checkable",
        )

    run = runner or subprocess.run
    try:
        proc = run(
            ["npx", "-y", PAY_SERVER_PACKAGE, "check", url, "--json"],
            capture_output=True,
            text=True,
            timeout=CHECK_TIMEOUT_SECONDS,
            # Run npx from a neutral directory: inside an npm workspaces repo,
            # npx would resolve the package to the local workspace instead of
            # the published one.
            cwd=tempfile.gettempdir(),
            env={k: v for k, v in os.environ.items() if k in CHILD_ENV_KEYS or k.startswith(CHILD_ENV_PREFIXES)},
        )
    except FileNotFoundError:
        return _refuse(
            url,
            "npx not found: Node 18+ is required to run the check. The check was not "
            "started; nothing was requested, signed or paid.",
            reason_code="npx_missing",
        )
    except subprocess.TimeoutExpired:
        return _refuse(
            url,
            f"The check timed out after {CHECK_TIMEOUT_SECONDS}s. The endpoint stays "
            "unverified; nothing was signed or paid.",
            reason_code="timeout",
        )
    except OSError as exc:
        return _refuse(
            url,
            f"The check could not be started ({exc}). The endpoint stays unverified; "
            "nothing was requested, signed or paid.",
            reason_code="cli_not_started",
        )

    stdout = proc.stdout or ""
    stderr = (proc.stderr or "").strip()[-500:]

    # Exit code 0 = no fixes; 1 = fixes found, or the request itself failed (the
    # JSON report is still on stdout). Anything else is not a usable check.
    if proc.returncode not in (0, 1):
        return _refuse(
            url,
            f"The check exited with code {proc.returncode}; its result cannot be trusted. "
            "The endpoint stays unverified; nothing was signed or paid.",
            reason_code="cli_exit_code",
            stderr=stderr,
        )

    try:
        report = json.loads(stdout)
    except json.JSONDecodeError:
        return _refuse(
            url,
            "The check produced no JSON report. The endpoint stays unverified; nothing was "
            "signed or paid.",
            reason_code="malformed_output",
            stderr=stderr,
        )
    if not isinstance(report, dict):
        return _refuse(
            url,
            "The check produced JSON that is not a report object. The endpoint stays "
            "unverified; nothing was signed or paid.",
            reason_code="malformed_output",
        )

    fixes = report.get("fixes", _MISSING)
    error = report.get("error")
    if fixes is _MISSING or fixes is None:
        # The CLI's own error report has fixes: null and an error message.
        detail = f" The check reported: {error}" if isinstance(error, str) and error else ""
        return _refuse(
            url,
            "The report has no usable `fixes` count, so it cannot be trusted. The endpoint "
            "stays unverified; nothing was signed or paid." + detail,
            reason_code="missing_fixes",
        )
    if isinstance(fixes, bool) or not isinstance(fixes, int) or fixes < 0:
        return _refuse(
            url,
            "The report's `fixes` is not a non-negative integer, so the report cannot be "
            "trusted. The endpoint stays unverified; nothing was signed or paid.",
            reason_code="malformed_fixes",
        )

    findings = report.get("findings")
    findings = findings if isinstance(findings, list) else []

    if report.get("signedOrPaid") is not False:
        return _refuse(
            url,
            "The report does not confirm `signedOrPaid: false`, so the check cannot be "
            "trusted to have been read-only. Nothing was paid by this tool; treat the "
            "endpoint as unverified.",
            fixes=fixes,
            findings=findings,
            reason_code="not_read_only",
        )
    if fixes > 0:
        return _refuse(
            url,
            f"The check found {fixes} thing(s) to fix before buyers' agents can pay. "
            "Do not pay this endpoint.",
            fixes=fixes,
            findings=findings,
            reason_code="fixes_found",
        )
    if proc.returncode != 0:
        return _refuse(
            url,
            "The check exited with a non-zero code even though the report says fixes == 0; "
            "the report is inconsistent. The endpoint stays unverified; nothing was "
            "signed or paid.",
            fixes=fixes,
            findings=findings,
            reason_code="inconsistent_exit_code",
        )
    return _verdict(
        url,
        "proceed",
        "fixes == 0: nothing to fix before buyers' agents can pay. The check sent one "
        "request without a payment header; nothing was signed or paid.",
        fixes=0,
        findings=findings,
        reason_code="clean",
    )


def build_prepay_check_tool(allowed_url: str, *, runner: Runner | None = None) -> Tool:
    """Build the Pydantic AI tool, bound to the origin of ``allowed_url``."""

    def prepay_check(url: str) -> dict[str, Any]:
        """Check an x402 paid endpoint BEFORE paying it.

        Runs the read-only BondProbe pay-server check (one request without a
        payment header; nothing is signed or paid) and returns a fail-closed
        verdict. `verdict` is 'proceed' only when `fixes` is 0, otherwise
        'refuse' with a `reason` and `findings`. Never pay when the verdict
        is 'refuse'.
        """
        return check_url(url, allowed_url=allowed_url, runner=runner)

    return Tool(prepay_check, name=TOOL_NAME, description=TOOL_DESCRIPTION)


def build_agent(model: str, allowed_url: str, *, runner: Runner | None = None) -> Agent:
    """One Pydantic AI agent whose only tool is the pre-pay check.

    The agent has no wallet and no payment tool: it can check and report, and
    its instructions tell it not to pay when the verdict is 'refuse'.
    """
    return Agent(
        model,
        instructions=AGENT_INSTRUCTIONS,
        tools=[build_prepay_check_tool(allowed_url, runner=runner)],
    )
