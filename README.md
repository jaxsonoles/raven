<img src="assets/icon.svg" width="64" height="64" alt="">

# Raven

A personal fitness, nutrition and supplement coach. Log food by photo or by
saying what you ate, photograph a menu and get told what to order, log workouts
in one tap a set, turn a weekly budget and the meals you like into a shopping
list, and ask a coach that answers from a library of fact-checked
research with citations.

Built for one person. Your data stays in a SQLite file on your own server.

## How it fits together

```
iPhone app (app/, Expo)  ──HTTPS over Tailscale──▶  server/ (FastAPI + SQLite)
                                                      ├─ knowledge/  docs → local search index
                                                      └─ Claude      claude CLI login, or an API key
```

| Path | What it is |
|---|---|
| `knowledge/docs/` | Research library. Every claim is graded and cited; `AUTHORING.md` has the rules |
| `knowledge/structured/` | Supplements, exercises, programs, foods and meal ideas as JSON; `SCHEMA.md` describes them |
| `server/raven/` | API. `body.py` calorie maths, `training.py` progression, `knowledge.py` search, `coach.py` everything that asks Claude, `shopping.py` the shopping list's amounts, packs, cost and checks, `reminders.py` the phone's reminder plan |
| `app/src/` | The app. `app/` screens, `ui/` building blocks, `api/client.ts` offline cache and write queue |
| `tools/` | Paper lookup and the checkers for citations and JSON |
| `docs/` | TestFlight steps, WHOOP integration notes, product research |

## Run it

```sh
# once
mkdir -p ~/.config/raven && cp server/.env.example ~/.config/raven/env && chmod 600 ~/.config/raven/env   # then fill it in
cd server && uv sync && cd ../app && npm install && npm run build:web && cd ..
cp server/deploy/raven.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now raven
tailscale serve --bg --https=8445 http://127.0.0.1:8960

# connect a phone: prints a link and QR code holding the access token
cd server && set -a && . ~/.config/raven/env && set +a && uv run python -m raven pair
```

`python -m raven doctor` checks the database, knowledge index and Claude login.
Backups: one copy a day for two weeks in `backups/` inside the data folder, on the same disk.

## Change it

| You changed | Then |
|---|---|
| Server code or `knowledge/` | `systemctl --user restart raven` (the search index rebuilds itself) |
| App screens, for the browser version | `npm run build:web` in `app/` |
| App screens, for the iPhone | new TestFlight build, or `eas update` once set up: `docs/testflight-setup.md` |
| `server/raven/models.py` | `npm run types` in `app/` |

## Checks

```sh
cd server && uv run pytest -q && uv run python evals/retrieval.py   # no model calls
cd app && npm run typecheck && npm test
python3 tools/check_docs.py && python3 tools/check_structured.py    # cited papers exist and match
```

## Claude: subscription or API key

`RAVEN_BRAIN=cli` uses the `claude` login on the server and shares its usage
limits. That is for you alone. If anyone else uses the app, switch to
`RAVEN_BRAIN=api` with an Anthropic API key. Sources are in `docs/testflight-setup.md`.

## Adding WHOOP later

`PUT /api/metrics` already stores any daily number from any source, the Progress
screen charts whatever is there, and the coach reads it. What's left is the WHOOP
login and a job that copies recovery, sleep and strain in: `docs/whoop-integration.md`.
