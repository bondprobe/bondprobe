"""A tiny local x402 server, so the example runs offline.

Each path is one situation the check has to handle:

    /good        a fair 402: 0.01 USDC to the fixture payee
    /overpriced  same shape, but 1 USDC, over the usual cap
    /wrong-payee fair price, but the money would go somewhere else
    /broken      a 402 with no readable terms at all
    /free        a plain 200, no payment asked for

Standard library only. The payee below is a fixture address, not a
real wallet anyone should send money to.
"""

import argparse
import base64
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PAYEE = "11111111111111111111111111111111"
OTHER_PAYEE = "22222222222222222222222222222222"
USDC_SOLANA = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
NETWORK = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"

FIXTURES = {
    "/good": ("10000", PAYEE),
    "/overpriced": ("1000000", PAYEE),
    "/wrong-payee": ("10000", OTHER_PAYEE),
}


def payment_required_body(amount, pay_to, path):
    return {
        "x402Version": 2,
        "error": "payment required",
        "resource": {"url": path, "description": "local fixture", "mimeType": "application/json"},
        "accepts": [
            {
                "scheme": "exact",
                "network": NETWORK,
                "amount": amount,
                "asset": USDC_SOLANA,
                "payTo": pay_to,
                "maxTimeoutSeconds": 60,
            }
        ],
    }


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/free":
            return self._send(200, {"ok": True, "note": "no payment needed here"})
        if self.path == "/broken":
            return self._send(402, {"error": "payment required, terms unavailable"})
        fixture = FIXTURES.get(self.path)
        if fixture is None:
            return self._send(404, {"error": "unknown fixture path"})
        amount, pay_to = fixture
        body = payment_required_body(amount, pay_to, self.path)
        header = base64.b64encode(json.dumps(body).encode()).decode()
        return self._send(402, body, {"payment-required": header})

    def _send(self, status, payload, extra_headers=None):
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        for name, value in (extra_headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass  # keep the terminal quiet; the check output is the point


def make_server(port=8402):
    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8402)
    args = parser.parse_args()
    server = make_server(args.port)
    print("Serving fixtures on http://127.0.0.1:" + str(args.port) + " (Ctrl-C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
