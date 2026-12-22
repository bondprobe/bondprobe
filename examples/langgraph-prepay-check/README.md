# LangGraph pre-pay check example

A small LangGraph buyer loop that checks an x402 paid endpoint **before**
anything pays for it.

Nothing is paid by this example: the check sends one request without a
payment header, signs nothing, and reads no key. There is no wallet and
no RPC in here. The `pay` node is a stub that prints what it would pay.

## The graph

    START -> guard -> check -> decide -> (pay | refuse) -> END

- `guard` refuses anything the CLI would refuse anyway, so an `http://`
  URL that is not loopback never reaches the CLI. Only https and
  `http://127.0.0.1` / `localhost` / `[::1]` get through — the same
  carve-out the CLI itself makes, which is what lets the local fixtures
  below be checked at all.
- `check` runs

  ```sh
  npx -y @agent402-dev/pay-server@0.15.9 check <url> --json
  ```

  and puts the JSON report in the state.
- `decide` is plain Python on that report: `fixes > 0`, a failed request
  (`fixes: null`), or a report with no `fixes` count all end at `refuse`.
  Only a clean report reaches `pay`.
- `pay` prints the prices from the report and stops. A real buyer signs
  the payment here and retries with the payment header.

The CLI gets only the environment `npx` needs (path, temp, proxy, TLS
settings), so the LLM keys of the surrounding process stay out of it.

## What the check returns

```json
{
  "url": "http://127.0.0.1:8401/paid",
  "fixes": 0,
  "findings": [
    { "level": "ok", "code": "header", "message": "PAYMENT-REQUIRED header decodes." },
    { "level": "ok", "code": "price", "message": "accepts[0]: Base Sepolia, 0.05 USDC (amount \"50000\")." }
  ],
  "signedOrPaid": false
}
```

- `fixes` — how many things about the 402 answer need fixing before
  buyer agents can pay.
- `findings` — one entry per check (`level`, `code`, `message`), including
  the price of each payment option.
- `signedOrPaid` — always `false` for a check.

## Install

Needs Python 3.10+ and Node 18+ (for `npx`).

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
```

There is no LLM key to set. `requirements.txt` pins `langgraph`;
`pytest` is in there because the test suite is the point.

## Run

Against a live x402 endpoint (one of the toolkit owner's services,
0.05 USDC per request — the check itself pays nothing):

```sh
python main.py https://agent402-tx-receipts.agent402-ebc.workers.dev/x402/receipts
```

```
would pay: accepts[0]: Solana mainnet, 0.05 USDC (amount "50000").; accepts[1]: Base, 0.05 USDC (amount "50000").
decision: pay
```

Fix count is 0, so the graph reaches `pay`. Exit code is 0.

Against a local server that answers a broken 402:

```sh
python local_broken402.py           # serves http://127.0.0.1:8402/paid
python main.py http://127.0.0.1:8402/paid
```

```
not paying: 1 fix(es): PAYMENT-REQUIRED is not base64 JSON that @x402/core can decode.
decision: refuse
```

Exit code is 1. Same for a URL the guard rejects:

```
not paying: http://example.com/paid is not https and not a loopback http URL
```

## Test

```sh
pytest -q tests
```

```
............                                                             [100%]
12 passed in 5.64s
```

Both fixtures are started in-process on a free port each, so the run
needs no LLM key, no wallet, no payment, and no public endpoint. The
check under test is the real CLI — the first run downloads it through
`npx`, and `langgraph` gets a cached copy afterwards.

The suite asserts the price and `fixes: 0` on the valid 402, the refusal
on the broken one, the refusal on a report that never got a `fixes`
count, that a plain `http://` URL is refused without the CLI being
started, and which URLs count as checkable in the first place.

## Files

- `graph.py` — the state machine.
- `main.py` — command line entry: one URL in, decision and exit code out.
- `tool.py` — the check itself (argv, timeout, environment, error folding).
- `local_valid402.py` — serves a well-formed x402 v2 402 asking 0.05 USDC.
- `local_broken402.py` — serves an undecodable `PAYMENT-REQUIRED`.
- `tests/` — the offline suite.

## Versions used to run this example

- Python 3.14.9, langgraph 1.3.5, pytest 9.2.0 (see `requirements.txt`)
- Node v26.15.1, `@agent402-dev/pay-server` 0.15.9 (exact version in
  `tool.py`)
- On Windows run it under WSL: the tool starts `npx` without a shell, and
  Windows only has `npx.cmd`
- The check follows the URL given on the command line. `--discovery` and
  a POST body are not wired up here; the example stays at one unpaid GET.

The pinned npm package prints a rename notice (`@agent402-dev/*` moved to
`@bondprobe/*`, same maintainers). It still runs; the pin changes when
the repo's own docs move.
