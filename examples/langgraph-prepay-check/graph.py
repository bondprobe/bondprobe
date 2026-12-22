"""A LangGraph buyer loop that checks a paid endpoint before it pays it.

    guard -> check -> decide -> pay | refuse

`guard` drops anything the CLI would refuse anyway, `check` runs the
pre-pay check (one request, no payment header), `decide` is plain Python
on the report — fixes > 0, a failed check or a report without a fixes
count all end at `refuse`. `pay` is a stub that prints what it would
pay; nothing here signs or settles anything.
"""

from typing import TypedDict

from langgraph.graph import END, START, StateGraph

import tool


class State(TypedDict, total=False):
    url: str
    report: dict
    decision: str  # "pay" or "refuse"
    reason: str


def guard(state: State) -> State:
    url = state["url"]
    if not tool.checkable(url):
        return {"decision": "refuse",
                "reason": f"{url} is not https and not a loopback http URL"}
    return {}


def check(state: State) -> State:
    return {"report": tool.run_check(state["url"])}


def decide(state: State) -> State:
    report = state.get("report") or {}
    fixes = report.get("fixes")
    if fixes is None:
        return {"decision": "refuse",
                "reason": f"check did not complete: {report.get('error', 'no fixes count')}"}
    if fixes > 0:
        firsts = [f["message"] for f in report.get("findings", []) if f.get("level") == "fix"]
        return {"decision": "refuse",
                "reason": f"{fixes} fix(es): " + "; ".join(firsts[:3])}
    return {"decision": "pay", "reason": "check came back clean"}


def pay(state: State) -> State:
    # Stub: a real buyer signs the payment here and retries with it
    prices = [f["message"] for f in (state.get("report") or {}).get("findings", [])
              if f.get("code") == "price"]
    print("would pay:", "; ".join(prices) or "no price in the report")
    return {}


def refuse(state: State) -> State:
    print("not paying:", state.get("reason", "refused"))
    return {}


def after_guard(state: State) -> str:
    if state.get("decision") == "refuse":
        return "refuse"
    return "check"


def after_decide(state: State) -> str:
    return "pay" if state.get("decision") == "pay" else "refuse"


def build():
    g = StateGraph(State)
    g.add_node("guard", guard)
    g.add_node("check", check)
    g.add_node("decide", decide)
    g.add_node("pay", pay)
    g.add_node("refuse", refuse)
    g.add_edge(START, "guard")
    g.add_conditional_edges("guard", after_guard, {"check": "check", "refuse": "refuse"})
    g.add_edge("check", "decide")
    g.add_conditional_edges("decide", after_decide, {"pay": "pay", "refuse": "refuse"})
    g.add_edge("pay", END)
    g.add_edge("refuse", END)
    return g.compile()
