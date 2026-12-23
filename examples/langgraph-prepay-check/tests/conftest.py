"""Both local fixtures, started in-process on a free port each.

Importable on its own so the tests can run the real thing: no LLM key, no
wallet, no public endpoint, nothing to start by hand.
"""

import sys
import threading
from collections.abc import Iterator
from http.server import HTTPServer
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import local_broken402  # noqa: E402
import local_valid402  # noqa: E402


def serve(handler) -> Iterator[str]:
    server = HTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}/paid"
    finally:
        server.shutdown()
        server.server_close()


@pytest.fixture
def valid_url():
    yield from serve(local_valid402.Paid)


@pytest.fixture
def broken_url():
    yield from serve(local_broken402.Broken402)
