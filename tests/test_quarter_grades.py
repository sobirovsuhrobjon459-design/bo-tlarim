"""Choraklik baho: testlar, vazifalar va davomatdan taklif, tasdiqlash va Excel."""

from datetime import date, datetime, timedelta

from test_api import SessionLocal, as_user, client, main, utcnow
from test_pupil_telegram import _connect
from test_review_queue import _setup

from backend.database import Assignment, Attendance, AttendanceMark, ClassTest, ClassTestScore, User


def test_chorak_baholari(monkeypatch):
    sent = []
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: sent.extend(messages))
    cid, pupils = _setup()
    _connect(pupils[0], 9201, "Vali", "pupil")
    today = (utcnow() + timedelta(hours=5)).date()
    year, quarter = main._current_quarter(today)
    start, end = main._quarter_range(year, quarter)
    assert main._current_quarter(date(2026, 12, 10)) == (2026, 2)
    assert main._current_quarter(date(2027, 2, 1)) == (2026, 3)
    assert main._current_quarter(date(2027, 8, 1)) == (2026, 4)
    students = client.get(f"/api/classes/{cid}", headers=as_user(701)).json()["students"]
    vali, sardor = (item["id"] for item in students)

    # Vali: test 90%, vazifa 4/5 (80%), davomat 100% → 0.5*90+0.3*80+0.2*100 = 89 → 5
    # Sardor: test 50%, vazifa topshirmagan (muddati o'tgan → 0), davomat 50% → (25+0+10) = 35 → 2
    task = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Masala", "body": "1", "max_score": 5}).json()
    client.post(f"/api/pupil/assignments/{task['id']}/submit", headers=pupils[0], json={"text": "javob"})
    client.put(f"/api/assignments/{task['id']}/submissions/{vali}", headers=as_user(701), json={"score": 4})
    day = min(max(today, start), end)
    with SessionLocal() as db:
        teacher = db.query(User).filter(User.tg_id == 701).one().id
        db.get(Assignment, task["id"]).due_on = day - timedelta(days=1)
        test = ClassTest(class_id=cid, teacher_user_id=teacher, title="Nazorat", subject="Matematika", taken_on=day, max_score=20)
        db.add(test)
        db.flush()
        db.add_all([ClassTestScore(test_id=test.id, student_id=vali, student_name="Vali", score=18),
                    ClassTestScore(test_id=test.id, student_id=sardor, student_name="Sardor", score=10)])
        for status in ("present", "absent"):
            attendance = Attendance(class_id=cid, teacher_user_id=teacher, subject="Matematika",
                                    taken_at=datetime.combine(day, datetime.min.time()))
            db.add(attendance)
            db.flush()
            db.add_all([AttendanceMark(attendance_id=attendance.id, student_id=vali, student_name="Vali", status="present"),
                        AttendanceMark(attendance_id=attendance.id, student_id=sardor, student_name="Sardor", status=status)])
        db.commit()

    data = client.get(f"/api/classes/{cid}/quarter-grades?subject=Matematika", headers=as_user(701)).json()
    assert data["quarter"] == quarter and data["subject"] == "Matematika"
    rows = {row["name"]: row for row in data["students"]}
    assert (rows["Aliyev Vali"]["tests"], rows["Aliyev Vali"]["tasks"], rows["Aliyev Vali"]["attendance"]) == (90.0, 80.0, 100.0)
    assert rows["Aliyev Vali"]["suggested"] == 5 and rows["Karimov Sardor"]["suggested"] == 2
    assert rows["Karimov Sardor"]["tasks"] == 0.0 and rows["Karimov Sardor"]["attendance"] == 50.0

    # Ingliz tili o'qituvchisi Matematika bahosini qo'ya olmaydi
    denied = client.put(f"/api/classes/{cid}/quarter-grades", headers=as_user(702), json={
        "subject": "Matematika", "year": year, "quarter": quarter, "grades": {str(vali): 5}})
    assert denied.status_code == 403

    sent.clear()  # oldingi (vazifa, baho) xabarlari
    saved = client.put(f"/api/classes/{cid}/quarter-grades", headers=as_user(701), json={
        "subject": "Matematika", "year": year, "quarter": quarter, "grades": {str(vali): 5, str(sardor): 3}}).json()
    rows = {row["name"]: row for row in saved["students"]}
    assert rows["Aliyev Vali"]["grade"] == 5 and rows["Karimov Sardor"]["grade"] == 3
    assert all(row["confirmed"] for row in saved["students"])
    # O'quvchiga Telegram'da va kabinetda; bir xil baho qayta yuborilmaydi
    assert [chat for chat, *_ in sent] == [9201] and "bahosi · Matematika" in sent[0][1] and "5 (a'lo)" in sent[0][1]
    client.put(f"/api/classes/{cid}/quarter-grades", headers=as_user(701), json={
        "subject": "Matematika", "year": year, "quarter": quarter, "grades": {str(vali): 5}})
    assert len(sent) == 1
    mine = client.get("/api/pupil/me", headers=pupils[0]).json()["quarter_grades"]
    assert mine["year"] == year and mine["rows"] == [{"subject": "Matematika", "quarters": {str(quarter): 5}, "yearly": None}]
    assert client.put(f"/api/classes/{cid}/quarter-grades", headers=as_user(701), json={
        "subject": "Matematika", "year": year, "quarter": quarter, "grades": {str(vali): 6}}).status_code == 422

    excel = client.get(f"/api/classes/{cid}/quarter-grades/excel?subject=Matematika", headers=as_user(701))
    assert excel.status_code == 200 and excel.content[:2] == b"PK"
