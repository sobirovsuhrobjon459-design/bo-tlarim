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
