"""Offline tests: no network, no LLM key, no wallet."""

import json
import unittest
from types import SimpleNamespace

from tool import prepay_check


def runner_returning(payload):
    def run(cmd, **kwargs):
        assert cmd[-1] == "--json"
        return SimpleNamespace(stdout=json.dumps(payload), returncode=0)
    return run


class PrepayCheckTest(unittest.TestCase):
    def test_clean_quote_proceeds(self):
        result = prepay_check(
            "https://seller.example.com/paid",
            runner=runner_returning({"fixes": 0, "prices": ["0.05 USDC"]}),
        )
        self.assertEqual(result["verdict"], "proceed")
        self.assertEqual(result["fixes"], 0)

    def test_fixes_refuse(self):
        result = prepay_check(
            "https://seller.example.com/paid",
            runner=runner_returning({"fixes": 1, "findings": ["header_undecodable"]}),
        )
        self.assertEqual(result["verdict"], "refuse")

    def test_malformed_output_refuses(self):
        def run(cmd, **kwargs):
            return SimpleNamespace(stdout="not json", returncode=1)
        result = prepay_check("https://seller.example.com/paid", runner=run)
        self.assertEqual(result["verdict"], "refuse")

    def test_missing_fixes_refuses(self):
        result = prepay_check(
            "https://seller.example.com/paid",
            runner=runner_returning({"prices": []}),
        )
        self.assertEqual(result["verdict"], "refuse")

    def test_non_https_refused_without_running(self):
        def run(cmd, **kwargs):
            raise AssertionError("runner must not be called")
        result = prepay_check("http://seller.example.com/paid", runner=run)
        self.assertEqual(result["verdict"], "refuse")

    def test_loopback_http_allowed_for_fixtures(self):
        result = prepay_check(
            "http://127.0.0.1:8799/paid",
            runner=runner_returning({"fixes": 0, "prices": []}),
        )
        self.assertEqual(result["verdict"], "proceed")


if __name__ == "__main__":
    unittest.main()
