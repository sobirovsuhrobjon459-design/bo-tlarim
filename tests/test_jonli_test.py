"""Jonli test (hamma bir vaqtda, oldindan yozilish, kirish oynasi) va o'quvchiga har tongi «Bugungi missiya»."""

from datetime import datetime, time, timedelta

from test_api import SessionLocal, as_user, client, create_test, main, register_teacher, reset_database, utcnow

from backend.database import LiveRegistration, User
from backend import database as models


def _iso(moment: datetime) -> str:
    return moment.replace(microsecond=0).isoformat()


def _live_test(start_in=timedelta(hours=2), length=timedelta(hours=1), **extra) -> dict:
    start = utcnow() + start_in
    return create_test(live=True, start_time=_iso(start), end_time=_iso(start + length), **extra)


def _shift(test_id: int, start: datetime, end: datetime) -> None:
    """Testni vaqt bo'yicha surish (o'tmishdagi vaqtni API orqali qo'yib bo'lmaydi)."""
    with SessionLocal() as db:
        test = db.get(models.Test, test_id)
        test.start_time, test.end_time = start, end
        db.commit()


def test_jonli_test_yaratish_va_yozilish():
    reset_database()
    register_teacher()
    # Vaqtsiz jonli test bo'lmaydi; kirish oynasi test tugashidan oshmaydi
    body = {"live": True}
    assert client.post("/api/teacher/tests", headers=as_user(555), json={
        "title": "J", "subject": "Matematika", "mode": "key", "enrollment_type": "open", "price": 0, "duration": 30,
        "key_questions": [{"number": 1, "question_type": "single", "option_count": 4, "correct": "B"}], **body,
    }).status_code == 422
    start = utcnow() + timedelta(hours=2)
    too_long = client.post("/api/teacher/tests", headers=as_user(555), json={
        "title": "J", "subject": "Matematika", "mode": "key", "enrollment_type": "open", "price": 0, "duration": 30,
        "key_questions": [{"number": 1, "question_type": "single", "option_count": 4, "correct": "B"}],
        "live": True, "entry_minutes": 90, "start_time": _iso(start), "end_time": _iso(start + timedelta(hours=1)),
    })
    assert too_long.status_code == 422

    created = _live_test(entry_minutes=15)
    code = created["code"]
    info = client.get(f"/api/tests/{code}", headers=as_user(901)).json()
    assert info["live"]["registered"] is False and info["live"]["registered_count"] == 0
    assert info["live"]["entry_until"] != info["live"]["end_time"]

    assert client.post(f"/api/tests/{code}/live", headers=as_user(901)).json() == {"registered": True, "registered_count": 1}
    assert client.post(f"/api/tests/{code}/live", headers=as_user(901)).json()["registered_count"] == 1  # takror — bitta
    client.post(f"/api/tests/{code}/live", headers=as_user(902))
    assert client.get(f"/api/tests/{code}", headers=as_user(901)).json()["live"]["registered"] is True

    home = client.get("/api/home", headers=as_user(901)).json()
    assert [item["code"] for item in home["live_tests"]] == [code]
    teacher_page = client.get(f"/api/teacher/tests/{created['id']}", headers=as_user(555)).json()
    assert teacher_page["live"] is True and teacher_page["live_registered"] == 2

    assert client.delete(f"/api/tests/{code}/live", headers=as_user(902)).json() == {"registered": False, "registered_count": 1}
    # Oddiy testga yozilib bo'lmaydi
    plain = create_test()
    assert client.post(f"/api/tests/{plain['code']}/live", headers=as_user(901)).status_code == 400


def test_kirish_oynasi_va_kech_kirgan_vaqti():
    reset_database()
    register_teacher()
    created = _live_test(entry_minutes=10)
    now = utcnow()

    # Boshlanishidan 5 daqiqa o'tdi, test 20 daqiqadan keyin tugaydi — kirish ochiq, vaqt 20 daqiqagacha qisqaradi
    _shift(created["id"], now - timedelta(minutes=5), now + timedelta(minutes=20))
    started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(901))
    assert started.status_code == 200, started.text
    assert 19 * 60 <= started.json()["remaining"] <= 20 * 60
    with SessionLocal() as db:  # boshlagan o'quvchi o'zi yozilgan hisoblanadi
        assert db.query(LiveRegistration).filter_by(test_id=created["id"]).count() == 1

    # Kirish yopildi: yangi o'quvchi kira olmaydi, boshlagani davom etadi
    _shift(created["id"], now - timedelta(minutes=15), now + timedelta(minutes=20))
    late = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(902))
    assert late.status_code == 403 and "yopilgan" in late.json()["detail"]
    assert client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(901)).status_code == 200

    # Test hammaga tugadi — davomiylik qolgan bo'lsa ham urinish vaqti tugagan
    with SessionLocal() as db:
        from backend.database import Attempt

        attempt = db.query(Attempt).filter_by(test_id=created["id"]).one()
        test = db.get(models.Test, created["id"])
        assert main._attempt_time_over(attempt, test) is False
        test.end_time = utcnow() - timedelta(seconds=1)
        assert main._attempt_time_over(attempt, test) is True


def test_jonli_test_eslatmasi(monkeypatch):
    reset_database()
    register_teacher()
    monkeypatch.setattr(main, "WEBAPP_URL", "https://example.com")  # «Testni ochish» tugmasi .env'siz ham chiqsin
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: None)
    created = _live_test(start_in=timedelta(hours=3))
    client.post(f"/api/tests/{created['code']}/live", headers=as_user(901))

    assert main._live_reminders_once() == []  # hali 3 soat bor
    soon = utcnow() + timedelta(hours=2, minutes=30)
    messages = main._live_reminders_once(soon)
    assert [chat for chat, *_ in messages] == [901]
    assert "Jonli test" in messages[0][1] and created["code"] in str(messages[0][2])
    assert main._live_reminders_once(soon) == []  # bir marta

    # Vaqt ko'chirilsa — eslatma qayta boradi
    new_start = utcnow() + timedelta(hours=5)
    edited = client.patch(f"/api/teacher/tests/{created['id']}", headers=as_user(555), json={
        "start_time": _iso(new_start), "end_time": _iso(new_start + timedelta(hours=1))})
    assert edited.status_code == 200, edited.text
    assert main._live_reminders_once(soon) == []
    assert [chat for chat, *_ in main._live_reminders_once(utcnow() + timedelta(hours=4, minutes=30))] == [901]


def _morning(day, hour=8):
    return datetime.combine(day, time(hour, 30)) - timedelta(hours=5)


def test_har_tongi_missiya(monkeypatch):
    reset_database()
    register_teacher()
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: None)
    today = (utcnow() + timedelta(hours=5)).date()
    tomorrow = today + timedelta(days=1)

    # Ertaga 20:00 da jonli test; 901 yozilgan, 902 shu ustozning boshqa testini ishlagan, 903 — begona
    start = datetime.combine(tomorrow, time(20, 0)) - timedelta(hours=5)
    live = create_test(live=True, title="Haftalik jonli", start_time=_iso(start), end_time=_iso(start + timedelta(hours=1)))
    client.post(f"/api/tests/{live['code']}/live", headers=as_user(901))
    plain = create_test(title="Kasrlar")
    client.post(f"/api/tests/{plain['code']}/start", json={}, headers=as_user(902))  # tugallanmagan
    client.get("/api/me", headers=as_user(903))

    assert main._daily_missions_once(_morning(tomorrow, 11)) == []  # vaqti emas
    messages = {chat: text for chat, text, _ in main._daily_missions_once(_morning(tomorrow))}
    assert "Haftalik jonli" in messages[901] and "bugun 20:00" in messages[901]
    assert "«Kasrlar» testini oxiriga yetkazing" in messages[902]
    assert "Ustozingizning jonli testi «Haftalik jonli»" in messages[902]
    assert 903 not in messages
    assert main._daily_missions_once(_morning(tomorrow)) == []  # bir kunda bir marta

    # O'chirilsa — kelmaydi; qayta yoqilsa — keladi
    with SessionLocal() as db:
        assert "o'chirildi" in main.set_daily_mission(db, 901, False)
        assert db.query(User).filter(User.tg_id == 901).one().mission_off is True
    day_after = today + timedelta(days=2)
    later = {chat for chat, *_ in main._daily_missions_once(_morning(day_after))}
    assert 901 not in later


def test_jonli_testlar_bozorda_hammaga_chiqadi():
    reset_database()
    register_teacher()
    register_teacher(556, "Vali", "Karimov")
    later = _live_test(start_in=timedelta(hours=5), title="Kechki jonli")
    sooner = create_test(556, title="Ertangi jonli", subject="Fizika", live=True,
                         start_time=_iso(utcnow() + timedelta(hours=1)), end_time=_iso(utcnow() + timedelta(hours=2)))
    create_test(title="Oddiy test")  # jonli emas — bozorda chiqmaydi
    finished = _live_test(title="Tugagan jonli")
    _shift(finished["id"], utcnow() - timedelta(hours=3), utcnow() - timedelta(hours=1))
    client.post(f"/api/tests/{later['code']}/live", headers=as_user(901))

    # Begona foydalanuvchi ham barcha ustozlarning jonli testlarini ko'radi: yaqini oldinda, tugagani yo'q
    catalog = client.get("/api/market", headers=as_user(901)).json()
    assert [(item["title"], item["author"]) for item in catalog["live_tests"]] == [
        ("Ertangi jonli", "Vali Karimov"), ("Kechki jonli", "Ali Valiyev")]
    assert [item["registered"] for item in catalog["live_tests"]] == [False, True]
    assert catalog["live_tests"][1]["registered_count"] == 1 and catalog["live_tests"][0]["price"] == 0
    assert catalog["subjects"] == ["Fizika", "Matematika"]

    # Fan bo'yicha filtr
    physics = client.get("/api/market?subject=Fizika", headers=as_user(902)).json()
    assert [item["code"] for item in physics["live_tests"]] == [sooner["code"]]
