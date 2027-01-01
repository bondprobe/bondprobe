# CrewAI pre-pay check example

A small, runnable example that lets a CrewAI agent check an x402 paid
endpoint **before** anything pays for it. The agent has one tool — the
pre-pay check — and no wallet and no way to pay. Its instructions say:
do not pay when the verdict is `will-not-pay`.

Nothing is paid by this example: the check sends one request without a
payment header, signs nothing, and reads no key.

## What the tool does

`tool.py` defines `PrepayCheckTool`, a CrewAI custom tool that runs

```sh
npx -y @agent402-dev/pay-server check <url> --json
```

and returns the CLI's JSON report to the agent:

- `fixes` — how many things about the endpoint's 402 answer need fixing.
- `findings` — one entry per check (`level`, `code`, `message`),
  including the price of each payment option (for example
  "Solana mainnet, 0.05 USDC").
- `signedOrPaid` — always `false` for a check.
- `verdict` — `payable` or `will-not-pay`, computed in the tool from
  `fixes`, never inferred by the model.
- `reasons` — the findings that made it `will-not-pay` (empty when
  payable).
- `cached` — `true` when the report came from the cache instead of a new
  CLI run.

Three rules decide what the agent is allowed to conclude:

1. **Strict HTTPS, approved origin only.** Only `https` URLs are checked,
   and only on the origin (scheme, host and port) given on the command
   line. Plain `http` is refused outright — loopback included — before
   `npx` is started. A seller's 402 answer cannot make the agent check a
   different host or port.
2. **Cached, read-only.** A check is a read-only observation, so the
   report is cached for `CACHE_TTL_SECONDS` (300s by default) and reused
   rather than starting `npx` again. `cached` says which one you got.
3. **Fail closed.** A report that does not parse, a report with no usable
   `fixes` count, a missing `npx`, or a timeout all return a refusal with
   the verdict `will-not-pay`. Nothing uncertain is reported as payable.

## Install

Needs Python 3.10+ and Node 18+ (for `npx`). `openssl` is needed only for
the local fixture.

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
```

CrewAI needs an LLM key in the environment (for example
`OPENAI_API_KEY`). The model defaults to `gpt-4o-mini`; set
`CREWAI_MODEL` to use another model (anything CrewAI/LiteLLM accepts,
for example `ollama/llama3.2:3b` for a local model).

## Run

Against a live x402 endpoint (one of the toolkit developer's services,
0.05 USDC per request — the check itself pays nothing):

```sh
python main.py https://agent402-tx-receipts.agent402-ebc.workers.dev/x402/receipts
```

The agent's answer reports the price and `fixes: 0`, with the verdict
`payable`.

Against a local server that answers a broken 402:

```sh
python local_broken402.py                       # serves https://127.0.0.1:8403/paid
export NODE_EXTRA_CA_CERTS=/tmp/agent402-fixture-XXXX/cert.pem   # the path it prints
python main.py https://127.0.0.1:8403/paid
```

The check reports `fixes: 1` (the `PAYMENT-REQUIRED` header cannot be
decoded) and the agent says it will not pay. The fixture speaks TLS with
a throwaway self-signed certificate so the negative path uses the same
transport as a real endpoint; Node is told to trust it through
`NODE_EXTRA_CA_CERTS`, which the tool already passes to the child
process.

### Check-only mode

To see exactly what the tool will tell the agent, without starting an
agent (no LLM key needed):

```sh
python main.py --check-only https://agent402-tx-receipts.agent402-ebc.workers.dev/x402/receipts
```

It prints the JSON report with the verdict and exits `0` when the
endpoint is payable, `1` when it is not.

## Tests

```sh
python -m unittest -v test_tool.py
```

The tests cover the approval rules (https only, approved origin only, no
CLI started for a refused URL), the verdict (payable, will-not-pay with
reasons), fail-closed behaviour (malformed report, missing `npx`,
timeout), the cache (hit, expiry, and a cached will-not-pay), and the
check-only exit code. They stub CrewAI when it is not installed, so they
run without the heavy dependency, without a network and without `npx`.

## Files

- `tool.py` — the CrewAI custom tool (the check itself).
- `main.py` — one agent, one task: check a URL from the command line and
  report price, fixes and verdict; `--check-only` for the raw report.
- `local_broken402.py` — a ~70-line HTTPS server answering a broken 402,
  for the will-not-pay case.
- `test_tool.py` — the regression tests.
- `requirements.txt` — pinned versions.

## Versions used to run this example

- Python 3.10.12 and 3.12 (tests run on 3.10.12)
- crewai 1.15.50 (see `requirements.txt`), pydantic 2.12.5
- Node 18+ required for `npx`; `@agent402-dev/pay-server` 0.15.6 (exact
  version in `tool.py`, fetched by `npx`; the CLI gets only the
  environment npx needs)
- The tool checks only the origin given on the command line (scheme, host
  and port)
- On Windows run it under WSL: the tool starts `npx` without a shell, and
  Windows only has `npx.cmd`
