"""
Android ilovaga push xabarlar — Firebase Cloud Messaging (HTTP v1 API).

Sozlash: Firebase konsolida loyiha → Project settings → Service accounts → "Generate new private key".
Yuklangan JSON faylning ICHIDAGI MATN (yoki serverdagi fayl yo'li) FIREBASE_SERVICE_ACCOUNT
muhit o'zgaruvchisiga yoziladi. O'zgaruvchi bo'sh bo'lsa, push o'chiq: hech narsa yuborilmaydi,
Telegram xabarlari avvalgidek ishlayveradi.

Bu modul bazani bilmaydi: tokenlar ro'yxatini oladi, yuboradi va o'chib ketgan
(ilova o'chirilgan) tokenlarni qaytaradi — ularni chaqiruvchi bazadan o'chiradi.
"""

from __future__ import annotations

import base64
import html
import json
import logging
import os
import re
import threading
import time
from pathlib import Path

import httpx

FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
TOKEN_URL = "https://oauth2.googleapis.com/token"
SEND_URL = "https://fcm.googleapis.com/v1/projects/{project}/messages:send"
TITLE = "Chittak"
BODY_LIMIT = 900  # bildirishnomada baribir bir necha qator ko'rinadi

logger = logging.getLogger("backend")
_lock = threading.Lock()
_account: dict | None = None
_account_source: str | None = None
_access_token: tuple[str, float] = ("", 0.0)


def _load_account() -> dict | None:
    """FIREBASE_SERVICE_ACCOUNT: JSON matnning o'zi yoki fayl yo'li. Noto'g'ri bo'lsa — None (push o'chiq)."""

    global _account, _account_source
    raw = os.getenv("FIREBASE_SERVICE_ACCOUNT", "").strip()
    if raw == _account_source:
        return _account
    _account_source, _account = raw, None
    if not raw:
        return None
    try:
        text = raw if raw.startswith("{") else Path(raw).read_text(encoding="utf-8")
        data = json.loads(text)
        if data.get("project_id") and data.get("client_email") and data.get("private_key"):
            _account = data
        else:
            logger.warning("FIREBASE_SERVICE_ACCOUNT to'liq emas (project_id, client_email, private_key kerak)")
    except Exception:
        logger.warning("FIREBASE_SERVICE_ACCOUNT o'qilmadi — push o'chiq", exc_info=True)
    return _account


def enabled() -> bool:
    return _load_account() is not None


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _signed_jwt(account: dict, now: int) -> str:
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding

    header = {"alg": "RS256", "typ": "JWT"}
    if account.get("private_key_id"):
        header["kid"] = account["private_key_id"]
    claims = {"iss": account["client_email"], "scope": FCM_SCOPE, "aud": TOKEN_URL, "iat": now, "exp": now + 3600}
    signing_input = f"{_b64(json.dumps(header).encode())}.{_b64(json.dumps(claims).encode())}"
    key = serialization.load_pem_private_key(account["private_key"].encode(), password=None)
    signature = key.sign(signing_input.encode(), padding.PKCS1v15(), hashes.SHA256())
    return f"{signing_input}.{_b64(signature)}"


def _get_access_token(account: dict) -> str | None:
    """Google OAuth tokeni (1 soat amal qiladi) — muddati tugashidan 5 daqiqa oldin yangilanadi."""

    global _access_token
    with _lock:
        token, expires_at = _access_token
        if token and time.time() < expires_at - 300:
            return token
        now = int(time.time())
        try:
            response = httpx.post(TOKEN_URL, data={
                "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                "assertion": _signed_jwt(account, now),
            }, timeout=15)
            data = response.json()
        except Exception:
            logger.warning("Firebase'ga kirib bo'lmadi", exc_info=True)
            return None
        if response.status_code != 200 or not data.get("access_token"):
            logger.warning("Firebase tokeni berilmadi: %s %s", response.status_code, str(data)[:300])
            return None
        _access_token = (data["access_token"], now + int(data.get("expires_in", 3600)))
        return _access_token[0]


def plain_text(text: str, html_mode: bool = False) -> str:
    """Telegram matnidan bildirishnoma matni: HTML teglarsiz, juda uzun bo'lsa qisqartiriladi."""

    value = str(text or "")
    if html_mode:
        value = html.unescape(re.sub(r"<[^>]+>", "", value))
    value = re.sub(r"\n{3,}", "\n\n", value).strip()
    if len(value) > BODY_LIMIT:
        value = value[: BODY_LIMIT - 1].rstrip() + "…"
    return value


def send(tokens: list[str], body: str, title: str = TITLE, data: dict[str, str] | None = None) -> list[str]:
    """
    Har bir tokenga bildirishnoma yuboradi. Qaytaradi: endi ishlamaydigan tokenlar
    (ilova o'chirilgan yoki token yangilangan) — ularni bazadan o'chirish kerak.
    """

    account = _load_account()
    if not account or not tokens or not body:
        return []
    access = _get_access_token(account)
    if not access:
        return []
    url = SEND_URL.format(project=account["project_id"])
    headers = {"Authorization": f"Bearer {access}"}
    dead: list[str] = []
    with httpx.Client(timeout=15) as client:
        for token in dict.fromkeys(tokens):
            message = {
                "token": token,
                "notification": {"title": title, "body": body},
                "android": {"priority": "high", "notification": {"sound": "default"}},
            }
            if data:
                message["data"] = {key: str(value) for key, value in data.items()}
            try:
                response = client.post(url, headers=headers, json={"message": message})
            except Exception:
                logger.warning("Push yuborilmadi (ulanish)", exc_info=True)
                continue
            if response.status_code == 200:
                continue
            # 404 UNREGISTERED — ilova o'chirilgan; 400 INVALID_ARGUMENT — token buzuq
            error = response.text[:300]
            if response.status_code == 404 or (response.status_code == 400 and "registration token" in error.lower()):
                dead.append(token)
            else:
                logger.warning("Push yuborilmadi: %s %s", response.status_code, error)
    return dead
