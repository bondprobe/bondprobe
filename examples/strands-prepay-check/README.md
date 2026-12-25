# Strands Agents pre-pay check

A small Strands Agents example with one job: look at an x402
endpoint's payment terms *before* any money moves, and say whether
paying would stay within the limits the agent was given.

The tool never signs or sends a payment. It fetches the URL, reads
the 402 terms (from the payment-required header, or the JSON body),
and checks them against a price cap in atomic units. You can also
pin the expected payee and asset. Anything missing, malformed, over
the cap, or headed to the wrong payee comes back as do_not_pay,
with the reason in plain words.

## Files

- tool.py — the Strands @tool (prepay_check) and the plain
  check_payment_terms function underneath it.
- main.py — a Strands agent wired to that one tool, plus a
  --check-only mode that runs the check without a model.
- local_402.py — a tiny local server (standard library only) with
  fixture responses, so the whole thing runs offline.
- test_tool.py — tests against those fixtures. No network beyond
  localhost, no wallet.

## Try it offline

Start the fixture server in one terminal:

    python local_402.py

Then, in another:

    python main.py --check-only --url http://127.0.0.1:8402/good --max-price-atomic 10000

That should print an ok_to_pay verdict. The other fixtures are
worth a look too: /overpriced asks for 1 USDC, /wrong-payee sends
the money somewhere else, /broken returns a 402 with no readable
terms, and /free just answers. Pin the payee to see the wrong-payee
case get refused:

    python main.py --check-only --url http://127.0.0.1:8402/wrong-payee --expected-pay-to 11111111111111111111111111111111

Note the cap is in atomic units: USDC has 6 decimals, so 10000 is
0.01 USDC. The cap is inclusive — asking exactly the cap is fine,
one unit over is not.

## Run the agent

    pip install -r requirements.txt
    python main.py --url http://127.0.0.1:8402/good

This uses the Strands default model setup, so you will need model
credentials configured the way Strands expects (for example AWS
credentials for Bedrock). The agent only has the check tool, so the
worst it can do is report a verdict — paying is deliberately left
to whatever you wire up next, after the check says ok_to_pay.

## Tests

    python -m unittest test_tool -v

The tests spin the fixture server up on a spare port and cover the
good case, the cap boundary, the overpriced and wrong-payee cases,
broken terms, and the free endpoint. Strands does not need to be
installed for them to pass.
