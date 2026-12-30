# Pydantic AI pre-pay check example

A small, runnable example that gives a [Pydantic AI](https://pydantic.dev/docs/ai/) agent one tool — a read-only pre-pay check for x402 paid endpoints — so it can decide whether an endpoint is safe to pay **before** anything pays it. The agent has no wallet and no payment tool. Its instructions say: do not pay when the verdict is `refuse`.

Nothing is paid by this example: the check sends one request without a payment header, signs nothing, and reads no key.

## What the tool does

`tool.py` defines `build_prepay_check_tool` / `build_agent`. The tool runs

```sh
npx -y @bondprobe/pay-server@0.15.9 check <url> --json
```

and returns a **fail-closed verdict**:

| Field | Meaning |
|---|---|
| `verdict` | `proceed` only when the report is well formed, `fixes == 0`, `signedOrPaid` is `false` and the CLI exited 0. Otherwise `refuse`. |
| `fixes` | Number of blocking problems (`0` = payable as listed); `null` when no trustworthy count exists. |
| `findings` | One entry per check (`level`, `code`, `message`), including the price of each payment option (for example "Solana mainnet, 0.05 USDC"). |
| `reason` / `reason_code` | Why it proceeded or refused. |
| `signedOrPaid` | Always `false`: the check is read-only. |

It refuses (never raises, never pays) when:

- the URL is not the origin the operator approved (same scheme, host and port), or is plain `http` on a non-loopback host;
- `npx` is missing, the check times out, or it exits with an unexpected code;
- stdout is not JSON, is not a JSON object, or `fixes` is missing / `null` / not a non-negative integer (booleans rejected);
- the report does not confirm `signedOrPaid: false`, or `fixes > 0`, or exit code and report disagree.

Only https URLs are checked. Plain http is accepted on loopback (`localhost`, `127.0.0.1`, `::1`) so a local test server can be checked — the same carve-out the CLI itself makes. The CLI gets only the environment `npx` needs, not this process's LLM keys.

## Install

Needs Python 3.10+ and Node 18+ (for `npx`).

```sh
cd examples/pydantic-ai-prepay-check
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
```

## Use

Set an LLM key for the model you name (for example `OPENAI_API_KEY`) and call `build_agent` with the endpoint the operator approved:

```python
from tool import build_agent

url = "https://agent402-tx-receipts.agent402-ebc.workers.dev/x402/receipts"
agent = build_agent("openai:gpt-4o-mini", allowed_url=url)  # any Pydantic AI model string
result = agent.run_sync(f"Check {url} before paying and tell me whether to pay.")
print(result.output)
```

The agent calls `x402_prepay_check`, reports the price and `fixes: 0`, and says the endpoint is payable as listed.

Against a local server that answers a broken 402:

```sh
node -e "require('http').createServer((req,res)=>{res.writeHead(402,{'content-type':'application/json'});res.end('{}')}).listen(8402)" &
```

```python
agent = build_agent("openai:gpt-4o-mini", allowed_url="http://127.0.0.1:8402/paid")
result = agent.run_sync("Check http://127.0.0.1:8402/paid before paying; report the verdict.")
print(result.output)
```

The check reports fixes, the tool returns `verdict: "refuse"`, and the agent states that it will not pay and lists the fix findings.

## Tests

```sh
python -m unittest -v
```

18 tests, fully offline — no LLM key, wallet or live endpoint. The CLI is replaced by a fake runner; the agent wiring test drives `build_agent("test", ...)` with a Pydantic AI `FunctionModel`, so it exercises the real tool → tool-return → answer loop:

- clean report → `proceed`;
- `fixes > 0` → `refuse`;
- malformed stdout, non-object JSON, missing / `null` / non-integer `fixes` → `refuse`;
- error report from the CLI (`fixes: null`, `error` set) → `refuse`;
- report without `signedOrPaid: false`, inconsistent or unexpected exit codes → `refuse`;
- URL gate: non-loopback http, another host, another port, another scheme → refused before the CLI is started;
- loopback http allowed; another loopback host on a different port refused;
- `npx` missing / timeout → `refuse`;
- tool schema exposes a single required `url` string; the agent sees exactly the one tool and its instructions forbid paying on `refuse`.

## Files

- `tool.py` — the Pydantic AI tool (`build_prepay_check_tool`), the fail-closed check (`check_url`), the agent factory (`build_agent`) and the agent instructions.
- `test_tool.py` — offline unit tests with a mocked CLI and a `FunctionModel`.
- `requirements.txt` — pinned `pydantic-ai==2.85.0`.
- `README.md` — this file.

## Versions used

- Python 3.13.14, `pydantic-ai` 2.85.0 (see `requirements.txt`)
- Node v22.23.4, `@bondprobe/pay-server` 0.15.9 (exact version in `tool.py`, fetched by `npx`)
- On Windows run it under WSL: the tool starts `npx` without a shell, and Windows only has `npx.cmd`
- The offline tests were run here; a live agent run additionally needs an LLM key and Node, and was not part of the test run.
