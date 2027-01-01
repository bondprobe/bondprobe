"""Run one CrewAI agent that checks an x402 endpoint before paying it.

Usage:
    python main.py https://<a live x402 endpoint>
    python main.py https://127.0.0.1:8403/paid   # with local_broken402.py
    python main.py --check-only https://<endpoint>

`--check-only` runs the check itself and prints its JSON report with the
verdict, without starting an agent: no LLM key is needed, which is the
quickest way to see what the tool will tell the agent.

The agent has only the pre-pay check tool. It has no wallet and no way
to pay: it reports the price and the check findings, and it will not
pay — and says so — whenever the verdict is `will-not-pay`.

Needs an LLM key for CrewAI in the environment (for example
OPENAI_API_KEY). The model defaults to gpt-4o-mini; set CREWAI_MODEL
to use another one.
"""

import argparse
import json
import os
import sys

from tool import PrepayCheckTool

MODEL = os.environ.get("CREWAI_MODEL", "gpt-4o-mini")


def check_only(url: str) -> int:
    """Run the check without an agent and exit 0 only when the endpoint is payable."""
    result = json.loads(PrepayCheckTool(allowed_url=url)._run(url))
    print(json.dumps(result, indent=2))
    return 0 if result.get("verdict") == "payable" else 1


def run_agent(url: str) -> int:
    from crewai import Agent, Crew, Task

    checker = Agent(
        role="x402 payment preflight checker",
        goal=(
            "Check a paid endpoint with the x402 pre-pay check tool before "
            "any payment is considered, and report the price and the "
            "verdict. Never pay, and never recommend paying, when the "
            "verdict is will-not-pay."
        ),
        backstory=(
            "You are a buyer's agent with a strict rule: no endpoint gets "
            "paid until the pre-pay check comes back clean. You have no "
            "wallet and no payment tool — checking and reporting is all "
            "you do. One request without a payment header is all the "
            "check sends; nothing is signed or paid."
        ),
        tools=[PrepayCheckTool(allowed_url=url)],
        llm=MODEL,
        verbose=True,
    )

    task = Task(
        description=(
            f"Run the x402 pre-pay check on {url} and report the result.\n"
            "Your report must state:\n"
            "1. The price of each payment option the check found "
            "(from the findings; say if none was found).\n"
            "2. The value of `fixes`.\n"
            "3. The verdict exactly as the tool returned it: `payable` or "
            "`will-not-pay`. If it is `will-not-pay`, or the tool refused "
            "or errored, state clearly that you will not pay, and list the "
            "reasons the tool gave."
        ),
        expected_output=(
            "A short report with the price(s), the fixes count, and a "
            "clear payable / will-not-pay verdict with reasons."
        ),
        agent=checker,
    )

    result = Crew(agents=[checker], tasks=[task]).kickoff()
    print(result)
    return 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Check an x402 endpoint before paying it.")
    parser.add_argument("url", help="the full https URL of the x402 paid endpoint")
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="print the tool's JSON report and verdict without starting an agent",
    )
    args = parser.parse_args(argv)
    return check_only(args.url) if args.check_only else run_agent(args.url)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
