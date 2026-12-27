<img src="assets/icon.svg" width="64" height="64" alt="">

# Raven

A self-hosted fitness, nutrition and supplement coach. An iPhone app (Expo /
React Native, also runs in the browser) talks to a small FastAPI + SQLite
server that you run yourself. You log food by photo or by saying what you ate,
log workouts one tap per set, turn a weekly budget into a shopping list, and ask
a coach that answers from a library of cited research, with the sources one tap
away.

It was built for one person, and the data stays in a SQLite file on your own
server.

> **Not medical advice.** Raven is a personal project. It gives general fitness
> and nutrition information and is not a substitute for a doctor, dietitian or
> pharmacist. Talk to one before changing medication, or if you have a medical
> condition, are pregnant, or have a history of disordered eating.

<p>
  <img src="docs/screenshots/today.png" width="240" alt="Today screen: calories left, today's workout and the next meal">
  <img src="docs/screenshots/coach-sources.png" width="240" alt="Coach answer about creatine with its cited sources open">
  <img src="docs/screenshots/shopping.png" width="240" alt="Weekly shopping list with budget, aisles and pack sizes">
</p>

<sub>Screenshots are the web build at phone size, with a made-up demo profile and demo logs.</sub>

## Features

- **Food logging.** Photo, typed text or a restaurant menu photo. The model
  proposes items; for foods in the 394-item food table the server recomputes
  the numbers, and impossible values are dropped before anything is saved.
- **Adaptive targets.** Calorie and macro targets start from an equation, then
  follow your smoothed weight trend and logged intake.
- **Training.** 14 built-in programs and 207 exercises, prefilled sets from last
  time, rule-based progression, rest timer, and estimated 1RM charts.
- **Supplements.** A 68-item catalog graded by evidence, a daily stack with
  reminders, and interaction warnings.
- **Shopping list.** Give a weekly budget and meals you like. Claude proposes
  meals and products; the server converts units, rounds up to whole packs,
  totals the cost and checks the plan (allergies, budget, calories) before it is
  shown.
- **Coach with citations.** Questions are answered from 41 research docs in
  `knowledge/docs/`. Claims there are graded and cited (mostly PubMed IDs),
  and each answer links the sections it used.
- **Offline-tolerant app.** Reads are cached and writes are queued, with
  client-made ids so a retried write never duplicates.

## How it fits together

```
iPhone app / web build (app/)  ──HTTPS (e.g. Tailscale)──▶  server/ (FastAPI + SQLite)
                                                              ├─ knowledge/  docs → local hybrid search index
                                                              └─ Claude      `claude` CLI login, or an API key
```

- **Retrieval is hybrid.** BM25 (SQLite FTS5) catches exact names; local
  embeddings (`BAAI/bge-small-en-v1.5` via fastembed) catch meaning. The two
  rankings are merged with reciprocal rank fusion. Embeddings run on the server,
  so questions don't leave it at the search step.
- **Model output is typed.** `server/raven/brain.py` is the only code that talks
  to Claude. Every call asks for JSON matching a Pydantic model and validates it;
  callers get a typed object or an error they can show.
- **Arithmetic stays in code.** Targets, progression, shopping amounts and the
  calories of foods in the table are computed by the server. Foods outside the
  table use the model's estimate.

| Path | What it is |
|---|---|
| `knowledge/docs/` | Research library. Claims are graded and cited; `AUTHORING.md` has the rules |
| `knowledge/structured/` | Supplements, exercises, programs, foods and meal ideas as JSON; `SCHEMA.md` describes them |
| `server/raven/` | API. `body.py` calorie maths, `training.py` progression, `knowledge.py` search, `coach.py` everything that asks Claude, `shopping.py` the shopping list's amounts, packs, cost and checks, `reminders.py` the phone's reminder plan |
| `server/evals/` | Retrieval quality check |
| `app/src/` | The app. `app/` screens, `ui/` building blocks, `api/client.ts` offline cache and write queue |
| `tools/` | PubMed lookup and the checkers for citations and JSON |
| `docs/` | TestFlight setup, notes for a future WHOOP integration, screenshots |

## Run it

Needs Python 3.12+ with [uv](https://docs.astral.sh/uv/), Node 22.13+, and either
the `claude` CLI logged in or an Anthropic API key. The steps below are for a
Linux server with systemd and Tailscale; the server itself is plain
`python -m raven serve` and binds 127.0.0.1 only.

```sh
# once
mkdir -p ~/.config/raven && cp server/.env.example ~/.config/raven/env && chmod 600 ~/.config/raven/env   # then fill it in
cd server && uv sync && cd ../app && npm install && npm run build:web && cd ..
mkdir -p ~/.config/systemd/user && cp server/deploy/raven.service ~/.config/systemd/user/      # check WorkingDirectory first
systemctl --user daemon-reload && systemctl --user enable --now raven
tailscale serve --bg --https=8445 http://127.0.0.1:8960

# connect a phone: prints a link and QR code holding the access token
cd server && set -a && . ~/.config/raven/env && set +a && uv run python -m raven pair
```

`python -m raven doctor` checks the database, knowledge index and Claude login.
Backups: one copy a day for two weeks in `backups/` inside the data folder, on
the same disk.

## Change it

| You changed | Then |
|---|---|
| Server code or `knowledge/` | `systemctl --user restart raven` (the search index rebuilds itself) |
| App screens, for the browser version | `npm run build:web` in `app/` |
| App screens, for the iPhone | new TestFlight build, or `eas update` once set up: `docs/testflight-setup.md` |
| `server/raven/models.py` | `npm run types` in `app/` |

## Tests and eval

```sh
(cd server && uv run pytest -q)                  # API, maths, search, shopping; model calls are faked
(cd server && uv run python evals/retrieval.py)  # retrieval hit rate; no model calls
(cd app && npm run typecheck && npm test)        # vitest
python3 tools/check_docs.py && python3 tools/check_structured.py    # cited papers exist and match
```

The retrieval eval asks 63 plain-language questions ("does beer kill my gains")
and checks that a correct doc comes back in the top 8. Current result: 63/63 in
the top 8, 54/63 ranked first. The eval searches with the raw question; in the
app the coach first rewrites it into search queries.

## Claude: subscription or API key

`RAVEN_BRAIN=cli` uses the `claude` login on the server and shares its usage
limits. That is for you alone. If anyone else uses the app, switch to
`RAVEN_BRAIN=api` with an Anthropic API key. Sources are in
`docs/testflight-setup.md`.

## Adding WHOOP later

`PUT /api/metrics` already stores any daily number from any source, the Progress
screen charts whatever is there, and the coach reads it. What's left is the
WHOOP login and a job that copies recovery, sleep and strain in:
`docs/whoop-integration.md`.

## How it was built

Built by one developer with AI coding assistants (mostly Claude, some Gemini),
as the `Co-Authored-By` lines in the commit history show. Features went through
branches and pull requests with review-and-fix passes before merging, and the
research docs were checked against their cited papers with `tools/check_docs.py`.
