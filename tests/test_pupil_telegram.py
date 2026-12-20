"""O'quvchi kabineti: Telegram'ni ulash (o'quvchi / ota-ona) va eslatmalar — topshiriq, baho, davomat, muddat."""

from datetime import datetime, time, timedelta

from test_api import SessionLocal, _set_name, as_user, client, current_code, main, reset_database, utcnow


def _setup():
    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    school = client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                               "district": "Chilonzor tumani", "name": "Ilm maktabi"},
                         headers=as_user(701)).json()["school"]
    assert current_code(school)
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=as_user(701))
    vali = client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()["students"][0]
    session = client.post("/api/pupil/login", json={"school_id": school["id"], "login": vali["login"],
                                                    "password": vali["password"]}).json()
    return cid, {"X-Pupil-Session": session["token"]}


def _connect(pupil, tg_id, name, role):
    link = client.post("/api/pupil/telegram/link", headers=pupil)
    assert link.status_code == 200, link.text
    token = link.json()["link"].split("start=pupil_", 1)[1]
    with SessionLocal() as db:
        ok, text = main.confirm_pupil_telegram(db, token, tg_id, name, role)
        assert ok, text
        again, _ = main.confirm_pupil_telegram(db, token, tg_id, name, role)
        assert not again  # havola bir martalik


def test_telegram_ulash_va_eslatmalar(monkeypatch):
    cid, pupil = _setup()
    sent = []
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: sent.extend(messages))

    view = client.get("/api/pupil/telegram", headers=pupil).json()
    assert view["links"] == [] and view["max"] == 3
    assert {kind["id"]: kind["on"] for kind in view["kinds"]} == {
        "new": True, "due": True, "grade": True, "result": True, "attendance": True, "weekly": True, "schedule": False,
        "fee": True, "school": True}

    # Telegram ulanmagan — eslatma ketmaydi
    client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Oldingi", "body": "1-mashq"})
    assert sent == []

    _connect(pupil, 9001, "Vali", "pupil")
    _connect(pupil, 9002, "Aliyev Botir", "parent")
    links = client.get("/api/pupil/telegram", headers=pupil).json()["links"]
    assert [(item["name"], item["role"]) for item in links] == [("Vali", "pupil"), ("Aliyev Botir", "parent")]

    # Yangi topshiriq — ikkala Telegram'ga; ota-onaga farzandining ismi bilan
    task = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Kasrlar", "body": "12-mashq", "max_score": 5}).json()
    assert [chat for chat, *_ in sent] == [9001, 9002]
    assert "Yangi topshiriq · Matematika" in sent[0][1] and "«Kasrlar»" in sent[0][1]
    assert sent[1][1].startswith("👤 Vali\n")

    # Baho qo'yildi
    sent.clear()
    client.post(f"/api/pupil/assignments/{task['id']}/submit", headers=pupil, json={"text": "Javob"})
    student_id = client.get(f"/api/assignments/{task['id']}", headers=as_user(701)).json()["students"][0]["student_id"]
    client.put(f"/api/assignments/{task['id']}/submissions/{student_id}", headers=as_user(701),
               json={"score": 4, "comment": "Yaxshi"})
    assert len(sent) == 2 and "4 / 5" in sent[0][1] and "Yaxshi" in sent[0][1]

    # Davomat: kelmadi — xabar; tur o'chirilsa — xabar yo'q
    sent.clear()
    client.post(f"/api/classes/{cid}/attendance", headers=as_user(701),
                json={"subject": "Matematika", "marks": {student_id: "absent"}})
    assert len(sent) == 2 and "kelmadi" in sent[0][1]
    sent.clear()
    prefs = client.put("/api/pupil/telegram/prefs", headers=pupil, json={"off": ["attendance", "nimadir"]}).json()
    assert [kind["id"] for kind in prefs["kinds"] if not kind["on"]] == ["attendance"]
    client.post(f"/api/classes/{cid}/attendance", headers=as_user(701), json={"marks": {student_id: "late"}})
    assert sent == []

    # Muddat: ertaga tugaydigan topshirilmagan topshiriq — kechqurun bir marta eslatiladi
    local_today = (utcnow() + timedelta(hours=5)).date()
    due = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Tenglamalar", "body": "3-mashq",
        "due_on": (local_today + timedelta(days=1)).isoformat()}).json()
    sent.clear()
    evening = datetime.combine(local_today, time(19, 0)) - timedelta(hours=5)
    main._pupil_reminders_once(evening)
    # Test yakshanba kuni ishlasa, 19:00 da haftalik hisobot ham ketadi — u alohida testda tekshiriladi
    sent[:] = [message for message in sent if "Haftalik hisobot" not in message[1]]
    assert len(sent) == 2 and "Ertaga muddat tugaydi" in sent[0][1] and "«Tenglamalar»" in sent[0][1]
    sent.clear()
    main._pupil_reminders_once(evening + timedelta(minutes=5))
    assert sent == []  # takrorlanmaydi
    # Topshirilgan bo'lsa — ertalabki eslatma kelmaydi
    client.post(f"/api/pupil/assignments/{due['id']}/submit", headers=pupil, json={"text": "Tayyor"})
    main._pupil_reminders_once(evening + timedelta(hours=13))
    assert sent == []
    # Ertangi darslar yoqilganda ham (dars yo'q) xato chiqmaydi
    client.put("/api/pupil/telegram/prefs", headers=pupil, json={"off": []})
    main._pupil_reminders_once(evening + timedelta(hours=1, minutes=30))

    # Uzish
    first = links[0]["id"]
    left = client.delete(f"/api/pupil/telegram/{first}", headers=pupil).json()["links"]
    assert [item["role"] for item in left] == ["parent"]
    assert client.delete(f"/api/pupil/telegram/{first}", headers=pupil).status_code == 404


def test_telegram_kopi_bilan_uchta():
    _cid, pupil = _setup()
    for index in range(3):
        _connect(pupil, 9100 + index, f"T{index}", "parent")
    assert client.post("/api/pupil/telegram/link", headers=pupil).status_code == 409


def test_haftalik_hisobot_yakshanba_kechqurun(monkeypatch):
    cid, pupil = _setup()
    sent = []
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: sent.extend(messages))
    _connect(pupil, 9001, "Vali", "pupil")
    _connect(pupil, 9002, "Aliyev Botir", "parent")

    local_today = (utcnow() + timedelta(hours=5)).date()
    sunday = local_today + timedelta(days=6 - local_today.weekday())
    student_id = client.get(f"/api/classes/{cid}", headers=as_user(701)).json()["students"][0]["id"]
    client.post(f"/api/classes/{cid}/attendance", headers=as_user(701),
                json={"subject": "Tarix", "marks": {student_id: "absent"}})
    graded = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Kasrlar", "body": "1", "max_score": 5}).json()
    client.post(f"/api/pupil/assignments/{graded['id']}/submit", headers=pupil, json={"text": "Javob"})
    client.put(f"/api/assignments/{graded['id']}/submissions/{student_id}", headers=as_user(701), json={"score": 4})
    client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Tenglamalar", "body": "2",
        "due_on": local_today.isoformat()})
    sent.clear()

    evening = datetime.combine(sunday, time(19, 30)) - timedelta(hours=5)
    main._pupil_reminders_once(evening)
    weekly = [text for chat, text, _ in sent if "Haftalik hisobot" in text]
    assert len(weekly) == 2 and weekly[1].startswith("👤 Vali\n")
    report = weekly[0]
    assert "Davomat: 0% (1 ta darsdan 0 tasida)" in report and "kelmadi: 1" in report and "Tarix" in report
    assert "Natijalar: 1 ta, o'rtacha 80%" in report and "Kasrlar: 80%" in report
    assert "Topshiriqlar: 1 tadan 0 tasi topshirildi" in report and "Tenglamalar" in report

    sent.clear()
    main._pupil_reminders_once(evening + timedelta(minutes=30))
    assert not [text for _chat, text, _ in sent if "Haftalik hisobot" in text]  # bir marta

    # O'chirilsa — kelmaydi; yakshanbadan boshqa kunda — kelmaydi
    client.put("/api/pupil/telegram/prefs", headers=pupil, json={"off": ["weekly"]})
    with SessionLocal() as db:
        db.query(main.PupilNotice).delete()
        db.commit()
    sent.clear()
    main._pupil_reminders_once(evening)
    main._pupil_reminders_once(evening - timedelta(days=1))
    assert not [text for _chat, text, _ in sent if "Haftalik hisobot" in text]
