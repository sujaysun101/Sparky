
"""Practice set mastery scoring and lesson bookmarks."""
def mastery_percent(answers):
    if not answers: raise ValueError("no answers in set")
    correct=sum(1 for a in answers if a)
    return round(correct/len(answers)*100,1)
class Bookmarks:
    def __init__(self): self._items=[]
    def add(self, lesson):
        if lesson not in self._items: self._items.append(lesson)
    def remove(self, lesson):
        if lesson not in self._items: raise ValueError("lesson not bookmarked")
        self._items.remove(lesson)
    def list(self): return list(self._items)
