"""Ro'yxatdan o'tish va kirish: Telegram Login Widget, «Kirishni yakunlash» havolasi, rol tanlash, voronka."""

import hashlib
import hmac
import time
from urllib.parse import parse_qs, urlsplit

from test_api import TEST_BOT_TOKEN, SessionLocal, as_user, client, main, register_teacher, reset_database


def widget_payload(tg_id: int, auth_date: int | None = None, token: str = TEST_BOT_TOKEN, **extra) -> dict:
    """Telegram Login Widget qaytaradigan ma'lumot — haqiqiydek imzolangan."""

    data = {"id": tg_id, "first_name": "Vali", "last_name": "Aliyev", "username": "vali",
            "auth_date": auth_date or int(time.time()), **extra}
    check = "\n".join(f"{key}={data[key]}" for key in sorted(data))
    secret = hashlib.sha256(token.encode()).digest()
    return {**data, "hash": hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()}


def test_telegram_widget_orqali_kirish():
    reset_database()
    assert client.get("/api/telegram-login/config").json() == {"bot": "test_platform_bot"}

    granted = client.post("/api/telegram-login", json=widget_payload(7001, photo_url="https://t.me/i/userpic/1.jpg"))
    assert granted.status_code == 200, granted.text
    headers = {"X-App-Session": granted.json()["session"]}
    me = client.get("/api/me", headers=headers).json()
    assert me["tg_id"] == 7001 and me["full_name"] == "Vali Aliyev", me

    # Soxta imzo, boshqa bot tokeni bilan imzolangan va eskirgan ma'lumot — rad etiladi
    forged = widget_payload(7001)
    forged["id"] = 7002
    assert client.post("/api/telegram-login", json=forged).status_code == 401
    assert client.post("/api/telegram-login", json=widget_payload(7001, token="1:boshqa")).status_code == 401
    old = widget_payload(7001, auth_date=int(time.time()) - 2 * 24 * 3600)
    assert client.post("/api/telegram-login", json=old).status_code == 401


def test_botdagi_kirishni_yakunlash_havolasi():
    from backend.database import AppLogin

    reset_database()
    original = main.WEBAPP_URL
    main.WEBAPP_URL = "https://www.chittak.uz/"
    try:
        app_token = client.post("/api/app-login", json={"source": "app"}).json()["token"]
        web_token = client.post("/api/app-login", json={}).json()["token"]
        old_client_token = client.post("/api/app-login").json()["token"]  # eski ilova body yubormaydi
        with SessionLocal() as session:
            assert main.app_login_return_link(session, app_token) is None  # hali tasdiqlanmagan
            ok, text = main.confirm_app_login(session, app_token, 7101, "Ilova Odam", None)
            assert ok and "ilovaga" in text
            main.confirm_app_login(session, web_token, 7102, "Sayt Odam", None)
            app_link = main.app_login_return_link(session, app_token)
            web_link = main.app_login_return_link(session, web_token)
            sources = {row.token: row.source for row in session.query(AppLogin)}
            app_code = session.query(AppLogin).filter(AppLogin.token == app_token).one().code
        assert sources == {app_token: "app", web_token: "web", old_client_token: "web"}
        # Bot xabarida kod ochiq turmaydi — faqat yashirin (spoiler), bosilsa ko'rinadi
        assert f"<tg-spoiler>{app_code}</tg-spoiler>" in text and "<code>" not in text, text

        parts = urlsplit(app_link)
        assert (parts.scheme, parts.netloc, parts.path) == ("https", "www.chittak.uz", "/app-login")
        assert urlsplit(web_link).path == "/web-login"
        query = {key: value[0] for key, value in parse_qs(parts.query).items()}
        assert query["t"] == app_token

        # Havoladagi kod bilan kirish yakunlanadi; ikkinchi marta — yo'q, havola ham endi berilmaydi
        assert client.post(f"/api/app-login/{app_token}/verify", json={"code": query["c"]}).status_code == 200
        assert client.post(f"/api/app-login/{app_token}/verify", json={"code": query["c"]}).status_code == 410
        with SessionLocal() as session:
            assert main.app_login_return_link(session, app_token) is None
    finally:
        main.WEBAPP_URL = original

    # Havola ochadigan sahifalar — oddiy bosh sahifa (kodni sayt o'zi kiritadi)
    for path in ("/app-login?t=x&c=1", "/web-login"):
        page = client.get(path)
        assert page.status_code == 200 and "/js/app.js" in page.text


def test_android_app_links_fayli(monkeypatch):
    monkeypatch.delenv("ANDROID_CERT_SHA256", raising=False)
    assert client.get("/.well-known/assetlinks.json").json() == []
    monkeypatch.setenv("ANDROID_CERT_SHA256", "aa:bb, CC:DD")
    statement = client.get("/.well-known/assetlinks.json").json()[0]
    assert statement["target"]["package_name"] == "uz.bato.chittak"
    assert statement["target"]["sha256_cert_fingerprints"] == ["AA:BB", "CC:DD"]


def test_yangi_foydalanuvchi_va_sovga_token():
    reset_database()
    me = client.get("/api/me", headers=as_user(7201)).json()
    assert me["is_new"] is True and me["welcome_credits"] == 75, me

    register_teacher(7201, "Yangi", "Ustoz")
    me = client.get("/api/me", headers=as_user(7201)).json()
    assert me["is_new"] is False and me["welcome_credits"] == 0, me


def test_admin_royxatdan_otish_voronkasi():
    reset_database()
    started = [client.post("/api/app-login", json={"source": "web"}).json()["token"] for _ in range(3)]
    with SessionLocal() as session:
        main.confirm_app_login(session, started[0], 7301, "Bir", None)
        main.confirm_app_login(session, started[1], 7302, "Ikki", None)
    with SessionLocal() as session:
        from backend.database import AppLogin

        code = session.query(AppLogin).filter(AppLogin.token == started[0]).one().code
    assert client.post(f"/api/app-login/{started[0]}/verify", json={"code": code}).status_code == 200
    assert client.post("/api/telegram-login", json=widget_payload(7303)).status_code == 200
    register_teacher(7301, "Bir", "Ustoz")

    funnel = client.get("/api/admin/stats", headers=as_user(4242)).json()["signup_funnel"]["week"]
    assert (funnel["login_started"], funnel["login_confirmed"], funnel["login_finished"]) == (3, 2, 1), funnel
    assert funnel["login_widget"] == 1 and funnel["new_teachers"] == 1 and funnel["teachers_with_test"] == 0, funnel
    assert funnel["new_users"] >= 3, funnel
