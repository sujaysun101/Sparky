import unittest

from services.mastery.service import compute_mastery_summary


class TestSparkyMasteryService(unittest.TestCase):
    def test_tracks_review_debt_and_hint_ratio(self) -> None:
        summary = compute_mastery_summary([
            {"action": "hint", "credits": 1},
            {"action": "hint", "credits": 1},
            {"action": "solution_reveal", "credits": 3},
            {"action": "review_completed", "credits": 0},
            {"action": "solution_reveal", "credits": 3},
        ])
        self.assertEqual(summary.pending_review_debt, 1)
        self.assertEqual(summary.total_credits_used, 8)
        self.assertEqual(summary.hint_ratio, 0.5)

    def test_rejects_negative_credits(self) -> None:
        with self.assertRaises(ValueError):
            compute_mastery_summary([{"action": "hint", "credits": -1}])


if __name__ == "__main__":
    unittest.main()
