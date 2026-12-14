"""Bosh sahifa: oxirgi 30 kunda har kuni kelgan o'quvchilar soni (davomat grafigi)."""

from datetime import datetime, timedelta

from test_api import SessionLocal, as_user, client, utcnow
from test_review_queue import _setup

from backend.database import Attendance, AttendanceMark, User


def test_davomat_30_kunlik_grafik():
    cid, _ = _setup()
    students = client.get(f"/api/classes/{cid}", headers=as_user(701)).json()["students"]
    vali, sardor = (item["id"] for item in students)
    today = (utcnow() + timedelta(hours=5)).date()

    assert client.get("/api/schools/overview", headers=as_user(701)).json()["stats"]["attendance_trend"] == []

    with SessionLocal() as db:
        teacher_id = db.query(User).filter(User.tg_id == 701).one().id

        def lesson(days_ago, hour, marks, deleted=False):
            taken = datetime.combine(today - timedelta(days=days_ago), datetime.min.time()) + timedelta(hours=hour)
            attendance = Attendance(class_id=cid, teacher_user_id=teacher_id, subject="Matematika", taken_at=taken,
                                    deleted_at=utcnow() if deleted else None)
            db.add(attendance)
            db.flush()
            db.add_all([AttendanceMark(attendance_id=attendance.id, student_id=sid, student_name="x", status=status)
                        for sid, status in marks])

        # 2 kun oldin: ikki darsda Vali ikki marta keldi — bir marta sanaladi; Sardor kechikdi — keldi hisoblanadi
        lesson(2, 4, [(vali, "present"), (sardor, "absent")])
        lesson(2, 6, [(vali, "present"), (sardor, "late")])
        # 1 kun oldin: hech kim kelmadi — kun ro'yxatda, 0 bilan
        lesson(1, 4, [(vali, "absent"), (sardor, "excused")])
        # 40 kun oldin — 30 kundan tashqarida; o'chirilgan davomat ham sanalmaydi
        lesson(40, 4, [(vali, "present")])
        lesson(3, 4, [(vali, "present")], deleted=True)
        db.commit()

    trend = client.get("/api/schools/overview", headers=as_user(701)).json()["stats"]["attendance_trend"]
    assert trend == [
        {"date": str(today - timedelta(days=2)), "present": 2},
        {"date": str(today - timedelta(days=1)), "present": 0},
    ]
    # Fan o'qituvchisi faqat o'zi olgan davomatni ko'radi
    assert client.get("/api/schools/overview", headers=as_user(702)).json()["stats"]["attendance_trend"] == []
