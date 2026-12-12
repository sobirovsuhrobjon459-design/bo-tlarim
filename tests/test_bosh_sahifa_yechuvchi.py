"""Test yechuvchining bosh sahifasi: oxirgi testlar, foiz faqat test yopilgach."""

from test_api import as_user, client, create_test, register_teacher, reset_database

PUPIL = 941


def test_bosh_sahifa_oxirgi_testlar():
    reset_database()
    register_teacher()
    assert client.get("/api/home", headers=as_user(PUPIL)).json()["recent"] == []

    created = create_test()
    started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(PUPIL)).json()
    finished = client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {"1": "B"}},
                           headers=as_user(PUPIL))
    assert finished.status_code == 200, finished.text

    recent = client.get("/api/home", headers=as_user(PUPIL)).json()["recent"]
    assert len(recent) == 1 and recent[0]["attempt_id"] == started["attempt_id"]
    assert recent[0]["can_review"] is False and recent[0]["percent"] is None  # natija hali yopiq

    assert client.post(f"/api/teacher/tests/{created['id']}/close", headers=as_user(555)).status_code == 200
    recent = client.get("/api/home", headers=as_user(PUPIL)).json()["recent"]
    assert recent[0]["can_review"] is True and isinstance(recent[0]["percent"], int)
