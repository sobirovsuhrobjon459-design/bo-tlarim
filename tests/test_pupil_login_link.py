"""O'quvchi kabinetining kirish havolasi: kurator nusxalaydi, ota-ona bosganda kabinet login yozmasdan ochiladi."""

import json
from pathlib import Path

import pytest

from test_api import _set_name, as_user, client, main, reset_database

APP_JS = Path(__file__).resolve().parent.parent / "frontend" / "js" / "app.js"


def _js_function(source: str, name: str) -> str:
    start = source.index(f"function {name}(")
    return source[start:source.index("\n}\n", start) + 3]


def test_kirish_havolasi_parolni_aynan_tiklaydi():
    """Havoladan o'qilgan maktab, login va parol — berilganining o'zi; buzilgan havola rad etiladi."""
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    source = APP_JS.read_text(encoding="utf-8")
    context = MiniRacer()
    context.eval(_js_function(source, "pupilLoginLink") + _js_function(source, "parsePupilLoginLink"))

    for password in ("405190", "bahor<2027>", "a.b).!", "o'qish 100%", "Парол№1", "🔑kalit"):
        link = context.eval(f"pupilLoginLink(12, '1101', {json.dumps(password)})")
        # Parol «#» dan keyin — serverga yuborilmaydi; ochiq ko'rinishda ham yozilmaydi
        assert link.startswith("https://www.chittak.uz/#kirish=12.1101.") and link.rsplit(".", 1)[1].isalnum(), link
        parsed = json.loads(context.eval(f"JSON.stringify(parsePupilLoginLink({json.dumps(link[link.index('#'):])}))"))
        assert parsed == {"schoolId": 12, "login": "1101", "password": password}

    for broken in ("", "#", "#kirish=", "#kirish=12.1101", "#kirish=12.1101.4", "#kirish=x.1101.34", "#kirish=12.1101.ff"):
        assert context.eval(f"parsePupilLoginLink({json.dumps(broken)}) === null"), broken


def test_kurator_royxatida_havola_uchun_maktab_idsi_bor():
    """Ro'yxatdagi maktab ID'si va login-parol bilan kiriladi; parol yangilansa, eski havoladagisi ishlamaydi."""
    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                      "district": "Chilonzor tumani", "name": "Ilm maktabi"}, headers=as_user(701))
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=as_user(701))
    data = client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()
    vali = data["students"][0]
    assert data["class_name"] == "7-A" and data["school_name"] == "Ilm maktabi"

    body = {"school_id": data["school_id"], "login": vali["login"], "password": vali["password"]}
    assert client.post("/api/pupil/login", json=body).status_code == 200
    client.post(f"/api/classes/{cid}/students/{vali['id']}/pupil-password", headers=as_user(701), json={})
    assert client.post("/api/pupil/login", json=body).status_code == 401


def _sinf():
    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                      "district": "Chilonzor tumani", "name": "Ilm maktabi"}, headers=as_user(701))
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=as_user(701))
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Karimov Ali"}, headers=as_user(701))
    return cid


def _logins(cid):
    data = client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()
    return {item["name"]: item for item in data["students"]}


def test_havola_botga_olib_boradi_va_kabinetni_ochadi():
    """Ulashiladigan havola — botga; undagi token faqat o'sha o'quvchini ochadi, parol almashsa eskiradi."""
    cid = _sinf()
    vali = _logins(cid)["Aliyev Vali"]
    prefix = "https://t.me/test_platform_bot?start="
    assert vali["link"].startswith(prefix + "kab_")
    payload = vali["link"].removeprefix(prefix)
    assert len(payload) <= 64 and payload.replace("_", "").isalnum()  # Telegram start cheklovi
    assert vali["password"] not in payload.split("_")
    token = payload.removeprefix("kab_")

    opened = client.post("/api/pupil/login-link", json={"token": token})
    assert opened.status_code == 200, opened.text
    assert (opened.json()["name"], opened.json()["login"]) == ("Aliyev Vali", vali["login"])
    assert client.get("/api/pupil/me", headers={"X-Pupil-Session": opened.json()["token"]}).status_code == 200

    # Boshqa o'quvchining ID'si bilan yoki buzilgan imzo — kirmaydi
    account_id, signature = token.split("_")
    for broken in (f"{int(account_id) + 1}_{signature}", f"{account_id}_{'0' * 32}", f"{account_id}_ş{signature[1:]}",
                   "x" * 20, f"999999999_{signature}"):
        assert client.post("/api/pupil/login-link", json={"token": broken}).status_code == 401, broken

    # O'quvchi o'z parolini qo'ydi — eski havola ishlamaydi, yangisi ishlaydi
    session = {"X-Pupil-Session": opened.json()["token"]}
    changed = client.post("/api/pupil/password", headers=session,
                          json={"old_password": vali["password"], "new_password": "bahor2027"})
    assert changed.status_code == 200, changed.text
    assert client.post("/api/pupil/login-link", json={"token": token}).status_code == 401
    fresh = _logins(cid)["Aliyev Vali"]["link"].split("start=kab_", 1)[1]
    assert client.post("/api/pupil/login-link", json={"token": fresh}).status_code == 200


def test_bot_kabinet_tugmasini_beradi(monkeypatch):
    """/start kab_TOKEN — o'quvchi ismi va kabinetni ochadigan tugma; eskirgan havolada tushuntirish."""
    import asyncio

    from bot import bot as bot_module

    monkeypatch.setattr(bot_module, "WEBAPP_URL", "https://www.chittak.uz/")
    cid = _sinf()
    token = _logins(cid)["Aliyev Vali"]["link"].split("start=kab_", 1)[1]
    sent = []

    class FakeMessage:
        async def answer(self, text, **kwargs):
            sent.append((text, kwargs.get("reply_markup")))

    asyncio.run(bot_module._open_bot(FakeMessage(), f"kab_{token}"))
    text, markup = sent.pop()
    assert "Aliyev Vali" in text and "7-A" in text and "Ilm maktabi" in text
    assert markup.inline_keyboard[0][0].web_app.url == f"https://www.chittak.uz/?kabinet={token}"

    asyncio.run(bot_module._open_bot(FakeMessage(), "kab_1_soxta"))
    text, markup = sent.pop()
    assert "eskirgan" in text and markup is None


def test_ulashiladigan_matnda_bot_havolasi():
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    source = APP_JS.read_text(encoding="utf-8")
    context = MiniRacer()
    context.eval(_js_function(source, "pupilLoginLink") + _js_function(source, "pupilLoginText"))
    data = {"school_id": 12, "class_name": "7-A", "school_name": "Ilm maktabi"}

    def text(**student):
        row = {"name": "Aliyev Vali", "login": "1101", **student}
        return context.eval(f"pupilLoginText({json.dumps(row)}, {json.dumps(data)})")

    link = "https://t.me/chittak_bot?start=kab_5_ab"
    shared = text(password="405190", link=link)
    assert "Login: 1101\nParol: 405190" in shared and shared.endswith(f"Kabinetni ochish: {link}")
    assert "#kirish=" in text(password="405190", link=None)  # bot nomi aniqlanmadi — saytdagi havola
    assert "https://t.me/chittak_bot →" in text(password=None, link="https://t.me/chittak_bot")
