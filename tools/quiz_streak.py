"""Practice streaks and a review queue from quiz attempts."""
from dataclasses import dataclass
@dataclass
class Attempt:
    topic: str
    day: int
    correct: bool
def current_streak(days_practiced, today):
    """Consecutive practiced days ending today (or yesterday, if today not yet practiced)."""
    days = set(int(d) for d in days_practiced)
    cursor = today if today in days else today - 1
    if cursor not in days:
        return 0
    streak = 0
    while cursor in days:
        streak += 1
        cursor -= 1
    return streak
def topic_accuracy(attempts):
    totals, hits = {}, {}
    for a in attempts:
        totals[a.topic] = totals.get(a.topic, 0) + 1
        if a.correct:
            hits[a.topic] = hits.get(a.topic, 0) + 1
    return {t: round(hits.get(t, 0) / totals[t], 4) for t in sorted(totals)}
def review_queue(attempts, max_accuracy=0.8, min_attempts=2):
    """Topics below max_accuracy with at least min_attempts, weakest first."""
    acc = topic_accuracy(attempts)
    counts = {}
    for a in attempts:
        counts[a.topic] = counts.get(a.topic, 0) + 1
    weak = [t for t in acc if acc[t] < max_accuracy and counts[t] >= min_attempts]
    return sorted(weak, key=lambda t: (acc[t], t))
