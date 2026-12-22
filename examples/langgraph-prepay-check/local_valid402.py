"""A local server that answers a well-formed x402 v2 402.

Run it and point the example at it:

    python local_valid402.py
    python main.py http://127.0.0.1:8401/paid

The PAYMENT-REQUIRED header is the base64 of a normal v2 payment object
with one exact option on Base Sepolia, so the check counts no fixes and
the graph reaches its pay node. Nothing is paid either way: the address
in payTo is a placeholder.
"""

import base64
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = 8401
USDC_BASE_SEPOLIA = "0x036cbd53842c5426634e7929541ec2318f3dcf7e"
PAY_TO = "0x7b6d43f5DefF9cA9799591b5733d18Cc6Ab32d7D"


def payment_required(host: str) -> str:
    obj = {
        "x402Version": 2,
        "resource": {
            "url": f"http://{host}/paid",
            "description": "Example resource behind a 0.05 USDC paywall",
            "mimeType": "application/json",
        },
        "accepts": [
            {
                "scheme": "exact",
                "network": "eip155:84532",
                "asset": USDC_BASE_SEPOLIA,
                "amount": "50000",
                "payTo": PAY_TO,
                "maxTimeoutSeconds": 60,
                # EIP-712 domain of the token the option asks to be paid in
                "extra": {"name": "USD Coin", "version": "2"},
            }
        ],
    }
    return base64.b64encode(json.dumps(obj).encode()).decode()


class Paid(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(402)
        self.send_header("PAYMENT-REQUIRED", payment_required(self.headers.get("Host", f"127.0.0.1:{PORT}")))
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"error": "payment required"}')

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    print(f"Serving a valid 402 on http://127.0.0.1:{PORT}/paid (Ctrl+C to stop)")
    HTTPServer(("127.0.0.1", PORT), Paid).serve_forever()
