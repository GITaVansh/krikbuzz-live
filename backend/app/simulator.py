import asyncio
import json
import logging
import random
from typing import Any

from sqlalchemy.orm import Session

from app.config import settings
from app.db import SessionLocal
from app.hub import hub
from app.models import Ball, Match
from app.scoring import overs_string, run_rate, score_completed_over

logger = logging.getLogger("krikbuzz.simulator")

DEMO_MATCH_ID = "demo"

BATTERS = [
    "R. Sharma",
    "S. Gill",
    "V. Kohli",
    "S. Iyer",
    "K. L. Rahul",
    "H. Pandya",
    "R. Jadeja",
    "A. Patel",
    "J. Bumrah",
    "M. Shami",
    "K. Yadav",
]

BOWLERS = [
    "M. Starc",
    "P. Cummins",
    "J. Hazlewood",
    "A. Zampa",
    "G. Maxwell",
    "M. Marsh",
]

WICKET_TYPES = ["caught", "bowled", "lbw", "caught behind"]

# (runs_off_bat, extras, extra_type, is_legal, is_wicket, weight)
OUTCOMES = [
    (0, 0, None, True, False, 26),
    (1, 0, None, True, False, 30),
    (2, 0, None, True, False, 10),
    (3, 0, None, True, False, 2),
    (4, 0, None, True, False, 12),
    (6, 0, None, True, False, 6),
    (0, 1, "wide", False, False, 5),
    (0, 1, "noball", False, False, 2),
    (0, 0, None, True, True, 7),
]


def empty_stats(team_a: str = "IND", team_b: str = "AUS") -> dict[str, Any]:
    return {
        "team": {
            "batting_team": team_a,
            "bowling_team": team_b,
            "runs": 0,
            "wickets": 0,
            "legal_balls": 0,
            "overs": "0.0",
            "run_rate": 0.0,
            "extras": 0,
            "fours": 0,
            "sixes": 0,
            "wides": 0,
            "noballs": 0,
        },
        "batters": {
            BATTERS[0]: {"runs": 0, "balls": 0, "fours": 0, "sixes": 0, "out": False, "strike_rate": 0.0},
            BATTERS[1]: {"runs": 0, "balls": 0, "fours": 0, "sixes": 0, "out": False, "strike_rate": 0.0},
        },
        "bowlers": {
            BOWLERS[0]: {"runs": 0, "balls": 0, "wickets": 0, "wides": 0, "noballs": 0, "economy": 0.0},
        },
        "current_striker": BATTERS[0],
        "current_non_striker": BATTERS[1],
        "current_bowler": BOWLERS[0],
        "next_batter_index": 2,
        "bowler_index": 0,
    }


def load_stats(match: Match) -> dict[str, Any]:
    try:
        parsed = json.loads(match.stats_json or "{}")
    except json.JSONDecodeError:
        parsed = {}
    if not parsed or "team" not in parsed:
        return empty_stats(match.team_a, match.team_b)
    return parsed


def _pick_outcome() -> tuple[int, int, str | None, bool, bool]:
    weights = [o[5] for o in OUTCOMES]
    chosen = random.choices(OUTCOMES, weights=weights, k=1)[0]
    return chosen[0], chosen[1], chosen[2], chosen[3], chosen[4]


def _event_label(runs: int, extras: int, extra_type: str | None, is_wicket: bool) -> str:
    if is_wicket:
        return "W"
    if extra_type == "wide":
        return f"{extras}wd"
    if extra_type == "noball":
        return f"{extras}nb"
    return str(runs)


def serialize_ball(ball: Ball, match: Match) -> dict[str, Any]:
    return {
        "type": "ball",
        "id": ball.id,
        "match_id": ball.match_id,
        "seq": ball.seq,
        "innings": ball.innings,
        "over": ball.over_num,
        "over_num": ball.over_num,
        "ball_in_over": ball.ball_in_over,
        "batsman": ball.batsman,
        "bowler": ball.bowler,
        "runs": ball.runs,
        "extras": ball.extras,
        "extra_type": ball.extra_type,
        "is_legal": ball.is_legal,
        "is_wicket": ball.is_wicket,
        "wicket_type": ball.wicket_type,
        "event_label": ball.event_label,
        "commentary": ball.commentary,
        "created_at": ball.created_at.isoformat() if ball.created_at else None,
        "scoreboard": {
            "match_id": match.id,
            "innings": match.innings,
            "batting_team": match.batting_team,
            "runs": match.runs,
            "wickets": match.wickets,
            "legal_balls": match.legal_balls,
            "overs": overs_string(match.legal_balls),
            "run_rate": run_rate(match.runs, match.legal_balls),
            "last_seq": match.last_seq,
        },
    }


def serialize_match(match: Match) -> dict[str, Any]:
    return {
        "id": match.id,
        "title": match.title,
        "team_a": match.team_a,
        "team_b": match.team_b,
        "batting_team": match.batting_team,
        "innings": match.innings,
        "total_overs": match.total_overs,
        "runs": match.runs,
        "wickets": match.wickets,
        "legal_balls": match.legal_balls,
        "overs": overs_string(match.legal_balls),
        "run_rate": run_rate(match.runs, match.legal_balls),
        "last_seq": match.last_seq,
        "status": match.status,
        "stats": load_stats(match),
    }


def record_next_ball(db: Session, match_id: str = DEMO_MATCH_ID) -> tuple[Ball, dict[str, Any], list[dict[str, Any]]]:
    match = db.get(Match, match_id)
    if match is None:
        raise ValueError(f"Match '{match_id}' not found")

    stats = load_stats(match)

    # Loop cleanly back to 0.0 when an innings completes, keeping seq strictly increasing.
    if match.legal_balls >= match.total_overs * 6 or match.wickets >= 10:
        next_innings = 2 if match.innings == 1 else 1
        match.innings = next_innings
        match.batting_team = match.team_b if next_innings == 2 else match.team_a
        bowling_team = match.team_a if next_innings == 2 else match.team_b
        match.runs = 0
        match.wickets = 0
        match.legal_balls = 0
        stats = empty_stats(match.batting_team, bowling_team)

    striker = stats.get("current_striker", BATTERS[0])
    non_striker = stats.get("current_non_striker", BATTERS[1])
    bowler = stats.get("current_bowler", BOWLERS[0])

    runs, extras, extra_type, is_legal, is_wicket = _pick_outcome()
    wicket_type = random.choice(WICKET_TYPES) if is_wicket else None
    event_label = _event_label(runs, extras, extra_type, is_wicket)

    over_num = (match.legal_balls // 6) + 1
    next_legal_balls = match.legal_balls + (1 if is_legal else 0)
    ball_in_over = ((match.legal_balls % 6) + 1) if is_legal else (match.legal_balls % 6)

    match.runs += runs + extras
    if is_wicket:
        match.wickets += 1
    match.legal_balls = next_legal_balls
    match.last_seq += 1

    ball = Ball(
        match_id=match.id,
        seq=match.last_seq,
        innings=match.innings,
        over_num=over_num,
        ball_in_over=ball_in_over,
        batsman=striker,
        bowler=bowler,
        runs=runs,
        extras=extras,
        extra_type=extra_type,
        is_legal=is_legal,
        is_wicket=is_wicket,
        wicket_type=wicket_type,
        event_label=event_label,
    )
    db.add(ball)

    # Update aggregated batter/bowler/team stats stored in matches.stats_json.
    batter_stats = stats.setdefault("batters", {}).setdefault(
        striker, {"runs": 0, "balls": 0, "fours": 0, "sixes": 0, "out": False, "strike_rate": 0.0}
    )
    batter_stats["runs"] += runs
    if extra_type != "wide":
        batter_stats["balls"] += 1
    if runs == 4:
        batter_stats["fours"] += 1
    if runs == 6:
        batter_stats["sixes"] += 1
    if is_wicket:
        batter_stats["out"] = True
    batter_stats["strike_rate"] = (
        round((batter_stats["runs"] / batter_stats["balls"]) * 100, 1)
        if batter_stats["balls"] > 0
        else 0.0
    )

    bowler_stats = stats.setdefault("bowlers", {}).setdefault(
        bowler, {"runs": 0, "balls": 0, "wickets": 0, "wides": 0, "noballs": 0, "economy": 0.0}
    )
    bowler_stats["runs"] += runs + extras
    if is_legal:
        bowler_stats["balls"] += 1
    if is_wicket:
        bowler_stats["wickets"] += 1
    if extra_type == "wide":
        bowler_stats["wides"] += 1
    if extra_type == "noball":
        bowler_stats["noballs"] += 1
    bowler_stats["economy"] = (
        round(bowler_stats["runs"] / (bowler_stats["balls"] / 6.0), 2)
        if bowler_stats["balls"] > 0
        else 0.0
    )

    team_stats = stats.setdefault("team", {})
    team_stats.update(
        {
            "batting_team": match.batting_team,
            "bowling_team": match.team_b if match.batting_team == match.team_a else match.team_a,
            "runs": match.runs,
            "wickets": match.wickets,
            "legal_balls": match.legal_balls,
            "overs": overs_string(match.legal_balls),
            "run_rate": run_rate(match.runs, match.legal_balls),
            "extras": int(team_stats.get("extras", 0)) + extras,
            "fours": int(team_stats.get("fours", 0)) + (1 if runs == 4 else 0),
            "sixes": int(team_stats.get("sixes", 0)) + (1 if runs == 6 else 0),
            "wides": int(team_stats.get("wides", 0)) + (1 if extra_type == "wide" else 0),
            "noballs": int(team_stats.get("noballs", 0)) + (1 if extra_type == "noball" else 0),
        }
    )

    if is_wicket:
        next_idx = int(stats.get("next_batter_index", 2))
        if next_idx < len(BATTERS):
            striker = BATTERS[next_idx]
            stats["next_batter_index"] = next_idx + 1
            stats["batters"].setdefault(
                striker,
                {"runs": 0, "balls": 0, "fours": 0, "sixes": 0, "out": False, "strike_rate": 0.0},
            )
    elif runs % 2 == 1:
        striker, non_striker = non_striker, striker

    over_completed = is_legal and (match.legal_balls % 6 == 0)
    if over_completed:
        striker, non_striker = non_striker, striker
        b_idx = (int(stats.get("bowler_index", 0)) + 1) % len(BOWLERS)
        stats["bowler_index"] = b_idx
        bowler = BOWLERS[b_idx]
        stats["bowlers"].setdefault(
            bowler,
            {"runs": 0, "balls": 0, "wickets": 0, "wides": 0, "noballs": 0, "economy": 0.0},
        )

    stats["current_striker"] = striker
    stats["current_non_striker"] = non_striker
    stats["current_bowler"] = bowler
    match.stats_json = json.dumps(stats)

    db.flush()

    scored_events: list[dict[str, Any]] = []
    if over_completed:
        scored_events = score_completed_over(db, match.id, match.innings, over_num)

    db.commit()
    db.refresh(ball)
    db.refresh(match)

    payload = serialize_ball(ball, match)
    return ball, payload, scored_events


async def emit_commentary_async(ball_id: int, match_id: str, ball_payload: dict[str, Any]) -> None:
    from app.ai import generate_commentary

    try:
        line = await generate_commentary(ball_payload)
        db = SessionLocal()
        try:
            db_ball = db.get(Ball, ball_id)
            if db_ball is not None:
                db_ball.commentary = line
                db.commit()
        finally:
            db.close()

        await hub.publish(
            match_id,
            {
                "type": "commentary",
                "match_id": match_id,
                "seq": ball_payload["seq"],
                "commentary": line,
            },
        )
    except Exception as exc:
        logger.warning("Commentary generation skipped for seq=%s: %s", ball_payload.get("seq"), exc)


async def simulate_and_broadcast(match_id: str = DEMO_MATCH_ID) -> dict[str, Any]:
    db = SessionLocal()
    try:
        ball, payload, scored = record_next_ball(db, match_id)
    finally:
        db.close()

    # Publish the ball immediately before kicking off async AI commentary.
    await hub.publish(match_id, payload)

    if scored:
        await hub.publish(
            match_id,
            {
                "type": "over_scored",
                "match_id": match_id,
                "scores": scored,
            },
        )

    asyncio.create_task(emit_commentary_async(ball.id, match_id, payload))
    return payload


async def run_simulator_loop(stop_event: asyncio.Event) -> None:
    interval = min(max(settings.sim_interval_seconds, 0.5), 3.0)
    logger.info("Starting live simulator loop for '%s' every %.2fs", DEMO_MATCH_ID, interval)
    while not stop_event.is_set():
        try:
            await simulate_and_broadcast(DEMO_MATCH_ID)
        except Exception as exc:
            logger.exception("Simulator tick failed: %s", exc)
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
        except asyncio.TimeoutError:
            continue
