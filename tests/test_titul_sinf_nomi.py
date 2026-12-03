"""Bot ismli titullarni yuborganda izohda qaysi sinf(lar)niki ekani yoziladi."""

from test_api import _school_with_class, as_user, client, create_test, register_teacher, reset_database


def test_ismli_titul_izohida_sinf_nomi(monkeypatch):
    from backend import main

    captions = []
    monkeypatch.setattr(main, "_send_pdf_to_telegram",
                        lambda chat_id, name, data, caption="", mime="": captions.append(caption))
    reset_database()
    h = as_user(701)
    first = _school_with_class(701)["id"]  # "10/2"
    second = client.post("/api/classes", json={"name": "9/1"}, headers=h).json()["id"]
    register_teacher(701, "Aziza", "Karimova")
    client.post(f"/api/classes/{first}/students/bulk", json={"names": ["Ali Valiyev", "Zuhra Karimova"]}, headers=h)
    client.post(f"/api/classes/{second}/students/bulk", json={"names": ["Bek Umarov"]}, headers=h)
    client.put(f"/api/classes/{first}/student-codes", json={"start": 1001, "end": 1010}, headers=h)
    client.put(f"/api/classes/{second}/student-codes", json={"start": 1101, "end": 1110}, headers=h)
    test = create_test(701, enrollment_type="closed")
    base = f"/api/teacher/tests/{test['id']}"

    def send(**params) -> list[str]:
        response = client.post(f"{base}/answer-sheet/send", params={"personal": "true", **params}, headers=h)
        assert response.status_code == 200, response.text
        return captions[-1].split("\n")

    # Bitta sinf — faqat nomi
    client.post(f"{base}/classes", json={"class_ids": [first]}, headers=h)
    lines = send()
    assert lines[0] == "🧾 Ismli titullar — 2 ta" and lines[1] == "🏫 10/2", lines
    assert lines[2].startswith("📝 "), lines

    # Ikki sinf — har birida nechta titul; tanlanganlar bitta sinfdan bo'lsa — faqat o'sha sinf
    client.post(f"{base}/classes", json={"class_ids": [second]}, headers=h)
    assert send()[1] == "🏫 9/1 — 1 ta, 10/2 — 2 ta"
    assert send(numbers="1101")[:2] == ["🧾 Ismli titullar — 1 ta", "🏫 9/1"]


def test_sinfsiz_oquvchilar_titulida_sinf_qatori_yoq(monkeypatch):
    from backend import main

    captions = []
    monkeypatch.setattr(main, "_send_pdf_to_telegram",
                        lambda chat_id, name, data, caption="", mime="": captions.append(caption))
    reset_database()
    register_teacher()
    test = create_test(enrollment_type="closed")
    base = f"/api/teacher/tests/{test['id']}"
    saved = client.post(f"{base}/scan/save", headers=as_user(555), json={"name": "Aliyev Vali", "answers": {"1": "B"}})
    assert saved.status_code == 200, saved.text
    sent = client.post(f"{base}/answer-sheet/send", params={"personal": "true"}, headers=as_user(555))
    assert sent.status_code == 200, sent.text
    assert "🏫" not in captions[-1]
