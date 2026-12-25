from fastapi.testclient import TestClient

from app.scoring import overs_string, run_rate


def test_health_and_matches(client: TestClient) -> None:
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}

    matches = client.get("/api/matches")
    assert matches.status_code == 200
    assert any(m["id"] == "demo" for m in matches.json()["matches"])


def test_balls_since_ordering(client: TestClient, admin_headers: dict[str, str]) -> None:
    resp = client.post("/api/matches/demo/simulate", json={"count": 5}, headers=admin_headers)
    assert resp.status_code == 200

    all_balls = client.get("/api/matches/demo/balls?since=0")
    assert all_balls.status_code == 200
    seqs = [b["seq"] for b in all_balls.json()["balls"]]
    assert seqs == [1, 2, 3, 4, 5]

    missed = client.get("/api/matches/demo/balls?since=3")
    assert missed.status_code == 200
    assert [b["seq"] for b in missed.json()["balls"]] == [4, 5]


def test_overs_and_run_rate_math() -> None:
    assert overs_string(0) == "0.0"
    assert overs_string(5) == "0.5"
    assert overs_string(6) == "1.0"
    assert overs_string(14) == "2.2"
    assert run_rate(0, 0) == 0.0
    assert run_rate(18, 12) == 9.0
    assert run_rate(10, 6) == 10.0
