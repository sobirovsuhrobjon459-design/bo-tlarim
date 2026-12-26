"""Topshiriqning yangi turlari: test, to'g'ri/noto'g'ri, bo'sh joy, ketma-ketlik va esse."""

import pytest
from test_api import as_user, client
from test_assignments import _setup


def _create(cid, **body):
    return client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={"title": "Mavzu", **body})


def _submit(created, pupil, **body):
    return client.post(f"/api/pupil/assignments/{created.json()['id']}/submit", headers=pupil, json=body)


PLACES = ["1", "2", "3"]


@pytest.mark.parametrize("kind, questions, answers, marks", [
    ("test", [{"text": "2+2?", "options": ["3", "4"], "answer": 1}, {"text": "Poytaxt?", "accept": ["Toshkent"]}],
     [1, "toshkent"], [True, True]),
    ("truefalse", [{"text": "Yer yassi", "options": ["To'g'ri", "Noto'g'ri"], "answer": 1}], [0], [False]),
    ("gaps", [{"text": "12 × 5 = _____", "accept": ["60", "oltmish"]}], ["Oltmish"], [True]),
    ("order", [{"text": "B", "options": PLACES, "answer": 1}, {"text": "A", "options": PLACES, "answer": 0},
               {"text": "C", "options": PLACES, "answer": 2}], [1, 2, 0], [True, False, False]),
])
def test_savolli_yangi_turlar_avtomatik_tekshiriladi(kind, questions, answers, marks):
    cid, pupil = _setup()
    created = _create(cid, kind=kind, questions=questions)
    assert created.status_code == 200, created.text
    assert created.json()["points"] == len(questions)
    view = client.get(f"/api/pupil/assignments/{created.json()['id']}", headers=pupil).json()
    assert all("answer" not in item and "accept" not in item for item in view["questions"])
    done = _submit(created, pupil, answers=answers).json()
    assert done["mine"]["marks"] == marks and done["mine"]["score"] == sum(marks)
    assert _create(cid, kind=kind).status_code == 422  # savolsiz berilmaydi


def test_ketma_ketlik_raqamlari_takrorlanmaydi():
    cid, _ = _setup()
    same = [{"text": text, "options": PLACES, "answer": 0} for text in "ABC"]
    assert _create(cid, kind="order", questions=same).status_code == 422
    assert _create(cid, kind="order", questions=[{"text": "A", "options": ["1", "2"], "answer": 0},
                                                 {"text": "B", "options": ["1", "2"], "answer": 1}]).status_code == 422


def test_esse_oz_soni_tekshiriladi_va_oqituvchi_baholaydi():
    cid, pupil = _setup()
    essay = _create(cid, kind="essay", body="My best friend", min_words=5, max_score=10)
    assert essay.status_code == 200, essay.text
    assert essay.json()["min_words"] == 5 and essay.json()["points"] == 10
    short = _submit(essay, pupil, text="Juda qisqa")
    assert short.status_code == 422 and "5 ta so'z" in short.json()["detail"]
    sent = _submit(essay, pupil, text="My best friend is Ali Valiyev")
    assert sent.status_code == 200 and sent.json()["mine"]["score"] is None

    # Tekshirish navbatida ko'rinadi, baholangach — chiqadi
    assert client.get(f"/api/classes/{cid}/assignments", headers=as_user(702)).json()["to_review"] == 1
    student = client.get(f"/api/assignments/{essay.json()['id']}", headers=as_user(702)).json()["students"][0]
    graded = client.put(f"/api/assignments/{essay.json()['id']}/submissions/{student['student_id']}",
                        headers=as_user(702), json={"score": 8, "comment": "Yaxshi"})
    assert graded.status_code == 200, graded.text
    assert client.get(f"/api/classes/{cid}/assignments", headers=as_user(702)).json()["to_review"] == 0
    assert _submit(essay, pupil, text="Endi boshqa javob yozib ko'raman").status_code == 409


def test_savolsiz_test_va_reading_beriladi():
    """Savol qo'shish ixtiyoriy: material o'zi yetarli, o'quvchi «Bajardim» deb belgilaydi, ball hisoblanmaydi."""
    cid, pupil = _setup()
    for kind in ("test", "reading"):
        created = _create(cid, kind=kind, body="Nazorat ishi: 1-16 misollar")
        assert created.status_code == 200, created.text
        assert created.json()["points"] == 0 and created.json()["questions"] == []
        done = _submit(created, pupil, answers=[])
        assert done.status_code == 200, done.text
        assert done.json()["mine"]["marks"] == []
        detail = client.get(f"/api/assignments/{created.json()['id']}", headers=as_user(702))
        assert detail.status_code == 200, detail.text
        assert _create(cid, kind=kind).status_code == 422  # materialsiz va savolsiz — bo'sh topshiriq
    assert client.get(f"/api/classes/{cid}/assignments", headers=as_user(702)).status_code == 200
    assert client.get(f"/api/classes/{cid}/assignments/stats", headers=as_user(702)).status_code == 200
    # Audiosiz listening baribir berilmaydi
    assert _create(cid, kind="listening", body="Tinglang").status_code == 422
