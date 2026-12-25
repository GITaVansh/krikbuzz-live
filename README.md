# Krikbuzz Live

Real-time live cricket match centre with WebSocket replay, over-run predictions, moderated fan chat, and grounded AI commentary/Q&A.

## Stack
- Backend: Python, FastAPI, Uvicorn, SQLAlchemy 2.0, SQLite (WAL mode; swap to Postgres via `DATABASE_URL`), bcrypt + JWT, native FastAPI WebSockets, Pytest.
- Frontend: React 18, TypeScript, Vite, Tailwind CSS (mobile-first).
- AI: Groq (`llama-3.3-70b-versatile`) or Google Gemini (`gemini-2.0-flash`) with deterministic offline fallbacks when keys are unset.
- Scaling hook: Optional Redis Pub/Sub via `REDIS_URL`.

## Quick Start

### 1. Backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --port 8000
```

Seeded admin login for testing `POST /api/matches/demo/simulate`:
- Email: `admin@krikbuzz.live`
- Password: `admin1234`

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/ws` directly to `127.0.0.1:8000`.

### 3. Tests
```powershell
cd backend
pytest -v
```

### 4. 50-Client WebSocket Fan-Out Load Test
With the backend running:
```powershell
cd backend
python scripts/ws_load_test.py --clients 50
```

## API & WebSocket Contract
- `GET /api/health` -> `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` -> `{ token, user }`
- `POST /api/auth/login` `{ email, password }` -> `{ token, user }`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` -> `{ balls: [...] }`
- `WS /ws?matchId=<id>&since=<seq>` -> JSON frames with `"type": "ball"` and strictly increasing `"seq"`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`"0-5"`, `"6-10"`, `"11+"`)
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }` (5 msgs / 10s -> HTTP 429; abuse -> HTTP 422)
- `POST /api/matches/:id/ask` `{ question }` -> `{ answer }`
- `POST /api/matches/:id/simulate` (admin only -> HTTP 403 for fans)

## Architecture Notes

### Zero-Missed-Balls WebSocket Reconnect
In `backend/app/main.py` (`/ws`), each client subscribes to its live `asyncio.Queue` **before** querying the database for `seq > since`:
1. Accept socket and call `hub.subscribe(match_id)`.
2. Query DB for all balls with `seq > since` ordered ascending, and replay them tracking `last_replayed_seq`.
3. Drain any events already buffered in the queue while the DB query ran, dropping any `ball` with `seq <= last_replayed_seq`.
4. Stream live events normally, deduplicating again by `seq`.
5. On the client (`useMatchSocket.ts`), a `Set<number>` deduplicates incoming frames by `seq` and reconnects with `?since=<lastSeq>`.

### How Hallucinations Are Prevented in `/ask`
- Every ball updates a structured `stats_json` blob in `matches` (team totals, extras, boundaries, batters, bowlers).
- `/api/matches/:id/ask` passes **only** that JSON snapshot as context to the LLM with explicit refusal rules.
- Without an API key (or on LLM failure), the deterministic resolver computes answers directly from `stats_json` and explicitly refuses weather, toss, pitch, prediction, or off-match questions.

### Non-Blocking AI Commentary
`simulate_and_broadcast` publishes the ball event to all WebSocket subscribers first, then spawns `asyncio.create_task(emit_commentary_async(...))`. When commentary finishes, it persists to `balls.commentary` and broadcasts a separate `{"type": "commentary", "seq": ...}` patch frame so slow LLM responses never stall the live ball stream.

### What Breaks First at 100k Concurrent Fans
1. **Single-process in-memory queues & Python GIL**: fan-out loops and memory overhead per socket in one Uvicorn worker saturate quickly. Fix: horizontally scale WS gateway pods behind Redis Pub/Sub (or NATS/Kafka) and offload TLS + idle socket multiplexing.
2. **SQLite write lock**: WAL allows concurrent reads, but still permits one writer at a time. At 100k fans posting chat and predictions, SQLite hits `busy_timeout`. Fix: switch `DATABASE_URL` to Postgres with connection pooling (PgBouncer) and move hot chat/rate-limit counters to Redis.
3. **Thundering-herd reconnect replay**: if a deploy drops 100k sockets simultaneously, all clients hit `SELECT ... WHERE seq > since` at once. Fix: add jittered exponential backoff on clients, serve recent balls from a Redis ring buffer / CDN edge cache, and cap replay windows.
