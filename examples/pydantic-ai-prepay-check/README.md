# Pre-pay check of an x402 endpoint in a Pydantic AI agent

A small, runnable example that lets a Pydantic AI agent check an x402 paid
endpoint **before** anything pays for it. The tool runs the BondProbe check
CLI (`npx -y @bondprobe/pay-server check <url> --json`) and returns a
fail-closed verdict: `proceed` only on a clean quote (`fixes: 0`), `refuse`
on any fix, malformed output, or non-HTTPS URL. Nothing is paid or signed,
and no wallet or key is read.

## Install

Requires Python 3.11+ and Node 18+ (for `npx`).

```sh
pip install -r requirements.txt
```

## Test (offline, no LLM key)

```sh
python -m unittest -v
```

## Run the tool directly

```sh
python tool.py https://<a live x402 endpoint>
```

Prints the verdict JSON with `fixes` and prices. Against a local broken-402
fixture (`http://127.0.0.1:<port>/paid`) the verdict is `refuse`.

## Use in an agent

```python
from tool import build_agent

agent = build_agent()  # any Pydantic AI model string
result = agent.run_sync("Check https://seller.example.com/paid before paying")
print(result.output)
```

The agent's instructions say: do not pay when the verdict is `refuse`.
