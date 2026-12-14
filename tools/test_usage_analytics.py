import unittest
from usage_analytics import summarize
DAY=86400; T0=1767225600
class T(unittest.TestCase):
 def test_dau_wau_tokens(self):
  ev=[{"user_id":"a","ts":T0,"kind":"chat","tokens":1000},{"user_id":"b","ts":T0,"kind":"chat","tokens":500},
      {"user_id":"a","ts":T0+DAY,"kind":"run","tokens":500}]
  r=summarize(ev,price_per_1k_tokens=2.0); self.assertEqual(r["wau"],2); self.assertEqual(r["cost"],4.0)
 def test_retention(self):
  ev=[{"user_id":"a","ts":T0,"kind":"chat"},{"user_id":"a","ts":T0+8*DAY,"kind":"chat"},
      {"user_id":"b","ts":T0,"kind":"chat"}]
  self.assertEqual(summarize(ev)["day7_retention"],0.5)
 def test_empty(self): self.assertEqual(summarize([])["wau"],0)
if __name__=="__main__": unittest.main()
