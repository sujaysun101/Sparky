
import unittest,sys; sys.path.insert(0,"tools")
from mastery import mastery_percent, Bookmarks
class T(unittest.TestCase):
 def test_mastery(self):
  self.assertEqual(mastery_percent([True,True,False,True]),75.0)
  with self.assertRaises(ValueError): mastery_percent([])
 def test_bookmarks(self):
  b=Bookmarks(); b.add("loops"); b.add("loops"); b.add("ohms-law")
  self.assertEqual(b.list(),["loops","ohms-law"]); b.remove("loops"); self.assertEqual(b.list(),["ohms-law"])
if __name__=="__main__": unittest.main()
