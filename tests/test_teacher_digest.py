"""O'qituvchiga har tongi Telegram xabari: bugungi darslar, tekshirilmagan javoblar, kecha olinmagan davomat."""

from datetime import datetime, time, timedelta

from test_api import SessionLocal, as_user, client, main, utcnow
from test_review_queue import _setup

from backend.database import LessonSlot, PrivateSchool, User


def _morning(day, hour=7):
    return datetime.combine(day, time(hour, 30)) - timedelta(hours=5)


def test_har_tongi_xabar(monkeypatch):
    cid, pupils = _setup()
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: None)
    today = (utcnow() + timedelta(hours=5)).date()
    yesterday = today - timedelta(days=1)
    with SessionLocal() as db:
        bobur = db.query(User).filter(User.tg_id == 702).one()
        school = db.query(PrivateSchool).one()
        for weekday, start, subject in ((today.weekday(), "09:00", "Ingliz tili"), (today.weekday(), "08:00", "Ingliz tili"),
                                        (yesterday.weekday(), "10:00", "Ingliz tili")):
            db.add(LessonSlot(school_id=school.id, class_id=cid, weekday=weekday, start_time=start,
                              end_time=start[:3] + "45", subject=subject, teacher_user_id=bobur.id, created_by=bobur.id))
        db.commit()
    essay = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "task", "subject": "Ingliz tili", "title": "Essay", "body": "My family", "max_score": 10}).json()
    client.post(f"/api/pupil/assignments/{essay['id']}/submit", headers=pupils[0], json={"text": "I have a sister."})

    assert main._teacher_digests_once(_morning(today, 11)) == []  # vaqti emas
    messages = {chat: text for chat, text, _ in main._teacher_digests_once(_morning(today))}
    text = messages[702]
    assert "Xayrli tong, Bobur!" in text and "Darslaringiz (2):" in text
    assert text.index("08:00–08:45 · 7-A") < text.index("09:00–09:45 · 7-A")
    assert "Tekshirilmagan javoblar: 1 ta" in text
    assert "Kecha davomat olinmagan: 1 ta dars" in text and "10:00 · 7-A · Ingliz tili" in text
    assert 701 in messages  # direktor: maktabdagi tekshirilmagan javob
    assert main._teacher_digests_once(_morning(today)) == []  # bir kunda bir marta

    # Ertasi kuni — kecha davomat olingan bo'lsa, u qator yo'q; o'chirilsa — yuborilmaydi
    client.post(f"/api/classes/{cid}/attendance", headers=as_user(702), json={"subject": "Ingliz tili", "marks": {}})
    assert client.put("/api/schools/me/digest", headers=as_user(702), json={"on": False}).json() == {"on": False}
    later = {chat for chat, *_ in main._teacher_digests_once(_morning(today + timedelta(days=1)))}
    assert 702 not in later
    with SessionLocal() as db:
        assert "yoqildi" in main.set_teacher_digest(db, 702, True)
    later = {chat: text for chat, text, _ in main._teacher_digests_once(_morning(today + timedelta(days=2)))}
    assert "Tekshirilmagan javoblar: 1 ta" in later[702] and "Kecha davomat" not in later[702]
