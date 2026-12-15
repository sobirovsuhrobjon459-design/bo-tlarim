"""Online topshiriqlar: o'qituvchi sinfga beradi, o'quvchi kabinetida bajaradi, ball natijalarga tushadi."""

from test_api import _set_name, as_user, client, current_code, main, reset_database


def _setup():
    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    _set_name(702, "Bobur", "Aliyev")
    _set_name(703, "Dilnoza", "Rahimova")
    school = client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                               "district": "Chilonzor tumani", "name": "Ilm maktabi"},
                         headers=as_user(701)).json()["school"]
    for tg_id, subject in ((702, "Ingliz tili"), (703, "Kimyo")):
        joined = client.post("/api/schools/join", json={"phone": "901234567", "code": current_code(school),
                                                        "subjects": [subject]}, headers=as_user(tg_id))
        assert joined.status_code == 200, joined.text
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=as_user(701))
    vali = client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()["students"][0]
    session = client.post("/api/pupil/login", json={"school_id": school["id"], "login": vali["login"],
                                                    "password": vali["password"]}).json()
    return cid, {"X-Pupil-Session": session["token"]}


def test_topshiriq_vocabulary_va_reading_avtomatik_tekshiriladi():
    cid, pupil = _setup()

    # Fan o'qituvchisi faqat o'z fani bo'yicha beradi
    other = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "task", "subject": "Kimyo", "title": "Mashq", "body": "12-mashq"})
    assert other.status_code == 403, other.text
    listing = client.get(f"/api/classes/{cid}/assignments", headers=as_user(702)).json()
    assert listing["subjects"] == ["Ingliz tili"] and listing["can_create"]

    vocab = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "vocab", "title": "Unit 1 words", "words": [
            {"word": "apple", "translation": "olma"}, {"word": "book", "translation": "kitob"},
            {"word": "cat", "translation": "mushuk"}]})
    assert vocab.status_code == 200, vocab.text
    assert vocab.json()["subject"] == "Ingliz tili" and vocab.json()["points"] == 3

    reading = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "reading", "subject": "Ingliz tili", "title": "My family", "body": "I have a brother. His name is Tom.",
        "questions": [
            {"text": "Who is Tom?", "options": ["Father", "Brother", "Sister"], "answer": 1},
            {"text": "Write his name", "accept": ["Tom"]}]})
    assert reading.status_code == 200, reading.text
    bad = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "reading", "title": "X", "body": "Matn", "questions": [{"text": "?", "options": ["a", "b"]}]})
    assert bad.status_code == 422

    # Kimyo o'qituvchisi ingliz tili topshiriqlarini ko'rmaydi, admin ko'radi
    assert client.get(f"/api/classes/{cid}/assignments", headers=as_user(703)).json()["assignments"] == []
    assert len(client.get(f"/api/classes/{cid}/assignments", headers=as_user(701)).json()["assignments"]) == 2

    me = client.get("/api/pupil/me", headers=pupil).json()
    assert {item["title"] for item in me["assignments"]} == {"Unit 1 words", "My family"}
    assert not any(item["done"] for item in me["assignments"])

    # O'quvchiga to'g'ri javoblar berilmaydi
    view = client.get(f"/api/pupil/assignments/{reading.json()['id']}", headers=pupil).json()
    assert "answer" not in view["questions"][0] and "accept" not in view["questions"][1]

    done = client.post(f"/api/pupil/assignments/{reading.json()['id']}/submit", headers=pupil,
                       json={"answers": [1, "  tom "]}).json()
    assert done["mine"]["score"] == 2 and done["mine"]["marks"] == [True, True]
    words = client.post(f"/api/pupil/assignments/{vocab.json()['id']}/submit", headers=pupil,
                        json={"answers": ["olma", "mushuk", "mushuk"]}).json()
    assert words["mine"]["score"] == 2 and words["mine"]["marks"] == [True, False, True]
    again = client.post(f"/api/pupil/assignments/{vocab.json()['id']}/submit", headers=pupil,
                        json={"answers": ["x", "y", "z"]}).json()
    assert again["mine"]["score"] == words["mine"]["score"] and again["mine"]["tries"] == 2  # eng yaxshi ball qoladi

    detail = client.get(f"/api/assignments/{reading.json()['id']}", headers=as_user(702)).json()
    assert detail["students"][0]["submitted"] and detail["students"][0]["score"] == 2
    me = client.get("/api/pupil/me", headers=pupil).json()
    assert all(item["done"] for item in me["assignments"])
    # «Natijalar» tabi uchun: topshirilgan vaqt va kechikish belgisi
    assert all(item["submitted_at"] and item["late"] is False for item in me["assignments"])
    assert any(item["source"] == "assignment" and item["title"] == "My family" for item in me["results"])


def test_oddiy_topshiriqni_oqituvchi_baholaydi():
    cid, pupil = _setup()
    task = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Uy vazifasi", "body": "12-mashqni bajaring", "max_score": 5,
        "due_on": "2030-01-01"}).json()
    assert client.post(f"/api/pupil/assignments/{task['id']}/submit", headers=pupil, json={"text": " "}).status_code == 422
    sent = client.post(f"/api/pupil/assignments/{task['id']}/submit", headers=pupil, json={"text": "Javob: 42"}).json()
    assert sent["mine"]["score"] is None and sent["mine"]["text"] == "Javob: 42" and not sent["mine"]["late"]

    student_id = client.get(f"/api/assignments/{task['id']}", headers=as_user(701)).json()["students"][0]["student_id"]
    # Boshqa fan o'qituvchisi baholay olmaydi, ball maksimumdan oshmaydi
    assert client.put(f"/api/assignments/{task['id']}/submissions/{student_id}", headers=as_user(702),
                      json={"score": 5}).status_code == 403
    assert client.put(f"/api/assignments/{task['id']}/submissions/{student_id}", headers=as_user(701),
                      json={"score": 6}).status_code == 422
    graded = client.put(f"/api/assignments/{task['id']}/submissions/{student_id}", headers=as_user(701),
                        json={"score": 4, "comment": "Yaxshi"})
    assert graded.status_code == 200, graded.text
    view = client.get(f"/api/pupil/assignments/{task['id']}", headers=pupil).json()
    assert view["mine"]["score"] == 4 and view["mine"]["comment"] == "Yaxshi"
    # Baholangandan keyin o'zgartirib bo'lmaydi
    assert client.post(f"/api/pupil/assignments/{task['id']}/submit", headers=pupil, json={"text": "yangi"}).status_code == 409

    # O'chirilgan topshiriq o'quvchida ko'rinmaydi
    assert client.delete(f"/api/assignments/{task['id']}", headers=as_user(701)).status_code == 200
    assert client.get("/api/pupil/me", headers=pupil).json()["assignments"] == []
