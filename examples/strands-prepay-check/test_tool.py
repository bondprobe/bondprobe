"""Tests for the pre-pay check, against the local fixtures only.

Run from this folder with:

    python -m unittest test_tool -v

No network beyond localhost, no wallet, and Strands does not need
to be installed for these to pass.
"""

import json
import threading
import unittest

import local_402
from tool import USDC_SOLANA, check_payment_terms, prepay_check

CAP = 10000  # 0.01 USDC, exactly what /good asks for


class PrepayCheckTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = local_402.make_server(port=0)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def url(self, path):
        return "http://127.0.0.1:" + str(self.port) + path

    def test_good_terms_are_ok_to_pay(self):
        result = check_payment_terms(
            self.url("/good"), CAP, expected_pay_to=local_402.PAYEE
        )
        self.assertEqual(result["verdict"], "ok_to_pay")
        self.assertEqual(result["amount_atomic"], CAP)
        self.assertEqual(result["pay_to"], local_402.PAYEE)
        self.assertEqual(result["asset"], USDC_SOLANA)

    def test_cap_is_inclusive_but_not_a_cent_more(self):
        result = check_payment_terms(self.url("/good"), CAP - 1)
        self.assertEqual(result["verdict"], "do_not_pay")
        self.assertIn("over the cap", result["reason"])

    def test_overpriced_is_refused(self):
        result = check_payment_terms(self.url("/overpriced"), CAP)
        self.assertEqual(result["verdict"], "do_not_pay")

    def test_wrong_payee_is_refused(self):
        result = check_payment_terms(
            self.url("/wrong-payee"), CAP, expected_pay_to=local_402.PAYEE
        )
        self.assertEqual(result["verdict"], "do_not_pay")
        self.assertIn("payee", result["reason"])

    def test_broken_terms_are_refused(self):
        result = check_payment_terms(self.url("/broken"), CAP)
        self.assertEqual(result["verdict"], "do_not_pay")

    def test_free_endpoint_needs_no_payment(self):
        result = check_payment_terms(self.url("/free"), CAP)
        self.assertEqual(result["verdict"], "no_payment_required")

    def test_unknown_path_is_refused(self):
        result = check_payment_terms(self.url("/nope"), CAP)
        self.assertEqual(result["verdict"], "do_not_pay")

    def test_tool_wrapper_returns_json(self):
        # With Strands installed this is a decorated tool; without it,
        # tool.py falls back to the plain function. Either way the
        # underlying callable should answer the same.
        func = getattr(prepay_check, "__wrapped__", prepay_check)
        try:
            answer = func(self.url("/good"), CAP, local_402.PAYEE)
        except TypeError:
            self.skipTest("Strands tool wrapper is not directly callable here")
        self.assertEqual(json.loads(answer)["verdict"], "ok_to_pay")


if __name__ == "__main__":
    unittest.main()
