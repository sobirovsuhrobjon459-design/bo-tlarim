"""Reading tarjimasi: vazifa jo'natilganda bir marta yaratiladi, saqlanadi va hamma o'quvchiga bir xil beriladi."""

import threading

from test_api import as_user, client, main
from test_assignments import _setup

BODY = "I have a brother. His name is Tom."
LUGAT = {"brother": "aka", "name": "ism", "have": "bor", "tom": "Tom"}


def _soxta_xizmatlar(calls, xato_soni=0):
    """Gemini soxtasi: chaqiruvlarni sanaydi; birinchi `xato_soni` marta xato beradi."""

    def gemini(words, context=""):
        calls.append(tuple(words))
        if len(calls) <= xato_soni:
            raise RuntimeError("Gemini ishlamadi")
        return {word: {"translation": LUGAT.get(word, ""), "alternatives": [], "phonetic": "", "definitions": []}
                for word in words}

    return {"gemini_glossary": gemini, "translate_many": lambda words: {}, "define_many": lambda words: {}}


class _Patch:
    def __init__(self, calls, xato_soni=0, darhol=True):
        self.fakes = _soxta_xizmatlar(calls, xato_soni)
        self.darhol = darhol

    def __enter__(self):
        self.originals = {name: getattr(main.dictionary, name) for name in self.fakes}
        self.old = main._queue_reading_glossary, main.READING_GLOSSARY_PREFETCH
        for name, fake in self.fakes.items():
            setattr(main.dictionary, name, fake)
        main.READING_GLOSSARY_PREFETCH = True
        main._glossary_failed_at.clear()
        if self.darhol:
            main._queue_reading_glossary = main._build_assignment_glossary  # fon ipi o'rniga darhol
        else:
            main._queue_reading_glossary = lambda assignment_id: None  # fon ishi bo'lmadi (masalan, server qayta yondi)
        return self

    def __exit__(self, *exc):
        for name, original in self.originals.items():
            setattr(main.dictionary, name, original)
        main._queue_reading_glossary, main.READING_GLOSSARY_PREFETCH = self.old
        main._glossary_failed_at.clear()


def _oquvchilar(cid, pupil, soni=3):
    """Sinfga yana o'quvchilar qo'shib, hammasining sessiya sarlavhalarini qaytaradi."""

    for index in range(soni - 1):
        client.post(f"/api/classes/{cid}/students", json={"full_name": f"Qodirov Ali{index}"}, headers=as_user(701))
    with main.SessionLocal() as db:
        school_id = db.get(main.SchoolClass, cid).school_id
    headers = [pupil]
    for row in client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()["students"][1:]:
        token = client.post("/api/pupil/login", json={"school_id": school_id, "login": row["login"],
                                                      "password": row["password"]}).json()["token"]
        headers.append({"X-Pupil-Session": token})
    assert len(headers) == soni
    return headers


def _saqlangan(assignment_id):
    with main.SessionLocal() as db:
        return db.get(main.Assignment, assignment_id).glossary


def _reading(cid):
    response = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
        "kind": "reading", "subject": "Ingliz tili", "title": "My family", "body": BODY,
        "questions": [{"text": "Who is Tom?", "options": ["Father", "Brother"], "answer": 1}]})
    assert response.status_code == 200, response.text
    return response.json()["id"]


def test_tarjima_jonatilganda_bir_marta_va_hammaga_bir_xil():
    cid, pupil = _setup()
    oquvchilar = _oquvchilar(cid, pupil)
    calls = []
    with _Patch(calls):
        assignment_id = _reading(cid)
        assert len(calls) == 1  # jo'natilganda — bitta AI chaqiruvi
        stored = _saqlangan(assignment_id)
        assert stored and '"aka"' in stored

        views = [client.get(f"/api/pupil/assignments/{assignment_id}", headers=h).json()["glossary"] for h in oquvchilar]
        assert views[0]["brother"]["translation"] == "aka"
        assert all(view == views[0] for view in views)  # hammaga aynan bir xil
        assert len(calls) == 1  # o'quvchilar ochganda AI qayta chaqirilmadi

        # Boshqa sinfga nusxa — tayyor lug'at ko'chadi, qayta tarjima yo'q
        copied = client.post(f"/api/assignments/{assignment_id}/copy", json={"class_id": cid}, headers=as_user(702))
        assert copied.status_code == 200, copied.text
        assert _saqlangan(copied.json()["id"]) == stored
        assert len(calls) == 1


def test_tarjima_xato_bersa_jonatish_toxtamaydi_va_keyin_bir_marta_yaratiladi():
    cid, pupil = _setup()
    oquvchilar = _oquvchilar(cid, pupil)
    calls = []
    with _Patch(calls, xato_soni=1):
        assignment_id = _reading(cid)  # AI xato berdi — vazifa baribir jo'natildi
        assert len(calls) == 1
        assert _saqlangan(assignment_id) is None

        # Xatodan keyin darhol qayta urinilmaydi (har o'quvchi AI chaqirmasin)
        assert client.get(f"/api/pupil/assignments/{assignment_id}", headers=oquvchilar[0]).status_code == 200
        assert len(calls) == 1

        # Kutish vaqti o'tdi — birinchi ochgan o'quvchida bir marta yaratiladi, qolganlariga o'sha beriladi
        main._glossary_failed_at.clear()
        views = [client.get(f"/api/pupil/assignments/{assignment_id}", headers=h).json()["glossary"] for h in oquvchilar]
        assert len(calls) == 2
        assert views[0]["brother"]["translation"] == "aka" and all(view == views[0] for view in views)
        assert _saqlangan(assignment_id) is not None


def test_bir_vaqtda_ochganda_ham_bir_marta():
    cid, pupil = _setup()
    calls = []
    with _Patch(calls, darhol=False):
        assignment_id = _reading(cid)
        assert calls == []
        results = []
        threads = [threading.Thread(target=lambda: results.append(main._build_assignment_glossary(assignment_id)))
                   for _ in range(5)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        assert len(calls) == 1 and len(set(results)) == 1 and results[0]


def test_chet_tili_bolmagan_fanda_tarjima_yoq():
    cid, pupil = _setup()
    calls = []
    with _Patch(calls):
        created = client.post(f"/api/classes/{cid}/assignments", headers=as_user(701), json={
            "kind": "reading", "subject": "Tarix", "title": "Manba", "body": "Amir Temur 1336-yilda tug'ilgan.",
            "questions": [{"text": "Qachon?", "accept": ["1336"]}]})
        assert created.status_code == 200, created.text
        assignment_id = created.json()["id"]
        view = client.get(f"/api/pupil/assignments/{assignment_id}", headers=pupil).json()
        copied = client.post(f"/api/assignments/{assignment_id}/copy", json={"class_id": cid}, headers=as_user(701))
        assert copied.status_code == 200, copied.text
    assert "glossary" not in view and view["body"].startswith("Amir Temur")
    assert calls == [] and _saqlangan(assignment_id) is None  # tarjima xizmati bekorga chaqirilmaydi

    def tarjima(subject):
        return main._reading_translates(main.Assignment(kind="reading", subject=subject))

    assert all(map(tarjima, ["Ingliz tili", "Rus tili va adabiyoti", "Grammar", "SAT", ""]))
    assert not any(map(tarjima, ["Turkiya tarixi", "Ona tili va adabiyot", "O'zbek tili", "Tabiiy fanlar", "Matematika"]))
