"""Track per-exercise and session-wide tutor assist usage (hint/explain/solution)."""
VALID_MODES = ("hint", "explain", "solution")


class HintCounter:
    """Tracks how many hints, explanations, and solutions a student used per exercise."""

    def __init__(self):
        self._counts = {}

    def record(self, exercise_id, mode="hint"):
        key = str(exercise_id).strip()
        if not key:
            raise ValueError("exercise_id cannot be empty")
        norm_mode = str(mode).strip().lower()
        if norm_mode not in VALID_MODES:
            raise ValueError(f"unsupported mode: {mode}")
        bucket = self._counts.setdefault(key, {m: 0 for m in VALID_MODES})
        bucket[norm_mode] += 1
        return bucket[norm_mode]

    def count_for_exercise(self, exercise_id, mode="hint"):
        key = str(exercise_id).strip()
        norm_mode = str(mode).strip().lower()
        if norm_mode not in VALID_MODES:
            raise ValueError(f"unsupported mode: {mode}")
        return self._counts.get(key, {}).get(norm_mode, 0)

    def total_hints(self):
        return sum(bucket["hint"] for bucket in self._counts.values())

    def reset_exercise(self, exercise_id):
        key = str(exercise_id).strip()
        self._counts.pop(key, None)

    def summary(self):
        by_exercise = {
            ex: dict(counts) for ex, counts in sorted(self._counts.items())
        }
        totals = {m: sum(b[m] for b in self._counts.values()) for m in VALID_MODES}
        return {
            "total_hints": totals["hint"],
            "totals_by_mode": totals,
            "by_exercise": by_exercise,
            "exercises_assisted": len(by_exercise),
        }
