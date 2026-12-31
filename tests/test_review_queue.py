"""Tekshirish navbati: yozma topshiriqlarga kelgan baholanmagan javoblar — o'qituvchiga o'ziniki, rahbariyatga hammasi."""

from test_api import _set_name, as_user, client, current_code, main, reset_database


def _setup():
    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    _set_name(702, "Bobur", "Aliyev")
    school = client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                               "district": "Chilonzor tumani", "name": "Ilm maktabi"},
                         headers=as_user(701)).json()["school"]
    joined = client.post("/api/schools/join", json={"phone": "901234567", "code": current_code(school),
                                                    "subjects": ["Ingliz tili"]}, headers=as_user(702))
    assert joined.status_code == 200, joined.text
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    for name in ("Aliyev Vali", "Karimov Sardor"):
        client.post(f"/api/classes/{cid}/students", json={"full_name": name}, headers=as_user(701))
    pupils = []
    for login in client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()["students"]:
        session = client.post("/api/pupil/login", json={"school_id": school["id"], "login": login["login"],
                                                        "password": login["password"]}).json()
        pupils.append({"X-Pupil-Session": session["token"]})
    return cid, pupils


def test_tekshirish_navbati():
    cid, pupils = _setup()
    english = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "task", "subject": "Ingliz tili", "title": "Essay", "body": "My family", "max_score": 10}).json()
    math = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Masala", "body": "5-masala", "max_score": 5}).json()
    vocab = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "vocab", "title": "Words", "words": [{"word": "cat", "translation": "mushuk"}, {"word": "dog", "translation": "it"},
                                          {"word": "book", "translation": "kitob"}]}).json()
    for pupil in pupils:
        client.post(f"/api/pupil/assignments/{english['id']}/submit", headers=pupil, json={"text": "I have a sister."})
    client.post(f"/api/pupil/assignments/{math['id']}/submit", headers=pupils[0], json={"text": "42"})
    client.post(f"/api/pupil/assignments/{vocab['id']}/submit", headers=pupils[0], json={"answers": ["mushuk", "it", "kitob"]})

    # O'qituvchi — faqat o'zi bergan yozma topshiriqlar (avtomatik tekshiriladigan vocab kirmaydi)
    mine = client.get("/api/assignments/review-queue", headers=as_user(702)).json()
    assert mine["count"] == 2 and {item["title"] for item in mine["items"]} == {"Essay"}
    assert mine["items"][0]["answer_text"] == "I have a sister." and mine["items"][0]["max_score"] == 10
    # Rahbariyat — hammasi; sinf bo'yicha ham
    everything = client.get("/api/assignments/review-queue", headers=as_user(701)).json()
    assert everything["count"] == 3
    assert client.get(f"/api/assignments/review-queue?class_id={cid}", headers=as_user(701)).json()["count"] == 3
    assert client.get(f"/api/classes/{cid}/assignments", headers=as_user(702)).json()["to_review"] == 2
    assert client.get("/api/schools/overview", headers=as_user(701)).json()["to_review"] == 3

    # Baholangani navbatdan chiqadi
    first = mine["items"][0]
    graded = client.put(f"/api/assignments/{first['assignment_id']}/submissions/{first['student_id']}",
                        headers=as_user(702), json={"score": 9, "comment": "Barakalla!"})
    assert graded.status_code == 200, graded.text
    left = client.get("/api/assignments/review-queue", headers=as_user(702)).json()
    assert left["count"] == 1 and left["items"][0]["student_id"] != first["student_id"]

    # Sinfdan chiqarilgan o'quvchining javobi navbatda qolmaydi
    removed = client.request("DELETE", f"/api/classes/{cid}/students/{left['items'][0]['student_id']}",
                             headers=as_user(701), json={"reason": "Boshqa maktabga o'tdi"})
    assert removed.status_code == 200, removed.text
    assert client.get("/api/assignments/review-queue", headers=as_user(702)).json()["count"] == 0


def test_ai_tavsiyasi_pro_va_balans(monkeypatch):
    from datetime import timedelta

    import backend.ai_reader as ai_reader
    from backend.auth import ensure_school_teacher
    from backend.database import User
    from test_api import SessionLocal, utcnow

    cid, pupils = _setup()
    calls = []

    def fake_suggest(subject, title, task, answer, max_score):
        calls.append(answer)
        if answer == "xato":
            raise ai_reader.AIReadError("AI band")
        return 7, "Yaxshi, lekin grammatik xatolar bor."

    monkeypatch.setattr(ai_reader, "essay_ai_enabled", lambda: True)
    monkeypatch.setattr(ai_reader, "suggest_task_grade", fake_suggest)
    essay = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "task", "subject": "Ingliz tili", "title": "Essay", "body": "My family", "max_score": 10}).json()
    client.post(f"/api/pupil/assignments/{essay['id']}/submit", headers=pupils[0], json={"text": "I have a sister."})
    client.post(f"/api/pupil/assignments/{essay['id']}/submit", headers=pupils[1], json={"text": "xato"})
    queue = client.get("/api/assignments/review-queue", headers=as_user(702)).json()
    assert queue["ai"] == {"enabled": True, "price": 500, "free_left": 0}
    first, second = queue["items"]
    url = lambda item: f"/api/assignments/{essay['id']}/submissions/{item['student_id']}/ai-suggest"  # noqa: E731

    def teacher_state(pro=None, balance=None):
        with SessionLocal() as db:
            user = db.query(User).filter(User.tg_id == 702).one()
            teacher = ensure_school_teacher(db, user)
            if pro is not None:
                teacher.subscription_until = utcnow() + timedelta(days=30) if pro else None
            if balance is not None:
                teacher.balance = balance
            db.commit()
            return teacher.balance

    # Pro yo'q — 402; Pro bor, balans yetmaydi — 402
    assert client.post(url(first), headers=as_user(702)).status_code == 402
    teacher_state(pro=True, balance=100)
    low = client.post(url(first), headers=as_user(702))
    assert low.status_code == 402 and "mablag'" in low.json()["detail"]
    assert calls == []

    teacher_state(balance=1000)
    done = client.post(url(first), headers=as_user(702)).json()
    assert done == {"score": 7, "comment": "Yaxshi, lekin grammatik xatolar bor.", "charged": 500}
    assert teacher_state() == 500
    again = client.post(url(first), headers=as_user(702)).json()
    assert again["charged"] == 0 and len(calls) == 1 and teacher_state() == 500  # saqlangani qaytadi
    item = next(row for row in client.get("/api/assignments/review-queue", headers=as_user(702)).json()["items"]
                if row["student_id"] == first["student_id"])
    assert item["ai_score"] == 7

    # AI xato bersa — pul qaytariladi
    failed = client.post(url(second), headers=as_user(702))
    assert failed.status_code == 502 and teacher_state() == 500

    # O'quvchi javobni o'zgartirsa — eski tavsiya o'chadi
    client.post(f"/api/pupil/assignments/{essay['id']}/submit", headers=pupils[0], json={"text": "I have two sisters."})
    item = next(row for row in client.get("/api/assignments/review-queue", headers=as_user(702)).json()["items"]
                if row["student_id"] == first["student_id"])
    assert item["ai_score"] is None
