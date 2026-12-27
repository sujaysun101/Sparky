"""Tests for per-exercise tutor hint counter."""
import pytest
from tools.hint_counter import HintCounter


def test_records_and_summarizes_modes_per_exercise():
    counter = HintCounter()
    assert counter.record("ex-1", "hint") == 1
    assert counter.record("ex-1", "hint") == 2
    assert counter.record("ex-1", "explain") == 1
    assert counter.record("ex-2", "solution") == 1

    assert counter.count_for_exercise("ex-1", "hint") == 2
    assert counter.count_for_exercise("ex-2", "hint") == 0
    assert counter.total_hints() == 2

    summary = counter.summary()
    assert summary["total_hints"] == 2
    assert summary["totals_by_mode"] == {"hint": 2, "explain": 1, "solution": 1}
    assert summary["exercises_assisted"] == 2


def test_reset_and_validation():
    counter = HintCounter()
    counter.record("ex-1", "hint")
    counter.reset_exercise("ex-1")
    assert counter.total_hints() == 0

    with pytest.raises(ValueError):
        counter.record("", "hint")
    with pytest.raises(ValueError):
        counter.record("ex-1", "answer")
    with pytest.raises(ValueError):
        counter.count_for_exercise("ex-1", "unknown")
