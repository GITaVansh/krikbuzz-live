import os
from collections.abc import Generator
import pytest
from fastapi.testclient import TestClient

# Disable background simulator loop during tests and isolate DB per test run.
os.environ["SIM_ENABLED"] = "false"
os.environ["GROQ_API_KEY"] = ""
os.environ["GEMINI_API_KEY"] = ""
os.environ["REDIS_URL"] = ""
os.environ["DATABASE_URL"] = "sqlite:///./test_krikbuzz.db"

from app.config import settings
from app.db import Base, SessionLocal, engine
from app.main import app, chat_limiter
from app.seed import seed_initial_data


@pytest.fixture(autouse=True)
def reset_db() -> Generator[None, None, None]:
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    chat_limiter.reset()
    db = SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()
    yield


@pytest.fixture
def client() -> Generator[TestClient, None, None]:
    with TestClient(app) as tc:
        yield tc


@pytest.fixture
def fan_headers(client: TestClient) -> dict[str, str]:
    resp = client.post(
        "/api/auth/signup",
        json={"email": "fan1@example.com", "password": "password123", "name": "Fan One"},
    )
    assert resp.status_code == 201
    token = resp.json()["token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def admin_headers(client: TestClient) -> dict[str, str]:
    resp = client.post(
        "/api/auth/login",
        json={"email": settings.admin_email, "password": settings.admin_password},
    )
    assert resp.status_code == 200
    token = resp.json()["token"]
    return {"Authorization": f"Bearer {token}"}
