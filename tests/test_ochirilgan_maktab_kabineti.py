"""Maktab o'chirilsa, uning o'quvchilari kabinetga kira olmaydi, ochiq seanslar ham yopiladi."""

from test_api import SessionLocal, as_user, client, main, reset_database


def test_ochirilgan_maktab_oquvchisi_kabinetga_kirolmaydi():
    from backend.database import PrivateSchool

    reset_database()
    main._pupil_ip_failures.clear()
    owner = as_user(701)
    created = client.post("/api/schools", json={"region": "Toshkent shahri", "district": "Chilonzor tumani",
                                                "name": "Ilm maktabi"}, headers=owner)
    assert created.status_code == 200, created.text
    school_id = created.json()["school"]["id"]
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=owner).json()["id"]
    client.put(f"/api/classes/{cid}/student-codes", json={"start": 1030, "end": 1040}, headers=owner)
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=owner)
    vali = client.get(f"/api/classes/{cid}/pupil-logins", headers=owner).json()["students"][0]

    login = {"school_id": school_id, "login": vali["login"], "password": vali["password"]}
    session = client.post("/api/pupil/login", json=login)
    assert session.status_code == 200, session.text
    pupil = {"X-Pupil-Session": session.json()["token"]}
    assert client.get("/api/pupil/me", headers=pupil).status_code == 200

    with SessionLocal() as db:
        main._soft_delete_school(db.get(PrivateSchool, school_id))
        db.commit()

    assert client.get("/api/pupil/me", headers=pupil).status_code == 401
    assert client.post("/api/pupil/login", json=login).status_code == 403
