"""Sinf topshiriqlari statistikasi: o'quvchi × topshiriq jadvali, foizlar, qarzdorlar."""

from test_api import as_user, client

from test_assignments import _setup


def test_vazifa_statistikasi():
    cid, pupil = _setup()
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Karimov Anvar"}, headers=as_user(701))

    old1 = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Eski 1", "body": "1-mashq", "max_score": 5}).json()
    old2 = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Eski 2", "body": "2-mashq", "max_score": 5}).json()
    future = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "task", "subject": "Matematika", "title": "Yangi", "body": "3-mashq", "max_score": 5,
        "due_on": "2030-01-01"}).json()
    # Muddati o'tgan qilib qo'yamiz (API o'tgan sanani qabul qilmasligi mumkin)
    from test_api import main
    from datetime import date
    with main.SessionLocal() as db:
        for item in (old1, old2):
            db.get(main.Assignment, item["id"]).due_on = date(2025, 1, 1)
        db.commit()

    assert client.post(f"/api/pupil/assignments/{old1['id']}/submit", headers=pupil, json={"text": "42"}).status_code == 200
    assert client.post(f"/api/pupil/assignments/{future['id']}/submit", headers=pupil, json={"text": "7"}).status_code == 200
    vali = next(item for item in client.get(f"/api/assignments/{future['id']}", headers=as_user(701)).json()["students"]
                if item["name"] == "Aliyev Vali")["student_id"]
    client.put(f"/api/assignments/{future['id']}/submissions/{vali}", headers=as_user(701), json={"score": 4})

    stats = client.get(f"/api/classes/{cid}/assignments/stats", headers=as_user(701))
    assert stats.status_code == 200, stats.text
    data = stats.json()
    assert [item["title"] for item in data["assignments"]] == ["Eski 1", "Eski 2", "Yangi"]
    rows = {row["name"]: row for row in data["students"]}
    assert [cell["state"] for cell in rows["Aliyev Vali"]["cells"]] == ["wait", "missed", "done"]
    assert rows["Aliyev Vali"]["cells"][0]["late"] and rows["Aliyev Vali"]["late"] == 1
    assert rows["Aliyev Vali"]["done"] == 2 and rows["Aliyev Vali"]["percent"] == 67
    assert rows["Aliyev Vali"]["avg_score"] == 80
    assert [cell["state"] for cell in rows["Karimov Anvar"]["cells"]] == ["missed", "missed", "open"]
    assert data["summary"]["completion"] == 33 and data["summary"]["debtors"] == 1
    assert data["summary"]["to_grade"] == 1 and data["summary"]["late"] == 1
    assert data["assignments"][0]["to_grade"] == 1 and data["assignments"][2]["avg_score"] == 80
    assert data["subjects"] == ["Matematika"] and data["trend"]

    # Fan filtri va boshqa fan o'qituvchisi faqat o'z fanini ko'radi
    assert client.get(f"/api/classes/{cid}/assignments/stats?subject=Kimyo", headers=as_user(701)).json()["assignments"] == []
    assert client.get(f"/api/classes/{cid}/assignments/stats", headers=as_user(703)).json()["summary"]["assignments"] == 0
