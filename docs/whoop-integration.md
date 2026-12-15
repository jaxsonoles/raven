# WHOOP integration: pulling data into a single-user app

How Raven (one user, its own backend) should read WHOOP data. Everything below was
checked against WHOOP's official developer docs on 2026-12-15. Each claim links to
its source. Where WHOOP's docs say nothing, this doc says so and doesn't guess.

## 1. Requirements and limits that shape the design

- **Membership.** WHOOP says "You must have a WHOOP membership to develop an app on
  the Developer Platform" ([Overview](https://developer.whoop.com/docs/developing/overview)).
  The FAQ adds that all developers must have a WHOOP device, which requires a
  membership. API access itself is currently free
  ([FAQ](https://developer.whoop.com/docs/developing/support)).
- **Login.** The Developer Dashboard signs you in with your normal WHOOP account
  via id.whoop.com ([Getting started](https://developer.whoop.com/docs/developing/getting-started)).
- **App limit.** Up to 5 apps. More can be requested from the dashboard
  ("Open Request" > "App limit increase")
  ([Getting started](https://developer.whoop.com/docs/developing/getting-started)).
- **User limit / approval.** New apps start in the **Sandbox** tier, which allows
  **10 connected members** and needs no review. Higher tiers are Build (100),
  Growth (1,000), Scale (5,000) and Production (unlimited). You can only request the
  next tier up, and only once 50% of your current tier's limit is connected. Review is
  manual, and contacting WHOOP staff outside the dashboard is prohibited
  ([App approval](https://developer.whoop.com/docs/developing/app-approval)).
  **For a single-user app, Sandbox is enough: no approval is needed.**
- **Not available.** Continuous (beat-by-beat or minute-level) heart rate is not
  exposed by the API ([FAQ](https://developer.whoop.com/docs/developing/support)).
  Raven gets daily and per-activity summaries only.

## 2. API version

- **Current version: v2.** It launched 2025-07-01. v1 webhooks stopped being published
  on 2025-11-01. The latest change, on 2026-09-23, added `step_count` to cycles
  ([Changelog](https://developer.whoop.com/docs/api-changelog)).
- **Base URL:** `https://api.prod.whoop.com/developer`
  ([API reference](https://developer.whoop.com/api)).
- The only v1 path still documented is `GET /v1/activity-mapping/{activityV1Id}`,
  which maps old v1 integer IDs to v2 UUIDs. In v2, sleep and workout IDs are UUID
  strings (with `v1_id` kept for reference), but **cycle IDs are still int64**
  ([API reference](https://developer.whoop.com/api)).
- Build against v2 only.

## 3. OAuth 2.0

### URLs
| Purpose | URL |
|---|---|
| Authorize | `https://api.prod.whoop.com/oauth/oauth2/auth` |
| Token (code exchange and refresh) | `https://api.prod.whoop.com/oauth/oauth2/token` |
| Revoke | `DELETE https://api.prod.whoop.com/developer/v2/user/access` |

Sources: [OAuth](https://developer.whoop.com/docs/developing/oauth),
[API reference](https://developer.whoop.com/api).

### Scopes
From the API reference's Authentication section ([API reference](https://developer.whoop.com/api)):

| Scope | Grants |
|---|---|
| `read:recovery` | Recovery score, HRV, resting heart rate |
| `read:cycles` | Day strain, average heart rate, step count per cycle |
| `read:workout` | Workout strain, heart rate, zones |
| `read:sleep` | Sleep performance and stage durations |
| `read:profile` | Name and email |
| `read:body_measurement` | Height, weight, max heart rate |
| `offline` | **Required to get a refresh token** ([OAuth](https://developer.whoop.com/docs/developing/oauth)) |

The scopes have to be selected when the app is created
([Getting started](https://developer.whoop.com/docs/developing/getting-started)).
Raven should request
`offline read:recovery read:cycles read:sleep read:workout read:body_measurement`.
Add `read:profile` only if it needs the name or email.

### Flow
1. Send the user to the authorize URL with `client_id`, `redirect_uri`, `scope` and
   `state`. WHOOP requires `state` to be **8 characters** if you generate it yourself.
   It is returned unchanged so you can check it against CSRF
   ([OAuth](https://developer.whoop.com/docs/developing/oauth)).
   WHOOP's page does not list `response_type` or the scope separator. Use the
   standard OAuth 2.0 authorization-code values (`response_type=code`, scopes
   separated by spaces) as defined in [RFC 6749 §4.1](https://www.rfc-editor.org/rfc/rfc6749#section-4.1).
   WHOOP's own tutorial uses `passport-oauth2`, which sends these values
   ([Passport tutorial](https://developer.whoop.com/docs/tutorials/access-token-passport)).
2. The user logs in and approves the scopes. WHOOP redirects to your `redirect_uri`
   with a `code`.
3. The backend exchanges the code at the token URL for an `access_token`, plus a
   `refresh_token` if `offline` was granted
   ([OAuth](https://developer.whoop.com/docs/developing/oauth)).
4. Call the API with `Authorization: Bearer <access_token>`. An expired or invalid
   token returns 401 ([OAuth](https://developer.whoop.com/docs/developing/oauth)).

Keep the client secret on the server only
([Getting started](https://developer.whoop.com/docs/developing/getting-started)).

### Refresh tokens
- Access tokens are short-lived. `expires_in` is in seconds, and the documented
  example is `3600` (one hour).
- Refresh with `POST` to the token URL, sending `grant_type=refresh_token`,
  `refresh_token`, `client_id`, `client_secret` and `scope=offline`. The response
  contains `access_token`, `expires_in`, `refresh_token`, `scope` and
  `token_type` (`bearer`).
- **Refresh tokens rotate.** Each refresh invalidates the previous tokens, so store the
  new refresh token before you do anything else. If two refreshes run at the same time,
  the second fails. WHOOP recommends refreshing from one recurring background job.
  All of the above: [OAuth](https://developer.whoop.com/docs/developing/oauth).
- Raven: keep a single refresh path behind a DB row lock or mutex, and persist the
  token pair in one transaction.

### Redirect URI rules
- Every app needs at least one redirect URI, and you may register several. The
  `redirect_uri` sent in the request must **match** a value registered in the Developer
  Dashboard ([Getting started](https://developer.whoop.com/docs/developing/getting-started)).
- WHOOP's examples include both HTTPS and custom-scheme URIs:
  `https://whoop.com/example/redirect` and `whoop://example/redirect`
  ([OAuth](https://developer.whoop.com/docs/developing/oauth)).
- WHOOP does not document whether `http://localhost` is accepted. Register an HTTPS
  callback on Raven's backend, and test any localhost URI in the dashboard before
  relying on it.

### Revocation
`DELETE /v2/user/access` revokes the user's token and stops webhooks for that user
([API reference](https://developer.whoop.com/api),
[OAuth](https://developer.whoop.com/docs/developing/oauth)).
Call it when the user disconnects WHOOP in Raven.

## 4. Endpoints

All paths are relative to `https://api.prod.whoop.com/developer`
([API reference](https://developer.whoop.com/api)).

| Data | Method and path | Scope |
|---|---|---|
| Cycles (list) | `GET /v2/cycle` | `read:cycles` |
| Cycle | `GET /v2/cycle/{cycleId}` | `read:cycles` |
| Sleep for a cycle | `GET /v2/cycle/{cycleId}/sleep` | none listed (use `read:sleep`) |
| Recovery (list) | `GET /v2/recovery` | `read:recovery` |
| Recovery for a cycle | `GET /v2/cycle/{cycleId}/recovery` | `read:recovery` |
| Sleep (list) | `GET /v2/activity/sleep` | `read:sleep` |
| Sleep | `GET /v2/activity/sleep/{sleepId}` | `read:sleep` |
| Workouts (list) | `GET /v2/activity/workout` | `read:workout` |
| Workout | `GET /v2/activity/workout/{workoutId}` | `read:workout` |
| Body measurement | `GET /v2/user/measurement/body` | `read:body_measurement` |
| Basic profile | `GET /v2/user/profile/basic` | `read:profile` |
| Revoke | `DELETE /v2/user/access` | — |

**Pagination** applies to the cycle, recovery, sleep and workout collections. The
parameters are `limit` (default 10, **max 25**), `start` (inclusive, ISO date-time),
`end` (exclusive, default now) and `nextToken`. Responses return `{ "records": [...],
"next_token": "..." }` ([API reference](https://developer.whoop.com/api)).
Timestamps in the examples are ISO 8601 UTC with milliseconds, such as
`2022-04-24T02:25:44.774Z` ([API reference](https://developer.whoop.com/api)).

**`score_state`** is `SCORED`, `PENDING_SCORE` or `UNSCORABLE`. The `score` object
is present only when the state is `SCORED`
([Recovery](https://developer.whoop.com/docs/developing/user-data/recovery),
[Cycle](https://developer.whoop.com/docs/developing/user-data/cycle),
[Sleep](https://developer.whoop.com/docs/developing/user-data/sleep)).
Treat `PENDING_SCORE` as "fetch again later".

## 5. JSON fields

Field names come from the v2 schemas in the [API reference](https://developer.whoop.com/api).
WHOOP's schemas give almost no units. Units marked *(inferred)* come from the field
name or example values and are not documented.

### Recovery
```
cycle_id (int64), sleep_id (uuid), user_id, created_at, updated_at, score_state,
score: {
  user_calibrating (bool),
  recovery_score,            // example 44 (%)
  resting_heart_rate,        // bpm (inferred)
  hrv_rmssd_milli,           // RMSSD in ms (inferred from name)
  spo2_percentage,
  skin_temp_celsius
}
```
- WHOOP calculates recovery when the user wakes up. `cycle_id` ties it to the day and
  `sleep_id` ties it to the sleep that produced it
  ([Recovery](https://developer.whoop.com/docs/developing/user-data/recovery)).
- SpO2 and skin temperature are described as measured "for 4.0 members", so they may
  be null on older hardware
  ([Recovery](https://developer.whoop.com/docs/developing/user-data/recovery)).

### Sleep
```
id (uuid), cycle_id, v1_id, user_id, created_at, updated_at,
start, end, timezone_offset, nap (bool), score_state,
score: {
  stage_summary: {
    total_in_bed_time_milli, total_awake_time_milli, total_no_data_time_milli,
    total_light_sleep_time_milli, total_slow_wave_sleep_time_milli,
    total_rem_sleep_time_milli, sleep_cycle_count, disturbance_count
  },
  sleep_needed: {
    baseline_milli, need_from_sleep_debt_milli,
    need_from_recent_strain_milli, need_from_recent_nap_milli
  },
  respiratory_rate,                 // breaths/min (inferred; example 16.1)
  sleep_performance_percentage,
  sleep_consistency_percentage,
  sleep_efficiency_percentage
}
```
- `nap` is true for naps
  ([Sleep](https://developer.whoop.com/docs/developing/user-data/sleep)). For the
  nightly sleep, take the `nap = false` record for the cycle, or call
  `GET /v2/cycle/{cycleId}/sleep`, which "Get[s] the sleep for the specified cycle ID"
  ([API reference](https://developer.whoop.com/api)).
- The `_milli` fields are milliseconds *(inferred)*. Total sleep time =
  light + slow-wave + REM.

### Cycle (day strain)
```
id (int64), user_id, created_at, updated_at, start, end (absent = current cycle),
timezone_offset ("+hh:mm" | "-hh:mm" | "Z"), score_state,
step_count (int | null),
score: { strain, kilojoule, average_heart_rate, max_heart_rate }
```
- A cycle is WHOOP's physiological day, running from sleep to sleep, not midnight to
  midnight. If `end` is absent, the cycle is still in progress. `step_count` counts
  steps so far in the current cycle and is null when there is no step data
  ([Cycle](https://developer.whoop.com/docs/developing/user-data/cycle),
  [Changelog](https://developer.whoop.com/docs/api-changelog)).
- Strain runs from 0 to 21 on a nonlinear scale
  ([WHOOP: How does Strain work](https://www.whoop.com/us/en/thelocker/how-does-whoop-strain-work-101/)).
  `kilojoule` is energy expenditure, and the docs give no definition. Divide by 4.184
  for kcal.

### Workout
```
id (uuid), v1_id, user_id, created_at, updated_at, start, end, timezone_offset,
sport_name, sport_id, score_state,
score: {
  strain, average_heart_rate, max_heart_rate, kilojoule, percent_recorded,
  distance_meter, altitude_gain_meter, altitude_change_meter,
  zone_durations: { zone_zero_milli, zone_one_milli, zone_two_milli,
                    zone_three_milli, zone_four_milli, zone_five_milli }
}
```
Source: [API reference](https://developer.whoop.com/api).

### Body measurement and profile
```
body:    { height_meter, weight_kilogram, max_heart_rate }
profile: { user_id, email, first_name, last_name }
```
Source: [API reference](https://developer.whoop.com/api).

## 6. Webhooks

- **Configure:** add an HTTPS URL in the app's Webhooks section of the Developer
  Dashboard and choose model version v2
  ([Webhooks](https://developer.whoop.com/docs/developing/webhooks)).
- **Events:** `workout.updated`, `workout.deleted`, `sleep.updated`,
  `sleep.deleted`, `recovery.updated`, `recovery.deleted`. New records arrive as
  `*.updated`. There is **no cycle webhook**, so poll cycles yourself.
- **Payload:** `{ "user_id": int64, "id": uuid, "type": "...", "trace_id": "..." }`.
  In v2, the `id` on a recovery event is the **sleep UUID**, not the cycle ID. Use
  `trace_id` to drop duplicate deliveries.
- **Signature check:** read the `X-WHOOP-Signature` and
  `X-WHOOP-Signature-Timestamp` (epoch milliseconds) headers. Compute
  `base64(HMAC_SHA256(key = client_secret, msg = timestamp + raw_body))` and compare
  it with the signature header. Drop the request if they differ.
- **Delivery:** return a 2xx within about a second for every event, including types
  Raven ignores, and do the real work asynchronously. Failed deliveries (non-2xx or
  timeout) are retried five times over about an hour. Webhooks can still be missed,
  so run a reconciliation job.

All of the above: [Webhooks](https://developer.whoop.com/docs/developing/webhooks).

```python
import base64, hashlib, hmac
def whoop_sig_ok(raw_body: bytes, ts: str, sig: str, secret: str) -> bool:
    mac = hmac.new(secret.encode(), ts.encode() + raw_body, hashlib.sha256).digest()
    return hmac.compare_digest(base64.b64encode(mac).decode(), sig)
```
Verify against the raw bytes, before any JSON parsing. Also consider rejecting
timestamps that are more than a few minutes old to block replays. WHOOP does not
require this; it is a hardening choice.

## 7. Rate limits

- The default is **100 requests/minute and 10,000 requests/day** per client.
- Responses carry `X-RateLimit-Limit` (e.g. `100, 100;window=60, 10000;window=86400`),
  `X-RateLimit-Remaining` and `X-RateLimit-Reset` (seconds).
- Exceeding a limit returns **429**. Increases are requested from the dashboard
  ("Open Request" > "Rate limit increase").

All of the above: [Rate limiting](https://developer.whoop.com/docs/developing/rate-limiting).
One user who syncs a few days of data a few times a day stays far under these limits.

## 8. Recommended sync design for Raven

1. Run a single background job (for example every 30-60 minutes) that refreshes the
   token if it expires within 10 minutes. This follows WHOOP's advice to refresh from
   one recurring job.
2. Webhook handler: verify the signature, enqueue `(type, id)`, and return 204.
   The worker then fetches `/v2/activity/sleep/{id}` or `/v2/activity/workout/{id}`.
   For recovery, it fetches the sleep, then `/v2/cycle/{cycle_id}/recovery`.
3. Reconciliation: re-pull cycles, recovery, sleep and workouts for the last 7 days
   with `start`/`limit=25`/`nextToken`, then upsert. This also picks up records that
   moved from `PENDING_SCORE` to `SCORED` and the latest `step_count`.
4. Backfill once on first connect by paging backwards through history.
5. On `*.deleted` events, delete or soft-delete the matching row.

## 9. Recommended table: `daily_metrics`

Store raw provider payloads separately (e.g. a `provider_records` table keyed by
`(source, record_type, source_record_id)` holding JSON). Then derive one normalized row
per **user × local date × source**, so WHOOP, Apple Health and others sit side by side
and the app chooses which to show.

Notes on matching the two sources:
- WHOOP gives HRV as RMSSD (`hrv_rmssd_milli`)
  ([API reference](https://developer.whoop.com/api)). Apple Health's
  `heartRateVariabilitySDNN` is "the standard deviation of heartbeat intervals"
  ([Apple](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/heartratevariabilitysdnn)).
  These are different metrics, so give them separate columns and never compare them.
- WHOOP days are physiological cycles, not calendar days
  ([Cycle](https://developer.whoop.com/docs/developing/user-data/cycle)). Key the WHOOP
  row on the local date of the cycle's **end**, which is the wake-up date, and keep the
  cycle's start and end. Apple data
  ([restingHeartRate](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/restingheartrate),
  [stepCount](https://developer.apple.com/documentation/healthkit/hkquantitytypeidentifier/stepcount),
  [sleepAnalysis](https://developer.apple.com/documentation/healthkit/hkcategorytypeidentifier/sleepanalysis))
  is aggregated by calendar day in the user's time zone.

```sql
CREATE TABLE daily_metrics (
  id                     INTEGER PRIMARY KEY,
  user_id                INTEGER NOT NULL,
  date                   TEXT    NOT NULL,     -- local YYYY-MM-DD (wake date)
  source                 TEXT    NOT NULL,     -- 'whoop' | 'apple_health' | 'oura' | 'garmin' | 'manual'
  source_day_id          TEXT,                 -- WHOOP cycle id, etc.
  period_start           TEXT,                 -- UTC ISO 8601 (cycle start / local midnight)
  period_end             TEXT,                 -- NULL while day is in progress
  tz_offset              TEXT,                 -- '+hh:mm'
  score_state            TEXT,                 -- 'scored' | 'pending' | 'unscorable'

  -- readiness / recovery
  recovery_score         REAL,                 -- 0-100, vendor-specific (WHOOP recovery_score)
  resting_hr_bpm         REAL,
  hrv_rmssd_ms           REAL,                 -- WHOOP, Oura
  hrv_sdnn_ms            REAL,                 -- Apple Health
  spo2_pct               REAL,
  skin_temp_c            REAL,                 -- absolute (WHOOP); NULL if only deviation known
  skin_temp_delta_c      REAL,                 -- deviation from baseline (other sources)
  respiratory_rate_bpm   REAL,

  -- sleep (main sleep for the day; naps in their own column)
  sleep_start            TEXT,
  sleep_end              TEXT,
  time_in_bed_min        REAL,
  sleep_total_min        REAL,                 -- light + deep + REM
  sleep_light_min        REAL,
  sleep_deep_min         REAL,                 -- WHOOP slow-wave
  sleep_rem_min          REAL,
  sleep_awake_min        REAL,
  sleep_need_min         REAL,
  sleep_performance_pct  REAL,
  sleep_efficiency_pct   REAL,
  sleep_consistency_pct  REAL,
  disturbances           INTEGER,
  nap_total_min          REAL,

  -- load / activity
  strain                 REAL,                 -- WHOOP 0-21; NULL for others
  energy_kcal            REAL,                 -- WHOOP: kilojoule / 4.184; meaning set by energy_basis
  energy_basis           TEXT,                 -- 'total' | 'active'
  avg_hr_bpm             REAL,
  max_hr_bpm             REAL,
  steps                  INTEGER,
  workout_count          INTEGER,
  workout_minutes        REAL,

  -- body
  weight_kg              REAL,

  raw_ref                TEXT,                 -- pointer(s) into provider_records
  fetched_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  UNIQUE (user_id, date, source)
);
CREATE INDEX daily_metrics_user_date ON daily_metrics (user_id, date);
```

Workouts belong in their own `workouts` table (source, source_id, start, end, sport,
strain, avg/max HR, kJ, distance, zone durations) rather than columns here, because
there can be many per day. Store every metric in metric units, and convert to US units
only for display.
