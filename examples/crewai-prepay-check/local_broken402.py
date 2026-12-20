"""A tiny local HTTPS server that answers a deliberately broken 402.

Run it, then point the example at it:

    python local_broken402.py
    python main.py https://127.0.0.1:8402/paid

The PAYMENT-REQUIRED header is not decodable, so the pre-pay check
reports fixes > 0 and the agent says it will not pay.
"""

import ssl
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import trustme

TLS_DIR = Path(__file__).with_name(".local_tls")


class Broken402(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(402)
        self.send_header("PAYMENT-REQUIRED", "not-a-valid-payload")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"error": "payment required"}')

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    TLS_DIR.mkdir(exist_ok=True)
    ca = trustme.CA()
    ca.cert_pem.write_to_path(TLS_DIR / "ca.pem")
    certificate = ca.issue_cert("127.0.0.1")

    server = HTTPServer(("127.0.0.1", 8402), Broken402)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    certificate.configure_cert(context)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    print("Serving a broken 402 on https://127.0.0.1:8402/paid (Ctrl+C to stop)")
    server.serve_forever()
