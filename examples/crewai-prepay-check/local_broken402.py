"""A tiny local HTTPS server that answers a deliberately broken 402.

Run it, then point the example at it:

    python local_broken402.py
    export NODE_EXTRA_CA_CERTS=/tmp/agent402-fixture/cert.pem
    python main.py https://127.0.0.1:8403/paid
    python main.py --check-only https://127.0.0.1:8403/paid

The server speaks TLS with a self-signed certificate for 127.0.0.1, so
the negative path is exercised over the same transport as a real
endpoint: the tool refuses plain http outright, and this fixture is
https. The PAYMENT-REQUIRED header is not decodable, so the pre-pay
check reports fixes > 0 and the agent says it will not pay.

`openssl` must be on PATH (it generates the throwaway certificate). The
certificate is written to a temporary directory and printed, because
Node has to be told to trust it through NODE_EXTRA_CA_CERTS.
"""

import os
import ssl
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer

HOST = "127.0.0.1"
PORT = 8403


class Broken402(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(402)
        self.send_header("PAYMENT-REQUIRED", "not-a-valid-payload")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"error": "payment required"}')

    def log_message(self, *args):
        pass


def certificate(directory: str) -> tuple[str, str]:
    """Write a one-day self-signed certificate for 127.0.0.1 and return (cert, key)."""
    cert = os.path.join(directory, "cert.pem")
    key = os.path.join(directory, "key.pem")
    subprocess.run(
        [
            "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-keyout", key, "-out", cert, "-days", "1",
            "-subj", "/CN=127.0.0.1",
            "-addext", "subjectAltName=IP:127.0.0.1",
        ],
        check=True,
        capture_output=True,
    )
    return cert, key


def main() -> int:
    directory = tempfile.mkdtemp(prefix="agent402-fixture-")
    cert, key = certificate(directory)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, key)
    server = HTTPServer((HOST, PORT), Broken402)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    print(f"Serving a broken 402 on https://{HOST}:{PORT}/paid (Ctrl+C to stop)")
    print(f"Self-signed certificate: {cert}")
    print(f"Trust it for the check: export NODE_EXTRA_CA_CERTS={cert}")
    server.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
