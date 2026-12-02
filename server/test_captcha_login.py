"""Image CAPTCHA and seven-day session regression tests."""
import sys
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
sys.modules['envutil'] = types.SimpleNamespace(load_env=lambda *_: 0)

import captcha_service
import config
import db
import legal_service
import ratelimit
from fastapi.testclient import TestClient
import main


def legal_fields():
    return {"legal_accepted": True, "legal_version": legal_service.current()["version"]}


def test_captcha_is_png_case_insensitive_and_one_use(monkeypatch):
    captcha_service.reset()
    monkeypatch.setattr(captcha_service.secrets, "choice", lambda _: "A")
    challenge = captcha_service.issue()
    assert challenge["image"].startswith("data:image/png;base64,iVBOR")
    assert set(challenge) == {"id", "image", "expires_in"}
    assert captcha_service.verify(challenge["id"], "aaaa")
    assert not captcha_service.verify(challenge["id"], "AAAA")


def test_login_requires_fresh_captcha_and_keeps_session_for_week(monkeypatch, tmp_path):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(config, "VAULT", tmp_path / "vault")
    monkeypatch.setattr(config, "PEOPLE_DIR", config.VAULT / "wiki/02-people")
    monkeypatch.setenv("ADMIN_PASSWORD", "Test-Admin!429")
    monkeypatch.setenv("COOKIE_SECURE", "0")
    monkeypatch.setattr(captcha_service.secrets, "choice", lambda _: "A")
    ratelimit.reset()
    captcha_service.reset()
    with TestClient(main.app) as client:
        base = {**legal_fields(), "username": "admin", "password": "Test-Admin!429"}
        assert client.post("/api/auth/login", json=base).status_code == 422

        first = client.get("/api/auth/captcha")
        assert first.status_code == 200
        assert "no-store" in first.headers["cache-control"]
        challenge_id = first.json()["id"]
        bad = client.post("/api/auth/login", json={**base, "captcha_id": challenge_id, "captcha_code": "BBBB"})
        assert bad.status_code == 400
        replay = client.post("/api/auth/login", json={**base, "captcha_id": challenge_id, "captcha_code": "AAAA"})
        assert replay.status_code == 400

        second = client.get("/api/auth/captcha").json()
        logged_in = client.post("/api/auth/login", json={**base, "captcha_id": second["id"], "captcha_code": "aaaa"})
        assert logged_in.status_code == 200
        cookie = logged_in.headers["set-cookie"]
        assert "Max-Age=604800" in cookie and "HttpOnly" in cookie and "SameSite=lax" in cookie
        assert client.get("/api/auth/me").status_code == 200
