"""Tarmoq xatosidan keyin o'zgartiruvchi so'rovni qayta yuborish — amal ikki marta bajarilmaydi (X-Request-Id)."""

from test_api import SessionLocal, as_user, client, create_test, register_teacher, reset_database


def _tests_count():
    from backend.database import Test

    with SessionLocal() as session:
        return session.query(Test).count()


def test_qayta_urinishda_amal_ikki_marta_bajarilmaydi():
    reset_database()
    register_teacher()
    create_test()  # create_test yordamchisi uchun boshlang'ich holat
    before = _tests_count()

    body = {
        "title": "Qayta urinish", "subject": "Matematika", "mode": "key", "enrollment_type": "open",
        "price": 0, "duration": 30,
        "key_questions": [{"number": 1, "question_type": "single", "option_count": 4, "correct": "B"}],
    }
    headers = {**as_user(555), "X-Request-Id": "req-0001-abcdef"}
    first = client.post("/api/teacher/tests", json=body, headers=headers)
    second = client.post("/api/teacher/tests", json=body, headers=headers)
    assert first.status_code == second.status_code == 200, second.text
    assert first.json()["id"] == second.json()["id"]
    assert _tests_count() == before + 1

    # Boshqa foydalanuvchi o'sha id bilan birovning javobini ololmaydi — o'zi uchun bajariladi
    register_teacher(556, "Boshqa", "Ustoz")
    other = client.post("/api/teacher/tests", json=body, headers={**as_user(556), "X-Request-Id": "req-0001-abcdef"})
    assert other.status_code == 200 and other.json()["id"] != first.json()["id"]

    # Id'siz yoki yangi id bilan — har safar yangi amal
    client.post("/api/teacher/tests", json=body, headers=as_user(555))
    client.post("/api/teacher/tests", json=body, headers={**as_user(555), "X-Request-Id": "req-0002-abcdef"})
    assert _tests_count() == before + 4


def test_frontend_ozgartiruvchi_sorovga_id_beradi():
    from pathlib import Path

    source = Path(__file__).resolve().parents[1].joinpath("frontend/js/app.js").read_text(encoding="utf-8")
    assert 'headers["X-Request-Id"] = newRequestId()' in source
