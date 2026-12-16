#!/usr/bin/env python3
"""Validate knowledge/structured/*.json against SCHEMA.md. Exit 1 on any error."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
S = ROOT / "knowledge" / "structured"
schema = (S / "SCHEMA.md").read_text()


def vocab(name: str) -> set[str]:
    return set(re.sub(r"\s+", " ", re.search(rf"\*\*{name}:\*\* (.+?)(?=\n\*\*|\n\n)", schema, re.S)[1]).split(", "))


MUSCLES, EQUIPMENT, GOALS = vocab("Muscles"), vocab("Equipment"), vocab("Goals")
SUPP_CATS = {"performance", "muscle", "health", "sleep", "stress", "cognition", "gut", "hormone", "recovery", "longevity"}
PATTERNS = set("squat hinge lunge horizontal_push vertical_push horizontal_pull vertical_pull isolation carry core cardio mobility".split())
GROUPS = set("protein grain fruit vegetable dairy fat legume nut_seed snack drink restaurant sauce mixed".split())
LEVELS = {"beginner", "intermediate", "advanced"}
errs: list[str] = []


def load(name: str) -> list[dict]:
    p = S / name
    if not p.exists():
        print(f"(skip) {name} missing")
        return []
    rows = json.loads(p.read_text())
    ids = [r.get("id") for r in rows]
    errs.extend(f"{name}: duplicate id {i}" for i in {i for i in ids if ids.count(i) > 1})
    errs.extend(f"{name}: bad id {i!r}" for i in ids if not i or not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", i))
    return rows


def need(table: str, r: dict, /, **types) -> None:
    for k, t in types.items():
        if k not in r:
            errs.append(f"{table}/{r.get('id')}: missing {k}")
        elif not isinstance(r[k], t) or (isinstance(r[k], bool) and t is not bool):
            errs.append(f"{table}/{r.get('id')}: {k} has wrong type")
        elif t is str and not r[k].strip():
            errs.append(f"{table}/{r.get('id')}: {k} is empty")


def within(name: str, r: dict, k: str, allowed: set) -> None:
    v = r.get(k)
    for x in v if isinstance(v, list) else [v]:
        if x not in allowed:
            errs.append(f"{name}/{r.get('id')}: {k} {x!r} not allowed")


def doc_pmids(name: str, r: dict) -> None:
    p = ROOT / "knowledge" / "docs" / str(r.get("doc", "")).removeprefix("knowledge/docs/")
    if not p.is_file():
        errs.append(f"{name}/{r.get('id')}: doc {r.get('doc')} not found")
        return
    body = p.read_text()
    errs.extend(f"{name}/{r['id']}: PMID {x} not in {r['doc']}" for x in r.get("pmids", []) if f"PMID: {x}" not in body)


num = (int, float)
supps, exs, progs, foods = (load(f) for f in ("supplements.json", "exercises.json", "programs.json", "foods.json"))
for r in supps:
    n = "supplements"
    need(n, r, name=str, summary=str, effect=str, dose=str, timing=str, best_for=list, take_if=list, avoid_if=list,
         interactions=list, quality=str, doc=str, pmids=list, tier=int)
    within(n, r, "category", SUPP_CATS); within(n, r, "tier", {1, 2, 3, 4}); within(n, r, "best_for", GOALS)
    within(n, r, "evidence", {"Strong", "Moderate", "Limited", "Weak"}); doc_pmids(n, r)
    if len(r.get("summary", "")) > 240:
        errs.append(f"{n}/{r['id']}: summary over 240 chars")
ex_ids = {r["id"] for r in exs}
for r in exs:
    n = "exercises"
    need(n, r, name=str, aliases=list, primary=list, secondary=list, equipment=list, unilateral=bool, compound=bool,
         cues=list, mistakes=list, alternatives=list)
    within(n, r, "primary", MUSCLES); within(n, r, "secondary", MUSCLES); within(n, r, "equipment", EQUIPMENT)
    within(n, r, "pattern", PATTERNS); within(n, r, "level", LEVELS)
    within(n, r, "tracking", {"weight_reps", "reps", "bodyweight_reps", "time", "distance_time"})
    errs.extend(f"{n}/{r['id']}: alternative {a} unknown" for a in r.get("alternatives", []) if a not in ex_ids)
for r in progs:
    n = "programs"
    need(n, r, name=str, goals=list, days_per_week=int, minutes=int, summary=str, progression=str, deload=str, schedule=str, days=list, doc=str, pmids=list)
    within(n, r, "goals", GOALS); within(n, r, "level", LEVELS); within(n, r, "equipment", {"gym", "dumbbells", "bodyweight"}); doc_pmids(n, r)
    for d in r.get("days", []):
        for e in d.get("exercises", []):
            if e.get("exercise_id") not in ex_ids:
                errs.append(f"{n}/{r['id']}: unknown exercise {e.get('exercise_id')}")
            if not all(isinstance(e.get(k), int) for k in ("sets", "rep_min", "rep_max", "rest_sec")) or e["rep_min"] > e["rep_max"]:
                errs.append(f"{n}/{r['id']}: bad numbers on {e.get('exercise_id')}")
for r in foods:
    n = "foods"
    need(n, r, name=str, aliases=list, kcal=num, protein_g=num, carbs_g=num, fat_g=num, fiber_g=num, sodium_mg=num, portions=list, visual_cue=str)
    within(n, r, "group", GROUPS)
    if all(isinstance(r.get(k), num) for k in ("kcal", "protein_g", "carbs_g", "fat_g")):
        est = 4 * r["protein_g"] + 4 * r["carbs_g"] + 9 * r["fat_g"]
        alcohol = any(w in r["name"].lower() for w in ("beer", "wine", "vodka", "whiskey", "tequila", "margarita", "seltzer", "cocktail", "rum", "gin"))
        if not alcohol and abs(est - r["kcal"]) > max(25, 0.22 * r["kcal"]):
            errs.append(f"{n}/{r['id']}: macros imply {est:.0f} kcal but kcal is {r['kcal']}")
print(f"supplements {len(supps)}, exercises {len(exs)}, programs {len(progs)}, foods {len(foods)}")
for e in errs:
    print(" -", e)
sys.exit(bool(errs))
