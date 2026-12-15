"""«Natijalarim» grafigi: foiz faqat test yopilgach /api/me/attempts da chiqadi."""

from test_api import as_user, client, create_test, register_teacher, reset_database


def test_natijalar_grafigi_foizi_test_yopilgach_chiqadi():
    reset_database()
    register_teacher()
    created = create_test()
    started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(901)).json()
    client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {"1": "B"}}, headers=as_user(901))

    history = client.get("/api/me/attempts", headers=as_user(901)).json()["completed"]
    assert history and "percent" not in history[0], history

    assert client.post(f"/api/teacher/tests/{created['id']}/close", headers=as_user(555)).status_code == 200
    history = client.get("/api/me/attempts", headers=as_user(901)).json()["completed"]
    assert isinstance(history[0]["percent"], int), history
