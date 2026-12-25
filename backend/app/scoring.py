from datetime import datetime, timezone

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models import Ball, Prediction, User

BUCKET_ORDER = ("0-5", "6-10", "11+")


def overs_string(legal_balls: int) -> str:
    completed_overs, balls_in_over = divmod(legal_balls, 6)
    return f"{completed_overs}.{balls_in_over}"


def run_rate(runs: int, legal_balls: int) -> float:
    if legal_balls <= 0:
        return 0.0
    return round(runs / (legal_balls / 6.0), 2)


def bucket_for_runs(runs: int) -> str:
    if runs <= 5:
        return "0-5"
    if runs <= 10:
        return "6-10"
    return "11+"


def score_prediction_bucket(predicted: str, actual: str) -> int:
    if predicted == actual:
        return 10
    p_idx = BUCKET_ORDER.index(predicted)
    a_idx = BUCKET_ORDER.index(actual)
    if abs(p_idx - a_idx) == 1:
        return 3
    return 0


def current_over_number(legal_balls: int) -> int:
    """1-based index of the over currently in progress (or about to start)."""
    return (legal_balls // 6) + 1


def score_completed_over(
    db: Session,
    match_id: str,
    innings: int,
    over_num: int,
) -> list[dict]:
    total_runs = db.scalar(
        select(func.coalesce(func.sum(Ball.runs + Ball.extras), 0)).where(
            Ball.match_id == match_id,
            Ball.innings == innings,
            Ball.over_num == over_num,
        )
    )
    actual_runs = int(total_runs or 0)
    actual_bucket = bucket_for_runs(actual_runs)

    pending = db.scalars(
        select(Prediction).where(
            Prediction.match_id == match_id,
            Prediction.innings == innings,
            Prediction.over == over_num,
            Prediction.points.is_(None),
        )
    ).all()

    if not pending:
        return []

    now = datetime.now(timezone.utc)
    results: list[dict] = []
    for pred in pending:
        pts = score_prediction_bucket(pred.bucket, actual_bucket)
        pred.points = pts
        pred.scored_at = now
        results.append(
            {
                "prediction_id": pred.id,
                "user_id": pred.user_id,
                "innings": innings,
                "over": over_num,
                "predicted": pred.bucket,
                "actual_runs": actual_runs,
                "actual_bucket": actual_bucket,
                "points": pts,
            }
        )
    return results


def get_leaderboard(db: Session, match_id: str) -> list[dict]:
    rows = db.execute(
        select(
            User.id,
            User.name,
            func.coalesce(func.sum(Prediction.points), 0).label("points"),
            func.count(Prediction.id).label("predictions"),
            func.coalesce(
                func.sum(case((Prediction.points == 10, 1), else_=0)),
                0,
            ).label("exact_hits"),
            func.coalesce(
                func.sum(case((Prediction.points == 3, 1), else_=0)),
                0,
            ).label("adjacent_hits"),
        )
        .join(Prediction, Prediction.user_id == User.id)
        .where(Prediction.match_id == match_id)
        .group_by(User.id, User.name)
    ).all()

    board = [
        {
            "user_id": int(r.id),
            "name": r.name,
            "points": int(r.points or 0),
            "predictions": int(r.predictions or 0),
            "exact_hits": int(r.exact_hits or 0),
            "adjacent_hits": int(r.adjacent_hits or 0),
        }
        for r in rows
    ]
    board.sort(key=lambda item: (-item["points"], -item["exact_hits"], item["name"].lower()))
    for idx, entry in enumerate(board, start=1):
        entry["rank"] = idx
    return board
