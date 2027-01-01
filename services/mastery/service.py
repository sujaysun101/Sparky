"""Non-TS Python helper for Sparky's assist ledger and review-debt mastery tracking."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class MasterySummary:
    pending_review_debt: int
    total_credits_used: int
    hint_ratio: float


def compute_mastery_summary(ledger_events: list[dict]) -> MasterySummary:
    """Summarize Sparky's append-only assist ledger (zero negative credits allowed)."""
    debt = 0
    credits = 0
    hints = 0
    solutions = 0

    for ev in ledger_events:
        action = str(ev.get("action", "")).strip().lower()
        amt = ev.get("credits", 0)
        if not isinstance(amt, int) or isinstance(amt, bool) or amt < 0:
            raise ValueError("credits must be a non-negative integer")
        credits += amt
        if action == "hint":
            hints += 1
        elif action == "solution_reveal":
            solutions += 1
            debt += 1
        elif action == "review_completed" and debt > 0:
            debt -= 1

    denom = hints + solutions
    ratio = round(hints / denom, 4) if denom > 0 else 1.0
    return MasterySummary(pending_review_debt=debt, total_credits_used=credits, hint_ratio=ratio)
