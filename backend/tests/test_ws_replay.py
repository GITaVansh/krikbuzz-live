from fastapi.testclient import TestClient


def test_ws_reconnect_replays_missed_balls(client: TestClient, admin_headers: dict[str, str]) -> None:
    client.post("/api/matches/demo/simulate", json={"count": 4}, headers=admin_headers)

    with client.websocket_connect("/ws?matchId=demo&since=1") as ws:
        replayed = []
        for _ in range(3):
            msg = ws.receive_json()
            assert msg["type"] == "ball"
            replayed.append(msg["seq"])
        assert replayed == [2, 3, 4]

        # Push one more live ball while connected.
        client.post("/api/matches/demo/simulate", json={"count": 1}, headers=admin_headers)
        live = ws.receive_json()
        assert live["type"] == "ball"
        assert live["seq"] == 5
