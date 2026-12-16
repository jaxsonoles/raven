"""Request, response and model-output shapes. This file is the API contract."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Date = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
Goal = Literal["lose_fat", "build_muscle", "recomp", "strength", "endurance", "health"]
Slot = Literal["breakfast", "lunch", "dinner", "snack"]


class Profile(BaseModel):
    name: str = ""
    sex: Literal["male", "female"] = "male"
    birth_date: str = Field("2000-01-01", pattern=r"^\d{4}-\d{2}-\d{2}$")
    height_cm: float = Field(178, ge=120, le=230)
    body_fat_pct: float | None = Field(None, ge=3, le=60)
    goal: Goal = "recomp"
    pace: Literal["slow", "moderate", "fast"] = "moderate"
    target_weight_kg: float | None = Field(None, ge=35, le=300)
    # Daily life outside the gym; lifting is added from days_per_week.
    activity: Literal["sedentary", "light", "moderate", "high"] = "light"
    experience: Literal["beginner", "intermediate", "advanced"] = "beginner"
    days_per_week: int = Field(3, ge=0, le=7)
    session_minutes: int = Field(60, ge=10, le=180)
    equipment: Literal["gym", "dumbbells", "bodyweight"] = "gym"
    diet_style: str = "No specific diet"
    allergies: str = ""
    dislikes: str = ""
    conditions: str = ""
    medications: str = ""
    units: Literal["us", "metric"] = "us"
    onboarded: bool = False


class Targets(BaseModel):
    date: str = ""
    kcal: int = Field(ge=800, le=8000)
    protein_g: int = Field(ge=0, le=500)
    carbs_g: int = Field(ge=0, le=1200)
    fat_g: int = Field(ge=0, le=400)
    fiber_g: int = Field(ge=0, le=100)
    tdee: int = 0
    source: Literal["formula", "adaptive", "manual"] = "manual"
    notes: list[str] = []


class FoodItem(BaseModel):
    name: str
    food_id: str | None = None
    grams: float = Field(ge=0, le=5000)
    kcal: float = Field(ge=0, le=10000)
    protein_g: float = Field(ge=0, le=1000)
    carbs_g: float = Field(ge=0, le=1500)
    fat_g: float = Field(ge=0, le=1000)
    fiber_g: float = Field(0, ge=0, le=300)
    confidence: Literal["high", "medium", "low"] = "medium"


class MealIn(BaseModel):
    date: str = Date
    slot: Slot
    title: str = Field(min_length=1, max_length=200)
    source: Literal["photo", "text", "menu", "manual", "repeat", "coach"]
    note: str = ""
    photo: str | None = None
    items: list[FoodItem] = Field(min_length=1, max_length=60)


class Meal(MealIn):
    id: str
    logged_at: str
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float
    fiber_g: float


class MealDraft(BaseModel):
    """What the model makes of a photo or a description. Shown for review, never saved directly."""
    is_food: bool = Field(description="False if there is no food or drink to log")
    title: str = Field(description="Short meal name, e.g. 'Chicken burrito bowl'")
    slot: Slot
    items: list[FoodItem]
    assumptions: list[str] = Field(description="What was guessed, e.g. '1 tbsp oil used in cooking'. Max 4.")
    question: str | None = Field(description="The one question whose answer would change calories most, or null")
    range_low_kcal: int
    range_high_kcal: int


class MenuPick(BaseModel):
    name: str = Field(description="Dish name as printed, without its number or price")
    why: str = Field(description="One sentence tied to the user's goal and what is left today")
    order_it_like: str = Field(description="Concrete changes to ask for, or empty string")
    grams: float
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float
    fiber_g: float
    from_menu: bool = Field(description="True only if the menu itself printed the calories")


class MenuSkip(BaseModel):
    name: str
    why: str


class MenuAdvice(BaseModel):
    is_menu: bool
    restaurant: str = Field(description="Name if visible, else the cuisine")
    summary: str = Field(description="One or two sentences: the best order and why")
    picks: list[MenuPick] = Field(description="2 to 4 best orders, best first")
    skip: list[MenuSkip] = Field(description="Up to 3 dishes that look fine but cost a lot")
    allergy_warning: str = Field(description="Dishes or ingredients to check for the user's allergies, or empty string")


class SetIn(BaseModel):
    exercise_id: str
    kind: Literal["warmup", "work"] = "work"
    weight_kg: float | None = Field(None, ge=0, le=1000)
    reps: int | None = Field(None, ge=0, le=1000)
    rir: float | None = Field(None, ge=0, le=10)
    seconds: int | None = Field(None, ge=0, le=86400)
    distance_m: float | None = Field(None, ge=0, le=1_000_000)


class WorkoutIn(BaseModel):
    date: str = Date
    started_at: str
    finished_at: str | None = None
    name: str = Field(min_length=1, max_length=120)
    program_id: str | None = None
    day_index: int | None = None
    note: str = ""
    sets: list[SetIn] = Field(max_length=200)


class PersonalRecord(BaseModel):
    exercise_id: str
    e1rm_kg: float
    previous_kg: float


class Workout(WorkoutIn):
    id: str
    volume_kg: float = 0
    records: list[PersonalRecord] = []


class PlannedExercise(BaseModel):
    exercise_id: str
    sets: int
    rep_min: int
    rep_max: int
    rir: float | None = None
    rest_sec: int = 120
    note: str = ""
    suggested_weight_kg: float | None = None
    reason: str = ""  # why this weight, in plain words
    last_sets: list[SetIn] = []
    last_date: str | None = None


class PlannedWorkout(BaseModel):
    name: str
    program_id: str | None
    program_name: str
    day_index: int
    exercises: list[PlannedExercise]


class WorkoutDraft(BaseModel):
    """A typed or dictated workout turned into sets."""
    name: str
    sets: list[SetIn]
    unmatched: list[str] = Field(description="Exercises mentioned that are not in the exercise list")


class ProgramExerciseIn(BaseModel):
    exercise_id: str = Field(min_length=1, max_length=60)
    sets: int = Field(ge=1, le=10)
    rep_min: int = Field(ge=1, le=100)
    rep_max: int = Field(ge=1, le=100)
    rir: float | None = Field(None, ge=0, le=5)
    rest_sec: int = Field(120, ge=15, le=600)
    note: str = Field("", max_length=200)


class ProgramDayIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    exercises: list[ProgramExerciseIn] = Field(min_length=1, max_length=15)


class ProgramIn(BaseModel):
    """A program the user wrote. Built-in programs live in knowledge/structured/programs.json."""
    name: str = Field(min_length=1, max_length=80)
    schedule: str = Field("", max_length=80)
    days: list[ProgramDayIn] = Field(min_length=1, max_length=7)


class DraftExercise(BaseModel):
    exercise_id: str
    sets: int
    rep_min: int
    rep_max: int
    rest_sec: int | None = Field(None, description="Only if the text gives a rest time")


class DraftDay(BaseModel):
    name: str = Field(description='Short, e.g. "Push A" or "Monday"')
    exercises: list[DraftExercise]


class ProgramDraft(BaseModel):
    """A typed or pasted program turned into days. The server checks it before the app shows it."""
    name: str
    days: list[DraftDay]
    unmatched: list[str] = Field(description="Exercises mentioned that are not in the exercise list")


class CustomExercise(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    primary: list[str] = []
    equipment: list[str] = []
    tracking: Literal["weight_reps", "reps", "bodyweight_reps", "time", "distance_time"] = "weight_reps"


class WeightIn(BaseModel):
    kg: float = Field(ge=30, le=350)
    body_fat_pct: float | None = Field(None, ge=3, le=60)


class Metric(BaseModel):
    date: str = Date
    source: str = Field("manual", pattern=r"^[a-z_]{1,30}$")
    metric: str = Field(pattern=r"^[a-z0-9_]{1,40}$")
    value: float
    unit: str = ""


class StackIn(BaseModel):
    dose: str = ""
    timing: str = ""


class Citation(BaseModel):
    n: int
    doc: str  # "supplements/creatine"
    title: str
    section: str
    sources: list[str]  # formatted source lines, most with a PMID


class FoodAction(BaseModel):
    title: str
    slot: Slot
    items: list[FoodItem]
    yesterday: bool = Field(False, description="True only if they say it was eaten yesterday, e.g. 'last night' said in the morning")
    replaces: str | None = Field(None, description="Id of the meal in MEALS ALREADY LOGGED that this corrects, else null")


class CoachReply(BaseModel):
    reply: str = Field(description='Markdown. One to three short sentences, under about 40 words; exactly "Done." if they only logged '
                                   'food or weight. Cite evidence as [1], [2] using the numbered excerpts only.')
    log_food: FoodAction | None = Field(description="Set only when the user says they ate or drank something; else null")
    log_weight_kg: float | None = Field(description="Set only when the user reports what they weigh now, not a goal or past weight; else null")
    remember: list[str] = Field(description="New durable facts about the user worth keeping, third person, usually empty")


class QueryPlan(BaseModel):
    queries: list[str] = Field(description="0 to 4 short search queries for the knowledge base")


class ChatMessage(BaseModel):
    id: int
    role: Literal["user", "assistant"]
    content: str
    citations: list[Citation] = []
    # What the coach saved, as it is now: {"type": "meal", id, date, slot, title, kcal, protein_g, carbs_g, fat_g} or
    # {"type": "meal", id, "removed": true}; {"type": "sent", id} is the `meal_id` it answers; {"type": "weight", date, kg, previous_kg} plus "removed": true once it changed.
    actions: list[dict] = []
    created_at: str


class SupplementPick(BaseModel):
    supplement_id: str = Field(description="An id from the catalog")
    priority: Literal["start_now", "consider", "ask_doctor_first"]
    why: str = Field(description="One or two sentences specific to this user")


class SupplementSkip(BaseModel):
    supplement_id: str
    why: str


class SupplementPlan(BaseModel):
    summary: str
    picks: list[SupplementPick] = Field(description="Best first, at most 6")
    skip: list[SupplementSkip] = Field(description="Popular ones this user should not bother with, at most 5")
    food_first: list[str] = Field(description="Diet changes that beat a supplement for this user, at most 3")


class WeeklyReview(BaseModel):
    headline: str
    went_well: list[str]
    work_on: list[str]
    next_week: list[str] = Field(description="3 to 5 specific actions with numbers")
    nutrition: str
    training: str
    data_gaps: str = Field(description="What is missing that limits this review, or empty string")


class Recommendation(BaseModel):
    kind: Literal["setup", "workout", "food", "weight", "supplement", "recovery", "safety"]
    title: str
    detail: str
    to: Literal["programs", "train", "log_food", "supplements", "coach", "progress"] | None = None  # screen that acts on it
