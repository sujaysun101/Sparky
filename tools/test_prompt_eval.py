import unittest
from prompt_eval import check, evaluate
class T(unittest.TestCase):
 def test_pass(self): self.assertTrue(check({"id":"a","contains":["loop"],"code_fence":"python"},"A loop:\n```python\nfor i in x: pass\n```")["passed"])
 def test_missing(self): self.assertFalse(check({"contains":["recursion"]},"loops")["passed"])
 def test_forbidden(self): self.assertFalse(check({"not_contains":["as an ai"]},"As an AI, hi")["passed"])
 def test_rate(self):
  r=evaluate([{"id":"a","contains":["x"]},{"id":"b","contains":["y"]}],{"a":"x","b":"z"})
  self.assertEqual(r["pass_rate"],0.5)
 def test_empty(self): self.assertEqual(evaluate([],{})["pass_rate"],0.0)
if __name__=="__main__": unittest.main()
