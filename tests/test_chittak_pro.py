"""Chittak Pro: AI (Claude) esse tekshiruvi faqat Pro'da, Pro'da chegirmali narx, test sahifasida Pro belgisi."""

import os

# test_api birinchi: u muhitni (Payme kalitlari, sinov bazasi) backend yuklanishidan oldin sozlaydi
from test_api import (
    SessionLocal, _capture_result_notices, _subject_key, _wait_essay, as_user, balance_of, client, give_pro,
    register_teacher, reset_database,
)

from backend import ai_reader, main  # noqa: E402

ESSAY = dict(subject="Ona tili va adabiyot", duration=180, essay=True, essay_topic="Ona yurt")


def _new_test(key: list, **fields):
    return client.post("/api/teacher/tests", headers=as_user(555), json={
        "title": "Esse", "mode": "key", "enrollment_type": "open", "price": 0, "key_questions": key, **ESSAY, **fields,
    })


def _set_balance(value: int) -> None:
    with SessionLocal() as session:
        user = session.query(main.User).filter_by(tg_id=555).one()
        session.query(main.Teacher).filter(main.Teacher.user_id == user.id).update({"balance": value})
        session.commit()


def _write_essay(code: str, tg_id: int) -> int:
    started = client.post(f"/api/tests/{code}/start", json={}, headers=as_user(tg_id))
    assert started.status_code == 200, started.text
    attempt_id = started.json()["attempt_id"]
    finished = client.post(f"/api/attempts/{attempt_id}/finish", headers=as_user(tg_id),
                           json={"answers": {"essay": "Ona yurt haqida esse. " * 30}})
    assert finished.status_code == 200, finished.text
    return attempt_id


def test_ai_esse_tekshiruvi_faqat_chittak_pro_da():
    reset_database()
    register_teacher()
    teacher = as_user(555)
    key = _subject_key("Ona tili va adabiyot")

    # Pro yo'q: AI tanlab bo'lmaydi, o'qituvchi baholaydigan esse — bemalol
    denied = _new_test(key, essay_ai=True)
    assert denied.status_code == 403 and "Chittak Pro" in denied.text, denied.text
    plain = _new_test(key)
    assert plain.status_code == 200, plain.text
    assert client.get("/api/teacher/card", headers=teacher).json()["pro"] is False
    assert client.get(f"/api/tests/{plain.json()['code']}", headers=as_user(8300)).json()["author_pro"] is False

    # Pro bor: AI tanlanadi, test sahifasida Pro belgisi
    give_pro()
    card = client.get("/api/teacher/card", headers=teacher).json()
    assert card["pro"] is True and card["pro_essay_price"] == main.AI_ESSAY_PRICE_PRO
    by_teacher = _new_test(key, essay_ai=True).json()
    by_student = _new_test(key, essay_ai=True, essay_fee_payer="student").json()
    info = client.get(f"/api/tests/{by_teacher['code']}", headers=as_user(8300)).json()
    assert info["author_pro"] is True and info["price"] == 0, info
    info = client.get(f"/api/tests/{by_student['code']}", headers=as_user(8300)).json()
    assert info["price"] == main.AI_ESSAY_PRICE and info["essay_fee"] is True, info

    sent, restore = _capture_result_notices()
    original = ai_reader.grade_essay, os.environ.pop("ANTHROPIC_API_KEY", None)
    os.environ["ANTHROPIC_API_KEY"] = "test"
    ai_reader.grade_essay = lambda subject, text, max_score, topic: (20, "Yaxshi")
    try:
        # Pro chegirmasi: o'qituvchi balansidan AI_ESSAY_PRICE_PRO yechiladi (oddiy narxdan arzon)
        assert main.AI_ESSAY_PRICE_PRO < main.AI_ESSAY_PRICE
        _set_balance(main.AI_ESSAY_PRICE_PRO)
        attempt_id = _write_essay(by_teacher["code"], 8301)
        url = f"/api/teacher/tests/{by_teacher['id']}/students/{attempt_id}/detail"
        essay = _wait_essay(url, teacher)
        assert essay["score"] == 20 and essay["ai_fee"] == main.AI_ESSAY_PRICE_PRO and essay["pro"] is True, essay
        assert balance_of() == 0

        # Pro tugadi: o'quvchidan esse puli olinmaydi, AI baholamaydi, belgi yo'qoladi
        give_pro(days=-1)
        info = client.get(f"/api/tests/{by_student['code']}", headers=as_user(8302)).json()
        assert info["price"] == 0 and info["essay_fee"] is False and info["author_pro"] is False, info
        _set_balance(10_000)
        late = _write_essay(by_teacher["code"], 8303)
        graded = client.post(f"/api/teacher/tests/{by_teacher['id']}/students/{late}/essay/ai", headers=teacher)
        assert graded.status_code == 402 and "Chittak Pro" in graded.text, graded.text
        essay = client.get(f"/api/teacher/tests/{by_teacher['id']}/students/{late}/detail", headers=teacher).json()["essay"]
        assert essay["pro"] is False and essay["ai_score"] is None and essay["score"] is None, essay
        assert balance_of() == 10_000  # Pro'siz pul yechilmaydi
    finally:
        restore()
        ai_reader.grade_essay = original[0]
        os.environ.pop("ANTHROPIC_API_KEY", None)
        if original[1] is not None:
            os.environ["ANTHROPIC_API_KEY"] = original[1]
