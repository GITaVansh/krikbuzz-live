# Krikbuzz Live — Architecture

## System Diagram
```mermaid
flowchart LR
    Client["React + TS Client (Vercel)"] -- "REST (JWT)" --> API["FastAPI Backend (Render)"]
    Client -- "WS /ws?matchId=demo&since=seq" --> WS["WebSocket Endpoint"]
    Sim["Ball Simulator (2.5s loop)"] --> DB[("SQLite WAL / Postgres")]
    Sim --> Hub["MatchHub (in-memory / Redis Pub/Sub)"]
    Sim -- "asyncio.create_task" --> AI["AI Service (Groq / Gemini / fallback)"]
    AI --> DB
    AI --> Hub
    API --> DB
    API --> Hub
    WS <--> Hub
    WS -- "Replay seq > since" --> DB
```

## Data Model
- **users**: `id`, `email` (unique), `name`, `password_hash` (bcrypt), `role` (`fan` | `admin`), `created_at`.
- **matches**: `id` (`"demo"`), `title`, `team_a`, `team_b`, `batting_team`, `innings`, `total_overs`, `runs`, `wickets`, `legal_balls`, `last_seq`, `status`, `stats_json` (precomputed team/batter/bowler stats for `/ask`).
- **balls**: `id`, `match_id` (FK), `seq` (unique per match, strictly increasing even across innings loops), `innings`, `over_num`, `ball_in_over`, `batsman`, `bowler`, `runs`, `extras`, `extra_type`, `is_legal`, `is_wicket`, `wicket_type`, `event_label`, `commentary`.
- **predictions**: `id`, `match_id` (FK), `user_id` (FK), `innings`, `over`, `bucket` (`0-5` | `6-10` | `11+`), `points` (`10` exact, `3` adjacent, `0` otherwise), `scored_at`. Unique constraint on `(match_id, user_id, innings, over)`.
- **chat_messages**: `id`, `match_id` (FK), `user_id` (FK), `user_name`, `text`, `created_at`.

## Design Decisions & Trade-offs

### 1. Zero-Missed-Balls WebSocket Reconnect
`/ws?matchId=<id>&since=<seq>` calls `hub.subscribe(match_id)` **before** querying the DB for `seq > since`. Any delivery arriving mid-query buffers in the socket's `asyncio.Queue`. After replaying DB rows in order, queued events are flushed skipping any `ball` with `seq <= last_replayed_seq`. The React hook also deduplicates by `seq` in a `Set`.

### 2. SQLite WAL vs. Postgres
SQLite with `PRAGMA journal_mode=WAL` and `busy_timeout=5000` gives zero-ops local setup and concurrent reads during simulator writes. Trade-off: single-writer lock under heavy concurrent writes; `DATABASE_URL` swaps cleanly to Postgres + PgBouncer in production.

### 3. Grounded AI & Non-Blocking Commentary
- **Anti-hallucination `/ask`:** `/api/matches/:id/ask` passes only `matches.stats_json` as context with strict refusal rules. Without an API key (or on LLM error), a deterministic resolver answers strictly from `stats_json` and refuses weather, toss, pitch, or prediction queries.
- **Non-blocking commentary:** `simulate_and_broadcast` publishes the ball immediately, then spawns `asyncio.create_task` to generate commentary and send a separate `type: "commentary"` patch frame.

### 4. What Breaks First at 100k Fans
1. **Single-process WS hub / Python GIL** -> scale horizontally behind Redis Pub/Sub (wired behind `REDIS_URL`) or NATS/Kafka.
2. **SQLite single-writer lock** -> migrate `DATABASE_URL` to Postgres + PgBouncer and move chat rate-limit counters to Redis.
3. **Reconnect thundering herd** -> add client jitter, serve recent balls from a Redis ring buffer / edge cache, and cap replay windows.
