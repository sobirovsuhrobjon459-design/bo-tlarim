"""Bepul testda AI esse tekshiruvi pulini o'qituvchi (balansidan) yoki o'quvchi (testdan oldin Payme/Click) to'laydi."""

import os

# test_api birinchi: u muhitni (Payme kalitlari, sinov bazasi) backend yuklanishidan oldin sozlaydi
from test_api import (
    SessionLocal, _capture_result_notices, _subject_key, _wait_essay, as_user, balance_of, client, create_test,
    give_pro, payme, register_teacher, reset_database,
)

from backend import ai_reader, main  # noqa: E402

ESSAY = dict(subject="Ona tili va adabiyot", duration=180, essay=True, essay_topic="Ona yurt")


def _set_balance(value: int, tg_id: int = 555) -> None:
    with SessionLocal() as session:
        user = session.query(main.User).filter_by(tg_id=tg_id).one()
        session.query(main.Teacher).filter(main.Teacher.user_id == user.id).update({"balance": value})
        session.commit()


def _fee_payer(test_id: int) -> str:
    with SessionLocal() as session:
        return session.get(main.Test, test_id).essay_fee_payer


def test_esse_pulini_oquvchi_tolaydi():
    """O'quvchi to'laydigan bepul testda: 1 000 so'm testdan oldin, pul platformaga; o'qituvchi balansidan olinmaydi."""

    reset_database()
    register_teacher()
    give_pro()  # AI esse tekshiruvi — faqat Chittak Pro'da
    teacher = as_user(555)
    key = _subject_key("Ona tili va adabiyot")
    created = create_test(**ESSAY, key_questions=key, essay_ai=True, essay_fee_payer="student")
    assert _fee_payer(created["id"]) == "student"

    info = client.get(f"/api/tests/{created['code']}", headers=as_user(8100)).json()
    assert info["price"] == 1000 and info["essay_fee"] is True and info["paid"] is False, info
    assert client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(8100)).status_code == 402

    payment = client.post(f"/api/tests/{created['code']}/pay", json={}, headers=as_user(8100)).json()
    assert payment["paid"] is False and payment["amount"] == 1000, payment
    sent, restore = _capture_result_notices()
    original = ai_reader.grade_essay, os.environ.pop("ANTHROPIC_API_KEY", None)
    os.environ["ANTHROPIC_API_KEY"] = "test"
    ai_reader.grade_essay = lambda subject, text, max_score, topic: (20, "Yaxshi")
    try:
        payme("CreateTransaction", {"id": "tx-esse", "time": 1, "account": {"payment_id": str(payment["payment_id"])},
                                    "amount": 1000 * 100})
        payme("PerformTransaction", {"id": "tx-esse"})
        assert balance_of() == 0  # esse puli — to'liq platformaniki, o'qituvchiga ulush yo'q
        assert client.get(f"/api/tests/{created['code']}", headers=as_user(8100)).json()["paid"] is True

        started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(8100))
        assert started.status_code == 200, started.text
        attempt_id = started.json()["attempt_id"]
        finished = client.post(f"/api/attempts/{attempt_id}/finish", headers=as_user(8100),
                               json={"answers": {"essay": "Ona yurt haqida esse. " * 30}})
        assert finished.status_code == 200, finished.text

        # O'qituvchi balansi 0 bo'lsa ham AI baholaydi — pulni o'quvchi to'lagan
        essay = _wait_essay(f"/api/teacher/tests/{created['id']}/students/{attempt_id}/detail", teacher)
        assert essay["score"] == 20 and essay["ai_fee"] == 0, essay
        assert balance_of() == 0
    finally:
        restore()
        ai_reader.grade_essay = original[0]
        os.environ.pop("ANTHROPIC_API_KEY", None)
        if original[1] is not None:
            os.environ["ANTHROPIC_API_KEY"] = original[1]


def test_esse_pulini_oqituvchi_tolaydi_va_tanlov_faqat_bepul_ai_testda():
    """Odatiy holat — o'qituvchi to'laydi; pullik, o'qituvchi baholaydigan yoki oflayn testda tanlov e'tiborsiz."""

    reset_database()
    register_teacher()
    give_pro()  # AI esse tekshiruvi — faqat Chittak Pro'da
    key = _subject_key("Ona tili va adabiyot")

    by_teacher = create_test(**ESSAY, key_questions=key, essay_ai=True)
    assert _fee_payer(by_teacher["id"]) == "teacher"
    info = client.get(f"/api/tests/{by_teacher['code']}", headers=as_user(8200)).json()
    assert info["price"] == 0 and info["essay_fee"] is False and info["paid"] is True

    paid = create_test(**ESSAY, key_questions=key, essay_ai=True, essay_fee_payer="student", price=10_000)
    graded_by_teacher = create_test(**ESSAY, key_questions=key, essay_fee_payer="student")
    offline = create_test(**ESSAY, key_questions=key, essay_ai=True, essay_fee_payer="student", enrollment_type="closed")
    for created in (paid, graded_by_teacher, offline):
        assert _fee_payer(created["id"]) == "teacher"
    assert client.get(f"/api/tests/{paid['code']}", headers=as_user(8200)).json()["price"] == 10_000

    # Payme/Click ulanmagan — o'quvchidan pul olib bo'lmaydi
    original = main.PAYME_MERCHANT_ID, main.CLICK_SERVICE_ID
    main.PAYME_MERCHANT_ID, main.CLICK_SERVICE_ID = "", ""
    try:
        response = client.post("/api/teacher/tests", headers=as_user(555), json={
            "title": "Esse", "mode": "key", "enrollment_type": "open", "price": 0, "key_questions": key,
            **ESSAY, "essay_ai": True, "essay_fee_payer": "student",
        })
        assert response.status_code == 422 and "Payme/Click" in response.text, response.text
    finally:
        main.PAYME_MERCHANT_ID, main.CLICK_SERVICE_ID = original


def test_esseni_faqat_claude_tekshiradi():
    """Faqat Gemini kaliti bo'lsa — esse AI'siz (o'qituvchi baholaydi), titul kataklarini esa Gemini o'qiydi."""

    names = ("GEMINI_API_KEY", "ANTHROPIC_API_KEY")
    saved = {name: os.environ.pop(name, None) for name in names}
    try:
        os.environ["GEMINI_API_KEY"] = "g"
        assert ai_reader.essay_provider() is None and ai_reader.ai_provider() == "gemini"
        try:
            ai_reader.grade_essay("Ona tili va adabiyot", "matn", 24, "mavzu")
        except ai_reader.AIReadError:
            pass
        else:
            raise AssertionError("Esse Gemini'ga yuborildi")
    finally:
        for name in names:
            os.environ.pop(name, None)
        os.environ.update({name: value for name, value in saved.items() if value is not None})
