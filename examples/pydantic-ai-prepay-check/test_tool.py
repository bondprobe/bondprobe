"""Offline tests for the Pydantic AI pre-pay check tool.

Run from this directory:

    python -m unittest -v

No LLM key, wallet, RPC or live endpoint is needed: the CLI is replaced by a
fake runner, and the agent wiring test uses a FunctionModel instead of a real
model provider.
"""

from __future__ import annotations

import json
import subprocess
import unittest

from pydantic_ai.messages import ModelResponse, TextPart, ToolCallPart, ToolReturnPart
from pydantic_ai.models.function import FunctionModel
from pydantic_ai.tools import Tool

from tool import (
    PAY_SERVER_PACKAGE,
    TOOL_NAME,
    build_agent,
    build_prepay_check_tool,
    check_url,
)

ALLOWED = "https://seller.example/paid"
LOOPBACK = "http://127.0.0.1:8402/paid"


class FakeRunner:
    """Stands in for subprocess.run: records the call and returns a fake process."""

    def __init__(self, stdout: str = "", *, returncode: int = 0, stderr: str = "", exc: BaseException | None = None):
        self.stdout = stdout
        self.returncode = returncode
        self.stderr = stderr
        self.exc = exc
        self.calls: list[dict] = []

    def __call__(self, cmd, **kwargs):
        self.calls.append({"cmd": cmd, "kwargs": kwargs})
        if self.exc is not None:
            raise self.exc
        return subprocess.CompletedProcess(cmd, self.returncode, self.stdout, self.stderr)


def report(fixes: int = 0, findings: list | None = None, *, signed_or_paid: bool = False) -> str:
    payload = {"url": ALLOWED, "fixes": fixes, "findings": findings or [], "signedOrPaid": signed_or_paid}
    return json.dumps(payload, indent=2)


def finding(level: str, code: str, message: str) -> dict:
    return {"level": level, "code": code, "message": message}


CLEAN_FINDINGS = [
    finding("ok", "price_listed", "Solana mainnet, 0.05 USDC"),
    finding("note", "no_input", "No input was sent."),
]
FIX_FINDINGS = [
    finding("fix", "header_missing", "HTTP 402 without a PAYMENT-REQUIRED header."),
]


class CleanAndFixTests(unittest.TestCase):
    def test_clean_report_proceeds(self):
        runner = FakeRunner(report(0, CLEAN_FINDINGS))
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=runner)

        self.assertEqual(verdict["verdict"], "proceed")
        self.assertEqual(verdict["fixes"], 0)
        self.assertEqual(verdict["findings"], CLEAN_FINDINGS)
        self.assertIs(verdict["signedOrPaid"], False)
        self.assertEqual(verdict["url"], ALLOWED)
        # one CLI call, with the exact pinned package and the --json flag
        self.assertEqual(len(runner.calls), 1)
        self.assertEqual(
            runner.calls[0]["cmd"],
            ["npx", "-y", PAY_SERVER_PACKAGE, "check", ALLOWED, "--json"],
        )
        # the child process never gets this process's LLM keys
        env = runner.calls[0]["kwargs"]["env"]
        self.assertNotIn("OPENAI_API_KEY", env)

    def test_fixes_refuse(self):
        runner = FakeRunner(report(1, FIX_FINDINGS), returncode=1)
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=runner)

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["fixes"], 1)
        self.assertEqual(verdict["findings"], FIX_FINDINGS)
        self.assertEqual(verdict["reason_code"], "fixes_found")
        self.assertIn("Do not pay", verdict["reason"])

    def test_multiple_fixes_count_is_reported(self):
        runner = FakeRunner(report(3, FIX_FINDINGS * 3), returncode=1)
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=runner)

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["fixes"], 3)
        self.assertIn("3 thing(s)", verdict["reason"])


class MalformedReportTests(unittest.TestCase):
    def test_malformed_output_refused(self):
        runner = FakeRunner("Traceback (most recent call last):\n  boom", returncode=1, stderr="npx: command failed")
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=runner)

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertIsNone(verdict["fixes"])
        self.assertEqual(verdict["reason_code"], "malformed_output")
        self.assertIn("stderr", verdict)

    def test_non_object_json_refused(self):
        runner = FakeRunner('["not", "a", "report"]')
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=runner)

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["reason_code"], "malformed_output")

    def test_missing_fixes_refused(self):
        for label, payload in {
            "missing": {"url": ALLOWED, "findings": [], "signedOrPaid": False},
            "null (request failed)": {"url": ALLOWED, "fixes": None, "error": "Request failed: ENOTFOUND", "findings": []},
            "string": {"url": ALLOWED, "fixes": "0", "findings": []},
            "boolean": {"url": ALLOWED, "fixes": False, "findings": []},
            "negative": {"url": ALLOWED, "fixes": -1, "findings": []},
        }.items():
            with self.subTest(fixes=label):
                verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=FakeRunner(json.dumps(payload)))
                self.assertEqual(verdict["verdict"], "refuse")
                self.assertIsNone(verdict["fixes"])

    def test_error_report_without_fixes_refused(self):
        # the CLI's own error report: fixes is null and an error message is set
        payload = json.dumps({"url": ALLOWED, "fixes": None, "error": "Request failed: ECONNREFUSED", "findings": [], "signedOrPaid": False})
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=FakeRunner(payload, returncode=1))

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["reason_code"], "missing_fixes")
        self.assertIn("ECONNREFUSED", verdict["reason"])

    def test_report_not_confirming_read_only_refused(self):
        runner = FakeRunner(report(0, [], signed_or_paid=True))
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=runner)

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["reason_code"], "not_read_only")

    def test_inconsistent_exit_code_refused(self):
        # fixes == 0 must come with exit code 0; anything else is not trusted
        runner = FakeRunner(report(0), returncode=1)
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=runner)

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["reason_code"], "inconsistent_exit_code")

    def test_unexpected_exit_code_refused_before_parsing(self):
        runner = FakeRunner(report(0), returncode=2)
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=runner)

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["reason_code"], "cli_exit_code")


class UrlGateTests(unittest.TestCase):
    def test_non_https_refused_before_cli_starts(self):
        runner = FakeRunner(report(0))
        verdict = check_url("http://example.com/paid", allowed_url="http://example.com/paid", runner=runner)

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["reason_code"], "url_not_checkable")
        self.assertEqual(runner.calls, [])

    def test_other_origin_refused_before_cli_starts(self):
        for url in ("https://other.example/paid", "https://seller.example:8443/paid", "http://seller.example/paid"):
            with self.subTest(url=url):
                runner = FakeRunner(report(0))
                verdict = check_url(url, allowed_url=ALLOWED, runner=runner)
                self.assertEqual(verdict["verdict"], "refuse")
                self.assertEqual(verdict["reason_code"], "origin_not_allowed")
                self.assertEqual(runner.calls, [])

    def test_loopback_http_is_allowed(self):
        runner = FakeRunner(report(0, CLEAN_FINDINGS))
        verdict = check_url(LOOPBACK, allowed_url=LOOPBACK, runner=runner)

        self.assertEqual(verdict["verdict"], "proceed")
        self.assertEqual(len(runner.calls), 1)
        self.assertIn(LOOPBACK, runner.calls[0]["cmd"])

    def test_loopback_other_host_is_not_allowed(self):
        runner = FakeRunner(report(0))
        verdict = check_url("http://localhost:8402/paid", allowed_url=LOOPBACK, runner=runner)

        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["reason_code"], "origin_not_allowed")
        self.assertEqual(runner.calls, [])


class CliFailureTests(unittest.TestCase):
    def test_missing_npx_refused(self):
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=FakeRunner(exc=FileNotFoundError("npx")))
        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["reason_code"], "npx_missing")

    def test_timeout_refused(self):
        exc = subprocess.TimeoutExpired(cmd="npx", timeout=120)
        verdict = check_url(ALLOWED, allowed_url=ALLOWED, runner=FakeRunner(exc=exc))
        self.assertEqual(verdict["verdict"], "refuse")
        self.assertEqual(verdict["reason_code"], "timeout")


class PydanticAiWiringTests(unittest.TestCase):
    def test_tool_is_a_pydantic_ai_tool_with_url_argument(self):
        tool = build_prepay_check_tool(ALLOWED, runner=FakeRunner(report(0)))
        self.assertIsInstance(tool, Tool)
        self.assertEqual(tool.name, TOOL_NAME)
        schema = tool.function_schema.json_schema
        self.assertEqual(schema["required"], ["url"])
        self.assertEqual(schema["properties"]["url"]["type"], "string")

    def test_agent_calls_the_tool_and_will_not_pay_on_refuse(self):
        runner = FakeRunner(report(1, FIX_FINDINGS), returncode=1)
        seen: dict = {}

        def model_fn(messages, info):
            seen["tool_names"] = [t.name for t in info.function_tools]
            seen["instructions"] = info.instructions
            returns = [part for message in messages for part in message.parts if isinstance(part, ToolReturnPart)]
            if not returns:
                return ModelResponse(parts=[ToolCallPart(TOOL_NAME, {"url": ALLOWED})])
            content = returns[-1].content
            verdict = content if isinstance(content, dict) else json.loads(content)
            seen["tool_return"] = verdict
            answer = "I will not pay: " + verdict["reason"] if verdict["verdict"] == "refuse" else "The endpoint is payable as listed."
            return ModelResponse(parts=[TextPart(answer)])

        agent = build_agent("test", ALLOWED, runner=runner)
        result = agent.run_sync("Check the endpoint before paying.", model=FunctionModel(model_fn))

        self.assertEqual(seen["tool_names"], [TOOL_NAME])
        self.assertIn("will not pay", seen["instructions"])
        self.assertEqual(seen["tool_return"]["verdict"], "refuse")
        self.assertEqual(len(runner.calls), 1)
        self.assertIn("will not pay", result.output)


if __name__ == "__main__":
    unittest.main()
