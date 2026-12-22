"""Run the pre-pay check on a URL through the agent graph.

    python main.py https://<a live x402 endpoint>
    python main.py http://127.0.0.1:8401/paid   # with local_valid402.py running

Exit code 0 means the graph reached the pay node, 1 means it refused,
2 is a usage error. Nothing is paid either way: pay only prints what it
would pay.
"""

import sys

import graph


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: python main.py <url>")
        return 2
    end = graph.build().invoke({"url": argv[1]})
    print("decision:", end.get("decision"))
    return 0 if end.get("decision") == "pay" else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
