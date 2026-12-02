"""Login fixture for tests that exercise flows after CAPTCHA verification."""
from unittest.mock import patch


def login(client, payload):
    with patch("captcha_service.secrets.choice", return_value="A"):
        challenge = client.get("/api/auth/captcha")
    assert challenge.status_code == 200, challenge.text
    return client.post("/api/auth/login", json={**payload, "captcha_id": challenge.json()["id"], "captcha_code": "AAAA"})
