"""Namunaviy maktab: bir bosishda to'liq ma'lumotli sinov maktabi ochiladi, hamma bo'lim ishlaydi, o'chirilsa — haqiqiy maktabga qaytadi."""

from test_api import as_user, client, register_teacher, reset_database


def test_namunaviy_maktab_ochiladi_va_ochiriladi():
    reset_database()
    register_teacher(555)
    me = as_user(555)
    real = client.post("/api/schools", headers=me, json={
        "region": "Toshkent shahri", "district": "Yunusobod tumani", "name": "Haqiqiy maktab", "phone": "+998901112233"})
    assert real.status_code == 200, real.text

    created = client.post("/api/schools/demo", headers=me)
    assert created.status_code == 200, created.text
    data = created.json()
    school = data["school"]
    assert school["is_demo"] and school["my_role"] == "owner" and school["name"].startswith("Namunaviy")
    assert len(school["members"]) == 11 and data["demo_pupil"]["password"]
    # Qayta bosilsa — yangisi ochilmaydi
    assert client.post("/api/schools/demo", headers=me).json()["school"]["id"] == school["id"]
    assert client.get("/api/schools/me", headers=me).json()["school"]["id"] == school["id"]

    classes = client.get("/api/classes", headers=me)
    assert classes.status_code == 200, classes.text
    for path in ("/api/schools/overview", "/api/schools/timetable", "/api/schools/payments/summary",
                 "/api/schools/at-risk", "/api/schools/unassigned", "/api/schools/audit", "/api/schools/finance",
                 "/api/schools/parent-replies", "/api/dorm", "/api/schools/announcements"):
        response = client.get(path, headers=me)
        assert response.status_code == 200, (path, response.text)
    timetable = client.get("/api/schools/timetable", headers=me).json()
    assert "slots" not in timetable or timetable["slots"]

    seven = next(item for item in _class_list(classes.json()) if item["name"] == "7-B")
    for path in (f"/api/classes/{seven['id']}", f"/api/classes/{seven['id']}/assignments/stats",
                 f"/api/classes/{seven['id']}/tests", f"/api/classes/{seven['id']}/payments",
                 f"/api/classes/{seven['id']}/debtors", f"/api/classes/{seven['id']}/quarter-grades",
                 f"/api/classes/{seven['id']}/schedule"):
        response = client.get(path, headers=me)
        assert response.status_code == 200, (path, response.text)
    stats = client.get(f"/api/classes/{seven['id']}/assignments/stats", headers=me).json()
    assert stats["summary"]["assignments"] == 4

    # O'quvchi kabineti: namunaviy maktab faqat nomi bilan qidirilganda chiqadi
    assert not client.get("/api/pupil/schools?q=Chilonzor").json()
    found = client.get("/api/pupil/schools?q=Namunaviy").json()
    assert [item["id"] for item in found] == [school["id"]]
    pupil = data["demo_pupil"]
    login = client.post("/api/pupil/login", json={"school_id": school["id"], "login": pupil["login"], "password": pupil["password"]})
    assert login.status_code == 200, login.text
    cabinet = client.get("/api/pupil/me", headers={"X-Pupil-Session": login.json()["token"]})
    assert cabinet.status_code == 200, cabinet.text

    # Maktablar ro'yxatida ko'rinmaydi
    listed = client.get("/api/schools?region=Toshkent shahri", headers=as_user(777)).json()
    assert [item["name"] for item in listed] == ["Haqiqiy maktab"]

    # O'chirish — haqiqiy maktabga qaytadi; boshqasi o'chira olmaydi
    assert client.post("/api/schools/demo/delete", headers=as_user(777)).status_code == 404
    deleted = client.post("/api/schools/demo/delete", headers=me)
    assert deleted.status_code == 200, deleted.text
    assert deleted.json()["school"]["name"] == "Haqiqiy maktab"
    assert client.get("/api/schools/me", headers=me).json()["school"]["name"] == "Haqiqiy maktab"


def _class_list(payload):
    if isinstance(payload, list):
        return payload
    for key in ("classes", "all", "items"):
        if isinstance(payload.get(key), list):
            return payload[key]
    raise AssertionError(payload)
