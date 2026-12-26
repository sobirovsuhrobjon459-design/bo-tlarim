"""O'quvchiga har tongi «Bugungi missiya» va olib tashlangan jonli test funksiyasi."""

from datetime import datetime, time, timedelta

from test_api import SessionLocal, as_user, client, create_test, main, register_teacher, reset_database, utcnow

from backend import database as models
from backend.database import Attempt, User


def _morning(day, hour=8):
    return datetime.combine(day, time(hour, 30)) - timedelta(hours=5)


def test_har_tongi_missiya(monkeypatch):
    reset_database()
    register_teacher()
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: None)
    tomorrow = (utcnow() + timedelta(hours=5)).date() + timedelta(days=1)

    plain = create_test(title="Kasrlar")
    client.post(f"/api/tests/{plain['code']}/start", json={}, headers=as_user(902))  # tugallanmagan
    client.get("/api/me", headers=as_user(903))

    assert main._daily_missions_once(_morning(tomorrow, 11)) == []  # vaqti emas
    messages = {chat: text for chat, text, _ in main._daily_missions_once(_morning(tomorrow))}
    assert "«Kasrlar» testini oxiriga yetkazing" in messages[902]
    assert 903 not in messages
    assert main._daily_missions_once(_morning(tomorrow)) == []  # bir kunda bir marta

    # O'chirilsa — kelmaydi; qayta yoqilsa — keladi
    day_after = tomorrow + timedelta(days=1)
    with SessionLocal() as db:
        assert "o'chirildi" in main.set_daily_mission(db, 902, False)
        assert db.query(User).filter(User.tg_id == 902).one().mission_off is True
    assert main._daily_missions_once(_morning(day_after)) == []
    with SessionLocal() as db:
        main.set_daily_mission(db, 902, True)
    assert [chat for chat, *_ in main._daily_missions_once(_morning(day_after))] == [902]


def test_jonli_test_funksiyasi_yoq():
    """Eski jonli test ham oddiy test kabi: yozilish yo'q, vaqti faqat davomiylikka bog'liq."""
    reset_database()
    register_teacher()
    created = create_test(live=True, duration=60)  # eski ilova yuborgan belgi e'tiborsiz qoladi
    now = utcnow()
    with SessionLocal() as db:
        test = db.get(models.Test, created["id"])
        assert test.live is False
        test.live, test.start_time, test.end_time = True, now - timedelta(minutes=30), now + timedelta(minutes=20)
        db.commit()

    code = created["code"]
    assert client.post(f"/api/tests/{code}/live", headers=as_user(901)).status_code in (404, 405)
    assert "live" not in client.get(f"/api/tests/{code}", headers=as_user(901)).json()
    assert "live" not in client.get(f"/api/teacher/tests/{created['id']}", headers=as_user(555)).json()
    assert "live_tests" not in client.get("/api/home", headers=as_user(901)).json()
    assert "live_tests" not in client.get("/api/market", headers=as_user(901)).json()

    started = client.post(f"/api/tests/{code}/start", json={}, headers=as_user(901))
    assert started.status_code == 200 and started.json()["remaining"] > 59 * 60, started.text
    with SessionLocal() as db:
        attempt = db.query(Attempt).filter_by(test_id=created["id"]).one()
        assert main._attempt_time_over(attempt, db.get(models.Test, created["id"])) is False
