import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.config import settings
from app.models import Match, User
from app.simulator import DEMO_MATCH_ID, empty_stats


def seed_initial_data(db: Session) -> None:
    match = db.get(Match, DEMO_MATCH_ID)
    if match is None:
        db.add(
            Match(
                id=DEMO_MATCH_ID,
                title="IND vs AUS — Live T20",
                team_a="IND",
                team_b="AUS",
                batting_team="IND",
                innings=1,
                total_overs=20,
                runs=0,
                wickets=0,
                legal_balls=0,
                last_seq=0,
                status="live",
                stats_json=json.dumps(empty_stats("IND", "AUS")),
            )
        )

    admin = db.scalar(select(User).where(User.email == settings.admin_email.lower()))
    if admin is None:
        db.add(
            User(
                email=settings.admin_email.lower(),
                name=settings.admin_name,
                password_hash=hash_password(settings.admin_password),
                role="admin",
            )
        )

    db.commit()
