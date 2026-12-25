from fastapi.testclient import TestClient


def test_chat_rate_limit_and_moderation(client: TestClient, fan_headers: dict[str, str]) -> None:
    blocked = client.post(
        "/api/matches/demo/chat",
        json={"text": "You are an idiot"},
        headers=fan_headers,
    )
    assert blocked.status_code == 422

    for i in range(5):
        ok = client.post(
            "/api/matches/demo/chat",
            json={"text": f"Great shot #{i + 1}!"},
            headers=fan_headers,
        )
        assert ok.status_code == 201

    limited = client.post(
        "/api/matches/demo/chat",
        json={"text": "Message 6 should be limited"},
        headers=fan_headers,
    )
    assert limited.status_code == 429


def test_ask_grounded_and_refuses_unknown(client: TestClient, admin_headers: dict[str, str]) -> None:
    client.post("/api/matches/demo/simulate", json={"count": 4}, headers=admin_headers)

    score_ans = client.post(
        "/api/matches/demo/ask",
        json={"question": "What is the current score and run rate?"},
    )
    assert score_ans.status_code == 200
    assert "IND" in score_ans.json()["answer"]
    assert "RR" in score_ans.json()["answer"]

    refuse = client.post(
        "/api/matches/demo/ask",
        json={"question": "What is the weather forecast tomorrow at the stadium?"},
    )
    assert refuse.status_code == 200
    assert "only answer using the recorded stats" in refuse.json()["answer"].lower()
