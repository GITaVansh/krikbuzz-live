import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import json

from fastapi import Depends, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.ai import answer_match_question, moderate_chat
from app.auth import create_access_token, get_current_user, hash_password, require_admin, verify_password
from app.config import settings
from app.db import SessionLocal, get_db, init_db
from app.hub import hub
from app.models import Ball, ChatMessage, Match, Prediction, User
from app.ratelimit import SlidingWindowRateLimiter
from app.schemas import (
    AskRequest,
    AskResponse,
    AuthResponse,
    ChatRequest,
    HealthResponse,
    LoginRequest,
    PredictionRequest,
    SignupRequest,
    SimulateRequest,
    UserOut,
)
from app.scoring import current_over_number, get_leaderboard
from app.seed import seed_initial_data
from app.simulator import load_stats, run_simulator_loop, serialize_ball, serialize_match, simulate_and_broadcast

chat_limiter = SlidingWindowRateLimiter(max_events=5, window_seconds=10.0)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    init_db()
    db = SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()

    await hub.start_redis()

    stop_event = asyncio.Event()
    sim_task: asyncio.Task[None] | None = None
    if settings.sim_enabled:
        sim_task = asyncio.create_task(run_simulator_loop(stop_event))

    try:
        yield
    finally:
        stop_event.set()
        if sim_task is not None:
            try:
                await asyncio.wait_for(sim_task, timeout=3.0)
            except asyncio.TimeoutError:
                sim_task.cancel()
        await hub.stop_redis()


app = FastAPI(title="Krikbuzz Live API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse)
def health() -> HealthResponse:
    return HealthResponse(status="ok")


@app.post("/api/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(body: SignupRequest, db: Session = Depends(get_db)) -> AuthResponse:
    email = body.email.lower().strip()
    existing = db.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered",
        )

    user = User(
        email=email,
        name=body.name.strip(),
        password_hash=hash_password(body.password),
        role="fan",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user)
    return AuthResponse(token=token, user=UserOut.model_validate(user))


@app.post("/api/auth/login", response_model=AuthResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)) -> AuthResponse:
    email = body.email.lower().strip()
    user = db.scalar(select(User).where(User.email == email))
    if user is None or not verify_password(body.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_access_token(user)
    return AuthResponse(token=token, user=UserOut.model_validate(user))


@app.get("/api/auth/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(user)


@app.get("/api/matches")
def list_matches(db: Session = Depends(get_db)) -> dict:
    matches = db.scalars(select(Match).order_by(Match.created_at.asc())).all()
    return {"matches": [serialize_match(m) for m in matches]}


@app.get("/api/matches/{match_id}/balls")
def get_match_balls(
    match_id: str,
    since: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> dict:
    match = db.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")

    balls = db.scalars(
        select(Ball)
        .where(Ball.match_id == match_id, Ball.seq > since)
        .order_by(Ball.seq.asc())
    ).all()
    return {"balls": [serialize_ball(b, match) for b in balls]}


@app.post("/api/matches/{match_id}/predictions", status_code=status.HTTP_201_CREATED)
def create_prediction(
    match_id: str,
    body: PredictionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    match = db.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")

    # Lock once the target over has started (or belongs to an earlier innings).
    if body.innings < match.innings:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Innings already completed",
        )
    if body.innings == match.innings:
        active_over = current_over_number(match.legal_balls)
        if body.over < active_over or (body.over == active_over and match.legal_balls % 6 > 0):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Over {body.over} has already started and is locked",
            )

    pred = Prediction(
        match_id=match_id,
        user_id=user.id,
        innings=body.innings,
        over=body.over,
        bucket=body.bucket,
    )
    db.add(pred)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already submitted a prediction for this over",
        ) from exc

    db.refresh(pred)
    return {
        "id": pred.id,
        "match_id": pred.match_id,
        "user_id": pred.user_id,
        "innings": pred.innings,
        "over": pred.over,
        "bucket": pred.bucket,
        "points": pred.points,
    }


@app.get("/api/matches/{match_id}/predictions/mine")
def get_my_predictions(
    match_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    preds = db.scalars(
        select(Prediction)
        .where(Prediction.match_id == match_id, Prediction.user_id == user.id)
        .order_by(Prediction.innings.desc(), Prediction.over.desc())
    ).all()
    return {
        "predictions": [
            {
                "id": p.id,
                "innings": p.innings,
                "over": p.over,
                "bucket": p.bucket,
                "points": p.points,
            }
            for p in preds
        ]
    }


@app.get("/api/matches/{match_id}/leaderboard")
def leaderboard(match_id: str, db: Session = Depends(get_db)) -> dict:
    if db.get(Match, match_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")
    return {"leaderboard": get_leaderboard(db, match_id)}


@app.get("/api/matches/{match_id}/chat")
def list_chat(match_id: str, db: Session = Depends(get_db)) -> dict:
    if db.get(Match, match_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")
    rows = db.scalars(
        select(ChatMessage)
        .where(ChatMessage.match_id == match_id)
        .order_by(ChatMessage.created_at.desc())
        .limit(50)
    ).all()
    messages = [
        {
            "type": "chat",
            "id": r.id,
            "match_id": r.match_id,
            "user_id": r.user_id,
            "user_name": r.user_name,
            "text": r.text,
            "created_at": r.created_at.isoformat(),
        }
        for r in reversed(rows)
    ]
    return {"messages": messages}


@app.post("/api/matches/{match_id}/chat", status_code=status.HTTP_201_CREATED)
async def post_chat(
    match_id: str,
    body: ChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    if db.get(Match, match_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")

    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Empty message")

    allowed, retry_after = chat_limiter.allow(f"{match_id}:{user.id}")
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded (5 msgs / 10s). Retry in {retry_after:.1f}s.",
            headers={"Retry-After": str(int(retry_after) + 1)},
        )

    is_clean, reason = await moderate_chat(text)
    if not is_clean:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=reason)

    msg = ChatMessage(
        match_id=match_id,
        user_id=user.id,
        user_name=user.name,
        text=text,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)

    event = {
        "type": "chat",
        "id": msg.id,
        "match_id": msg.match_id,
        "user_id": msg.user_id,
        "user_name": msg.user_name,
        "text": msg.text,
        "created_at": msg.created_at.isoformat(),
    }
    await hub.publish(match_id, event)
    return event


@app.post("/api/matches/{match_id}/ask", response_model=AskResponse)
async def ask_match(
    match_id: str,
    body: AskRequest,
    db: Session = Depends(get_db),
) -> AskResponse:
    match = db.get(Match, match_id)
    if match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")

    stats = load_stats(match)
    answer = await answer_match_question(body.question, stats, match.title)
    return AskResponse(answer=answer)


@app.post("/api/matches/{match_id}/simulate")
async def trigger_simulate(
    match_id: str,
    body: SimulateRequest | None = None,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict:
    if db.get(Match, match_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match not found")

    count = body.count if body else 1
    balls: list[dict] = []
    for _ in range(count):
        balls.append(await simulate_and_broadcast(match_id))
    return {"simulated": len(balls), "last_seq": balls[-1]["seq"], "balls": balls}


@app.websocket("/ws")
async def match_websocket(
    websocket: WebSocket,
    matchId: str = Query(default="demo"),
    since: int = Query(default=0, ge=0),
) -> None:
    await websocket.accept()

    # Subscribe BEFORE reading DB so balls written mid-replay sit safely in queue.
    queue = hub.subscribe(matchId)
    last_replayed_seq = since

    try:
        db = SessionLocal()
        try:
            match = db.get(Match, matchId)
            missed_balls = []
            if match is not None:
                rows = db.scalars(
                    select(Ball)
                    .where(Ball.match_id == matchId, Ball.seq > since)
                    .order_by(Ball.seq.asc())
                ).all()
                missed_balls = [serialize_ball(b, match) for b in rows]
        finally:
            db.close()

        for payload in missed_balls:
            await websocket.send_text(json.dumps(payload))
            if payload["seq"] > last_replayed_seq:
                last_replayed_seq = payload["seq"]

        # Flush any buffered live events, dropping balls already sent in DB replay.
        while not queue.empty():
            event = queue.get_nowait()
            if event.get("type") == "ball":
                ev_seq = int(event.get("seq", 0))
                if ev_seq <= last_replayed_seq:
                    continue
                last_replayed_seq = ev_seq
            await websocket.send_text(json.dumps(event))

        # Live streaming loop.
        while True:
            event = await queue.get()
            if event.get("type") == "ball":
                ev_seq = int(event.get("seq", 0))
                if ev_seq <= last_replayed_seq:
                    continue
                last_replayed_seq = ev_seq
            await websocket.send_text(json.dumps(event))
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        hub.unsubscribe(matchId, queue)
