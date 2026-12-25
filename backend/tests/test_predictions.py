from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.scoring import bucket_for_runs, score_completed_over, score_prediction_bucket


def test_bucket_scoring_rules() -> None:
    assert bucket_for_runs(0) == "0-5"
    assert bucket_for_runs(5) == "0-5"
    assert bucket_for_runs(6) == "6-10"
    assert bucket_for_runs(10) == "6-10"
    assert bucket_for_runs(11) == "11+"

    assert score_prediction_bucket("0-5", "0-5") == 10
    assert score_prediction_bucket("0-5", "6-10") == 3
    assert score_prediction_bucket("6-10", "11+") == 3
    assert score_prediction_bucket("0-5", "11+") == 0


def test_prediction_uniqueness_locking_and_scoring(
    client: TestClient,
    fan_headers: dict[str, str],
    admin_headers: dict[str, str],
) -> None:
    created = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "6-10"},
        headers=fan_headers,
    )
    assert created.status_code == 201

    dup = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "11+"},
        headers=fan_headers,
    )
    assert dup.status_code == 409

    # Simulate enough balls to guarantee at least 1 legal ball in over 1.
    client.post("/api/matches/demo/simulate", json={"count": 2}, headers=admin_headers)

    fan2_signup = client.post(
        "/api/auth/signup",
        json={"email": "fan2@example.com", "password": "password123", "name": "Fan Two"},
    )
    fan2_headers = {"Authorization": f"Bearer {fan2_signup.json()['token']}"}

    locked = client.post(
        "/api/matches/demo/predictions",
        json={"innings": 1, "over": 1, "bucket": "0-5"},
        headers=fan2_headers,
    )
    assert locked.status_code == 409

    # Advance past over 1.
    client.post("/api/matches/demo/simulate", json={"count": 12}, headers=admin_headers)

    # Ensure over 1 is scored even if not triggered earlier.
    db = SessionLocal()
    try:
        score_completed_over(db, "demo", 1, 1)
        db.commit()
    finally:
        db.close()

    board = client.get("/api/matches/demo/leaderboard")
    assert board.status_code == 200
    entries = board.json()["leaderboard"]
    assert len(entries) == 1
    assert entries[0]["name"] == "Fan One"
    assert entries[0]["points"] in (0, 3, 10)
