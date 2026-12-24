"""O'quvchi kabineti: «Mening fanlarim» — sinf fanlarini admin yoki kurator belgilaydi."""

from test_api import _set_name, as_user, client, current_code, main, reset_database


def test_oquvchi_kabinetida_mening_fanlarim():
    """Admin yoki kurator sinf fanlarini belgilaydi; o'quvchi ularni o'qituvchi va haftalik soati bilan ko'radi."""

    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    _set_name(702, "Bobur", "Aliyev")
    school = client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                               "district": "Chilonzor tumani", "name": "Ilm maktabi"},
                         headers=as_user(701)).json()["school"]
    joined = client.post("/api/schools/join", json={"phone": "901234567", "code": current_code(school),
                                                    "subjects": ["Fizika"]}, headers=as_user(702))
    assert joined.status_code == 200, joined.text
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=as_user(701))

    # Kurator bo'lmagan o'qituvchi fanlarni belgilay olmaydi
    denied = client.put(f"/api/classes/{cid}/subjects", json={"subjects": ["Fizika"]}, headers=as_user(702))
    assert denied.status_code == 403, denied.text

    # Kurator belgilaydi: takror va bo'shliqlar tozalanadi, tartib saqlanadi
    members = client.get("/api/schools/me", headers=as_user(701)).json()["school"]["members"]
    bobur = next(member["user_id"] for member in members if "Bobur" in member["name"])
    curator = client.put(f"/api/classes/{cid}/curator", json={"user_id": bobur}, headers=as_user(701))
    assert curator.status_code == 200 and curator.json()["curator"], curator.text
    saved = client.put(f"/api/classes/{cid}/subjects", json={"subjects": [" Fizika ", "Matematika", "fizika", ""]},
                       headers=as_user(702))
    assert saved.status_code == 200, saved.text
    assert saved.json()["subjects"] == ["Fizika", "Matematika"]

    # Jadvaldagi dars fanga o'qituvchi va haftalik soat qo'shadi; belgilanmagan fan ro'yxatga kirmaydi
    for subject in ("Fizika", "Kimyo"):
        slot = client.post(f"/api/classes/{cid}/schedule", json={"weekday": 0 if subject == "Fizika" else 1,
                                                                 "start_time": "08:00", "end_time": "08:45",
                                                                 "subject": subject, "teacher_user_id": bobur},
                           headers=as_user(701))
        assert slot.status_code == 200, slot.text

    vali = client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()["students"][0]
    session = client.post("/api/pupil/login", json={"school_id": school["id"], "login": vali["login"],
                                                    "password": vali["password"]}).json()
    me = client.get("/api/pupil/me", headers={"X-Pupil-Session": session["token"]}).json()
    assert [item["name"] for item in me["subjects"]] == ["Fizika", "Matematika"]
    physics = me["subjects"][0]
    assert physics["weekly"] == 1 and len(physics["teachers"]) == 1 and "Bobur" in physics["teachers"][0], physics
    assert physics["attendance"]["rate"] is None and physics["avg"] is None
    assert me["subjects"][1]["weekly"] == 0 and me["subjects"][1]["teachers"] == []

    # Fanlar olib tashlansa — kabinetda ro'yxat bo'sh
    client.put(f"/api/classes/{cid}/subjects", json={"subjects": []}, headers=as_user(701))
    me = client.get("/api/pupil/me", headers={"X-Pupil-Session": session["token"]}).json()
    assert me["subjects"] == []

    # O'quv reja kiritilsa — fanlar qo'lda belgilanmasa ham kabinetda o'qituvchisi bilan chiqadi
    plan = client.put(f"/api/classes/{cid}/plan", headers=as_user(701),
                      json={"items": [{"subject": "Tarix", "hours": 2, "teacher_user_id": bobur}]})
    assert plan.status_code == 200, plan.text
    me = client.get("/api/pupil/me", headers={"X-Pupil-Session": session["token"]}).json()
    assert [item["name"] for item in me["subjects"]] == ["Tarix"]
    assert "Bobur" in me["subjects"][0]["teachers"][0]
