# Krikbuzz Live

Real-time live cricket match centre with WebSocket replay, over-run predictions, moderated fan chat, and grounded AI commentary/Q&A.

## Live Links
- Frontend: https://krikbuzz-live-wine.vercel.app
- Backend API: https://krikbuzz-live-zqz1.onrender.com (Health: `/api/health`, Docs: `/docs`)

## Feature Status
- Auth (signup/login, JWT bearer, `fan`/`admin` RBAC): Complete
- Always-live ball simulator (`demo`, <=3s loop, legal-ball overs): Complete
- WebSocket zero-missed-balls replay (`?since=<seq>`): Complete
- Predictions locking, auto-scoring (`10`/`3`/`0`), leaderboard: Complete
- Fan chat with sliding-window rate limit (`429`) and moderation (`422`): Complete
- Non-blocking AI commentary + grounded `/ask` with offline fallback: Complete
- Automated Pytest suite + 50-client WS load test script: Complete

## Test Logins
- **Admin** (for `POST /api/matches/demo/simulate` / Simulate ball button): `admin@krikbuzz.live` / `admin1234` (local default; override with `ADMIN_PASSWORD` in `.env` or hosting env vars).
- **Fan**: register any account via **Sign in -> New here?**.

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

See `backend/.env.example` for all environment variables (`DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`, `SIM_ENABLED`, `SIM_INTERVAL_SECONDS`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, optional `GROQ_API_KEY`, `GEMINI_API_KEY`, `REDIS_URL`).

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/ws` directly to `http://127.0.0.1:8000`.

### 3. Tests & Load Test
```powershell
cd backend
pytest -v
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

## AI Usage Log
Used AI assistance to scaffold the initial FastAPI/React boilerplate, draft tests and `ARCHITECTURE.md`, and refine the broadcast-style frontend layout. Verified locally with `pytest`, `ws_load_test.py`, `npm run build`, and live Render/Vercel testing; resolved Python 3.9 vs 3.12 venv wheel issues, added `vite-env.d.ts`, configured Render `CORS_ORIGINS`, and fixed the current-innings loop scoping bug (`currentInningsBalls`).
