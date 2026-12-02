"""Short-lived, one-use image CAPTCHAs for anonymous login requests."""

import base64
import hashlib
import hmac
import io
import secrets
import threading
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
TTL_SECONDS = 300
MAX_CHALLENGES = 2000

_LOCK = threading.Lock()
_KEY = secrets.token_bytes(32)
_CHALLENGES: dict[str, tuple[float, bytes]] = {}


def _digest(challenge_id: str, code: str) -> bytes:
    return hmac.new(_KEY, f"{challenge_id}:{code.upper()}".encode(), hashlib.sha256).digest()


def _font(size: int):
    for path in (Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"), Path("C:/Windows/Fonts/arialbd.ttf")):
        if path.exists():
            return ImageFont.truetype(str(path), size)
    return ImageFont.load_default(size=size)


def _render(code: str) -> bytes:
    width, height = 150, 52
    image = Image.new("RGB", (width, height), (242, 248, 246))
    draw = ImageDraw.Draw(image)
    for _ in range(85):
        x, y = secrets.randbelow(width), secrets.randbelow(height)
        shade = 145 + secrets.randbelow(75)
        draw.point((x, y), fill=(shade - 20, shade, shade - 5))
    for _ in range(3):
        points = [(0, 8 + secrets.randbelow(36)), (width // 2, 5 + secrets.randbelow(42)), (width, 8 + secrets.randbelow(36))]
        draw.line(points, fill=(45, 105 + secrets.randbelow(55), 105), width=1 + secrets.randbelow(2))
    font = _font(31)
    for index, char in enumerate(code):
        tile = Image.new("RGBA", (42, 48), (0, 0, 0, 0))
        td = ImageDraw.Draw(tile)
        td.text((7, 4), char, font=font, fill=(25, 76, 82, 255), stroke_width=1, stroke_fill=(12, 47, 54, 210))
        tile = tile.rotate(secrets.randbelow(25) - 12, resample=Image.Resampling.BICUBIC, expand=False)
        image.paste(tile, (7 + index * 34, secrets.randbelow(7)), tile)
    image = image.filter(ImageFilter.GaussianBlur(0.35))
    output = io.BytesIO()
    image.save(output, format="PNG", optimize=True)
    return output.getvalue()


def issue() -> dict[str, str | int]:
    now = time.monotonic()
    challenge_id = secrets.token_urlsafe(18)
    code = "".join(secrets.choice(ALPHABET) for _ in range(4))
    with _LOCK:
        for old_id, (expires, _) in list(_CHALLENGES.items()):
            if expires <= now:
                _CHALLENGES.pop(old_id, None)
        if len(_CHALLENGES) >= MAX_CHALLENGES:
            oldest = min(_CHALLENGES, key=lambda item: _CHALLENGES[item][0])
            _CHALLENGES.pop(oldest, None)
        _CHALLENGES[challenge_id] = (now + TTL_SECONDS, _digest(challenge_id, code))
    encoded = base64.b64encode(_render(code)).decode("ascii")
    return {"id": challenge_id, "image": "data:image/png;base64," + encoded, "expires_in": TTL_SECONDS}


def verify(challenge_id: str, code: str) -> bool:
    challenge_id, code = (challenge_id or "").strip(), (code or "").strip().upper()
    if len(code) != 4 or not challenge_id:
        return False
    with _LOCK:
        record = _CHALLENGES.pop(challenge_id, None)
    if not record or record[0] <= time.monotonic():
        return False
    return hmac.compare_digest(record[1], _digest(challenge_id, code))


def reset() -> None:
    with _LOCK:
        _CHALLENGES.clear()
