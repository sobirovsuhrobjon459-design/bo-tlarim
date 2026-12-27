"""O'quvchi kabineti: profil — xodimlar ko'radigan o'quvchi sahifasidagi ma'lumotlar bilan, o'quvchi ularni o'zi ham tahrirlaydi."""

from test_api import _set_name, as_user, client, main, reset_database


def test_oquvchi_kabinetida_profil_malumotlari():
    """Login-parol bilan kirgan o'quvchi o'z manzili, telefoni, holati, yotoqxonasi va to'lovini ko'radi."""

    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                      "district": "Chilonzor tumani", "name": "Ilm maktabi"}, headers=as_user(701))
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    client.put(f"/api/classes/{cid}/student-codes", json={"start": 1030, "end": 1040}, headers=as_user(701))
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=as_user(701))
    logins = client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()
    vali = logins["students"][0]
    contact = client.put(f"/api/classes/{cid}/students/{vali['id']}/contact", headers=as_user(701), json={
        "region": "Toshkent shahri", "district": "Chilonzor tumani", "address": "Bunyodkor 5", "phone": "+998901234567",
        "grade": 7,
    })
    assert contact.status_code == 200, contact.text

    school_id = client.get("/api/pupil/schools", params={"q": "ilm"}).json()[0]["id"]
    session = client.post("/api/pupil/login", json={"school_id": school_id, "login": vali["login"],
                                                    "password": vali["password"]}).json()
    me = client.get("/api/pupil/me", headers={"X-Pupil-Session": session["token"]}).json()
    assert me["region"] == "Toshkent shahri" and me["district"] == "Chilonzor tumani" and me["address"] == "Bunyodkor 5"
    assert me["phone"] and me["grade"] == 7 and me["code"] == vali["code"]
    assert me["status"]["status"] == "at_school"  # holati (maktabda / kasal …) — xodim sahifasidagidek
    assert me["dorm"] is None  # yotoqxonaga joylashtirilmagan
    assert "payments" in me  # oylik to'lov (qarz) — sinfda to'lov yuritilsa


def test_oquvchi_shaxsiy_malumotlarini_ozi_tahrirlaydi():
    """O'quvchi kabinetida kiritgan ma'lumot xodimlar sahifasida ham chiqadi; ismi o'zgarmaydi, xato qiymat rad etiladi."""

    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    school = client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                               "district": "Chilonzor tumani", "name": "Ilm maktabi"},
                         headers=as_user(701)).json()["school"]
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    for name in ("Aliyev Vali", "Boqiyev Ali"):
        client.post(f"/api/classes/{cid}/students", json={"full_name": name}, headers=as_user(701))
    students = client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()["students"]
    vali = next(item for item in students if item["name"] == "Aliyev Vali")
    token = client.post("/api/pupil/login", json={"school_id": school["id"], "login": vali["login"],
                                                  "password": vali["password"]}).json()["token"]
    pupil = {"X-Pupil-Session": token}
    body = {"birth_date": "2012-05-14", "grade": 7, "phone": "90 123 45 67", "region": "Toshkent shahri",
            "district": "Chilonzor tumani", "mahalla": "Yakkatut MFY", "address": "Bunyodkor 5"}

    saved = client.put("/api/pupil/profile", headers=pupil, json={**body, "full_name": "Boshqa Ism"})
    assert saved.status_code == 200, saved.text
    me = client.get("/api/pupil/me", headers=pupil).json()
    assert {key: me[key] for key in body} == {**body, "phone": "+998901234567"}
    assert me["name"] == "Aliyev Vali"

    # Xodimlar o'sha ma'lumotni ko'radi, sinfdoshiniki o'zgarmagan
    with main.SessionLocal() as db:
        rows = {row.full_name: row for row in db.query(main.ClassStudent).all()}
        assert rows["Aliyev Vali"].phone == "+998901234567" and str(rows["Aliyev Vali"].birth_date) == "2012-05-14"
        assert rows["Boqiyev Ali"].phone is None and rows["Boqiyev Ali"].birth_date is None

    # Xato qiymat — hech narsa saqlanmaydi
    for wrong in ({"phone": "123"}, {"birth_date": "2999-01-01"}, {"grade": 12}, {"district": "Yo'q tuman"}):
        assert client.put("/api/pupil/profile", headers=pupil, json={**body, **wrong}).status_code == 422
    assert client.get("/api/pupil/me", headers=pupil).json()["phone"] == "+998901234567"
    assert client.put("/api/pupil/profile", json=body).status_code == 401

    # Tahrirlash: bo'sh qoldirilgan maydon o'chadi
    client.put("/api/pupil/profile", headers=pupil, json={**body, "phone": None, "grade": 8})
    me = client.get("/api/pupil/me", headers=pupil).json()
    assert me["phone"] is None and me["grade"] == 8
