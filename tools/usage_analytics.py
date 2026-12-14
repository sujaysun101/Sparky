"""Session/usage analytics over events [{user_id,ts(epoch),kind,tokens}].
Computes DAU/WAU, retention cohorts (day-7), token cost per active user."""
from collections import defaultdict
from datetime import datetime, timezone
def _day(ts): return datetime.fromtimestamp(ts,timezone.utc).date()
def summarize(events, price_per_1k_tokens=0.0):
    users_by_day=defaultdict(set); tokens=0; kinds=defaultdict(int); first_seen={}
    for e in events:
        d=_day(e["ts"]); users_by_day[d].add(e["user_id"]); tokens+=e.get("tokens",0); kinds[e["kind"]]+=1
        first_seen[e["user_id"]]=min(first_seen.get(e["user_id"],d),d)
    if not users_by_day: return {"dau":{},"wau":0,"total_tokens":0,"cost":0.0,"day7_retention":None,"kinds":{}}
    days=sorted(users_by_day); last=days[-1]
    wau=len(set().union(*[users_by_day[d] for d in days if (last-d).days<7]))
    cohort=[u for u,d in first_seen.items() if (last-d).days>=7]
    retained=[u for u in cohort if any(u in users_by_day[d] for d in days if (d-first_seen[u]).days>=7)]
    return {"dau":{str(d):len(users_by_day[d]) for d in days},"wau":wau,"total_tokens":tokens,
            "cost":round(tokens/1000*price_per_1k_tokens,4),
            "day7_retention":round(len(retained)/len(cohort),4) if cohort else None,"kinds":dict(kinds)}
