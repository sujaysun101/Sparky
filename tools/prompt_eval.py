"""Deterministic prompt-eval harness: score model outputs against cases
without calling a model. Checks: contains, not_contains, regex, max_chars,
code_fence language. Returns per-case pass/fail + aggregate pass rate."""
import re
def check(case, output):
    failures=[]
    for s in case.get("contains",[]):
        if s.lower() not in output.lower(): failures.append(f"missing: {s}")
    for s in case.get("not_contains",[]):
        if s.lower() in output.lower(): failures.append(f"forbidden present: {s}")
    for pat in case.get("regex",[]):
        if not re.search(pat,output,re.I|re.S): failures.append(f"regex not matched: {pat}")
    if "max_chars" in case and len(output)>case["max_chars"]: failures.append("too long")
    lang=case.get("code_fence")
    if lang and f"```{lang}" not in output: failures.append(f"missing ```{lang} fence")
    return {"id":case.get("id"),"passed":not failures,"failures":failures}
def evaluate(cases, outputs):
    results=[check(c,outputs.get(c.get("id"),"")) for c in cases]
    passed=sum(r["passed"] for r in results)
    return {"results":results,"passed":passed,"total":len(results),
            "pass_rate":round(passed/len(results),4) if results else 0.0}
