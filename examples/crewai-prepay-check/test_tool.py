"""Regression tests for the CrewAI pre-pay check tool.

Run them with:

    python -m unittest -v test_tool.py

The tool itself needs CrewAI; the checks below do not. When `crewai` is
not installed, a minimal stand-in is registered in `sys.modules` so the
module can be imported and the decision logic tested on its own — no
LLM key, no network, no npx.
"""

import json
import subprocess
import sys
import types
import unittest
from unittest import mock

# --- import tool.py without requiring CrewAI ---------------------------------
try:  # pragma: no cover - depends on the environment
    import crewai.tools  # noqa: F401
except ModuleNotFoundError:  # pragma: no cover
    crewai = types.ModuleType("crewai")

    class _BaseTool:  # the small part of CrewAI's BaseTool the tool uses
        def __init__(self, **kwargs):
            for key, value in kwargs.items():
                setattr(self, key, value)

    crewai_tools = types.ModuleType("crewai.tools")
    crewai_tools.BaseTool = _BaseTool
    crewai.tools = crewai_tools
    sys.modules["crewai"] = crewai
    sys.modules["crewai.tools"] = crewai_tools

import tool  # noqa: E402


CLEAN_REPORT = {"fixes": 0, "findings": [{"level": "info", "code": "price", "message": "Solana mainnet, 0.05 USDC"}], "signedOrPaid": False}
BROKEN_REPORT = {
    "fixes": 1,
    "findings": [{"level": "error", "code": "header", "message": "PAYMENT-REQUIRED header cannot be decoded"}],
    "signedOrPaid": False,
}


def completed(stdout: str, returncode: int = 0, stderr: str = "") -> subprocess.CompletedProcess:
    return subprocess.CompletedProcess(args=["npx"], returncode=returncode, stdout=stdout, stderr=stderr)


class ApprovalTests(unittest.TestCase):
    def test_https_on_the_approved_origin_is_allowed(self):
        self.assertTrue(tool._approved("https://api.example.com/x402/paid", "https://api.example.com/x402/paid"))

    def test_plain_http_is_refused_even_on_loopback(self):
        for url in ("http://127.0.0.1:8402/paid", "http://localhost:8402/paid"):
            self.assertFalse(tool._approved(url, url))

    def test_another_host_or_port_is_refused(self):
        self.assertFalse(tool._approved("https://evil.example.com/x402", "https://api.example.com/x402"))
        self.assertFalse(tool._approved("https://api.example.com:8443/x402", "https://api.example.com/x402"))

    def test_another_path_on_the_approved_origin_is_allowed(self):
        # The approval is an origin (scheme, host and port): a seller's 402 may point at
        # another path on the same host, and that stays inside what the operator approved.
        self.assertTrue(tool._approved("https://api.example.com/other-path", "https://api.example.com/x402"))

    def test_refused_url_never_starts_the_cli(self):
        with mock.patch("subprocess.run") as run:
            out = json.loads(tool.PrepayCheckTool(allowed_url="https://api.example.com/x402")._run("http://127.0.0.1:8402/paid"))
        run.assert_not_called()
        self.assertTrue(out["refused"])
        self.assertEqual(out["verdict"], "will-not-pay")


class VerdictTests(unittest.TestCase):
    def setUp(self):
        tool.clear_cache()

    def test_clean_report_is_payable(self):
        with mock.patch("subprocess.run", return_value=completed(json.dumps(CLEAN_REPORT))):
            out = json.loads(tool.PrepayCheckTool(allowed_url="https://api.example.com/x402")._run("https://api.example.com/x402"))
        self.assertEqual(out["verdict"], "payable")
        self.assertEqual(out["reasons"], [])
        self.assertEqual(out["fixes"], 0)
        self.assertFalse(out["cached"])

    def test_fixes_above_zero_is_will_not_pay_with_reasons(self):
        with mock.patch("subprocess.run", return_value=completed(json.dumps(BROKEN_REPORT), returncode=1)):
            out = json.loads(tool.PrepayCheckTool(allowed_url="https://api.example.com/x402")._run("https://api.example.com/x402"))
        self.assertEqual(out["verdict"], "will-not-pay")
        self.assertIn("PAYMENT-REQUIRED header cannot be decoded", out["reasons"])

    def test_malformed_report_fails_closed(self):
        for stdout in ("", "not json", "[]", json.dumps({"findings": []}), json.dumps({"fixes": "0"})):
            tool.clear_cache()
            with mock.patch("subprocess.run", return_value=completed(stdout)):
                out = json.loads(tool.PrepayCheckTool(allowed_url="https://api.example.com/x402")._run("https://api.example.com/x402"))
            self.assertTrue(out["refused"], stdout)
            self.assertEqual(out["verdict"], "will-not-pay", stdout)

    def test_missing_npx_and_timeout_fail_closed(self):
        with mock.patch("subprocess.run", side_effect=FileNotFoundError):
            out = json.loads(tool.PrepayCheckTool(allowed_url="https://api.example.com/x402")._run("https://api.example.com/x402"))
        self.assertEqual(out["verdict"], "will-not-pay")

        with mock.patch("subprocess.run", side_effect=subprocess.TimeoutExpired(cmd="npx", timeout=120)):
            out = json.loads(tool.PrepayCheckTool(allowed_url="https://api.example.com/x402")._run("https://api.example.com/x402"))
        self.assertEqual(out["verdict"], "will-not-pay")


class CacheTests(unittest.TestCase):
    def setUp(self):
        tool.clear_cache()

    def test_second_check_reuses_the_cached_report(self):
        with mock.patch("subprocess.run", return_value=completed(json.dumps(CLEAN_REPORT))) as run:
            checker = tool.PrepayCheckTool(allowed_url="https://api.example.com/x402")
            first = json.loads(checker._run("https://api.example.com/x402"))
            second = json.loads(checker._run("https://api.example.com/x402"))
        self.assertEqual(run.call_count, 1)
        self.assertFalse(first["cached"])
        self.assertTrue(second["cached"])
        self.assertEqual(second["verdict"], "payable")

    def test_cache_expires(self):
        with mock.patch("subprocess.run", return_value=completed(json.dumps(CLEAN_REPORT))) as run:
            checker = tool.PrepayCheckTool(allowed_url="https://api.example.com/x402", cache_ttl=0)
            checker._run("https://api.example.com/x402")
            checker._run("https://api.example.com/x402")
        self.assertEqual(run.call_count, 2)

    def test_broken_report_is_cached_too(self):
        with mock.patch("subprocess.run", return_value=completed(json.dumps(BROKEN_REPORT), returncode=1)) as run:
            checker = tool.PrepayCheckTool(allowed_url="https://api.example.com/x402")
            checker._run("https://api.example.com/x402")
            again = json.loads(checker._run("https://api.example.com/x402"))
        self.assertEqual(run.call_count, 1)
        self.assertTrue(again["cached"])
        self.assertEqual(again["verdict"], "will-not-pay")


class CheckOnlyModeTests(unittest.TestCase):
    def setUp(self):
        tool.clear_cache()

    def test_check_only_exit_code_follows_the_verdict(self):
        import main

        with mock.patch("subprocess.run", return_value=completed(json.dumps(CLEAN_REPORT))):
            self.assertEqual(main.main(["--check-only", "https://api.example.com/x402"]), 0)

        tool.clear_cache()
        with mock.patch("subprocess.run", return_value=completed(json.dumps(BROKEN_REPORT), returncode=1)):
            self.assertEqual(main.main(["--check-only", "https://api.example.com/x402"]), 1)


if __name__ == "__main__":
    unittest.main()
