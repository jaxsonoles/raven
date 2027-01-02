"""HTTP API. Single user, bearer token, meant to sit behind Tailscale."""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import re
import sqlite3
import threading
import uuid
from contextlib import asynccontextmanager, contextmanager
from typing import Annotated, Iterator

from fastapi import APIRouter, Depends, FastAPI, File, Form, HTTPException, Path, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import AfterValidator, BaseModel, TypeAdapter, ValidationError

from . import body, coach, config, db, next_meal, reminders, shopping, store, today, training
from .brain import BrainError
from .knowledge import Knowledge
from .models import (HHMM, ISO_DATE, ChatMessage, Citation, CustomExercise, FoodItem, Meal, MealDraft, MealIn, MenuAdvice, Metric, NextMeal, PlannedReminder, PlannedWorkout,
                     Profile, ProgramDraft, ProgramIn, Recommendation, Reminders, ShoppingItemIn, ShoppingList, ShoppingMake, ShoppingMealIn,
                     ShoppingOut, ShoppingPatch, ShoppingPrefs, ShoppingRevise, StackIn, StackItem, SupplementPlan, Targets, WeeklyReview, WeightIn, Workout, WorkoutDraft, WorkoutIn, real_date)

log = logging.getLogger("raven")
MAX_UPLOAD = 20 * 1024 * 1024
Day = Annotated[str, Query(pattern=ISO_DATE), AfterValidator(real_date)]
DayPath = Annotated[str, Path(pattern=ISO_DATE), AfterValidator(real_date)]
DayForm = Annotated[str, Form(pattern=ISO_DATE), AfterValidator(real_date)]

cfg = config.load()
chatting = 0  # coach replies being written; only touched on the event loop
kb = Knowledge(cfg.knowledge_dir, cfg.data_dir / "knowledge.db")


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.migrate(cfg.db_path)
    cfg.photo_dir.mkdir(parents=True, exist_ok=True)
    n = await asyncio.to_thread(kb.ensure_index)
    log.info("knowledge: %d sections", n)

    async def every(seconds: int, job, name: str):
        while True:
            try:
                await asyncio.to_thread(job)
            except Exception:  # a failed job must not stop the app, but must be visible
                log.exception("%s failed", name)
            await asyncio.sleep(seconds)

    def forget_chat():  # so the last chat goes even if the app is never opened again
        c = db.connect(cfg.db_path)
        try:
            _forget_old_chat(c)
        finally:
            c.close()

    tasks = [asyncio.create_task(every(6 * 3600, lambda: db.backup(cfg.db_path), "backup")), asyncio.create_task(every(300, forget_chat, "chat cleanup"))]
    yield
    for t in tasks:
        t.cancel()


def conn() -> Iterator[sqlite3.Connection]:
    c = db.connect(cfg.db_path)
    try:
        yield c
    finally:
        c.close()


def authorize(request: Request) -> None:
    sent = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    if not cfg.token:
        raise HTTPException(503, "The server has no RAVEN_TOKEN set.")
    if not hmac.compare_digest(sent.encode(), cfg.token.encode()):
        raise HTTPException(401, "Wrong or missing access token.")


class TokenFirst:
    """FastAPI reads the whole body before it runs `authorize`, so anyone who can reach the port, or any website the user opens,
    could fill the disk or memory with one upload. Turn those away without keeping any of it."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"].startswith("/api/") and scope["path"] != "/api/health":
            try:
                authorize(Request(scope))
            except HTTPException as e:
                return await JSONResponse({"detail": e.detail}, status_code=e.status_code)(scope, receive, send)
        await self.app(scope, receive, send)


Conn = Annotated[sqlite3.Connection, Depends(conn)]
app = FastAPI(title="Raven", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TokenFirst)  # inside CORS, so the app can read the 401
# Auth is a bearer token, never a cookie, so other origins can't ride a session.
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
api = APIRouter(prefix="/api", dependencies=[Depends(authorize)])


@app.exception_handler(BrainError)
async def brain_error(_: Request, e: BrainError):
    return JSONResponse({"detail": str(e)}, status_code=503)


@app.get("/api/health")
def health():
    return {"ok": True}


@api.get("/status")
def status(c: Conn):
    last = c.execute("SELECT kind, ms, ok, error, created_at FROM ai_calls ORDER BY id DESC LIMIT 1").fetchone()
    return {"brain": cfg.brain, "model": cfg.model, "docs": len(kb.library()), "supplements": len(kb.supplements), "exercises": len(kb.exercises),
            "programs": len(kb.programs), "foods": len(kb.foods), "last_ai_call": dict(last) if last else None}


# --- profile and targets -----------------------------------------------------------------------
@api.get("/profile")
def get_profile(c: Conn) -> Profile:
    return store.profile(c)


@api.put("/profile")
def put_profile(p: Profile, c: Conn, date: Day) -> Profile:
    return coach.update_profile(c, p, date)


@api.get("/reminders")
def get_reminders(c: Conn) -> Reminders:
    return store.reminders(c)


@api.put("/reminders")
def put_reminders(r: Reminders, c: Conn) -> Reminders:
    """Only the fields sent change."""
    merged = store.reminders(c).model_copy(update=r.model_dump(include=r.model_fields_set))
    store.save_reminders(c, merged)
    return merged


@api.get("/reminders/plan")
def reminder_plan(c: Conn, date: Day, time: Annotated[str, Query(pattern=HHMM)]) -> list[PlannedReminder]:
    """Notifications for the phone to schedule, from its own date and time. Replaces whatever it planned before."""
    return reminders.plan(c, kb, date, time)


class TargetsOut(BaseModel):
    targets: Targets | None
    learning: str


def _targets_out(c, date: str, recompute: bool = False) -> TargetsOut:
    return _targets(*coach.current_targets(c, date, recompute))


def _targets(t, learned) -> TargetsOut:
    return TargetsOut(targets=t, learning=learned.message if learned else "Log your weight to get targets.")


@api.get("/targets")
def get_targets(c: Conn, date: Day) -> TargetsOut:
    return _targets_out(c, date)


@api.post("/targets/recalculate")
def recalculate(c: Conn, date: Day) -> TargetsOut:
    return _targets_out(c, date, recompute=True)


@api.put("/targets")
def put_targets(t: Targets, c: Conn, date: Day) -> TargetsOut:
    old = store.targets(c, date)
    store.save_targets(c, t.model_copy(update={"date": date, "source": "manual", "notes": ["Set by you."], "tdee": t.tdee or (old.tdee if old else 0)}))
    return _targets_out(c, date)


# --- today -----------------------------------------------------------------------------------------
class Today(BaseModel):
    date: str
    targets: Targets | None
    eaten: dict[str, float]
    meals: list[Meal]
    weight_kg: float | None
    trend_kg: float | None
    workouts: list[Workout]
    supplements: list[StackItem]
    metrics: list[dict]
    recommendations: list[Recommendation]
    next_meal: NextMeal | None = None
    complete: bool


@api.get("/today")
def get_today(c: Conn, date: Day, hour: Annotated[int, Query(ge=0, le=23)] = 12) -> Today:
    recs = today.recommendations(c, kb, date, hour)
    ws = store.weights(c, body.shift(date, -120), date)
    flag = c.execute("SELECT complete FROM day_flags WHERE date = ?", (date,)).fetchone()
    return Today(date=date, targets=store.targets(c, date), eaten=store.intake_by_day(c, date, date).get(date, dict.fromkeys(store.MACROS, 0)),
                 meals=store.meals(c, date, date), weight_kg=ws[-1][1] if ws and ws[-1][0] == date else None,
                 trend_kg=body.weight_trend(ws)[-1][2] if ws else None, workouts=store.workouts(c, "date = ?", (date,), 5),
                 supplements=_stack(c, date), metrics=store.metrics(c, date, date), recommendations=recs,
                 next_meal=next_meal.plan(c, kb, date, hour), complete=bool(flag["complete"]) if flag else True)


@api.put("/days/{date}/complete")
def set_complete(date: DayPath, c: Conn, complete: bool):
    """Mark a day as not fully logged so it can't distort the calorie estimate."""
    c.execute("INSERT OR REPLACE INTO day_flags VALUES (?, ?)", (date, int(complete)))
    c.commit()
    return {"ok": True}


# --- food -------------------------------------------------------------------------------------------
async def _read_images(files: list[UploadFile]) -> list[bytes]:
    out = []
    for f in files[:6]:
        raw = await f.read(MAX_UPLOAD + 1)
        if len(raw) > MAX_UPLOAD:
            raise HTTPException(413, "That photo is over 20 MB.")
        out.append(await asyncio.to_thread(coach.prepare_image, raw))
    return out


class ParsedMeal(MealDraft):
    photo: str | None = None  # pass back when saving the meal


@api.post("/food/parse")
async def parse_food(c: Conn, text: Annotated[str, Form(max_length=4000)] = "", local_time: Annotated[str, Form(max_length=40)] = "",
                     draft: Annotated[str, Form(max_length=40000)] = "", photo: Annotated[str, Form(max_length=80)] = "",
                     photos: Annotated[list[UploadFile], File()] = []) -> ParsedMeal:
    """Photo and/or text → a draft to review. To correct a draft, send `draft` (its items), `photo` (its id) and what to change as `text`."""
    images = await _read_images(photos)
    name = None
    if images:
        name = f"{uuid.uuid4().hex}.jpg"  # written once there is a draft to save it with
    elif photo and (path := _photo_path(photo)):
        name, images = photo, [path.read_bytes()]
    if not images and not text.strip():
        raise HTTPException(422, "Send a photo or describe what you ate.")
    try:
        items = TypeAdapter(list[FoodItem]).validate_json(draft) if draft else None
    except ValidationError:
        raise HTTPException(422, "The draft to correct wasn't valid.") from None
    d = await asyncio.to_thread(coach.parse_food, c, cfg, kb, text, images, items, local_time)
    if photos:
        (cfg.photo_dir / name).write_bytes(images[0])
    return ParsedMeal(**d.model_dump(), photo=name)


def _photo_path(name: str):
    path = (cfg.photo_dir / name).resolve()
    return path if path.parent == cfg.photo_dir.resolve() and path.suffix == ".jpg" and path.is_file() else None


@api.get("/photos/{name}")
def get_photo(name: str):
    if not (path := _photo_path(name)):
        raise HTTPException(404, "No such photo.")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=31536000"})


@api.post("/menu/scan")
async def scan_menu(c: Conn, date: DayForm, text: Annotated[str, Form(max_length=2000)] = "",
                    photos: Annotated[list[UploadFile], File()] = []) -> MenuAdvice:
    images = await _read_images(photos)
    if not images and len(text.strip()) < 10:
        raise HTTPException(422, "Send a photo of the menu or paste its text.")
    return await asyncio.to_thread(coach.scan_menu, c, cfg, kb, text, images, date)


@api.get("/foods")
def search_foods(q: str = "", limit: int = 30) -> list[dict]:
    words = q.lower().split()
    hits = [f for f in kb.foods.values() if all(w in " ".join([f["name"], *f["aliases"]]).lower() for w in words)]
    return sorted(hits, key=lambda f: (not f["name"].lower().startswith(q.lower()), len(f["name"])))[:limit]


@api.get("/meals")
def list_meals(c: Conn, start: Day, end: Day) -> list[Meal]:
    return store.meals(c, start, end)


@api.get("/meals/recent")
def recent_meals(c: Conn) -> list[Meal]:
    return store.recent_meals(c)


@api.put("/meals/{meal_id}")
def put_meal(meal_id: uuid.UUID, m: MealIn, c: Conn) -> Meal:
    return store.save_meal(c, str(meal_id), m)


@api.delete("/meals/{meal_id}")
def delete_meal(meal_id: uuid.UUID, c: Conn):
    """Its photo goes too, unless a repeat of the meal still shows it."""
    r = c.execute("SELECT photo FROM meals WHERE id = ?", (str(meal_id),)).fetchone()
    c.execute("DELETE FROM meals WHERE id = ?", (str(meal_id),))
    c.commit()
    if r and r["photo"] and not c.execute("SELECT 1 FROM meals WHERE photo = ?", (r["photo"],)).fetchone() and (path := _photo_path(r["photo"])):
        path.unlink(missing_ok=True)
    return {"ok": True}


# --- weight and metrics --------------------------------------------------------------------------------
@api.put("/weights/{date}")
def put_weight(date: DayPath, w: WeightIn, c: Conn) -> TargetsOut:
    return _targets(*coach.log_weight(c, date, w.kg, w.body_fat_pct))


@api.delete("/weights/{date}")
def delete_weight(date: DayPath, c: Conn):
    c.execute("DELETE FROM weights WHERE date = ?", (date,))
    c.commit()
    return {"ok": True}


@api.put("/metrics")
def put_metrics(rows: list[Metric], c: Conn):
    """Any daily number from any source: sleep hours today, WHOOP recovery later."""
    store.save_metrics(c, rows)
    return {"saved": len(rows)}


@api.get("/metrics")
def get_metrics(c: Conn, start: Day, end: Day) -> list[dict]:
    return store.metrics(c, start, end)


# --- training ----------------------------------------------------------------------------------------------
@api.get("/exercises")
def exercises(c: Conn) -> list[dict]:
    custom = [json.loads(r["body"]) for r in c.execute("SELECT body FROM custom_exercises")]
    return sorted([*kb.exercises.values(), *custom], key=lambda e: e["name"])


@api.put("/exercises/{eid}")
def put_exercise(eid: str, e: CustomExercise, c: Conn) -> dict:
    if not eid.startswith("custom-") or len(eid) > 60:
        raise HTTPException(422, "Custom exercise ids start with custom-.")
    row = {"id": eid, **e.model_dump(), "aliases": [], "secondary": [], "pattern": "isolation", "unilateral": False, "compound": False,
           "level": "beginner", "cues": [], "mistakes": [], "alternatives": [], "custom": True}
    c.execute("INSERT OR REPLACE INTO custom_exercises VALUES (?, ?)", (eid, json.dumps(row)))
    c.commit()
    return row


@api.get("/exercises/{eid}/history")
def exercise_history(eid: str, c: Conn) -> list[dict]:
    rows = c.execute("""SELECT w.date, w.id, s.* FROM sets s JOIN workouts w ON w.id = s.workout_id
                        WHERE s.exercise_id = ? AND s.kind = 'work' ORDER BY w.started_at DESC, s.position LIMIT 300""", (eid,)).fetchall()
    out: dict[str, dict] = {}
    for r in rows:
        d = out.setdefault(r["workout_id"], {"date": r["date"], "sets": [], "e1rm_kg": 0.0})
        d["sets"].append({k: r[k] for k in ("weight_kg", "reps", "rir", "seconds", "distance_m")})
        d["e1rm_kg"] = round(max(d["e1rm_kg"], training.e1rm(r["weight_kg"], r["reps"])), 1)
    return list(out.values())


class WorkoutText(BaseModel):
    text: str


@api.get("/programs")
def programs(c: Conn) -> dict:
    """The user's own programs first, newest first, then the built-in ones by fit."""
    p = store.profile(c)
    active = store.active_program(c)

    def score(x: dict) -> int:
        kit = 0 if x["equipment"] == p.equipment else 1 if p.equipment == "gym" else 5
        return 3 * abs(x["days_per_week"] - p.days_per_week) + 2 * (p.goal not in x["goals"]) + 2 * (x["level"] != p.experience) + 3 * kit
    return {"active": active[0] if active else None, "programs": [*store.custom_programs(c), *sorted(kb.programs.values(), key=score)]}


@api.post("/programs/parse")
def parse_program(b: WorkoutText, c: Conn) -> ProgramDraft:
    if not b.text.strip() or len(b.text) > 5000:
        raise HTTPException(422, "Describe the program in up to 5,000 characters.")
    return coach.parse_program(c, cfg, kb, b.text)


@api.put("/programs/{pid}")
def put_program(pid: str, b: ProgramIn, c: Conn) -> dict:
    if not pid.startswith("custom-") or len(pid) > 60:
        raise HTTPException(422, "Your own program ids start with custom-.")
    problems = [f"{d.name}: {e.exercise_id} has more reps at the bottom of the range than the top." for d in b.days for e in d.exercises if e.rep_max < e.rep_min]
    unknown = sorted({e.exercise_id for d in b.days for e in d.exercises if not training.exercise(c, kb, e.exercise_id)})
    if unknown:
        problems.append(f"Unknown exercise: {', '.join(unknown)}")
    if problems:
        raise HTTPException(422, " ".join(problems))
    return store.save_program(c, pid, b)


@api.delete("/programs/{pid}")
def delete_program(pid: str, c: Conn):
    if not store.delete_program(c, pid):
        raise HTTPException(404, "No such program of yours.")
    return {"ok": True}


@api.post("/programs/{pid}/activate")
def activate(pid: str, c: Conn):
    if pid not in store.programs(c, kb.programs):
        raise HTTPException(404, "No such program.")
    db.kv_set(c, "program", json.dumps([pid, db.now()]))
    return {"ok": True}


@api.get("/workouts/next")
def next_workout(c: Conn, date: Day, day_index: int | None = None, program_id: str | None = None) -> PlannedWorkout | None:
    active = store.active_program(c)
    pid = program_id or (active[0] if active else None)
    every = store.programs(c, kb.programs)
    if pid not in every:
        return None
    prog = every[pid]
    index = day_index if day_index is not None else training.next_day_index(c, prog, active[1] if active else "")
    return training.plan_day(c, kb, store.profile(c), prog, index, date)


@api.get("/exercises/{eid}/last")
def last_sets(eid: str, c: Conn) -> dict:
    when, sets = training.last_session(c, eid)
    return {"date": when, "sets": sets}


@api.post("/workouts/parse")
def parse_workout(b: WorkoutText, c: Conn) -> WorkoutDraft:
    if not b.text.strip() or len(b.text) > 5000:
        raise HTTPException(422, "Describe the workout in up to 5,000 characters.")
    return coach.parse_workout(c, cfg, kb, b.text)


@api.get("/workouts")
def list_workouts(c: Conn, limit: Annotated[int, Query(ge=1, le=200)] = 30) -> list[Workout]:
    return store.workouts(c, limit=limit)


@api.put("/workouts/{wid}")
def put_workout(wid: uuid.UUID, w: WorkoutIn, c: Conn) -> Workout:
    unknown = {s.exercise_id for s in w.sets if not training.exercise(c, kb, s.exercise_id)}
    if unknown:
        raise HTTPException(422, f"Unknown exercise: {', '.join(sorted(unknown))}")
    store.save_workout(c, str(wid), w)
    saved = store.workouts(c, "id = ?", (str(wid),), 1)[0]
    saved.records = training.records(c, str(wid))
    return saved


@api.delete("/workouts/{wid}")
def delete_workout(wid: uuid.UUID, c: Conn):
    c.execute("DELETE FROM workouts WHERE id = ?", (str(wid),))
    c.commit()
    return {"ok": True}


# --- supplements ----------------------------------------------------------------------------------------------
def _stack(c, date: str) -> list[StackItem]:
    return [StackItem(**s) for s in store.stack(c, date, kb.supplements)]


@api.get("/supplements")
def supplements() -> list[dict]:
    return sorted(kb.supplements.values(), key=lambda s: (s["tier"], s["name"]))


@api.get("/stack")
def get_stack(c: Conn, date: Day) -> list[StackItem]:
    """Items set to log every day are ticked for each day up to `date`, the phone's own date."""
    return _stack(c, date)


@api.put("/stack/{sid}")
def put_stack(sid: str, s: StackIn, c: Conn, date: Day) -> list[StackItem]:
    """A catalog id, or custom-... with a `name` for one of your own. Fields left out keep their value."""
    try:
        store.save_stack(c, kb.supplements, sid, s, date)
    except LookupError as e:
        raise HTTPException(404, str(e)) from None
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    return _stack(c, date)


@api.delete("/stack/{sid}")
def delete_stack(sid: str, c: Conn, date: Day) -> list[StackItem]:
    c.execute("DELETE FROM stack WHERE supplement_id = ?", (sid,))
    c.commit()
    return _stack(c, date)


@api.put("/stack/{sid}/taken")
def take(sid: str, c: Conn, date: Day, taken: bool = True) -> list[StackItem]:
    store.tick(c, date, sid, taken)
    return _stack(c, date)


def _save_report(c, kind: str, date: str, value: dict) -> dict:
    c.execute("INSERT INTO reports (kind, date, body, created_at) VALUES (?,?,?,?)", (kind, date, json.dumps(value), db.now()))
    c.commit()
    return _report(c, kind)


def _report(c, kind: str) -> dict | None:
    r = c.execute("SELECT * FROM reports WHERE kind = ? ORDER BY id DESC LIMIT 1", (kind,)).fetchone()
    return {"date": r["date"], "created_at": r["created_at"], **json.loads(r["body"])} if r else None


class SupplementPlanOut(SupplementPlan):
    date: str
    created_at: str


class ReviewOut(WeeklyReview):
    date: str
    created_at: str
    citations: list[Citation] = []


@api.get("/supplements/plan")
def get_plan(c: Conn) -> SupplementPlanOut | None:
    return _report(c, "supplements")


@api.post("/supplements/plan")
def make_plan(c: Conn, date: Day) -> SupplementPlanOut:
    return _save_report(c, "supplements", date, coach.supplement_plan(c, cfg, kb, date).model_dump())


# --- weekly shopping list ----------------------------------------------------------------------------------------
OWN_ITEM = r"^own-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$"
_running: dict[str, list] = {}  # id -> [lock, requests holding or waiting for it, what went wrong]
_running_lock = threading.Lock()


def _shopping(c, lid: str) -> ShoppingList:
    r = shopping.row(c, lid)
    if not r:
        raise HTTPException(404, "No such shopping list.")
    p, t = store.profile(c), store.targets(c, r["date"])
    return shopping.view(c, r, p.units, p.allergies, t.kcal if t else None, t.protein_g if t else None)


@contextmanager
def _once(key: str):
    """One model run per id in this process. Locking the phone or losing signal cuts the request, and the app asks again: that waits
    for the first run and finds its result, or gets its error, so a failed run isn't paid for once per retry. Forgotten when nobody waits."""
    with _running_lock:
        entry = _running.setdefault(key, [threading.Lock(), 0, None])
        entry[1] += 1
    try:
        with entry[0]:
            if entry[2]:
                raise entry[2]
            try:
                yield
            except Exception as e:
                entry[2] = e
                raise
    finally:
        with _running_lock:
            entry[1] -= 1
            if not entry[1]:
                del _running[key]


@contextmanager
def _editing(c, lid: str):
    try:
        with shopping.editing(c, lid) as body:
            yield body
    except shopping.NoList as e:
        raise HTTPException(404, str(e)) from None


@api.get("/shopping")
def get_shopping(c: Conn) -> ShoppingOut:
    """The latest list, and what it was made from to start the next one."""
    raw = db.kv_get(c, "shopping_prefs")
    last = shopping.latest(c)
    return ShoppingOut(prefs=ShoppingPrefs.model_validate_json(raw) if raw else ShoppingPrefs(), list=_shopping(c, last["id"]) if last else None)


@api.post("/shopping")
def make_shopping(b: ShoppingMake, c: Conn, date: Day) -> ShoppingList:
    """Plan the week and its list. Takes a minute or two. Sending the same id again returns the list already made."""
    lid = str(b.id)
    with _once(f"make:{lid}"):
        if not shopping.row(c, lid):
            db.kv_set(c, "shopping_prefs", b.prefs.model_dump_json())  # kept even if the plan fails, so a retry starts from them
            body = coach.shopping_list(c, cfg, b.prefs, date)
            shopping.insert(c, lid, date, body)  # a retry in another process that finished first wins; this one returns its list
    return _shopping(c, lid)


@api.put("/shopping/{lid}")
def patch_shopping(lid: uuid.UUID, b: ShoppingPatch, c: Conn) -> ShoppingList:
    sent = {k: v for k, v in b.model_dump(include=b.model_fields_set).items() if v is not None}
    with _editing(c, str(lid)) as body:
        body.update(sent, changes=[])  # what an earlier revision changed may not hold any more
    return _shopping(c, str(lid))


@api.post("/shopping/{lid}/revise")
def revise_shopping(lid: uuid.UUID, b: ShoppingRevise, c: Conn) -> ShoppingList:
    """Change the plan in the user's own words. Ticks, prices and their own items are kept."""
    if not b.text.strip():
        raise HTTPException(422, "Say what to change.")
    try:
        with _once(f"revise:{b.edit_id}"):
            coach.revise_shopping(c, cfg, str(lid), str(b.edit_id), b.text)
    except shopping.NoList as e:
        raise HTTPException(404, str(e)) from None
    except coach.Conflict as e:
        raise HTTPException(409, str(e)) from None
    return _shopping(c, str(lid))


@api.put("/shopping/{lid}/meals/{mid}")
def put_shopping_meal(lid: uuid.UUID, mid: str, b: ShoppingMealIn, c: Conn) -> ShoppingList:
    """0 turns a meal off. The slot's count becomes what its meals add up to, so the list asks for what the user chose.
    A revision that started before this ends in a conflict rather than undo it."""
    with _editing(c, str(lid)) as body:
        meal = next((m for m in body["meals"] if m["id"] == mid), None)
        if not meal:
            raise HTTPException(404, "No such meal on this list.")
        meal["times"] = b.times
        body["asked"][meal["slot"]] = shopping.slot_counts(body)[meal["slot"]]
        body["rev"] += 1
        body["changes"] = []
    return _shopping(c, str(lid))


@api.put("/shopping/{lid}/items/{iid}")
def put_shopping_item(lid: uuid.UUID, iid: str, b: ShoppingItemIn, c: Conn) -> ShoppingList:
    """An item on the list, or own-<uuid> with a `name` to add one of your own. Safe to send twice."""
    sent = b.model_dump(include=b.model_fields_set)
    if sent.get("name") is not None:
        sent["name"] = " ".join(sent["name"].split())
        if not sent["name"]:
            raise HTTPException(422, "Give it a name.")
    own = re.fullmatch(OWN_ITEM, iid, re.I)
    if iid.lower().startswith("own-"):
        if not own:
            raise HTTPException(422, "Your own items have ids like own-<uuid>.")
        iid = iid.lower()
    with _editing(c, str(lid)) as body:
        if own:
            item = next((o for o in body["own"] if o["id"] == iid), None)
            if not item:
                if not sent.get("name"):
                    raise HTTPException(422, "Give it a name.")
                item = {"id": iid, "name": "", "aisle": "other", "packs": 1, "price_cents": None, "checked": False, "at_home": False}
                body["own"].append(item)
            for k, v in sent.items():
                if k in ("name", "aisle") and v is None:
                    continue  # can't be cleared
                item[k] = (v or 1) if k == "packs" else (bool(v) if k in ("checked", "at_home") else v)
        else:
            p = body["products"].get(iid)
            if not p:
                raise HTTPException(404, "No such item on this list.")
            st = body["state"].setdefault(iid, {})
            line = next((x for x in shopping.lines(body, {}) if x.key == iid), None)
            held = shopping.ticked(st, line.packs if line else 0)
            if line and sent.get("packs") == line.suggested:
                sent["packs"] = None  # the meals' own number: keep following it when people or meals change
            for k in ("packs", "checked", "at_home"):  # a name or aisle sent for a planned item is ignored: those come from the plan
                if k in sent:
                    st[k] = sent[k]
            if "packs" in sent and "checked" not in sent and not held:
                st["checked"] = False  # a tick that had gone stale doesn't come back by itself
            if not st.get("checked"):
                st.pop("ticked", None)
            elif "checked" in sent or "packs" in sent:  # the user saw this many: more needed later unticks it
                st["ticked"] = (st.get("packs") or line.suggested) if line else st.get("packs")
            if "price_cents" in sent:
                shopping.remember_price(c, p, sent["price_cents"])
    return _shopping(c, str(lid))


@api.delete("/shopping/{lid}/items/{iid}")
def delete_shopping_item(lid: uuid.UUID, iid: str, c: Conn) -> ShoppingList:
    """Only the user's own. Anything the meals need is marked `at_home` instead."""
    if re.fullmatch(OWN_ITEM, iid, re.I):
        iid = iid.lower()
    with _editing(c, str(lid)) as body:
        if body["products"].get(iid):
            raise HTTPException(422, "The meals need this. Mark it as at home instead.")
        if not re.fullmatch(OWN_ITEM, iid):
            raise HTTPException(404, "No such item on this list.")
        body["own"] = [o for o in body["own"] if o["id"] != iid]
    return _shopping(c, str(lid))


# --- coach --------------------------------------------------------------------------------------------------------
def _forget_old_chat(c) -> None:
    if not chatting:  # a slow reply must not lose the conversation it belongs to
        store.forget_old_chat(c)


def _chat(c, message: str, images: list[bytes], date: str, meal_id: str | None) -> dict:
    """A retry sent while the first try is still thinking waits for it and gets its reply, rather than asking the model again."""
    if not meal_id:
        return coach.chat(c, cfg, kb, message, images, date)
    with _once(f"chat:{meal_id}"):
        return coach.chat(c, cfg, kb, message, images, date, meal_id)


@api.post("/coach")
async def ask_coach(c: Conn, date: DayForm, message: Annotated[str, Form(max_length=6000)] = "",
                    meal_id: Annotated[uuid.UUID | None, Form()] = None, photos: Annotated[list[UploadFile], File()] = []) -> ChatMessage:
    """Food or weight it reports is saved at once. Send a new `meal_id` with each message and the same one on a retry."""
    global chatting
    images = await _read_images(photos)
    if not images and not message.strip():
        raise HTTPException(422, "Ask something first.")
    await asyncio.to_thread(_forget_old_chat, c)
    chatting += 1
    try:
        return ChatMessage(**await asyncio.to_thread(_chat, c, message, images, date, str(meal_id) if meal_id else None))
    finally:
        chatting -= 1


class UndoIn(BaseModel):
    message_id: int
    index: int


@api.post("/coach/undo")
def undo_coach(b: UndoIn, c: Conn) -> ChatMessage:
    """Undo a supplement or settings change the coach made. Safe to send twice. Meals and weights are undone through their own routes."""
    try:
        coach.undo(c, kb, b.message_id, b.index)
    except LookupError as e:
        raise HTTPException(404, str(e)) from None
    except coach.Conflict as e:
        raise HTTPException(409, str(e)) from None
    return ChatMessage(**store.chat(c, "id = ?", (b.message_id,), 1)[0])


@api.get("/coach/history")
def history(c: Conn, limit: Annotated[int, Query(ge=1, le=200)] = 60) -> list[ChatMessage]:
    """The current conversation. One that has been quiet for 30 minutes is deleted."""
    _forget_old_chat(c)
    return [ChatMessage(**r) for r in store.chat(c, limit=limit)]


@api.get("/reviews/latest")
def latest_review(c: Conn) -> ReviewOut | None:
    return _report(c, "review")


@api.post("/reviews")
def make_review(c: Conn, date: Day) -> ReviewOut:
    return _save_report(c, "review", date, coach.weekly_review(c, cfg, kb, date))


@api.get("/memories")
def memories(c: Conn) -> list[dict]:
    return store.memories(c)


@api.delete("/memories/{mid}")
def forget(mid: int, c: Conn):
    c.execute("DELETE FROM memories WHERE id = ?", (mid,))
    c.commit()
    return {"ok": True}


# --- progress, library, export ----------------------------------------------------------------------------------------
@api.get("/progress")
def progress(c: Conn, date: Day, days: Annotated[int, Query(ge=7, le=730)] = 90) -> dict:
    start = body.shift(date, -days)
    trend = [w for w in body.weight_trend(store.weights(c, body.shift(start, -60), date)) if w[0] >= start]
    lifts: dict[str, dict] = {}
    for r in c.execute("""SELECT s.exercise_id, w.date, s.weight_kg, s.reps FROM sets s JOIN workouts w ON w.id = s.workout_id
                          WHERE s.kind = 'work' AND w.date BETWEEN ? AND ? ORDER BY w.date""", (start, date)):
        if est := training.e1rm(r["weight_kg"], r["reps"]):
            pts = lifts.setdefault(r["exercise_id"], {})
            pts[r["date"]] = round(max(pts.get(r["date"], 0), est), 1)
    top = sorted(((e, p) for e, p in lifts.items() if len(p) > 1), key=lambda x: -len(x[1]))[:8]
    _, learned = coach.current_targets(c, date)
    return {"weights": [{"date": d, "kg": round(k, 2), "trend": round(t, 2)} for d, k, t in trend],
            "weekly_change_kg": round(body.slope_kg_per_day([(d, k) for d, k, _ in trend[-21:]]) * 7, 2) if len(trend) > 3 else None,
            "intake": [{"date": d, **t} for d, t in store.intake_by_day(c, start, date).items()],
            "tdee": round(learned.kcal) if learned else None, "tdee_ready": bool(learned and learned.ready), "learning": learned.message if learned else "",
            "muscle_sets": training.muscle_sets(c, kb, body.shift(date, -6), date),
            "lifts": [{"exercise_id": e, "name": (training.exercise(c, kb, e) or {"name": e})["name"], "points": [{"date": d, "e1rm_kg": v} for d, v in p.items()]} for e, p in top],
            "workouts": c.execute("SELECT COUNT(*) FROM workouts WHERE finished_at IS NOT NULL AND date BETWEEN ? AND ?", (start, date)).fetchone()[0],
            "metrics": store.metrics(c, start, date)}


@api.get("/library")
def library(q: str = "") -> list[dict]:
    if q.strip():
        return [{"slug": x.doc, "title": x.title, "section": x.section, "summary": x.body[:240]} for x in kb.search(q, k=12, per_doc=2)]
    return [{k: str(d.get(k, "")) for k in ("slug", "title", "category", "summary")} for d in kb.library()]


@api.get("/library/{slug:path}")
def library_doc(slug: str) -> dict:
    if not (d := kb.doc(slug)):
        raise HTTPException(404, "No such article.")
    return {k: str(d.get(k, "")) for k in ("slug", "title", "category", "summary", "last_reviewed", "body")}


@api.get("/export")
def export(c: Conn) -> dict:
    """All of the user's own data."""
    skip = {"ai_calls", "sqlite_sequence"}
    tables = [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type = 'table'") if r[0] not in skip]
    return {t: [dict(r) for r in c.execute(f"SELECT * FROM {t}")] for t in tables}


app.include_router(api)


@app.get("/{path:path}", include_in_schema=False)
def web(path: str):
    """The web build of the same app, if it has been exported."""
    root = cfg.web_dir.resolve()
    if path.startswith("api/") or not (root / "index.html").is_file():
        raise HTTPException(404, "Not found.")
    f = (root / path).resolve()
    if f.is_relative_to(root) and f.is_file():
        return FileResponse(f)
    return FileResponse(root / "index.html", headers={"Cache-Control": "no-cache"})
