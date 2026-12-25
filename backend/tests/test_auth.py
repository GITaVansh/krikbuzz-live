from fastapi.testclient import TestClient


def test_signup_and_login_flow(client: TestClient) -> None:
    signup = client.post(
        "/api/auth/signup",
        json={"email": "virat@example.com", "password": "secretpassword", "name": "Virat"},
    )
    assert signup.status_code == 201
    data = signup.json()
    assert "token" in data
    assert data["user"]["role"] == "fan"
    assert data["user"]["email"] == "virat@example.com"

    dup = client.post(
        "/api/auth/signup",
        json={"email": "virat@example.com", "password": "secretpassword", "name": "Virat"},
    )
    assert dup.status_code == 409

    login = client.post(
        "/api/auth/login",
        json={"email": "virat@example.com", "password": "secretpassword"},
    )
    assert login.status_code == 200
    assert "token" in login.json()

    bad = client.post(
        "/api/auth/login",
        json={"email": "virat@example.com", "password": "wrong"},
    )
    assert bad.status_code == 401


def test_simulate_role_guard(
    client: TestClient,
    fan_headers: dict[str, str],
    admin_headers: dict[str, str],
) -> None:
    no_auth = client.post("/api/matches/demo/simulate")
    assert no_auth.status_code == 401

    fan = client.post("/api/matches/demo/simulate", headers=fan_headers)
    assert fan.status_code == 403

    admin = client.post("/api/matches/demo/simulate", headers=admin_headers)
    assert admin.status_code == 200
    assert admin.json()["simulated"] == 1
    assert admin.json()["last_seq"] == 1
