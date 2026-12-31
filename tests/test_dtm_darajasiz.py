"""DTM testida A+ … NC daraja hech qayerda chiqmaydi — savollar soni 90 ta bo'lmasa ham."""

import io

import pytest
from openpyxl import load_workbook

from test_api import (  # avval test_api: u sinov muhitini sozlaydi
    SessionLocal, _capture_result_notices, as_user, client, create_test, main, register_teacher, reset_database,
)
from backend.database import Test as DbTest

GRADES = {"A+", "A", "B+", "B", "C+", "C", "NC"}


def _finished_test(count: int, test_type: str, subject: str) -> tuple[str, int, str]:
    """Ikki o'quvchi yechib, yakunlangan test: (manzil, urinish raqami, PDF matni)."""
    fitz = pytest.importorskip("fitz")
    reset_database()
    register_teacher()
    key = [{"number": n, "question_type": "single", "option_count": 4, "correct": "A"} for n in range(1, count + 1)]
    created = create_test(subject=subject, duration=180, key_questions=key, test_type=test_type)
    attempts = []
    _, restore = _capture_result_notices()
    try:
        for user_id, right in ((901, count), (902, count // 3)):
            started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(user_id)).json()
            answers = {str(n): "A" if n <= right else "B" for n in range(1, count + 1)}
            done = client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": answers}, headers=as_user(user_id))
            assert done.status_code == 200, done.text
            attempts.append(started["attempt_id"])
    finally:
        restore()
    with SessionLocal() as session:
        session.get(DbTest, created["id"]).status = "closed"
        session.commit()
    base = f"/api/teacher/tests/{created['id']}"
    pdf = client.get(f"{base}/pdf", headers=as_user(555))
    assert pdf.status_code == 200, pdf.text
    text = "\n".join(page.get_text() for page in fitz.open(stream=pdf.content, filetype="pdf"))
    return base, attempts[0], text


@pytest.mark.parametrize("count", [90, 30])
def test_dtm_testida_daraja_chiqmaydi(count):
    base, attempt_id, pdf = _finished_test(count, "dtm", "DTM testi")

    results = client.get(f"{base}/results", headers=as_user(555)).json()
    assert [row["grade"] for row in results["rows"]] == [None, None]
    assert [row["rank"] for row in results["rows"]] == [1, 2]
    # 90 ta savolda — DTM bali; boshqa sonda — oddiy testdagidek to'g'ri javoblar soni va foiz
    assert results["uses_rasch"] is (count == 90)
    assert [row["dtm_ball"] for row in results["rows"]] == ([189.0, 33.0] if count == 90 else [None, None])

    # O'quvchining «Natijangiz» sahifasi va ulashiladigan natija kartasi
    review = client.get(f"/api/me/attempts/{attempt_id}/review", headers=as_user(901)).json()
    assert review["grade"] is None and review["rank"] == 1, review
    with SessionLocal() as session:
        user = session.query(main.User).filter_by(tg_id=901).one()
        card = main._result_card_data(session, user, attempt_id)
    # Rasch bali va foizi o'quvchiga ko'rsatilmaydi: 90 savolda — DTM bali, boshqa sonda — to'g'ri javoblar
    dtm_ball = 189.0 if count == 90 else None
    for shown in (review, card):
        assert (shown["ball"], shown["cert_percent"], shown["grade"], shown["dtm_ball"]) == (None, None, None, dtm_ball), shown
    assert main.result_card_image(card, "a4").startswith(b"\x89PNG")

    # Botga boradigan natija xabari
    with SessionLocal() as session:
        caption = main._certificate_caption(session.get(DbTest, int(base.rsplit("/", 1)[1])), results["rows"][0])
    assert "Daraja" not in caption and f"{count}/{count} (100%)" in caption, caption

    # PDF hisobot va Excel
    words = set(pdf.split())
    assert "Baho" not in words and "Darajalar:" not in words and not words & (GRADES - {"A", "B", "C"}), words & GRADES
    content = client.get(f"{base}/excel", headers=as_user(555)).content
    titles = [cell.value for cell in load_workbook(io.BytesIO(content))["Natijalar"][1]]
    assert "Daraja" not in titles, titles


def test_rasch_testida_daraja_qoladi():
    base, attempt_id, pdf = _finished_test(30, "rash", "Matematika")
    rows = client.get(f"{base}/results", headers=as_user(555)).json()["rows"]
    assert all(row["grade"] in GRADES for row in rows), rows
    assert client.get(f"/api/me/attempts/{attempt_id}/review", headers=as_user(901)).json()["grade"] in GRADES
    review = client.get(f"/api/me/attempts/{attempt_id}/review", headers=as_user(901)).json()
    assert review["ball"] is not None and review["cert_percent"] is not None, review
    assert "Baho" in pdf and "Darajalar:" in pdf
