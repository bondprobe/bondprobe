"""Offline tests: no LLM key, no wallet, no public endpoint.

Both 402s are served locally on a free port. The check itself is the real
CLI, so a run here also proves the pin in tool.py still works. The CLI
downloads once through npx; after that the tests need no network.
"""

import graph
import pytest
import tool


def run(url: str) -> dict:
    return graph.build().invoke({"url": url})


def test_valid_fixture_reaches_pay(valid_url):
    end = run(valid_url)
    assert end["decision"] == "pay"
    assert end["report"]["fixes"] == 0
    prices = [f["message"] for f in end["report"]["findings"] if f["code"] == "price"]
    assert prices and "0.05 USDC" in prices[0]
    assert end["report"]["signedOrPaid"] is False


def test_broken_fixture_is_refused(broken_url):
    end = run(broken_url)
    assert end["decision"] == "refuse"
    assert "fixes" in end["reason"] or "not base64 JSON" in end["reason"]


def test_plain_http_is_refused_before_the_cli(monkeypatch):
    def boom(url):
        raise AssertionError(f"the CLI ran for {url}")

    monkeypatch.setattr(tool, "run_check", boom)
    end = run("http://example.com/paid")
    assert end["decision"] == "refuse"
    assert "not https" in end["reason"]


def test_missing_fixes_count_is_refused():
    out = graph.decide(
        {"url": "https://example.com", "report": {"fixes": None, "error": "host not found (DNS)"}}
    )
    assert out["decision"] == "refuse"
    assert "host not found" in out["reason"]


def test_empty_report_is_refused():
    out = graph.decide({"url": "https://example.com"})
    assert out["decision"] == "refuse"
    assert "did not complete" in out["reason"]


@pytest.mark.parametrize(
    "url, ok",
    [
        ("https://example.com/paid", True),
        ("https://example.com:8443/paid", True),
        ("http://127.0.0.1:8401/paid", True),
        ("http://localhost:8401/paid", True),
        ("http://example.com/paid", False),
        ("ftp://example.com/paid", False),
        ("not a url", False),
    ],
)
def test_what_counts_as_checkable(url, ok):
    assert tool.checkable(url) is ok
