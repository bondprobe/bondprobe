"""Offline HTTP fixtures for the x402 pre-pay check example.

Run it, then point the example at one of the endpoints:

    python local_fixtures.py
    python main.py http://127.0.0.1:8402/valid
    python main.py http://127.0.0.1:8402/broken

Endpoints:
    /valid  -> HTTP 402 with a valid base64 PAYMENT-REQUIRED header (0.05 USDC on Solana)
    /broken -> HTTP 402 with a malformed PAYMENT-REQUIRED header (header_undecodable)
"""

import base64
import json
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

DEFAULT_PORT = 8402
USDC_SOLANA_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
SOLANA_MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"
PAY_TO = "3re9JiNpwbf3y4c4ywT1mDRnVVHfHss14Pq2xaTaTGYH"
FEE_PAYER = "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww"


def valid_payment_required(base_url: str) -> str:
    """Return a valid x402 v2 PAYMENT-REQUIRED header for base_url/valid."""
    payload = {
        "x402Version": 2,
        "error": "Payment required",
        "resource": {
            "url": f"{base_url}/valid",
            "description": "Offline valid x402 fixture (0.05 USDC on Solana).",
            "mimeType": "application/json",
            "serviceName": "smolagents prepay-check fixture",
        },
        "accepts": [
            {
                "scheme": "exact",
                "network": SOLANA_MAINNET,
                "amount": "50000",
                "asset": USDC_SOLANA_MINT,
                "payTo": PAY_TO,
                "maxTimeoutSeconds": 60,
                "extra": {
                    "name": "USDC",
                    "decimals": 6,
                    "feePayer": FEE_PAYER,
                },
            }
        ],
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")


class FixtureHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        base_url = self.server.base_url
        if self.path.startswith("/valid"):
            self.send_response(402)
            self.send_header("PAYMENT-REQUIRED", valid_payment_required(base_url))
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"x402Version":2,"error":"Payment required"}')
        elif self.path.startswith("/broken"):
            self.send_response(402)
            self.send_header("PAYMENT-REQUIRED", "not-a-valid-payload")
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"x402Version":2,"error":"Payment required"}')
        else:
            self.send_response(404)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"error":"not found"}')

    def log_message(self, *args):
        pass


def make_server(port: int = DEFAULT_PORT, host: str = "127.0.0.1") -> HTTPServer:
    """Create (but do not start) a fixtures server. port=0 asks for a free port."""
    server = HTTPServer((host, port), FixtureHandler)
    server.base_url = f"http://{host}:{server.server_address[1]}"
    return server


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PORT
    server = make_server(port)
    print(f"Serving offline x402 fixtures on {server.base_url}/valid and {server.base_url}/broken (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
