"""Xatolar ustida mashq: xato savollar kartaga aylanadi va 1/3/7/30 kunlik zinapoya bo'yicha qaytadi."""

from datetime import timedelta

from test_api import SessionLocal, as_user, client, create_test, register_teacher, reset_database

from backend.database import MistakeCard
from backend.main import _local_today

PUPIL = 902
QUESTIONS = [
    {"text": "2 + 2 = ?", "a": "3", "b": "4", "c": "5", "d": "6", "correct": "B"},
    {"text": "3 · 3 = ?", "a": "6", "b": "8", "c": "9", "d": "12", "correct": "C"},
    {"text": "10 : 2 = ?", "a": "5", "b": "2", "c": "8", "d": "20", "correct": "A"},
]


def _solve_full(close: bool = True) -> dict:
    created = create_test(mode="full", key_questions=[], questions=QUESTIONS, title="Arifmetika", topic="Amallar")
    started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(PUPIL))
    assert started.status_code == 200, started.text
    ids = [question["id"] for question in started.json()["questions"]]
    # 1-savol to'g'ri, 2- va 3-savol xato
    answers = {str(ids[0]): "B", str(ids[1]): "A", str(ids[2]): "D"}
    finished = client.post(f"/api/attempts/{started.json()['attempt_id']}/finish", json={"answers": answers},
                           headers=as_user(PUPIL))
    assert finished.status_code == 200, finished.text
    if close:
        assert client.post(f"/api/teacher/tests/{created['id']}/close", headers=as_user(555)).status_code == 200
    return created


def _shift_due(days: int) -> None:
    """Hamma kartalarni «vaqti keldi» qilish uchun muddatni orqaga suradi."""
    with SessionLocal() as db:
        for card in db.query(MistakeCard).all():
            if card.due_on:
                card.due_on = card.due_on - timedelta(days=days)
        db.commit()


def test_xatolar_zinapoyasi():
    reset_database()
    register_teacher()
    client.get("/api/me", headers=as_user(PUPIL))

    # Test hali yopilmagan — javoblar ochilmagan, mashqqa kirmaydi
    created = _solve_full(close=False)
    assert client.get("/api/mistakes", headers=as_user(PUPIL)).json()["total"] == 0
    assert client.post(f"/api/teacher/tests/{created['id']}/close", headers=as_user(555)).status_code == 200

    data = client.get("/api/mistakes", headers=as_user(PUPIL)).json()
    assert data["total"] == 2 and data["due"] == 0 and data["next_label"] == "ertaga"
    assert data["topics"][0]["name"] == "Amallar" and data["topics"][0]["open"] == 2
    assert data["last"]["correct"] in ("C", "A") and data["last"]["chosen"] in ("A", "D")
    assert client.get("/api/home", headers=as_user(PUPIL)).json()["mistakes"] is None

    # Ertaga: ikkala savol navbatda; to'g'ri javob matni javobdan oldin berilmaydi
    _shift_due(1)
    assert client.get("/api/home", headers=as_user(PUPIL)).json()["mistakes"] == {"due": 2}
    items = client.get("/api/mistakes/practice", headers=as_user(PUPIL)).json()["items"]
    assert len(items) == 2 and "correct" not in items[0] and items[0]["options"]["A"]
    by_text = {item["text"]: item["id"] for item in items}

    right = client.post(f"/api/mistakes/{by_text['3 · 3 = ?']}/answer", json={"chosen": "C"}, headers=as_user(PUPIL)).json()
    assert right["is_correct"] and right["stage"] == 1 and right["next_label"] == "3 kundan keyin"
    wrong = client.post(f"/api/mistakes/{by_text['10 : 2 = ?']}/answer", json={"chosen": "B"}, headers=as_user(PUPIL)).json()
    assert not wrong["is_correct"] and wrong["correct"] == "A" and wrong["correct_text"] == "5" and wrong["next_label"] == "ertaga"
    # Vaqti kelmagan savol qayta javob olmaydi
    assert client.post(f"/api/mistakes/{by_text['3 · 3 = ?']}/answer", json={"chosen": "C"},
                       headers=as_user(PUPIL)).status_code == 409
    # Mashq kunlik «xatolarni ko'rib chiqing» vazifasini bajaradi
    tasks = {task["key"]: task for task in client.get("/api/streak", headers=as_user(PUPIL)).json()["tasks"]}
    assert tasks["review"]["done"]

    # Zinapoya: 3 → 7 → 30 kun → navbatdan chiqadi
    card_id = by_text["3 · 3 = ?"]
    for expected_stage, label in ((2, "7 kundan keyin"), (3, "30 kundan keyin")):
        _shift_due(40)
        result = client.post(f"/api/mistakes/{card_id}/answer", json={"chosen": "C"}, headers=as_user(PUPIL)).json()
        assert result["stage"] == expected_stage and result["next_label"] == label
    _shift_due(40)
    done = client.post(f"/api/mistakes/{card_id}/answer", json={"chosen": "C"}, headers=as_user(PUPIL)).json()
    assert done["retired"] and done["next_label"] == "navbatdan chiqdi"
    assert client.post(f"/api/mistakes/{card_id}/answer", json={"chosen": "C"}, headers=as_user(PUPIL)).status_code == 404

    data = client.get("/api/mistakes", headers=as_user(PUPIL)).json()
    assert data["mastered"] == 1 and data["in_queue"] == 1 and data["topics"][0]["percent"] == 50
    with SessionLocal() as db:
        assert db.query(MistakeCard).filter(MistakeCard.due_on <= _local_today()).count() == 1

    # Boshqa o'quvchi birovning kartasiga javob bera olmaydi
    assert client.post(f"/api/mistakes/{by_text['10 : 2 = ?']}/answer", json={"chosen": "A"},
                       headers=as_user(903)).status_code == 404
