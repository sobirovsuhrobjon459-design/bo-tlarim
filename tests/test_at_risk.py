"""Xavf ostidagi o'quvchilar: kelmaslik, natija tushishi, topshirilmagan vazifalar, qarz — faqat rahbariyatga."""

from datetime import datetime, timedelta

from test_api import SessionLocal, as_user, client, main, utcnow
from test_pupil_telegram import _connect
from test_review_queue import _setup

from backend.database import (Assignment, Attendance, AttendanceMark, ClassStudent, ClassTest, ClassTestScore,
                              SchoolMember, User)


def test_xavf_ostidagi_oquvchilar(monkeypatch):
    cid, pupils = _setup()
    sent = []
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: sent.extend(messages))
    main._at_risk_cache.clear()
    students = client.get(f"/api/classes/{cid}", headers=as_user(701)).json()["students"]
    vali, sardor = (item["id"] for item in students)
    today = (utcnow() + timedelta(hours=5)).date()

    assert client.get("/api/schools/at-risk", headers=as_user(702)).status_code == 403  # oddiy o'qituvchi
    assert client.get("/api/schools/at-risk", headers=as_user(701)).json()["items"] == []

    client.put("/api/schools/fee", headers=as_user(701), json={"monthly_fee": 400_000, "from_month": "0000-00"})
    tasks = [client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": f"Vazifa {index}", "body": "1-mashq"}).json()["id"]
        for index in range(3)]
    with SessionLocal() as db:
        # Vali: 3 kun ketma-ket kelmadi (oldin bir kun keldi), Sardor: 3 kundan biriga keldi
        for days_ago, vali_status, sardor_status in ((1, "absent", "absent"), (2, "absent", "present"),
                                                     (3, "absent", "absent"), (4, "present", "absent")):
            taken = datetime.combine(today - timedelta(days=days_ago), datetime.min.time()) + timedelta(hours=4)
            attendance = Attendance(class_id=cid, teacher_user_id=db.query(User).filter(User.tg_id == 701).one().id,
                                    subject="Matematika", taken_at=taken)
            db.add(attendance)
            db.flush()
            db.add_all([AttendanceMark(attendance_id=attendance.id, student_id=vali, student_name="Vali", status=vali_status),
                        AttendanceMark(attendance_id=attendance.id, student_id=sardor, student_name="Sardor",
                                       status=sardor_status)])
        # Natija: oldin 90% atrofida, so'nggi testda 50%
        for days_ago, percent in ((40, 90), (30, 88), (3, 50)):
            test = ClassTest(class_id=cid, teacher_user_id=attendance.teacher_user_id, title="Test",
                             taken_on=today - timedelta(days=days_ago), max_score=100)
            db.add(test)
            db.flush()
            db.add(ClassTestScore(test_id=test.id, student_id=vali, student_name="Vali", score=percent))
        # Vazifalar muddati o'tdi — Sardor bittasini topshirgan
        for assignment_id in tasks:
            db.get(Assignment, assignment_id).due_on = today - timedelta(days=2)
        # Ikkalasi 3 oy oldin qo'shilgan — o'tgan oylar to'lanmagan
        for student_id in (vali, sardor):
            db.get(ClassStudent, student_id).created_at = utcnow() - timedelta(days=95)
        db.commit()
    with SessionLocal() as db:  # vazifalar o'quvchi qo'shilganidan keyin berilgan bo'lsin
        for assignment_id in tasks:
            db.get(Assignment, assignment_id).created_at = utcnow() - timedelta(days=10)
        db.commit()
    client.post(f"/api/pupil/assignments/{tasks[0]}/submit", headers=pupils[1], json={"text": "javob"})

    data = client.get("/api/schools/at-risk", headers=as_user(701)).json()
    by_name = {item["name"]: item for item in data["items"]}
    assert [item["name"] for item in data["items"]] == ["Aliyev Vali", "Karimov Sardor"]
    assert [reason["kind"] for reason in by_name["Aliyev Vali"]["reasons"]] == ["absent", "drop", "tasks", "debt"]
    assert by_name["Aliyev Vali"]["reasons"][0]["text"] == "Ketma-ket 3 kun kelmadi"
    assert by_name["Aliyev Vali"]["reasons"][1]["text"] == "Natijasi tushdi: 89% → 50%"
    assert [reason["kind"] for reason in by_name["Karimov Sardor"]["reasons"]] == ["debt"]  # 2 ta vazifa — chegaradan kam
    debt = by_name["Karimov Sardor"]["reasons"][0]["text"]  # "3 oy qarz · 1 200 000 so'm" (oy soni sanaga bog'liq)
    months = int(debt.split(" oy qarz")[0])
    assert months >= 2 and debt.endswith(f"{months * 400:,} 000 so'm".replace(",", " "))

    # Bosh sahifa: soni rahbariyatga, oddiy o'qituvchiga — yo'q
    assert client.get("/api/schools/overview", headers=as_user(701)).json()["at_risk"] == 2
    assert client.get("/api/schools/overview", headers=as_user(702)).json()["at_risk"] is None

    # Zam direktor ham ko'radi
    with SessionLocal() as db:
        teacher = db.query(User).filter(User.tg_id == 702).one()
        db.query(SchoolMember).filter(SchoolMember.user_id == teacher.id).one().position = "deputy"
        db.commit()
    assert client.get("/api/schools/at-risk", headers=as_user(702)).json()["count"] == 2

    # Ota-onaga xabar: Telegram ulanmagan — 409; ulangan — ota-onaga, kuniga bir marta
    url = f"/api/schools/students/{vali}/parent-message"
    assert client.post(url, headers=as_user(701), json={"text": "Bog'laning"}).status_code == 409
    _connect(pupils[0], 9101, "Vali", "pupil")
    _connect(pupils[0], 9102, "Aliyev Botir", "parent")
    assert client.get("/api/schools/at-risk", headers=as_user(701)).json()["items"][0]["telegram"] is True
    assert client.post(url, headers=as_user(701), json={"text": "Iltimos, bog'laning"}).json() == {"ok": True, "to": "parent"}
    assert [chat for chat, *_ in sent] == [9102]
    assert "«Ilm maktabi» ma'muriyatidan" in sent[0][1] and "Iltimos, bog'laning" in sent[0][1]
    assert client.post(url, headers=as_user(701), json={"text": "Yana"}).status_code == 409

    # Xabarda «✍️ Javob yozish»; ota-ona botda javob yozadi → yozgan xodimga Telegram'da va ilovaga
    thread_id = int(sent[0][2]["inline_keyboard"][0][0]["callback_data"].split(":")[1])
    with SessionLocal() as db:
        assert main.parent_reply_prompt(db, 9102, thread_id).startswith(f"✍️ Javob #{thread_id}")
        assert main.parent_reply_prompt(db, 5555, thread_id) is None  # begona odam
        answer, notify = main.save_parent_reply(db, 9102, "Aliyev Botir", "Ertaga boraman", thread_id)
        assert answer.startswith("✅") and [chat for chat, _ in notify] == [701] and "Ertaga boraman" in notify[0][1]
        assert main.save_parent_reply(db, 5555, "X", "salom", None)[1] == []
    assert client.get("/api/schools/overview", headers=as_user(701)).json()["parent_replies"] == 1
    threads = client.get("/api/schools/parent-replies", headers=as_user(701)).json()["items"]
    assert threads[0]["replies"][0]["text"] == "Ertaga boraman" and threads[0]["unread"] == 1
    assert client.get("/api/schools/overview", headers=as_user(701)).json()["parent_replies"] == 0  # o'qildi
