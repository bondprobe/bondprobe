"""Run one smolagents agent that checks an x402 endpoint before paying it.

Usage:
    python main.py https://<a live x402 endpoint>
    python main.py http://127.0.0.1:8402/valid   # with local_fixtures.py

The agent has only the pre-pay check tool. It has no wallet and no way
to pay: it reports the price and the check findings, and it will not
pay - and says so - whenever the check reports fixes > 0.

Needs a Hugging Face token (HF_TOKEN) for the smolagents inference model
used by default. The model defaults to Qwen/Qwen3-Next-80B-A3B-Thinking;
set SMOLAGENTS_MODEL to use another one.
"""

import os
import sys

from smolagents import CodeAgent, InferenceClientModel

from tool import PrepayCheckTool

MODEL = os.environ.get("SMOLAGENTS_MODEL", "Qwen/Qwen3-Next-80B-A3B-Thinking")


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    url = sys.argv[1]

    checker = PrepayCheckTool(allowed_url=url)
    model = InferenceClientModel(model_id=MODEL)
    agent = CodeAgent(tools=[checker], model=model, max_steps=4)

    task = (
        f"Run the x402 pre-pay check on {url} and report the result.\n"
        "Your report must state:\n"
        "1. The price of each payment option the check found "
        "(from the findings; say if none was found).\n"
        "2. The value of `fixes`.\n"
        "3. The verdict: if fixes is 0, the endpoint is payable as "
        "listed. If fixes is greater than 0, or the tool refused or "
        "errored, state clearly that you will not pay, and list the "
        "reasons from the findings."
    )
    result = agent.run(task)
    print(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
