"""O'quvchi kabineti sozlamalari: joriy login va parol o'quvchida ham, kuratorda ham ko'rinib turadi."""

from test_api import _set_name, as_user, client, main, reset_database


def test_oquvchi_kabinetida_joriy_login_parol_korinadi():
    """Maktab bergan parol, o'quvchi almashtirgani va kurator qayta bergani — har doim joriysi ko'rinadi."""

    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    school = client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                               "district": "Chilonzor tumani", "name": "Ilm maktabi"},
                         headers=as_user(701)).json()["school"]
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=as_user(701))

    def staff_view():
        return client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()["students"][0]

    def sign_in(login, password):
        answer = client.post("/api/pupil/login", json={"school_id": school["id"], "login": login, "password": password})
        assert answer.status_code == 200, answer.text
        return {"X-Pupil-Session": answer.json()["token"]}

    given = staff_view()
    pupil = sign_in(given["login"], given["password"])
    shown = client.get("/api/pupil/credentials", headers=pupil)
    assert shown.json() == {"login": given["login"], "password": given["password"]}
    assert shown.headers["cache-control"] == "no-store"

    # O'quvchi almashtirdi — o'zida ham, kuratorda ham yangisi
    changed = client.post("/api/pupil/password", headers=pupil,
                          json={"old_password": given["password"], "new_password": "bahor<2027>"})
    assert changed.status_code == 200, changed.text
    assert client.get("/api/pupil/credentials", headers=pupil).json()["password"] == "bahor<2027>"
    assert staff_view()["password"] == "bahor<2027>"

    # Kurator yangi parol berdi — eski seans tugaydi, yangi kirishda yangi parol ko'rinadi
    fresh = client.post(f"/api/classes/{cid}/students/{given['id']}/pupil-password", headers=as_user(701), json={}).json()
    assert client.get("/api/pupil/credentials", headers=pupil).status_code == 401
    pupil = sign_in(fresh["login"], fresh["password"])
    assert client.get("/api/pupil/credentials", headers=pupil).json()["password"] == fresh["password"]

    # Seanssiz parol berilmaydi va umumiy kabinet ma'lumotida parol yo'q
    assert client.get("/api/pupil/credentials").status_code == 401
    assert fresh["password"] not in client.get("/api/pupil/me", headers=pupil).text
