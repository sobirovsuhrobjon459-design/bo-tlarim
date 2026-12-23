"""«Mening sinflarim»: kurator bo'lgan sinflar bilan birga o'qituvchi darsga kiradigan sinflar ham (is_teaching)."""

from test_api import SessionLocal, as_user, client, utcnow
from test_review_queue import _setup

from backend.database import ClassSubjectPlan, LessonSlot, PrivateSchool, User


def test_mening_sinflarim_darsga_kiradigan():
    cid, _ = _setup()
    other = client.post("/api/classes", json={"name": "8-B"}, headers=as_user(701)).json()["id"]
    third = client.post("/api/classes", json={"name": "9-V"}, headers=as_user(701)).json()["id"]

    # Hali darsi yo'q — hech qaysi sinf «darsga kiradigan» emas
    assert not any(item["is_teaching"] for item in client.get("/api/classes", headers=as_user(702)).json())

    with SessionLocal() as db:
        bobur = db.query(User).filter(User.tg_id == 702).one()
        school = db.query(PrivateSchool).one()
        db.add(LessonSlot(school_id=school.id, class_id=cid, weekday=0, start_time="08:00", end_time="08:45",
                          subject="Ingliz tili", teacher_user_id=bobur.id, created_by=bobur.id))
        db.add(ClassSubjectPlan(school_id=school.id, class_id=third, subject="Ingliz tili", hours=2,
                                teacher_user_id=bobur.id))
        # O'chirilgan dars hisobga olinmaydi
        db.add(LessonSlot(school_id=school.id, class_id=other, weekday=1, start_time="08:00", end_time="08:45",
                          subject="Ingliz tili", teacher_user_id=bobur.id, created_by=bobur.id, deleted_at=utcnow()))
        db.commit()

    classes = client.get("/api/classes", headers=as_user(702)).json()
    teaching = {item["name"] for item in classes if item["is_teaching"]}
    assert teaching == {"7-A", "9-V"}
    # Darsga kiradiganlar ro'yxat boshida
    assert [item["name"] for item in classes][:2] == ["7-A", "9-V"]

