import json
import os
import tempfile
from pathlib import Path

# Must be set before raven.app is imported: it reads config at import time.
_tmp = Path(tempfile.mkdtemp(prefix="raven-test-"))
KNOWLEDGE = _tmp / "knowledge"
(KNOWLEDGE / "docs" / "supplements").mkdir(parents=True)
(KNOWLEDGE / "structured").mkdir()
os.environ.update(RAVEN_TOKEN="test-token", RAVEN_DATA_DIR=str(_tmp / "data"), RAVEN_KNOWLEDGE_DIR=str(KNOWLEDGE), RAVEN_WEB_DIR=str(_tmp / "none"))

(KNOWLEDGE / "docs" / "supplements" / "creatine.md").write_text("""---
title: Creatine
category: supplements
tags: [creatine]
summary: It works.
last_reviewed: 2026-12-15
---

# Creatine

## Bottom line
- Creatine monohydrate at 3 to 5 g a day adds lean mass with training. [Strong] [S1]

## Who should be careful
Creatine raises blood creatinine, so tell a doctor who tests kidney function. [Moderate] [S1, S2]

## Sources
- [S1] First paper. PMID: 1.
- [S2] Second paper. PMID: 2.
""")


def _ex(id, **kw):
    return {"id": id, "name": id.replace("-", " ").title(), "aliases": [], "primary": ["chest"], "secondary": ["triceps"], "equipment": ["barbell"], "pattern": "horizontal_push",
            "tracking": "weight_reps", "unilateral": False, "compound": True, "level": "beginner", "cues": [], "mistakes": [], "alternatives": [], **kw}


def _supp(id, tier, **kw):
    return {"id": id, "name": id.title(), "category": "muscle", "tier": tier, "evidence": "Strong", "summary": "s", "effect": "e", "dose": "5 g", "timing": "any", "best_for": [], "take_if": [],
            "avoid_if": [], "interactions": [], "quality": "", "monthly_cost_usd": 10, "doc": "supplements/creatine.md", "pmids": ["1"], **kw}


_write = lambda name, rows: (KNOWLEDGE / "structured" / name).write_text(json.dumps(rows))  # noqa: E731
_write("exercises.json", [_ex("bench-press"), _ex("squat", primary=["quads", "glutes"], secondary=[], pattern="squat"), _ex("plank", tracking="time", primary=["abs"], secondary=[], equipment=["none"])])
_write("programs.json", [{"id": "two-day", "name": "Two Day", "goals": ["recomp"], "level": "beginner", "days_per_week": 2, "minutes": 45, "equipment": "gym", "summary": "", "progression": "", "deload": "",
                          "schedule": "", "doc": "", "pmids": [], "days": [{"name": n, "exercises": [{"exercise_id": e, "sets": 3, "rep_min": 8, "rep_max": 12, "rir": 2, "rest_sec": 120, "note": ""}]}
                                                                           for n, e in (("A", "bench-press"), ("B", "squat"))]}])
_write("supplements.json", [_supp("creatine", 1), _supp("ashwagandha", 3, interactions=["Thyroid medicine"]), _supp("tribulus", 4)])
_write("foods.json", [{"id": "chicken-breast-cooked", "name": "Chicken breast, cooked", "aliases": ["grilled chicken"], "fdc_id": 1, "kcal": 165, "protein_g": 31, "carbs_g": 0, "fat_g": 3.6, "fiber_g": 0,
                       "sodium_mg": 74, "portions": [], "group": "protein", "visual_cue": ""}])
