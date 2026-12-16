import io
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from raven import app as app_module
from raven import coach, db
from raven.body import shift
from raven.brain import BrainError, strict_schema
from raven.models import (CoachReply, DraftDay, DraftExercise, FoodAction, FoodItem, MealDraft, MenuAdvice, ProgramDraft, QueryPlan, SetIn, SupplementPick,
                          SupplementPlan, WorkoutDraft)

D = "2026-06-30"
AUTH = {"Authorization": "Bearer test-token"}


@pytest.fixture
def client():
    with TestClient(app_module.app, headers=AUTH) as c:
        conn = db.connect(app_module.cfg.db_path)
        for (t,) in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
            conn.execute(f"DELETE FROM {t}")
        conn.commit()
        conn.close()
        yield c


def item(**kw):
    return {"name": "Rice", "grams": 200, "kcal": 260, "protein_g": 5, "carbs_g": 56, "fat_g": 1, "fiber_g": 1, **kw}


def meal(**kw):
    return {"date": D, "slot": "lunch", "title": "Rice bowl", "source": "text", "items": [item()], **kw}


def workout(sets, date=D, finished=True, **kw):
    return {"date": date, "started_at": f"{date}T17:00:00Z", "finished_at": f"{date}T18:00:00Z" if finished else None, "name": "A", "sets": sets, **kw}


def photo():
    b = io.BytesIO()
    Image.new("RGB", (3000, 2000), "red").save(b, "PNG")
    return b.getvalue()


def fake_brain(monkeypatch, **answers):
    """Answer by output type (a list answers in turn) and record what the model was asked."""
    calls = []

    def ask(conn, cfg, kind, out, system, prompt, images=(), effort=None):
        calls.append({"kind": kind, "system": system, "prompt": prompt, "images": list(images)})
        a = answers[out.__name__]
        a = a.pop(0) if isinstance(a, list) else a
        if isinstance(a, Exception):
            raise a
        return a.model_copy(deep=True)
    monkeypatch.setattr(coach, "ask", ask)
    return calls


def test_every_data_route_needs_the_token(client):
    assert client.get("/api/health", headers={"Authorization": ""}).status_code == 200
    for bad in ("", "Bearer nope", "Bearer "):
        assert client.get("/api/profile", headers={"Authorization": bad}).status_code == 401
        assert client.get("/api/photos/x.jpg", headers={"Authorization": bad}).status_code == 401


def test_first_weight_creates_targets_and_profile_change_updates_them(client):
    assert client.get("/api/targets", params={"date": D}).json()["targets"] is None
    t1 = client.put(f"/api/weights/{D}", json={"kg": 82}).json()["targets"]
    assert t1["source"] == "formula" and t1["kcal"] > 1500
    p = client.get("/api/profile").json() | {"goal": "lose_fat", "pace": "fast", "onboarded": True}
    client.put("/api/profile", json=p, params={"date": D})
    t2 = client.get("/api/targets", params={"date": D}).json()["targets"]
    assert t2["kcal"] < t1["kcal"] and t2["protein_g"] > t1["protein_g"] - 1


def test_manual_targets_survive_a_profile_change(client):
    client.put(f"/api/weights/{D}", json={"kg": 82})
    client.put("/api/targets", json={"kcal": 2222, "protein_g": 180, "carbs_g": 200, "fat_g": 70, "fiber_g": 30}, params={"date": D})
    client.put("/api/profile", json=client.get("/api/profile").json() | {"goal": "build_muscle"}, params={"date": D})
    assert client.get("/api/targets", params={"date": D}).json()["targets"]["kcal"] == 2222


def test_saving_a_meal_twice_does_not_duplicate_it(client):
    mid = str(uuid.uuid4())
    client.put(f"/api/meals/{mid}", json=meal())
    client.put(f"/api/meals/{mid}", json=meal(items=[item(kcal=300), item(name="Egg", kcal=70, grams=50)]))
    day = client.get("/api/today", params={"date": D, "hour": 12}).json()
    assert len(day["meals"]) == 1 and day["eaten"]["kcal"] == 370
    client.delete(f"/api/meals/{mid}")
    assert client.get("/api/meals", params={"start": D, "end": D}).json() == []


def test_photo_is_shrunk_and_table_values_replace_model_arithmetic(client, monkeypatch):
    draft = MealDraft(is_food=True, title="Chicken", slot="dinner", assumptions=[], question=None, range_low_kcal=100, range_high_kcal=200, items=[
        FoodItem(name="Chicken", food_id="chicken-breast-cooked", grams=200, kcal=100, protein_g=1, carbs_g=0, fat_g=0),
        FoodItem(name="Mystery", food_id="made-up-id", grams=10, kcal=900, protein_g=0, carbs_g=0, fat_g=5)])
    calls = fake_brain(monkeypatch, MealDraft=draft)
    r = client.post("/api/food/parse", data={"text": "dinner"}, files=[("photos", ("a.png", photo(), "image/png"))]).json()
    assert (r["items"][0]["kcal"], r["items"][0]["protein_g"]) == (330, 62)
    assert r["items"][1]["food_id"] is None and r["items"][1]["kcal"] == 45  # 900 kcal in 10 g is impossible
    assert r["range_low_kcal"] <= 375 <= r["range_high_kcal"]
    sent = Image.open(io.BytesIO(calls[0]["images"][0]))
    assert sent.format == "JPEG" and max(sent.size) == 1568
    assert client.get(f"/api/photos/{r['photo']}").status_code == 200
    # a correction reuses the stored photo and shows the model its last answer
    client.post("/api/food/parse", data={"text": "it was 300 g", "photo": r["photo"], "draft": json.dumps(r["items"])})
    assert calls[1]["images"] and "it was 300 g" in calls[1]["prompt"] and "previous estimate" in calls[1]["prompt"]


def test_bad_uploads_fail_cleanly(client):
    r = client.post("/api/food/parse", files=[("photos", ("a.jpg", b"not an image", "image/jpeg"))])
    assert r.status_code == 503 and "couldn't be read" in r.json()["detail"]
    assert client.post("/api/food/parse", data={"text": " "}).status_code == 422
    assert client.get("/api/photos/..%2Fraven.db").status_code == 404


def test_menu_scan_knows_goal_allergies_and_what_is_left(client, monkeypatch):
    client.put("/api/profile", json=client.get("/api/profile").json() | {"allergies": "peanuts"}, params={"date": D})
    client.put(f"/api/weights/{D}", json={"kg": 82})
    calls = fake_brain(monkeypatch, MenuAdvice=MenuAdvice(is_menu=True, restaurant="Thai", summary="s", picks=[], skip=[], allergy_warning="Pad thai"))
    assert client.post("/api/menu/scan", data={"date": D}, files=[("photos", ("m.png", photo(), "image/png"))]).json()["restaurant"] == "Thai"
    assert "peanuts" in calls[0]["prompt"] and "LEFT TODAY" in calls[0]["prompt"]


def test_program_progression(client):
    nxt = lambda **kw: client.get("/api/workouts/next", params={"date": "2099-01-03", **kw}).json()  # noqa: E731
    assert nxt() is None
    client.post("/api/programs/two-day/activate")
    first = nxt()
    assert first["name"] == "A" and first["exercises"][0]["suggested_weight_kg"] is None
    sets = [{"exercise_id": "bench-press", "weight_kg": 60, "reps": 12, "rir": 2}] * 3
    wid = str(uuid.uuid4())
    day = "2099-01-01"  # after activation
    client.put(f"/api/workouts/{wid}", json=workout(sets, date=day, program_id="two-day", day_index=0))
    assert nxt()["name"] == "B"
    a = nxt(day_index=0)["exercises"][0]
    assert a["suggested_weight_kg"] == pytest.approx(60 + 5 * 0.45359237) and len(a["last_sets"]) == 3
    client.put(f"/api/workouts/{wid}", json=workout([{**sets[0], "reps": 9}] * 3, date=day, program_id="two-day", day_index=0))
    assert nxt(day_index=0)["exercises"][0]["suggested_weight_kg"] == 60
    client.put(f"/api/workouts/{wid}", json=workout([{**sets[0], "reps": 5}] * 3, date=day, program_id="two-day", day_index=0))
    assert nxt(day_index=0)["exercises"][0]["suggested_weight_kg"] == pytest.approx(60 - 5 * 0.45359237)
    back = nxt(day_index=0, date="2099-03-01")["exercises"][0]  # eight weeks off
    assert back["suggested_weight_kg"] == pytest.approx(48) and "weeks" in back["reason"]


def test_own_program(client):
    day = lambda name, eid, **kw: {"name": name, "exercises": [{"exercise_id": eid, "sets": 4, "rep_min": 5, "rep_max": 5, **kw}]}  # noqa: E731
    body = {"name": "My Split", "days": [day("Push", "bench-press", rest_sec=180), day("Legs", "squat")]}
    assert client.put("/api/programs/two-day", json=body).status_code == 422  # built-in ids are not writable
    assert client.put("/api/programs/custom-x", json=body | {"days": [day("Push", "nope")]}).status_code == 422
    assert client.put("/api/programs/custom-x", json=body | {"days": [day("Push", "bench-press", rep_min=10, rep_max=6)]}).status_code == 422
    saved = client.put("/api/programs/custom-x", json=body).json()
    assert saved["days_per_week"] == 2 and saved["custom"] and saved["minutes"] == 15
    listed = client.get("/api/programs").json()["programs"]
    assert [p["id"] for p in listed] == ["custom-x", "two-day"]

    client.post("/api/programs/custom-x/activate")
    nxt = client.get("/api/workouts/next", params={"date": D}).json()
    assert nxt["program_name"] == "My Split" and nxt["name"] == "Push" and nxt["exercises"][0]["rest_sec"] == 180
    client.put(f"/api/weights/{D}", json={"kg": 82})
    assert "Next up: Push" in [r["title"] for r in client.get("/api/today", params={"date": D}).json()["recommendations"]]

    assert client.delete("/api/programs/two-day").status_code == 404
    assert client.delete("/api/programs/custom-x").json() == {"ok": True}
    assert client.get("/api/programs").json()["active"] is None
    assert client.get("/api/workouts/next", params={"date": D}).json() is None


def test_parse_program(client, monkeypatch):
    draft = ProgramDraft(name=" Split ", unmatched=[], days=[
        DraftDay(name="Push", exercises=[DraftExercise(exercise_id="bench-press", sets=40, rep_min=8, rep_max=6), DraftExercise(exercise_id="nope", sets=3, rep_min=8, rep_max=10)]),
        DraftDay(name="Empty", exercises=[DraftExercise(exercise_id="nope2", sets=3, rep_min=8, rep_max=10)])])
    calls = fake_brain(monkeypatch, ProgramDraft=draft)
    got = client.post("/api/programs/parse", json={"text": "push: bench 4x5"}).json()
    assert got["name"] == "Split" and [d["name"] for d in got["days"]] == ["Push"] and got["unmatched"] == ["nope", "nope2"]
    assert got["days"][0]["exercises"] == [{"exercise_id": "bench-press", "sets": 10, "rep_min": 8, "rep_max": 8, "rest_sec": None}]
    assert "bench-press|Bench Press" in calls[0]["system"]
    assert client.put("/api/programs/custom-y", json={"name": got["name"], "days": [{"name": "Push", "exercises": [
        {k: v for k, v in e.items() if v is not None} for e in got["days"][0]["exercises"]]}]}).status_code == 200


def test_records_and_volume(client):
    put = lambda date, kg, kind="work": client.put(f"/api/workouts/{uuid.uuid4()}", json=workout([{"exercise_id": "bench-press", "kind": kind, "weight_kg": kg, "reps": 5}], date=date)).json()  # noqa: E731
    assert put("2026-06-01", 80)["records"] == []
    r = put("2026-06-08", 85)
    assert r["volume_kg"] == 425 and r["records"][0]["exercise_id"] == "bench-press"
    assert put("2026-06-09", 200, "warmup")["records"] == []
    assert client.get("/api/progress", params={"date": "2026-06-10"}).json()["muscle_sets"] == {"chest": 1, "triceps": 0.5}


def test_unknown_exercise_is_refused_and_custom_accepted(client):
    sets = [{"exercise_id": "custom-1", "weight_kg": 10, "reps": 10}]
    assert client.put(f"/api/workouts/{uuid.uuid4()}", json=workout(sets)).status_code == 422
    client.put("/api/exercises/custom-1", json={"name": "Landmine thing"})
    assert client.put(f"/api/workouts/{uuid.uuid4()}", json=workout(sets)).status_code == 200


def test_workout_text_drops_exercises_that_do_not_exist(client, monkeypatch):
    fake_brain(monkeypatch, WorkoutDraft=WorkoutDraft(name="Push", unmatched=[], sets=[SetIn(exercise_id="bench-press", weight_kg=60, reps=5), SetIn(exercise_id="nope", reps=5)]))
    r = client.post("/api/workouts/parse", json={"text": "bench 135x5, nope x5"}).json()
    assert len(r["sets"]) == 1 and r["unmatched"] == ["nope"]


def egg(n=2, **kw):
    return FoodItem(**{"name": "Egg", "grams": 50 * n, "kcal": 72 * n, "protein_g": 6 * n, "carbs_g": 0, "fat_g": 5 * n, **kw})


def said(food=None, kg=None, reply="Done."):
    return CoachReply(reply=reply, log_food=food, log_weight_kg=kg, remember=[])


def eggs(*items, **kw):
    return FoodAction(**{"title": "Eggs", "slot": "breakfast", "items": list(items) or [egg()], **kw})


def chat_to(client, message, **data):
    return client.post("/api/coach", data={"date": D, "message": message, **data})


def meals_on(client, day=D):
    return client.get("/api/meals", params={"start": day, "end": day}).json()


def chat_rows(sql="SELECT * FROM chat", args=()):
    conn = db.connect(app_module.cfg.db_path)
    rows = [dict(r) for r in conn.execute(sql, args)]
    conn.commit()
    conn.close()
    return rows


def old_chat(content, minutes):
    at = (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat(timespec="seconds")
    for role in ("user", "assistant"):
        chat_rows("INSERT INTO chat (role, content, created_at) VALUES (?, ?, ?)", (role, content, at))


def test_chat_retrieves_cites_and_saves_food_at_once(client, monkeypatch):
    chicken = FoodAction(title="Chicken", slot="lunch", items=[FoodItem(name="C", food_id="chicken-breast-cooked", grams=100, kcal=1, protein_g=0, carbs_g=0, fat_g=0)])
    reply = CoachReply(reply="Take 5 g [1].", log_weight_kg=None, remember=["Has a sore left knee"], log_food=chicken)
    calls = fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=["creatine dose"]), CoachReply=[reply, said(reply="At night is fine.")])
    r = chat_to(client, "creatine? also I ate chicken").json()
    assert r["citations"][0]["doc"] == "supplements/creatine" and r["content"] == "Take 5 g [1]."
    saved = meals_on(client)
    assert len(saved) == 1 and saved[0]["source"] == "coach" and saved[0]["kcal"] == 165
    assert r["actions"] == [{"type": "meal", "id": saved[0]["id"], "date": D, "slot": "lunch", "title": "Chicken", "kcal": 165, "protein_g": 31, "carbs_g": 0, "fat_g": 3.6}]
    assert "3 to 5 g a day" in calls[1]["prompt"] and "Done." in calls[1]["system"]
    chat_to(client, "and at night?")
    assert "creatine? also I ate chicken" in calls[3]["prompt"] and "sore left knee" in calls[3]["prompt"]
    assert f"{saved[0]['id']} | {D} | lunch | Chicken: C 100 g" in calls[3]["prompt"]
    assert len(client.get("/api/coach/history").json()) == 4 and len(meals_on(client)) == 1


def test_a_retried_send_gets_the_first_reply_back(client, monkeypatch):
    calls = fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=said(eggs()))
    mid = str(uuid.uuid4())
    assert chat_to(client, "2 eggs", meal_id=mid).json()["actions"][0]["id"] == mid
    asked = len(calls)
    assert chat_to(client, "2 eggs", meal_id=mid).json()["actions"][0]["id"] == mid
    assert len(calls) == asked and len(client.get("/api/coach/history").json()) == 2
    assert [m["id"] for m in meals_on(client)] == [mid]
    assert chat_to(client, "2 eggs", meal_id="nope").status_code == 422


def test_a_correction_updates_the_meal_in_place(client, monkeypatch):
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=[said(eggs())])
    mid = chat_to(client, "2 eggs").json()["actions"][0]["id"]
    calls = fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=[said(eggs(egg(3), replaces=mid, yesterday=True)), said(eggs(egg(1), replaces="made-up"))])
    r = chat_to(client, "actually it was 3 eggs").json()
    assert f"{mid} | {D} | breakfast | Eggs: Egg 100 g" in calls[1]["prompt"]
    assert r["actions"][0] | {"kcal": 216, "id": mid, "date": D} == r["actions"][0]  # same meal, original date
    assert [(m["id"], m["kcal"]) for m in meals_on(client)] == [(mid, 216)]
    chat_to(client, "and 1 more egg")  # an id that isn't a logged meal is a new meal
    assert len(meals_on(client)) == 2
    cards = [[a["id"] for a in m["actions"]] for m in client.get("/api/coach/history").json() if m["role"] == "assistant"]
    assert cards[:2] == [[], [mid]] and cards[2] != [mid]


def test_a_meal_logged_before_the_chat_can_be_corrected(client, monkeypatch):
    mid = str(uuid.uuid4())
    client.put(f"/api/meals/{mid}", json=meal())
    calls = fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=said(eggs(replaces=mid)))
    assert chat_to(client, "lunch was eggs, not rice").json()["actions"][0]["id"] == mid
    assert mid in calls[1]["prompt"] and [(m["id"], m["title"]) for m in meals_on(client)] == [(mid, "Eggs")]


def test_changes_made_while_the_model_thinks_are_kept(client, monkeypatch):
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=said(eggs()))
    mid = chat_to(client, "2 eggs").json()["actions"][0]["id"]

    def slow(conn, cfg, kind, out, *a, **kw):
        if out is QueryPlan:
            return QueryPlan(queries=[])
        client.put(f"/api/meals/{mid}", json=meal(note="with ketchup"))
        return said(eggs(egg(3), replaces=mid))
    monkeypatch.setattr(coach, "ask", slow)
    chat_to(client, "actually 3 eggs")
    assert [(m["id"], m["note"], m["kcal"]) for m in meals_on(client)] == [(mid, "with ketchup", 216)]


def test_a_slow_reply_keeps_its_conversation(client, monkeypatch):
    old_chat("2 eggs", 29)

    def slow(conn, cfg, kind, out, *a, **kw):
        if out is QueryPlan:
            return QueryPlan(queries=[])
        chat_rows("UPDATE chat SET created_at = '2020-01-01T00:00:00+00:00'")
        client.get("/api/coach/history")
        return said()
    monkeypatch.setattr(coach, "ask", slow)
    chat_to(client, "thanks")
    assert len(client.get("/api/coach/history").json()) == 4


def test_yesterday_and_later_edits_show_in_the_card(client, monkeypatch):
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=said(eggs(yesterday=True)))
    mid = chat_to(client, "last night I had 2 eggs").json()["actions"][0]["id"]
    assert len(meals_on(client, shift(D, -1))) == 1 and meals_on(client) == []
    client.put(f"/api/meals/{mid}", json=meal(date=shift(D, -1), title="Eggs on toast", items=[item(kcal=400)]))
    card = client.get("/api/coach/history").json()[1]["actions"][0]
    assert (card["title"], card["kcal"]) == ("Eggs on toast", 400)
    client.delete(f"/api/meals/{mid}")
    assert client.get("/api/coach/history").json()[1]["actions"] == [{"type": "meal", "id": mid, "removed": True}]


def test_weight_from_chat_is_saved_and_sets_first_targets(client, monkeypatch):
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=[said(kg=82), said(kg=81.234), said(kg=81.234), said(kg=12), said(kg=0)])
    assert chat_to(client, "82 kg").json()["actions"] == [{"type": "weight", "date": D, "kg": 82, "previous_kg": None}]
    assert client.get("/api/targets", params={"date": D}).json()["targets"]["source"] == "formula"
    assert chat_to(client, "81.2 kg").json()["actions"] == [{"type": "weight", "date": D, "kg": 81.23, "previous_kg": 82}]
    assert chat_to(client, "81.2 kg").json()["actions"] == []  # already saved, so nothing to undo
    for wrong in ("12 kg", "0 kg"):
        r = chat_to(client, wrong).json()
        assert r["actions"] == [] and "wasn't saved" in r["content"] and "Done" not in r["content"]
    assert [m["actions"][0]["kg"] for m in client.get("/api/coach/history").json() if m["actions"]] == [81.23]  # only the newest has a card
    client.delete(f"/api/weights/{D}")
    assert all(a["actions"][0]["removed"] for a in client.get("/api/coach/history").json() if a["actions"])


def test_food_that_fails_validation_is_not_saved(client, monkeypatch):
    huge = FoodItem(name="C", food_id="chicken-breast-cooked", grams=5000, kcal=1, protein_g=0, carbs_g=0, fat_g=0)  # grounds to 1,550 g protein
    many = [egg(1, name=f"Egg {i}") for i in range(70)]
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=[said(eggs(huge)), said(eggs(huge), reply="Protein helps [1]."),
                                                                          said(eggs(*many, title="  "))])
    r = chat_to(client, "5 kg of chicken").json()
    assert r["actions"] == [] and r["content"] == "That meal wasn't logged. Enter it on the Food tab."
    assert chat_to(client, "5 kg of chicken, is that ok?").json()["content"].startswith("Protein helps [1]. That meal wasn't logged.")
    assert meals_on(client) == []
    chat_to(client, "lots of eggs")
    saved = meals_on(client)
    assert saved[0]["title"] == "Egg 0" and len(saved[0]["items"]) == 60


def test_chat_failure_saves_nothing_and_explains(client, monkeypatch):
    fake_brain(monkeypatch, QueryPlan=BrainError("down"), CoachReply=BrainError("The coach took too long to answer. Try again."))
    r = chat_to(client, "2 eggs", meal_id=str(uuid.uuid4()))
    assert r.status_code == 503 and "too long" in r.json()["detail"]
    assert client.get("/api/coach/history").json() == [] and meals_on(client) == []


def test_a_quiet_chat_is_deleted_but_memories_stay(client, monkeypatch):
    old_chat("my old secret", 31)
    old_chat("recent", 10)  # the conversation is judged by its newest message
    assert len(client.get("/api/coach/history").json()) == 4
    chat_rows("DELETE FROM chat")
    old_chat("my old secret", 31)
    chat_rows("INSERT INTO memories (text, created_at) VALUES ('Likes eggs', 'x')")
    assert client.get("/api/coach/history").json() == [] and chat_rows() == []
    old_chat("my old secret", 31)
    calls = fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=said())
    chat_to(client, "hi")
    assert "my old secret" not in calls[1]["prompt"] and "Likes eggs" in calls[1]["prompt"]
    assert [r["content"] for r in chat_rows()] == ["hi", "Done."]


def test_old_draft_actions_are_dropped(client):
    at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    chat_rows("INSERT INTO chat (role, content, actions, created_at) VALUES ('assistant', 'x', ?, ?)",
              (json.dumps([{"type": "log_food", "title": "T", "slot": "lunch", "items": []}, {"type": "log_weight", "kg": 80}]), at))
    assert client.get("/api/coach/history").json()[0]["actions"] == []
    assert client.delete("/api/coach/history").status_code == 405


def test_supplement_plan_enforces_safety_the_model_missed(client, monkeypatch):
    client.put("/api/profile", json=client.get("/api/profile").json() | {"medications": "levothyroxine"}, params={"date": D})
    pick = lambda i: SupplementPick(supplement_id=i, priority="start_now", why="w")  # noqa: E731
    fake_brain(monkeypatch, SupplementPlan=SupplementPlan(summary="s", picks=[pick("creatine"), pick("ashwagandha"), pick("tribulus"), pick("invented")], skip=[], food_first=[]))
    picks = {p["supplement_id"]: p["priority"] for p in client.post("/api/supplements/plan", params={"date": D}).json()["picks"]}
    assert picks == {"creatine": "start_now", "ashwagandha": "ask_doctor_first"}


def test_stack_ticks(client):
    client.put("/api/stack/creatine", json={}, params={"date": D})
    assert client.put("/api/stack/creatine/taken", params={"date": D, "taken": True}).json()[0] | {"added": ""} == {
        "supplement_id": "creatine", "name": "Creatine", "dose": "5 g", "timing": "any", "added": "", "taken": True}
    assert not client.get("/api/stack", params={"date": "2026-07-01"}).json()[0]["taken"]


def test_metrics_from_several_sources_sit_side_by_side(client):
    row = {"date": D, "metric": "hrv_rmssd", "value": 60, "unit": "ms"}
    client.put("/api/metrics", json=[row | {"source": "whoop"}, row | {"source": "manual", "metric": "sleep_hours", "value": 7.5}])
    client.put("/api/metrics", json=[row | {"source": "whoop", "value": 62}])
    assert {(m["source"], m["value"]) for m in client.get("/api/metrics", params={"start": D, "end": D}).json()} == {("whoop", 62), ("manual", 7.5)}


def test_losing_weight_too_fast_is_flagged(client):
    for i in range(0, 21, 2):
        client.put(f"/api/weights/{shift(D, i - 20)}", json={"kg": 80 - i * 0.2})
    recs = client.get("/api/today", params={"date": D, "hour": 9}).json()["recommendations"]
    assert recs[0]["kind"] == "safety"


def test_schema_for_the_model_is_strict():
    s = strict_schema(MealDraft)
    assert s["additionalProperties"] is False and set(s["required"]) == set(s["properties"])
    assert "maximum" not in json.dumps(s) and s["$defs"]["FoodItem"]["additionalProperties"] is False


def test_backup_is_a_usable_copy_without_chat(client):
    client.put(f"/api/weights/{D}", json={"kg": 82})
    old_chat("private talk", 1)
    dest = db.backup(app_module.cfg.db_path)
    dest.unlink()
    dest = db.backup(app_module.cfg.db_path)
    copy = db.connect(dest)
    assert copy.execute("SELECT kg FROM weights").fetchone()[0] == 82 and copy.execute("SELECT COUNT(*) FROM chat").fetchone()[0] == 0
    copy.close()
    assert b"private talk" not in dest.read_bytes() and not list(dest.parent.glob("*.tmp"))
