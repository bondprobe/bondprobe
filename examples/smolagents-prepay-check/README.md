# smolagents pre-pay check for x402 endpoints

Small runnable [smolagents](https://github.com/huggingface/smolagents) example that checks an x402 paid endpoint before paying it: a Python tool runs the BondProbe read-only pre-pay check and the agent reports the price, the `fixes` count and whether it would pay.

The agent has no wallet and no payment tool: nothing is signed or paid, no wallet key or RPC is needed, and only one HTTP request without a payment header is sent.

## Install

```sh
cd examples/smolagents-prepay-check
python -m pip install -r requirements.txt
```

Node 18+ (`npx`) must be on `PATH`. The first run downloads the pinned `@bondprobe/pay-server@0.15.9` CLI through `npx`.

Set a Hugging Face token for the inference model (no wallet or RPC key is needed):

```sh
export HF_TOKEN=hf_...
# Optional: override the default model (any model served by HF Inference Providers)
# export SMOLAGENTS_MODEL=Qwen/Qwen3-Next-80B-A3B-Thinking
```

## Run

Against a live x402 endpoint:

```sh
python main.py "https://agent402-tx-receipts.agent402-ebc.workers.dev/x402/receipts?signatures=5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW"
```

The agent calls `x402_prepay_check`, prints the price (`0.05 USDC`, amount `50000` base units) and `fixes: 0`, and says the endpoint is payable as listed.

### Offline fixtures: valid and broken 402

Start the local fixture server in one terminal:

```sh
python local_fixtures.py
```

Then, in another terminal:

```sh
# valid 402: fixes = 0, price 0.05 USDC
python main.py http://127.0.0.1:8402/valid

# broken 402: fixes >= 1 (header_undecodable), the agent will not pay
python main.py http://127.0.0.1:8402/broken
```

`local_fixtures.py` builds a valid x402 v2 `PAYMENT-REQUIRED` header for `http://127.0.0.1:8402/valid` and returns a malformed header for `/broken`; it makes no external requests.

### Offline tests (no LLM token needed)

```sh
python -m unittest -v
```

The tests start the fixtures server on a free loopback port, run the real `npx` check CLI against `/valid` and `/broken`, and also cover the tool origin allowlist and the https/loopback rule. No live endpoint, wallet, key or LLM token is used.

## Result fields

The tool runs `npx -y @bondprobe/pay-server@0.15.9 check <url> --json` and returns the CLI JSON report to the agent:

| Field | Description |
|---|---|
| `url` | The endpoint URL that was checked. |
| `fixes` | Number of `fix` findings a buyer will fail on (`0` = no blocking issues). |
| `findings` | Array of `{ level, code, message }` findings, including the price of each payment option. |
| `signedOrPaid` | Always `false` - the check sends one request without a payment header; nothing is signed or paid, and no key is read. |
| `refused` / `reason` | Returned by the tool (without starting the CLI) when the URL is not on the operator-approved origin or is plain `http` outside loopback. |
| `error` | Returned by the tool if `npx` is missing, the check times out, or no JSON report is produced. |

The tool is bound to the origin (scheme, host and port) passed to `PrepayCheckTool(allowed_url=url)`: text from a seller 402 answer cannot make the agent check a different host or port. The CLI child process gets only the environment `npx` needs, not the LLM token of this process.

## Files

- `tool.py` - `PrepayCheckTool`, a smolagents `Tool` that runs the pre-pay check CLI.
- `main.py` - one `CodeAgent` with only that tool; it reports the price, `fixes`, and will-not-pay verdict.
- `local_fixtures.py` - offline local HTTP server with a valid and a broken 402 endpoint.
- `test_offline.py` - unit tests using only the local fixtures.

## Versions

- `smolagents`: `1.26.2`
- `pydantic`: `2.12.5`
- `@bondprobe/pay-server`: `0.15.9` (via `npx`)
- Node: tested with Node 24 (`npx` 11)
- Model: `Qwen/Qwen3-Next-80B-A3B-Thinking` by default (smolagents `InferenceClientModel`; override with `SMOLAGENTS_MODEL`)

## License

[Apache License 2.0](../../LICENSE).
