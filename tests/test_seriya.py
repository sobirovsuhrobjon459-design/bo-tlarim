"""Seriya (ketma-ket kunlar), kunlik uchta vazifa, XP, muzlatish va kunlik sandiq."""

from datetime import timedelta

from test_api import SessionLocal, as_user, client, create_test, main, register_teacher, reset_database, utcnow

from backend.database import Attempt, DailyProgress, User

PUPIL = 901


def _solve(answers=None) -> int:
    """O'quvchi yangi testni ishlab, yakunlaydi. Attempt id qaytadi."""
    created = create_test()
    started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(PUPIL)).json()
    finished = client.post(f"/api/attempts/{started['attempt_id']}/finish",
                           json={"answers": answers or {"1": "B", "2": "A"}}, headers=as_user(PUPIL))
    assert finished.status_code == 200, finished.text
    return started["attempt_id"]


def _move_attempt(attempt_id: int, days_ago: int) -> None:
    with SessionLocal() as db:
        attempt = db.get(Attempt, attempt_id)
        attempt.finished_at = utcnow() - timedelta(days=days_ago)
        attempt.started_at = attempt.finished_at - timedelta(minutes=5)
        db.commit()


def _state() -> dict:
    response = client.get("/api/streak", headers=as_user(PUPIL))
    assert response.status_code == 200, response.text
    return response.json()


def test_seriya_va_kunlik_vazifalar():
    reset_database()
    register_teacher()
    client.get("/api/me", headers=as_user(PUPIL))
    assert _state()["visible"] is False  # hali test ishlamagan
    assert client.get("/api/home", headers=as_user(PUPIL)).json()["streak"] is None

    # Kecha va o'tgan kun ishlagan — bugun hali yo'q: seriya 2 (kun tugaguncha yo'qolmaydi)
    _move_attempt(_solve(), 1)
    _move_attempt(_solve(), 2)
    state = _state()
    assert state["streak"] == 2 and state["today_active"] is False and state["xp"] == 0

    # Bugun test: 1-vazifa bajarildi (+10 XP), seriya 3; 20 ta savolga yetmadi
    _solve()
    state = _state()
    assert state["streak"] == 3 and state["today_active"] is True and state["best"] == 3
    tasks = {task["key"]: task for task in state["tasks"]}
    assert tasks["test"]["done"] and not tasks["answers"]["done"] and tasks["answers"]["progress"] == 2
    assert state["xp"] == 10 and state["done_count"] == 1
    assert _state()["xp"] == 10  # XP bir marta beriladi
    home = client.get("/api/home", headers=as_user(PUPIL)).json()["streak"]
    assert home == {"streak": 3, "today_active": True, "done_count": 1, "freezes": 0, "total": 3, "chest_ready": False}

    # Sandiq — uchala vazifadan keyin
    assert client.post("/api/streak/chest", headers=as_user(PUPIL)).status_code == 400

    # Xatolarni ko'rib chiqish: yopilgan testning natijasi ochilganda belgilanadi
    reviewed = _solve()
    with SessionLocal() as db:
        from backend.database import Test

        db.get(Test, db.get(Attempt, reviewed).test_id).status = "closed"
        db.commit()
    assert client.get(f"/api/me/attempts/{reviewed}/review", headers=as_user(PUPIL)).status_code == 200
    state = _state()
    assert {task["key"] for task in state["tasks"] if task["done"]} == {"test", "review"}
    assert state["xp"] == 30  # 10 + 20


def test_sandiq_va_muzlatish(monkeypatch):
    reset_database()
    register_teacher()
    # 20 ta savol: 4 savolli testdan 5 tasi
    for _ in range(5):
        _solve({"1": "B", "2": "A", "3": "A,C", "4": "1"})
    attempt = _solve()
    with SessionLocal() as db:
        from backend.database import Test

        db.get(Test, db.get(Attempt, attempt).test_id).status = "closed"
        db.commit()
    client.get(f"/api/me/attempts/{attempt}/review", headers=as_user(PUPIL))
    state = _state()
    assert state["done_count"] == 3 and state["xp"] == 45 and state["chest"] == {
        "ready": True, "opened": False, "xp": 0, "freeze": False}

    monkeypatch.setattr(main, "_chest_roll", lambda can_freeze: (0, True))
    opened = client.post("/api/streak/chest", headers=as_user(PUPIL)).json()
    assert opened["freeze"] is True and opened["state"]["freezes"] == 1 and opened["state"]["chest"]["opened"] is True
    assert client.post("/api/streak/chest", headers=as_user(PUPIL)).status_code == 409  # kuniga bir marta

    # Kecha o'tkazib yuborildi: test 2 kun oldin bo'lgandek — muzlatish kechani saqlaydi
    with SessionLocal() as db:
        for row in db.query(Attempt).all():
            row.finished_at = utcnow() - timedelta(days=2)
        db.commit()
    state = _state()
    assert state["streak"] == 2 and state["freezes"] == 0 and state["today_active"] is False
    yesterday = main._local_today() - timedelta(days=1)
    if yesterday.weekday() < 6:  # kecha shu haftada (bugun dushanba emas)
        assert state["week"][yesterday.weekday()]["state"] == "frozen" and "muzlatish bilan saqlandi" in state["frozen_note"]
    with SessionLocal() as db:
        assert db.query(DailyProgress).filter_by(day=yesterday, frozen=True).count() == 1
    assert _state()["streak"] == 2  # qayta so'rovda zaxira yana yechilmaydi

    # Ikki kun o'tkazilsa, bitta muzlatish yetmaydi — seriya uziladi
    with SessionLocal() as db:
        db.query(User).filter(User.tg_id == PUPIL).update({"streak_freezes": 1})
        db.query(DailyProgress).delete()
        for row in db.query(Attempt).all():
            row.finished_at = utcnow() - timedelta(days=3)
        db.commit()
    state = _state()
    assert state["streak"] == 0 and state["freezes"] == 1
