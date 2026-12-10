"""Topshiriqni qayta ishlatish: o'qituvchining kutubxonasi va boshqa sinfga nusxa berish."""

from datetime import timedelta

from test_api import as_user, client, utcnow
from test_review_queue import _setup


def test_topshiriqni_qayta_berish():
    cid, pupils = _setup()
    other = client.post("/api/classes", json={"name": "8-B"}, headers=as_user(701)).json()["id"]
    reading = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
        "kind": "reading", "subject": "Matematika", "title": "Kasrlar haqida", "body": "Matn",
        "questions": [{"text": "1/2 nima?", "options": ["yarim", "chorak"], "answer": 0}]}).json()
    client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "task", "subject": "Ingliz tili", "title": "Essay", "body": "My family"})
    client.post(f"/api/pupil/assignments/{reading['id']}/submit", headers=pupils[0], json={"answers": [0]})

    library = client.get("/api/assignments/library", headers=as_user(701)).json()["items"]
    assert [item["title"] for item in library] == ["Kasrlar haqida"]  # faqat o'zi berganlari
    assert client.get("/api/assignments/library?q=essay", headers=as_user(702)).json()["items"][0]["title"] == "Essay"

    today = (utcnow() + timedelta(hours=5)).date()
    copied = client.post(f"/api/assignments/{reading['id']}/copy", headers=as_user(701),
                         json={"class_id": other, "due_on": (today + timedelta(days=3)).isoformat()})
    assert copied.status_code == 200, copied.text
    detail = client.get(f"/api/assignments/{copied.json()['id']}", headers=as_user(701)).json()
    assert detail["title"] == "Kasrlar haqida" and detail["kind"] == "reading"
    assert all(not item["submitted"] for item in detail["students"])  # javoblar ko'chmaydi

    # Nusxa kutubxonada takrorlanmaydi; o'tgan sana — 422
    assert len(client.get("/api/assignments/library", headers=as_user(701)).json()["items"]) == 1
    assert client.post(f"/api/assignments/{reading['id']}/copy", headers=as_user(701),
                       json={"class_id": other, "due_on": (today - timedelta(days=1)).isoformat()}).status_code == 422
    essay = client.get("/api/assignments/library", headers=as_user(702)).json()["items"][0]
    assert client.post(f"/api/assignments/{essay['id']}/copy", headers=as_user(702),
                       json={"class_id": other}).status_code == 200  # yaratish qoidasi bilan bir xil: o'z fanidan
