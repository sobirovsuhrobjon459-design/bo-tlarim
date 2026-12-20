"""Test natijasi o'quvchi va ota-onaning Telegram'iga: titul natijasi — darhol, onlayn test — yopilganda."""

from test_api import SessionLocal, as_user, client, create_test, main
from test_pupil_telegram import _connect, _setup


def test_titul_natijasi_ota_onaga_darhol(monkeypatch):
    from backend.database import Attempt

    cid, pupil = _setup()
    sent = []
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: sent.extend(messages))
    _connect(pupil, 9001, "Vali", "pupil")
    _connect(pupil, 9002, "Aliyev Botir", "parent")

    assert client.post("/api/teacher/register", headers=as_user(701),
                       json={"first_name": "Aziza", "last_name": "Karimova"}).status_code == 200
    exam = create_test(701, enrollment_type="closed", title="Kasrlar nazorati")
    attached = client.post(f"/api/teacher/tests/{exam['id']}/classes", headers=as_user(701), json={"class_ids": [cid]})
    assert attached.status_code == 200, attached.text
    with SessionLocal() as db:
        attempt_id = db.query(Attempt).filter_by(test_id=exam["id"]).one().id

    def scan(answers):
        saved = client.post(f"/api/teacher/tests/{exam['id']}/scan/save", headers=as_user(701),
                            json={"attempt_id": attempt_id, "answers": answers})
        assert saved.status_code == 200, saved.text

    scan({"1": "B", "2": "C"})
    assert [chat for chat, *_ in sent] == [9001, 9002]
    assert "Test natijasi · Matematika" in sent[0][1] and "«Kasrlar nazorati»: 2 /" in sent[0][1]
    assert sent[1][1].startswith("👤 Vali\n")  # ota-onaga farzandining ismi bilan

    # Javobni tuzatish qayta xabar yubormaydi
    sent.clear()
    scan({"1": "A"})
    assert sent == []

    # «Test natijalari» o'chirilsa — xabar yo'q
    client.put("/api/pupil/telegram/prefs", headers=pupil, json={"off": ["result"]})
    client.post(f"/api/teacher/tests/{exam['id']}/students/{attempt_id}/reset", headers=as_user(701))
    other = create_test(701, enrollment_type="closed", title="Ikkinchi")
    client.post(f"/api/teacher/tests/{other['id']}/classes", headers=as_user(701), json={"class_ids": [cid]})
    with SessionLocal() as db:
        other_attempt = db.query(Attempt).filter_by(test_id=other["id"]).one().id
    client.post(f"/api/teacher/tests/{other['id']}/scan/save", headers=as_user(701),
                json={"attempt_id": other_attempt, "answers": {"1": "B"}})
    assert sent == []


def test_onlayn_natija_test_yopilganda(monkeypatch):
    cid, pupil = _setup()
    sent = []
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: sent.extend(messages))
    _connect(pupil, 9001, "Vali", "pupil")
    _connect(pupil, 9002, "Aliyev Botir", "parent")
    client.post("/api/teacher/register", headers=as_user(701), json={"first_name": "Aziza", "last_name": "Karimova"})
    online = create_test(701, title="Onlayn sinov")

    # Vali o'z Telegram'i (9001) bilan ishlaydi; begona o'quvchi (9100) kabinetga ulanmagan
    for tg_id in (9001, 9100):
        started = client.post(f"/api/tests/{online['code']}/start", json={}, headers=as_user(tg_id)).json()
        client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {"1": "B"}}, headers=as_user(tg_id))
    assert sent == []  # natija hali o'quvchiga ochilmagan

    closed = client.post(f"/api/teacher/tests/{online['id']}/close?force=true", headers=as_user(701))
    assert closed.status_code == 200, closed.text
    assert [chat for chat, *_ in sent] == [9001, 9002]
    assert "«Onlayn sinov»" in sent[0][1] and sent[1][1].startswith("👤 Vali\n")

    # Qayta ochib yopilsa — takrorlanmaydi
    sent.clear()
    client.post(f"/api/teacher/tests/{online['id']}/reopen", headers=as_user(701))
    client.post(f"/api/teacher/tests/{online['id']}/close?force=true", headers=as_user(701))
    assert sent == []
