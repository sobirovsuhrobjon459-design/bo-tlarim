"""Android push xabarlar (Firebase): tokenni seanslarga yozish, o'quvchiga Telegram'siz eslatma, bot xabari bilan push."""

import base64
import json
import secrets

from test_api import SessionLocal, as_user, client, main
from test_pupil_telegram import _connect, _setup

TOKEN = "fcm-token-" + "x" * 40


def _app_session(tg_id: int) -> dict:
    """Ilovaga bot orqali kirgan foydalanuvchining seansi (X-App-Session)."""
    from backend.auth import app_session_hash
    from backend.database import AppSession, User

    token = secrets.token_urlsafe(32)
    with SessionLocal() as db:
        user = db.query(User).filter_by(tg_id=tg_id).one()
        db.add(AppSession(token_hash=app_session_hash(token), user_id=user.id))
        db.commit()
    return {"X-App-Session": token}


def _devices():
    from backend.database import PushDevice

    with SessionLocal() as db:
        return [(row.token, row.app_session_id is not None, row.pupil_session_id is not None)
                for row in db.query(PushDevice).order_by(PushDevice.id)]


def test_push_tokeni_seanslarga_yoziladi():
    cid, pupil = _setup()
    app = _app_session(701)

    # Ilova seansi + o'quvchi seansi; soxta seans e'tiborsiz
    response = client.post("/api/push/sync", headers=app, json={
        "token": TOKEN, "pupil_sessions": [pupil["X-Pupil-Session"], "soxta-seans"]})
    assert response.status_code == 200, response.text
    assert response.json()["targets"] == 2
    assert _devices() == [(TOKEN, True, False), (TOKEN, False, True)]

    # Qayta yozish — takrorlanmaydi; o'quvchi seansi chiqarilsa — o'chadi
    client.post("/api/push/sync", headers=app, json={"token": TOKEN, "pupil_sessions": []})
    assert _devices() == [(TOKEN, True, False)]

    # Ilovadan chiqildi — seanssiz yozuv qolmaydi
    client.post("/api/push/sync", json={"token": TOKEN})
    assert _devices() == []
    assert client.post("/api/push/sync", json={"token": "qisqa"}).status_code == 422


def test_oquvchiga_telegramsiz_push(monkeypatch):
    cid, pupil = _setup()
    monkeypatch.setattr(main.push, "enabled", lambda: True)
    pushes, telegram = [], []
    monkeypatch.setattr(main, "_push_dispatch", lambda messages: pushes.extend(messages))
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: telegram.extend(messages))
    client.post("/api/push/sync", json={"token": TOKEN, "pupil_sessions": [pupil["X-Pupil-Session"]]})

    # Telegram ulanmagan, lekin ilovada kirgan — push ketadi, sarlavhada farzandning ismi
    client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Kasrlar", "body": "12-mashq"})
    assert telegram == []
    assert len(pushes) == 1
    tokens, title, body = pushes[0]
    assert tokens == [TOKEN] and title == "Chittak · Vali" and "«Kasrlar»" in body

    # Telegram ham ulansa — ikkalasi; o'chirilgan tur — hech biri
    _connect(pupil, 9001, "Vali", "pupil")
    pushes.clear()
    client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Tenglamalar", "body": "3-mashq"})
    assert len(pushes) == 1 and [chat for chat, *_ in telegram] == [9001]
    pushes.clear()
    telegram.clear()
    client.put("/api/pupil/telegram/prefs", headers=pupil, json={"off": ["new"]})
    client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Yana", "body": "4-mashq"})
    assert pushes == [] and telegram == []

    # O'quvchi chiqdi (seans yopildi) — push ketmaydi
    client.put("/api/pupil/telegram/prefs", headers=pupil, json={"off": []})
    client.post("/api/pupil/logout", headers=pupil)
    client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Oxirgi", "body": "5-mashq"})
    assert pushes == []


def test_bot_xabari_bilan_push_va_eskirgan_token(monkeypatch):
    _setup()
    app = _app_session(701)
    client.post("/api/push/sync", headers=app, json={"token": TOKEN})
    monkeypatch.setattr(main.push, "enabled", lambda: True)
    sent = []

    def fake_send(tokens, body, title="Chittak", data=None):
        sent.append((tokens, title, body))
        return list(tokens)  # ilova o'chirilgan — token eskirgan

    monkeypatch.setattr(main.push, "send", fake_send)
    main._push_to_chat_now(701, "<b>Natija</b> tayyor &amp; yuborildi", True)
    assert sent == [([TOKEN], "Chittak", "Natija tayyor & yuborildi")]
    assert _devices() == []  # eskirgan token o'chirildi

    sent.clear()
    main._push_to_chat_now(702, "Boshqa odam", False)
    assert sent == []


def test_firebase_kaliti_imzosi(monkeypatch):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding, rsa

    from backend import push

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode()
    account = {"project_id": "chittak-test", "client_email": "push@chittak-test.iam.gserviceaccount.com",
               "private_key": pem, "private_key_id": "abc"}
    monkeypatch.setenv("FIREBASE_SERVICE_ACCOUNT", json.dumps(account))
    assert push.enabled()

    jwt = push._signed_jwt(account, 1_700_000_000)
    header, claims, signature = jwt.split(".")
    pad = lambda part: base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))  # noqa: E731
    assert json.loads(pad(header)) == {"alg": "RS256", "typ": "JWT", "kid": "abc"}
    assert json.loads(pad(claims))["scope"] == push.FCM_SCOPE
    key.public_key().verify(pad(signature), f"{header}.{claims}".encode(), padding.PKCS1v15(), hashes.SHA256())

    monkeypatch.setenv("FIREBASE_SERVICE_ACCOUNT", "")
    assert not push.enabled()
    assert push.send(["t"], "matn") == []
    assert push.plain_text("a\n\n\n\nb" + "x" * 2000).startswith("a\n\nb") and len(push.plain_text("x" * 2000)) == push.BODY_LIMIT
