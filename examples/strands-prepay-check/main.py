"""Run the pre-pay check, with or without a Strands agent.

--check-only calls the tool directly, which is handy for trying the
local fixture server. Without it, a Strands agent gets the tool and
is asked to check the endpoint and report back. Either way nothing
is paid: the agent has no payment tool to reach for.
"""

import argparse
import json
import sys

from tool import check_payment_terms, prepay_check


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8402/good")
    parser.add_argument(
        "--max-price-atomic",
        type=int,
        default=10000,
        help="price cap in atomic units (10000 is 0.01 USDC)",
    )
    parser.add_argument("--expected-pay-to", default="")
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="run the check directly instead of asking the agent",
    )
    args = parser.parse_args()

    if args.check_only:
        result = check_payment_terms(
            args.url,
            args.max_price_atomic,
            expected_pay_to=args.expected_pay_to,
        )
        print(json.dumps(result, indent=2))
        return 0 if result["verdict"] != "do_not_pay" else 1

    try:
        from strands import Agent
    except ImportError:
        print(
            "Strands is not installed. Run: pip install -r requirements.txt\n"
            "Or use --check-only to run the check without the agent.",
            file=sys.stderr,
        )
        return 2

    agent = Agent(
        tools=[prepay_check],
        system_prompt=(
            "You check x402 payment terms before any payment is made. "
            "Use the prepay_check tool, then report its verdict and "
            "reason plainly. You cannot make payments, and you should "
            "never suggest paying when the verdict is do_not_pay."
        ),
        callback_handler=None,
    )
    prompt = (
        "Check whether it would be OK to pay for " + args.url + ". "
        "The most I am willing to pay is " + str(args.max_price_atomic) +
        " atomic units."
    )
    if args.expected_pay_to:
        prompt += " The payee must be " + args.expected_pay_to + "."
    print(agent(prompt))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
