"""Offline tests for the smolagents x402 pre-pay check example.

Runs the real @bondprobe/pay-server check CLI against the local fixtures;
no live HTTP endpoint, wallet, key or LLM token is needed. Node 18+ (npx)
is required.
"""

import json
import threading
import unittest

from local_fixtures import make_server
from tool import PrepayCheckTool


class OfflineFixtureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = make_server(0)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = cls.server.base_url

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def _run_tool(self, url: str, allowed_url: str) -> dict:
        tool = PrepayCheckTool(allowed_url=allowed_url)
        return json.loads(tool.forward(url))

    def test_valid_fixture_has_no_fixes_and_keeps_signed_or_paid_false(self):
        url = f"{self.base_url}/valid"
        report = self._run_tool(url, url)
        self.assertEqual(report.get("fixes"), 0, report)
        self.assertIs(report.get("signedOrPaid"), False, report)
        prices = [f for f in report.get("findings", []) if f.get("code") == "price"]
        self.assertTrue(prices, report)
        self.assertTrue(any("0.05 USDC" in f.get("message", "") for f in prices), prices)

    def test_broken_fixture_reports_a_fix(self):
        url = f"{self.base_url}/broken"
        report = self._run_tool(url, url)
        self.assertGreaterEqual(report.get("fixes", 0), 1, report)
        self.assertIs(report.get("signedOrPaid"), False, report)
        fix_codes = [f.get("code") for f in report.get("findings", []) if f.get("level") == "fix"]
        self.assertIn("header_undecodable", fix_codes, report)

    def test_refuses_another_origin_before_running_the_cli(self):
        allowed = f"{self.base_url}/valid"
        port = self.server.server_address[1]
        other = f"http://127.0.0.1:{port + 1}/valid"
        report = self._run_tool(other, allowed)
        self.assertTrue(report.get("refused"), report)
        self.assertNotIn("fixes", report)

    def test_refuses_plain_http_outside_loopback(self):
        url = "http://example.com/paid"
        report = self._run_tool(url, url)
        self.assertTrue(report.get("refused"), report)
        self.assertNotIn("fixes", report)


if __name__ == "__main__":
    unittest.main()
