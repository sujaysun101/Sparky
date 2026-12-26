import sys; sys.path.insert(0, "tools")
from quiz_streak import Attempt, current_streak, topic_accuracy, review_queue
def test_streak():
    assert current_streak([1, 2, 3, 5, 6, 7], 7) == 3
    assert current_streak([1, 2, 3], 4) == 3
    assert current_streak([1, 2], 5) == 0
    assert current_streak([], 5) == 0
def test_accuracy():
    attempts = [Attempt("ohm", 1, True), Attempt("ohm", 1, False), Attempt("kirchhoff", 2, True)]
    assert topic_accuracy(attempts) == {"kirchhoff": 1.0, "ohm": 0.5}
def test_review_queue():
    attempts = [Attempt("ohm", 1, True), Attempt("ohm", 1, False),
                Attempt("kirchhoff", 2, True), Attempt("kirchhoff", 2, True),
                Attempt("mesh", 3, False)]
    assert review_queue(attempts) == ["ohm"]
