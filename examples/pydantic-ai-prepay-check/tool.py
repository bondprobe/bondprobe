"""Pre-pay check tool for a Pydantic AI agent.

Runs the BondProbe check CLI against an x402 endpoint and returns a
fail-closed verdict. One unpaid request is made by the CLI; nothing is
signed or paid, and no wallet or key is read.
"""

from __future__ import annotations

import json
import subprocess
from urllib.parse import urlparse

CHECK_COMMAND = ["npx", "-y", "@bondprobe/pay-server", "check"]


def _validate_url(url: str) -> str | None:
    parsed = urlparse(url)
    if parsed.scheme == "https" and parsed.hostname:
        return None
    if parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost", "::1"):
        return None
    return "url must be https (http only for loopback fixtures)"


def prepay_check(url: str, runner=subprocess.run) -> dict:
    """Check an x402 endpoint before paying. Fail closed on any doubt."""
    error = _validate_url(url)
    if error:
        return {"verdict": "refuse", "reason": error, "fixes": None}
    try:
        proc = runner(
            [*CHECK_COMMAND, url, "--json"],
            capture_output=True, text=True, timeout=60, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"verdict": "refuse", "reason": f"check failed: {exc}", "fixes": None}
    try:
        report = json.loads(proc.stdout)
    except (json.JSONDecodeError, TypeError):
        return {"verdict": "refuse", "reason": "malformed check output", "fixes": None}
    fixes = report.get("fixes")
    if not isinstance(fixes, int) or isinstance(fixes, bool):
        return {"verdict": "refuse", "reason": "fixes field missing or not an integer", "fixes": None}
    if fixes > 0:
        return {"verdict": "refuse", "reason": f"{fixes} fix(es) required", "fixes": fixes,
                "findings": report.get("findings", [])}
    return {"verdict": "proceed", "reason": "clean 402 quote", "fixes": 0,
            "prices": report.get("prices", [])}


def build_agent(model: str = "openai:gpt-4o-mini"):
    """Wire the tool into a Pydantic AI agent (requires pydantic-ai)."""
    from pydantic_ai import Agent

    agent = Agent(
        model,
        system_prompt=(
            "Before paying any x402 endpoint, call prepay_check. "
            "If the verdict is refuse, do not pay and explain why. "
            "Only proceed when the verdict is proceed."
        ),
    )
    agent.tool_plain(prepay_check)
    return agent


if __name__ == "__main__":
    import sys

    if len(sys.argv) != 2:
        print("usage: python tool.py https://<x402-endpoint>")
        raise SystemExit(2)
    print(json.dumps(prepay_check(sys.argv[1]), indent=2))
