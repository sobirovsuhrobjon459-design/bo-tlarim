"""Ustoz «Bugun»: o'qituvchining kunlik holati — o'quvchilar, faol vazifalar, bajarilish, tekshirish, darslar, haftalik faollik."""

from datetime import timedelta

from test_api import SessionLocal, as_user, client, utcnow
from test_review_queue import _setup

from backend.database import LessonSlot, PrivateSchool, User


def test_ustoz_bugun():
    cid, pupils = _setup()
    today = (utcnow() + timedelta(hours=5)).date()
    with SessionLocal() as db:
        bobur = db.query(User).filter(User.tg_id == 702).one()
        school = db.query(PrivateSchool).one()
        db.add(LessonSlot(school_id=school.id, class_id=cid, weekday=today.weekday(), start_time="00:00",
                          end_time="00:45", subject="Ingliz tili", teacher_user_id=bobur.id, created_by=bobur.id))
        db.commit()

    # Muassasada bo'lmagan foydalanuvchi — bo'sh
    assert client.get("/api/teacher/today", headers=as_user(709)).json() == {"school": None}

    essay = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "task", "subject": "Ingliz tili", "title": "Essay", "body": "My family", "max_score": 10,
        "due_on": today.isoformat()}).json()
    client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "task", "subject": "Ingliz tili", "title": "Words", "body": "Unit 2", "max_score": 5}).json()
    client.post(f"/api/pupil/assignments/{essay['id']}/submit", headers=pupils[0], json={"text": "I have a sister."})

    data = client.get("/api/teacher/today", headers=as_user(702)).json()
    assert data["school"] == "Ilm maktabi"
    assert data["students"] == 2 and data["active_tasks"] == 2
    assert data["completion"] == 25  # 2 vazifa × 2 o'quvchi = 4, topshirilgani 1
    assert data["review"] == 1
    assert data["due_today"] == [{"id": essay["id"], "title": "Essay", "class_id": cid, "class_name": "7-A",
                                  "done": 1, "students": 2}]
    assert [(item["class_name"], item["attendance"]) for item in data["lessons"]] == [("7-A", False)]
    assert data["groups"] == [{"id": cid, "name": "7-A", "students": 2, "tasks": 2, "percent": 25}]
    assert len(data["week"]) == 7 and data["week"][-1]["count"] == 1

    # Davomat olingach — dars belgilanadi; baholangach — tekshirish navbati bo'shaydi
    client.post(f"/api/classes/{cid}/attendance", headers=as_user(702), json={"subject": "Ingliz tili", "marks": {}})
    student_id = client.get("/api/assignments/review-queue", headers=as_user(702)).json()["items"][0]["student_id"]
    client.put(f"/api/assignments/{essay['id']}/submissions/{student_id}", headers=as_user(702), json={"score": 8})
    data = client.get("/api/teacher/today", headers=as_user(702)).json()
    assert data["lessons"][0]["attendance"] is True and data["review"] == 0

    # Direktor — butun maktab bo'yicha (darsi yo'q, lekin vazifalar ko'rinadi)
    head = client.get("/api/teacher/today", headers=as_user(701)).json()
    assert head["active_tasks"] == 2 and head["lessons"] == []
