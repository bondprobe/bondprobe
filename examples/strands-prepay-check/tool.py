"""Check an x402 endpoint's payment terms before any money moves.

A Strands agent gets one tool here: it looks at what an endpoint is
asking for and says whether paying would stay within the limits it
was given. The tool never signs or sends a payment. Missing or
malformed terms, an amount over the cap, or an unexpected payee all
come back as a plain do-not-pay verdict, with the reason.
"""

from __future__ import annotations

import base64
import binascii
import json
import urllib.error
import urllib.request

try:
    from strands import tool
except ImportError:  # so the tests can run without Strands installed
    def tool(func):
        return func

# USDC on Solana mainnet, for callers who want to pin the asset.
USDC_SOLANA = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"


def _fetch(url, timeout):
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": "strands-prepay-check"},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as error:
        # A 402 lands here too, and that is the response we want to read.
        return error.code, dict(error.headers or {}), error.read()


def _parse_terms(headers, body):
    for name, value in headers.items():
        if name.lower() == "payment-required":
            try:
                return json.loads(base64.b64decode(value))
            except (binascii.Error, ValueError, UnicodeDecodeError):
                return None
    try:
        parsed = json.loads(body)
    except (ValueError, UnicodeDecodeError):
        return None
    return parsed if isinstance(parsed, dict) else None


def check_payment_terms(
    url, max_price_atomic, expected_pay_to="", expected_asset="", timeout=10
):
    """Return a verdict dict for the terms an endpoint is asking for.

    ``max_price_atomic`` is in the asset's smallest unit, so for USDC
    (6 decimals) 10000 means 0.01 USDC. The cap is inclusive.
    """
    if max_price_atomic < 0:
        return {"verdict": "do_not_pay", "reason": "the price cap cannot be negative"}
    try:
        status, headers, body = _fetch(url, timeout)
    except (urllib.error.URLError, TimeoutError, ValueError) as error:
        return {"verdict": "do_not_pay", "reason": f"could not reach the endpoint: {error}"}

    if status == 200:
        return {
            "verdict": "no_payment_required",
            "reason": "the endpoint answered without asking for payment",
        }
    if status != 402:
        return {"verdict": "do_not_pay", "reason": f"expected HTTP 402, got HTTP {status}"}

    terms = _parse_terms(headers, body)
    if not terms:
        return {"verdict": "do_not_pay", "reason": "the 402 response had no readable payment terms"}
    accepts = terms.get("accepts")
    if not isinstance(accepts, list) or not accepts:
        return {"verdict": "do_not_pay", "reason": "the terms list no accepted payment options"}

    # One acceptable option is enough. If none pass, report the first
    # problem we ran into rather than a generic failure.
    first_problem = None
    for option in accepts:
        if not isinstance(option, dict):
            first_problem = first_problem or "a payment option was not an object"
            continue
        problem = _check_option(option, max_price_atomic, expected_pay_to, expected_asset)
        if problem is None:
            return {
                "verdict": "ok_to_pay",
                "reason": "the terms are within the limits given",
                "amount_atomic": int(option["amount"]),
                "pay_to": option["payTo"],
                "asset": option.get("asset", ""),
                "network": option.get("network", ""),
                "scheme": option.get("scheme", ""),
            }
        first_problem = first_problem or problem
    return {"verdict": "do_not_pay", "reason": first_problem}


def _check_option(option, max_price_atomic, expected_pay_to, expected_asset):
    amount = option.get("amount")
    if isinstance(amount, bool) or not isinstance(amount, (int, str)):
        return "the amount was missing or not a number"
    try:
        amount = int(amount)
    except ValueError:
        return "the amount was not a whole number of atomic units"
    if amount < 0:
        return "the amount was negative"
    if amount > max_price_atomic:
        return f"the amount {amount} is over the cap of {max_price_atomic} atomic units"
    pay_to = option.get("payTo")
    if not isinstance(pay_to, str) or not pay_to.strip():
        return "the terms did not say who would be paid"
    if expected_pay_to and pay_to != expected_pay_to:
        return "the payee does not match the expected payee"
    if expected_asset and option.get("asset") != expected_asset:
        return "the asset does not match the expected asset"
    if option.get("scheme") not in (None, "", "exact"):
        return f"unsupported payment scheme: {option.get('scheme')}"
    return None


@tool
def prepay_check(url: str, max_price_atomic: int, expected_pay_to: str = "") -> str:
    """Check an x402 endpoint's payment terms before paying anything.

    Fetches the URL and inspects the 402 response. Returns a JSON
    string with a verdict of ok_to_pay, do_not_pay, or
    no_payment_required, plus the reason. This tool only checks; it
    never makes a payment.

    Args:
        url: The endpoint to check.
        max_price_atomic: The most you are willing to pay, in atomic
            units (10000 is 0.01 USDC).
        expected_pay_to: Optional payee address to pin. If the terms
            name anyone else, the verdict is do_not_pay.
    """
    result = check_payment_terms(url, max_price_atomic, expected_pay_to=expected_pay_to)
    return json.dumps(result)
