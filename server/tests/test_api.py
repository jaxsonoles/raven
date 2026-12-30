import asyncio
import io
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from raven import app as app_module
from raven import coach, db, store
from raven.body import shift
from raven.brain import BrainError, strict_schema
from raven.models import (CoachReply, DraftDay, DraftExercise, FoodAction, FoodItem, MealDraft, MealIn, MenuAdvice, ProgramDraft, QueryPlan, SetIn, SettingChange, StackChange, SupplementPick,
                          SupplementPlan, Targets, WorkoutDraft)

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


@pytest.mark.parametrize("path, kind", [("/api/food/parse", "multipart/form-data; boundary=x"), ("/api/programs/parse", "application/json")])
def test_a_body_is_not_read_without_the_token(client, path, kind):
    """Any website the user opens can post here, so its upload must not fill the disk or memory before it is turned away."""
    read, sent = [], []

    async def receive():
        read.append(1)
        return {"type": "http.request", "body": b"--x--\r\n", "more_body": False}

    async def send(m):
        sent.append(m)
    asyncio.run(app_module.app({"type": "http", "method": "POST", "path": path, "raw_path": path.encode(), "root_path": "", "scheme": "http", "query_string": b"",
                                "headers": [(b"content-type", kind.encode()), (b"origin", b"https://evil.example")], "http_version": "1.1"}, receive, send))
    assert sent[0]["status"] == 401 and not read
    assert (b"access-control-allow-origin", b"*") in sent[0]["headers"]  # the app must still be able to read why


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


def test_manual_targets_survive_the_first_weigh_in(client):
    client.put("/api/targets", json={"kcal": 2222, "protein_g": 180, "carbs_g": 200, "fat_g": 70, "fiber_g": 30}, params={"date": D})
    t = client.put(f"/api/weights/{D}", json={"kg": 82}).json()["targets"]
    assert (t["kcal"], t["source"]) == (2222, "manual")


def test_looking_at_a_past_day_never_writes_targets(client):
    conn = db.connect(app_module.cfg.db_path)
    for n in range(-40, 1):
        store.save_weight(conn, shift(D, n), 82)
        store.save_meal(conn, str(uuid.uuid4()), MealIn(**meal(date=shift(D, n), items=[item(kcal=2600)])))
    for day in (shift(D, -40), shift(D, -15)):
        store.save_targets(conn, Targets(date=day, kcal=2000, protein_g=150, carbs_g=200, fat_g=70, fiber_g=30, tdee=2400, source="formula"))
    rows = lambda: conn.execute("SELECT * FROM targets ORDER BY date").fetchall()  # noqa: E731
    before = [tuple(r) for r in rows()]
    assert client.get("/api/today", params={"date": shift(D, -20)}).status_code == 200
    assert client.get("/api/progress", params={"date": shift(D, -18)}).status_code == 200
    assert [tuple(r) for r in rows()] == before
    client.get("/api/today", params={"date": D})  # the newest day still adapts
    assert [(r["date"], r["source"]) for r in rows()][-1] == (D, "adaptive")
    conn.close()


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


def test_a_photo_is_kept_only_while_a_meal_shows_it(client, monkeypatch):
    draft = MealDraft(is_food=True, title="Rice", slot="lunch", assumptions=[], question=None, range_low_kcal=200, range_high_kcal=300, items=[FoodItem(**item())])
    fake_brain(monkeypatch, MealDraft=[BrainError("down"), draft])
    stored = lambda: set(app_module.cfg.photo_dir.iterdir())  # noqa: E731
    before, upload = stored(), [("photos", ("a.png", photo(), "image/png"))]
    assert client.post("/api/food/parse", data={"draft": "not json"}, files=upload).status_code == 422
    assert client.post("/api/food/parse", files=upload).status_code == 503
    assert stored() == before
    name = client.post("/api/food/parse", files=upload).json()["photo"]
    first, again = str(uuid.uuid4()), str(uuid.uuid4())
    client.put(f"/api/meals/{first}", json=meal(source="photo", photo=name))
    client.put(f"/api/meals/{again}", json=meal(source="repeat", photo=name))
    client.delete(f"/api/meals/{first}")
    assert client.get(f"/api/photos/{name}").status_code == 200  # the repeat still shows it
    client.delete(f"/api/meals/{again}")
    assert client.get(f"/api/photos/{name}").status_code == 404 and stored() == before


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


def test_workouts_keep_their_own_sets_and_a_long_streak_suggests_a_lighter_week(client):
    client.put("/api/profile", json=client.get("/api/profile").json() | {"experience": "intermediate"}, params={"date": D})
    client.put(f"/api/weights/{D}", json={"kg": 82})
    for week in range(8):
        for n in (0, 3):
            sets = [{"exercise_id": "bench-press", "weight_kg": 60 + week, "reps": 5}, {"exercise_id": "squat", "weight_kg": 100, "reps": n + 1}]
            client.put(f"/api/workouts/{uuid.uuid4()}", json=workout(sets, date=shift(D, -7 * week - n)))
    listed = client.get("/api/workouts", params={"limit": 200}).json()
    assert len(listed) == 16 and all([s["exercise_id"] for s in w["sets"]] == ["bench-press", "squat"] for w in listed)
    assert (listed[0]["date"], listed[0]["volume_kg"], listed[-1]["sets"][0]["weight_kg"]) == (D, 400, 67)
    assert "Consider a lighter week" in [r["title"] for r in client.get("/api/today", params={"date": D}).json()["recommendations"]]


def test_recent_meals_cover_the_last_half_year(client):
    for title, n in (("Old stew", -200), ("Old stew", -199), ("Rice bowl", -100), ("Rice bowl", 0)):
        client.put(f"/api/meals/{uuid.uuid4()}", json=meal(title=title, date=shift(D, n)))
    assert [m["title"] for m in client.get("/api/meals/recent").json()] == ["Rice bowl"]
    conn = db.connect(app_module.cfg.db_path)
    assert sorted(m.title for m in store.recent_meals(conn, day=shift(D, -150))) == ["Old stew", "Rice bowl"]
    conn.close()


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


def test_a_retry_sent_while_the_first_is_thinking_waits_for_it(client, monkeypatch):
    import time
    from concurrent.futures import ThreadPoolExecutor
    calls = fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=said(eggs()))
    ask = coach.ask
    monkeypatch.setattr(coach, "ask", lambda *a, **kw: (time.sleep(0.3), ask(*a, **kw))[1])
    mid = str(uuid.uuid4())
    with ThreadPoolExecutor(2) as pool:
        tries = [pool.submit(chat_to, client, "2 eggs", meal_id=mid) for _ in range(2)]
        replies = [t.result().json() for t in tries]
    assert replies[0] == replies[1] and len(calls) == 2  # one plan and one answer
    assert len(client.get("/api/coach/history").json()) == 2 and [m["id"] for m in meals_on(client)] == [mid]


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
        "supplement_id": "creatine", "name": "Creatine", "dose": "5 g", "timing": "any", "added": "", "taken": True, "auto": False, "remind_at": None}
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


# --- daily supplements, reminders, coach changes ---------------------------------------------------------
def utc_now(monkeypatch, at: str):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.fromisoformat(at)
    monkeypatch.setattr(store, "datetime", Clock)


def ticked(client, day):
    return {s["supplement_id"]: s["taken"] for s in client.get("/api/stack", params={"date": day}).json()}


def log_rows():
    return {(r["date"], r["supplement_id"]) for r in chat_rows("SELECT * FROM stack_log")}


def test_log_every_day_fills_gaps_and_an_untick_sticks(client):
    client.put("/api/stack/creatine", json={"auto": True}, params={"date": shift(D, -3)})
    client.put("/api/stack/tribulus", json={}, params={"date": shift(D, -3)})
    assert ticked(client, D) == {"creatine": True, "tribulus": False}  # the app wasn't opened for three days
    assert {d for d, s in log_rows() if s == "creatine"} == {shift(D, i) for i in range(-3, 1)}
    client.put("/api/stack/creatine/taken", params={"date": D, "taken": False})
    assert ticked(client, D)["creatine"] is False  # reading the day again doesn't tick it back
    client.put("/api/stack/creatine/taken", params={"date": shift(D, 2), "taken": False})  # un-ticked before that day was ever read
    assert ticked(client, shift(D, 2))["creatine"] is False and ticked(client, shift(D, 1))["creatine"] is True
    client.put("/api/stack/creatine", json={"auto": False}, params={"date": shift(D, 3)})
    assert ticked(client, shift(D, 4))["creatine"] is False and ticked(client, shift(D, -1))["creatine"] is True  # off keeps history
    client.put("/api/stack/creatine", json={"auto": True}, params={"date": shift(D, 5)})
    assert ticked(client, shift(D, 4))["creatine"] is False and ticked(client, shift(D, 5))["creatine"] is True


def test_the_users_date_is_today_not_the_servers(client, monkeypatch):
    utc_now(monkeypatch, "2026-07-01T03:00:00+00:00")  # 11 pm the evening before in New York
    client.put("/api/stack/creatine", json={"auto": True}, params={"date": "2026-06-30"})
    assert ticked(client, "2026-06-30")["creatine"] and ("2026-07-01", "creatine") not in log_rows()
    utc_now(monkeypatch, "2026-06-30T20:00:00+00:00")  # already tomorrow in New Zealand
    assert ticked(client, "2026-07-01")["creatine"]
    assert not ticked(client, "2026-07-04")["creatine"] and ("2026-07-03", "creatine") not in log_rows()  # a phone date far ahead fills no further than tomorrow UTC


def test_stack_writes_change_only_what_is_sent(client):
    put = lambda sid, body: client.put(f"/api/stack/{sid}", json=body, params={"date": D})  # noqa: E731
    put("creatine", {"dose": "10 g", "auto": True, "remind_at": "08:00"})
    put("creatine", {})  # an old queued write from before these fields existed
    item = put("creatine", {"timing": "with breakfast"}).json()[0]
    assert (item["dose"], item["auto"], item["remind_at"], item["timing"]) == ("10 g", True, "08:00", "with breakfast")
    item = put("creatine", {"remind_at": None, "dose": ""}).json()[0]
    assert (item["dose"], item["auto"], item["remind_at"]) == ("5 g", True, None)  # "" is the catalog dose again
    for bad in ("8:00", "24:00", "08:60", "08:00\n", "noon"):
        assert put("creatine", {"remind_at": bad}).status_code == 422
    assert put("custom-zinc", {"dose": "15 mg"}).status_code == 422  # your own item needs a name
    assert put("Zinc", {"name": "Zinc"}).status_code == 404 and put("custom-", {"name": "Zinc"}).status_code == 404
    mine = put("custom-zinc", {"name": " Zinc ", "dose": "15 mg"}).json()[1]
    assert (mine["name"], mine["dose"], mine["timing"]) == ("Zinc", "15 mg", "")
    assert put("custom-zinc", {"dose": "30 mg"}).json()[1]["name"] == "Zinc"
    assert store.custom_id("  Fish oil (EPA/DHA)! ") == "custom-fish-oil-epa-dha"


def test_supplements_left_today_leaves_out_ones_logged_every_day(client):
    client.put(f"/api/weights/{D}", json={"kg": 82})
    client.put("/api/stack/creatine", json={"auto": True}, params={"date": D})
    client.put("/api/stack/tribulus", json={}, params={"date": D})
    recs = {r["title"]: r["detail"] for r in client.get("/api/today", params={"date": D}).json()["recommendations"]}
    assert recs["Supplements left today"] == "Tribulus"


def test_migration_keeps_a_version_2_database(tmp_path):
    path = tmp_path / "old.db"
    conn = db.connect(path)
    for i, sql in enumerate(db.MIGRATIONS[:2], start=1):
        conn.executescript(f"BEGIN; {sql} PRAGMA user_version = {i}; COMMIT;")
    conn.execute("INSERT INTO stack VALUES ('creatine', '5 g', 'any', '2026-01-01')")
    conn.execute("INSERT INTO stack_log VALUES ('2026-01-02', 'creatine')")
    conn.commit()
    conn.close()
    db.migrate(path)
    conn = db.connect(path)
    assert conn.execute("PRAGMA user_version").fetchone()[0] == len(db.MIGRATIONS)
    assert dict(conn.execute("SELECT * FROM stack").fetchone()) == {"supplement_id": "creatine", "dose": "5 g", "timing": "any", "added": "2026-01-01",
                                                                    "name": "", "remind_at": None, "auto_from": None}
    assert store.stack(conn, "2026-01-02", {})[0]["taken"] and dict(conn.execute("SELECT * FROM stack_log").fetchone())["auto"] == 0
    conn.close()


def plan(client, time="07:00", day=D):
    return client.get("/api/reminders/plan", params={"date": day, "time": time}).json()


def onboard(client, **kw):
    client.put("/api/profile", json=client.get("/api/profile").json() | {"onboarded": True, **kw}, params={"date": D})


def test_reminder_settings(client):
    assert client.get("/api/reminders").json() == {"enabled": True, "log_food": "13:00", "behind": "18:30", "weigh_in": "08:00", "workout": "16:30"}
    assert client.put("/api/reminders", json={"behind": None}).json()["log_food"] == "13:00"  # only what's sent changes
    assert client.put("/api/reminders", json={"weigh_in": "7:00"}).status_code == 422
    assert client.get("/api/reminders").json()["behind"] is None


def test_reminder_plan_food_and_weigh_in(client):
    assert plan(client) == []  # not set up yet
    onboard(client)
    got = [(r["kind"], r["date"], r["time"], r["title"]) for r in plan(client)]
    assert got == [("weigh_in", D, "08:00", "Time to weigh in"), ("log_food", D, "13:00", "Nothing logged yet"), ("behind", D, "18:30", "Nothing logged today"),
                   *((k, shift(D, i), t, x) for i in (1, 2) for k, t, x in (("log_food", "13:00", "Nothing logged yet"), ("behind", "18:30", "Nothing logged today")))]
    assert all(r["id"] == f"{r['kind']}:{r['date']}:{r['time']}" for r in plan(client))
    assert [r["date"] for r in plan(client, "13:30") if r["kind"] == "log_food"] == [shift(D, 1), shift(D, 2)]  # only what's still to come

    client.put(f"/api/weights/{D}", json={"kg": 82})
    assert [r["date"] for r in plan(client) if r["kind"] == "weigh_in"] == [shift(D, 3)]  # not daily
    client.put(f"/api/meals/{uuid.uuid4()}", json=meal())  # 260 kcal, 5 g protein
    today_ = [r for r in plan(client) if r["date"] == D]
    assert [(r["kind"], r["to"]) for r in today_] == [("behind", "log_food")]
    t = client.get("/api/targets", params={"date": D}).json()["targets"]
    assert today_[0]["body"] == f"{t['protein_g'] - 5} g protein and {t['kcal'] - 260} kcal to go."
    client.put(f"/api/meals/{uuid.uuid4()}", json=meal(items=[item(kcal=t["kcal"], protein_g=t["protein_g"])]))
    assert [r for r in plan(client) if r["date"] == D] == []  # on track: nothing
    client.put("/api/reminders", json={"enabled": False})
    assert plan(client) == []


def test_reminder_plan_weigh_in_when_overdue_and_workouts(client):
    onboard(client)
    client.put("/api/reminders", json={"log_food": None, "behind": None})
    client.put(f"/api/weights/{shift(D, -9)}", json={"kg": 82})
    assert [r["date"] for r in plan(client, "07:00")] == [D] and [r["date"] for r in plan(client, "09:00")] == [shift(D, 1)]
    client.put("/api/reminders", json={"weigh_in": None})
    client.post("/api/programs/two-day/activate")
    chat_rows("""UPDATE kv SET value = '["two-day", "2026-01-01T00:00:00+00:00"]' WHERE key = 'program'""")  # started before these workouts
    assert [(r["date"], r["title"], r["to"]) for r in plan(client)] == [(D, "Next up: A", "train"), (shift(D, 1), "Next up: A", "train")]
    client.put(f"/api/workouts/{uuid.uuid4()}", json=workout([{"exercise_id": "bench-press", "weight_kg": 60, "reps": 10}], program_id="two-day", day_index=0))
    assert [(r["date"], r["title"]) for r in plan(client)] == [(shift(D, 1), "Next up: B")]  # trained today; two a week, so one more is due
    client.put(f"/api/workouts/{uuid.uuid4()}", json=workout([{"exercise_id": "squat", "weight_kg": 60, "reps": 10}], date=shift(D, -1), program_id="two-day", day_index=1))
    assert plan(client) == []  # the week's sessions are done


def test_reminder_plan_supplements(client):
    onboard(client)
    client.put("/api/reminders", json={"log_food": None, "behind": None, "weigh_in": None})
    put = lambda sid, body: client.put(f"/api/stack/{sid}", json=body, params={"date": D})  # noqa: E731
    put("creatine", {"remind_at": "08:00"})
    put("custom-zinc", {"name": "Zinc", "remind_at": "08:00"})
    put("ashwagandha", {"remind_at": "21:00", "auto": True})
    put("tribulus", {})  # no reminder
    got = plan(client)
    assert len(got) == 14 and got[0]["title"] == "Time for creatine and zinc" and got[0]["supplement_ids"] == ["creatine", "custom-zinc"]
    assert got[1]["title"] == "Time for ashwagandha" and got[1]["body"] == "Already ticked for you."  # an automatic tick is no proof
    client.put("/api/stack/creatine/taken", params={"date": D, "taken": True})
    assert [r["supplement_ids"] for r in plan(client) if r["date"] == D] == [["custom-zinc"], ["ashwagandha"]]
    client.put("/api/stack/ashwagandha/taken", params={"date": D, "taken": True})  # ticked by hand this time
    assert [r["supplement_ids"] for r in plan(client, "09:00") if r["date"] == D] == []
    assert len(plan(client, "09:00")) == 12


def stack_change(op, sid="", **kw):
    return StackChange(**{"op": op, "supplement_id": sid, "name": "", "dose": "", "auto": None, "remind_at": None, **kw})


def setting(field, value):
    return SettingChange(field=field, value=value)


def changed(stack=(), settings=(), reply="Done."):
    return CoachReply(reply=reply, log_food=None, log_weight_kg=None, stack=list(stack), settings=list(settings), remember=[])


def undo(client, msg, index):
    return client.post("/api/coach/undo", json={"message_id": msg["id"], "index": index})


def test_coach_changes_the_stack_and_undo_puts_it_back(client, monkeypatch):
    calls = fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=[
        changed([stack_change("add", "creatine", auto=True, remind_at="08:00"), stack_change("add", name="Magnesium glycinate", dose="200 mg")]),
        changed([stack_change("taken", "all")]),
        changed([stack_change("update", "creatine", remind_at=""), stack_change("remove", "custom-magnesium-glycinate"), stack_change("taken", "tribulus"),
                 stack_change("add", "creatine", remind_at="8 am")], reply="Done.")])
    r = chat_to(client, "I take creatine every day, remind me at 8, and magnesium glycinate 200 mg").json()
    assert "creatine|Creatine" in calls[1]["system"] and "CURRENT STACK" in calls[1]["prompt"]
    assert [(a["op"], a["id"], a["dose"], a["auto"], a["remind_at"], a["index"]) for a in r["actions"]] == [
        ("add", "creatine", "5 g", True, "08:00", 0), ("add", "custom-magnesium-glycinate", "200 mg", False, None, 1)]
    assert {s["supplement_id"]: s["name"] for s in client.get("/api/stack", params={"date": D}).json()} == {"creatine": "Creatine", "custom-magnesium-glycinate": "Magnesium glycinate"}
    took = chat_to(client, "took my stack").json()
    assert [(a["op"], a["id"]) for a in took["actions"]] == [("taken", "creatine"), ("taken", "custom-magnesium-glycinate")]  # creatine's automatic tick is now a real one
    assert all(ticked(client, D).values())
    third = chat_to(client, "no reminder for creatine, I stopped magnesium, took tribulus").json()
    assert [(a["op"], a["id"]) for a in third["actions"]] == [("update", "creatine"), ("remove", "custom-magnesium-glycinate")]
    assert "Tribulus isn't in your stack" in third["content"] and "Creatine wasn't changed: the reminder time" in third["content"] and "Done" not in third["content"]

    assert undo(client, third, 1).json()["actions"][1]["removed"] is True
    assert undo(client, third, 1).status_code == 200  # twice is fine
    assert "custom-magnesium-glycinate" in ticked(client, D)
    assert undo(client, took, 1).status_code == 200 and ticked(client, D)["custom-magnesium-glycinate"] is False
    assert undo(client, took, 0).status_code == 200 and ticked(client, D)["creatine"] is True  # back to its automatic tick
    client.put("/api/stack/creatine", json={"dose": "3 g"}, params={"date": D})
    assert undo(client, third, 0).status_code == 409  # changed again since: left alone
    assert client.get("/api/stack", params={"date": D}).json()[0]["dose"] == "3 g"
    assert undo(client, r, 5).status_code == 404 and client.post("/api/coach/undo", json={"message_id": 999, "index": 0}).status_code == 404
    history = client.get("/api/coach/history").json()
    assert history[1]["actions"] == [] and [a["removed"] for a in history[5]["actions"]] == [True, True]  # a card shows on the newest message about it


def test_coach_names_an_interaction_it_left_out(client, monkeypatch):
    onboard(client, medications="levothyroxine")
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=[changed([stack_change("add", "ashwagandha")]),
                                                                          changed([stack_change("add", "tribulus")], reply="Added. Ask your doctor about it.")])
    assert chat_to(client, "I take ashwagandha").json()["content"] == "Ashwagandha can interact with some medicines or conditions. Check with your pharmacist or doctor."
    assert chat_to(client, "and tribulus").json()["content"] == "Added. Ask your doctor about it."


def test_coach_changes_settings_through_the_real_rules(client, monkeypatch):
    client.put(f"/api/weights/{D}", json={"kg": 82})
    before = client.get("/api/targets", params={"date": D}).json()["targets"]
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=[
        changed(settings=[setting("kcal", "2400"), setting("units", "metric"), setting("program", "two-day"), setting("reminder_log_food", "12:30"),
                          setting("target_weight_kg", "75.5"), setting("allergies", "peanuts, shellfish")]),
        changed(settings=[setting("kcal", "1000"), setting("height_cm", "tall"), setting("program", "made-up"), setting("reminder_behind", "6pm"),
                          setting("goal", "lose_fat")]),
    ])
    r = chat_to(client, "set calories to 2400, metric units, run the two day program, remind me at 12:30, goal 75.5 kg, allergic to peanuts and shellfish").json()
    assert [(a["field"], a["label"], a["value"]) for a in r["actions"]] == [
        ("kcal", "Calories", "2,400 kcal"), ("units", "Units", "Metric"), ("program", "Program", "Two Day"), ("reminder_log_food", "Log food reminder", "12:30"),
        ("target_weight_kg", "Goal weight", "75.5 kg"), ("allergies", "Allergies", "peanuts, shellfish")]
    assert r["actions"][0]["was"] == f"{before['kcal']:,} kcal" and "previous" not in r["actions"][0]
    t = client.get("/api/targets", params={"date": D}).json()["targets"]
    assert (t["kcal"], t["source"], t["protein_g"]) == (2400, "manual", before["protein_g"])
    p = client.get("/api/profile").json()
    assert (p["units"], p["target_weight_kg"], p["allergies"]) == ("metric", 75.5, "peanuts, shellfish")
    assert client.get("/api/programs").json()["active"] == "two-day" and client.get("/api/reminders").json()["log_food"] == "12:30"

    bad = chat_to(client, "1000 kcal, I'm tall, made-up program, remind me at 6pm, and I want to lose fat").json()
    assert [a["field"] for a in bad["actions"]] == ["goal"]
    for why in ("1,500 kcal is the lowest", "Height wasn't changed", "That program doesn't exist", "Behind reminder wasn't changed"):
        assert why in bad["content"]
    assert client.get("/api/targets", params={"date": D}).json()["targets"]["kcal"] == 2400  # manual targets survive the goal change
    assert client.get("/api/profile").json()["height_cm"] == 178

    for i in range(6):
        assert undo(client, r, i).status_code == 200
    assert client.get("/api/targets", params={"date": D}).json()["targets"] == before  # the formula targets again, not a manual copy
    p = client.get("/api/profile").json()
    assert (p["units"], p["target_weight_kg"], p["allergies"]) == ("us", None, "")
    assert client.get("/api/programs").json()["active"] is None and client.get("/api/reminders").json()["log_food"] == "13:00"
    assert all(a["removed"] for a in client.get("/api/coach/history").json()[1]["actions"])


def test_coach_setting_changed_since_is_not_undone(client, monkeypatch):
    client.put(f"/api/weights/{D}", json={"kg": 82})
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=changed(settings=[setting("protein_g", "190")]))
    r = chat_to(client, "protein 190").json()
    client.put("/api/targets", json={"kcal": 2222, "protein_g": 200, "carbs_g": 200, "fat_g": 70, "fiber_g": 30}, params={"date": D})
    assert undo(client, r, 0).status_code == 409 and client.get("/api/targets", params={"date": D}).json()["targets"]["protein_g"] == 200


def test_a_retry_does_not_change_things_twice(client, monkeypatch):
    calls = fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=changed([stack_change("add", "creatine")]))
    mid = str(uuid.uuid4())
    chat_to(client, "add creatine", meal_id=mid)
    client.delete("/api/stack/creatine", params={"date": D})
    asked = len(calls)
    assert chat_to(client, "add creatine", meal_id=mid).json()["actions"][1]["removed"] is True
    assert len(calls) == asked and client.get("/api/stack", params={"date": D}).json() == []


def test_stray_escapes_are_cleaned_out_of_replies(client, monkeypatch):
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=said(reply='Just say \\"took my stack.\\"\\nThat\\\'s it.'))
    assert chat_to(client, "how do I log supplements?").json()["content"] == "Just say \"took my stack.\"\nThat's it."


def test_mixed_supplement_reminder_reads_as_a_sentence(client):
    onboard(client)
    client.put("/api/stack/creatine", json={"remind_at": "08:00", "auto": True}, params={"date": D})
    client.put("/api/stack/custom-zinc", json={"name": "Zinc", "remind_at": "08:00"}, params={"date": D})
    assert plan(client)[0]["body"] == "Creatine already ticked for you."


def test_an_impossible_birth_date_is_never_saved(client, monkeypatch):
    client.put(f"/api/weights/{D}", json={"kg": 82})
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=changed(settings=[setting("birth_date", "1990-02-30")]))
    r = chat_to(client, "born 30 Feb 1990").json()
    assert r["actions"] == [] and r["content"] == "Birth date wasn't changed: that isn't a real birth date."
    assert client.get("/api/today", params={"date": D}).status_code == 200
    assert client.put("/api/profile", json={"birth_date": "2999-01-01"}, params={"date": D}).status_code == 422


def test_an_impossible_date_is_refused_before_anything_is_saved(client):
    bad = "2026-02-30"
    assert client.put(f"/api/weights/{bad}", json={"kg": 82}).status_code == 422
    assert client.put(f"/api/meals/{uuid.uuid4()}", json=meal(date=bad)).status_code == 422
    assert client.put(f"/api/workouts/{uuid.uuid4()}", json=workout([], date=bad) | {"started_at": "2026-02-28T17:00:00Z"}).status_code == 422
    assert client.put("/api/metrics", json=[{"date": bad, "metric": "sleep_h", "value": 7}]).status_code == 422
    assert client.put(f"/api/days/{bad}/complete", params={"complete": False}).status_code == 422
    assert client.get("/api/today", params={"date": bad}).status_code == 422
    assert client.post("/api/coach", data={"date": bad, "message": "hi"}).status_code == 422
    assert all(client.get("/api/export").json()[t] == [] for t in ("weights", "meals", "workouts", "daily_metrics", "day_flags"))
    for route in ("/api/today", "/api/targets", "/api/progress"):
        assert client.get(route, params={"date": "2026-03-01"}).status_code == 200


def test_two_edits_to_one_supplement_make_one_card_with_a_working_undo(client, monkeypatch):
    client.put("/api/stack/ashwagandha", json={}, params={"date": D})
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=changed(
        [stack_change("add", "creatine"), stack_change("update", "creatine", remind_at="08:00"), stack_change("update", "ashwagandha", auto=True)]))
    r = chat_to(client, "creatine at 8, ashwagandha every day").json()
    assert [(a["op"], a["id"], a["remind_at"], a.get("removed")) for a in r["actions"]] == [("add", "creatine", "08:00", None), ("update", "ashwagandha", None, None)]
    assert undo(client, r, 0).status_code == 200 and undo(client, r, 1).status_code == 200
    assert ticked(client, D) == {"ashwagandha": False}  # the automatic tick goes with it


def test_setting_a_target_to_what_it_already_is_keeps_it_adapting(client, monkeypatch):
    client.put(f"/api/weights/{D}", json={"kg": 82})
    before = client.get("/api/targets", params={"date": D}).json()["targets"]
    fake_brain(monkeypatch, QueryPlan=QueryPlan(queries=[]), CoachReply=changed(settings=[setting("kcal", str(before["kcal"]))]))
    assert chat_to(client, "same calories").json()["actions"] == []
    assert client.get("/api/targets", params={"date": D}).json()["targets"] == before


def test_filling_never_undoes_what_another_request_just_did(client):
    """Two screens load at once: the slower one must not re-tick a day or turn auto back on."""
    from concurrent.futures import ThreadPoolExecutor
    for n in range(15):
        day = shift(D, n)
        client.put("/api/stack/creatine", json={"auto": True}, params={"date": day})
        with ThreadPoolExecutor(6) as pool:
            reads = [pool.submit(client.get, "/api/stack", params={"date": day}) for _ in range(4)]
            off = pool.submit(client.put, "/api/stack/creatine/taken", params={"date": day, "taken": False})
            assert all(r.result().status_code == 200 for r in [*reads, off])
        assert ticked(client, day) == {"creatine": False}
        client.put("/api/stack/creatine", json={"auto": False}, params={"date": day})
        assert client.get("/api/stack", params={"date": day}).json()[0]["auto"] is False


def test_a_long_supplement_reminder_stays_readable(client):
    client.put("/api/profile", json={"onboarded": True}, params={"date": D})
    for n in ("Fish oil (omega-3)", "Zinc", "Vitamin D3", "Beet root gummies"):
        client.put(f"/api/stack/{store.custom_id(n)}", json={"name": n, "remind_at": "09:00"}, params={"date": D})
    first = client.get("/api/reminders/plan", params={"date": D, "time": "08:59"}).json()[0]
    assert first["title"] == "Time for your 4 supplements" and "ish oil, " in first["body"] and "omega" not in first["body"] and "vitamin D3" in first["body"]
