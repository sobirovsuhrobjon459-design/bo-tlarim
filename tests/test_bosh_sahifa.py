"""Bosh sahifa (/api/home): muassasa kartasida bugun davomat olinmagan sinflar va tugallanmagan testlar."""

from test_api import _school_with_class, as_user, client, create_test, register_teacher, reset_database


def test_bosh_sahifa_davomat_olinmagan_sinflar():
    from backend.main import TASHKENT_OFFSET, utcnow

    reset_database()
    created = _school_with_class(701)
    cid = created["id"]
    sunday = (utcnow() + TASHKENT_OFFSET).weekday() == 6

    # O'quvchisiz sinf sanalmaydi
    place = client.get("/api/home", headers=as_user(701)).json()["places"][0]
    assert place["missing_attendance"] == 0, place

    client.post(f"/api/classes/{cid}/students", json={"full_name": "Ali Valiyev"}, headers=as_user(701))
    place = client.get("/api/home", headers=as_user(701)).json()["places"][0]
    assert place["missing_attendance"] == (0 if sunday else 1), place

    # Davomat olingach — ogohlantirish yo'qoladi
    taken = client.post(f"/api/classes/{cid}/attendance", json={"subject": "Matematika"}, headers=as_user(701))
    assert taken.status_code == 200, taken.text
    place = client.get("/api/home", headers=as_user(701)).json()["places"][0]
    assert place["missing_attendance"] == 0, place


def test_bosh_sahifa_tugallanmagan_testlar():
    reset_database()
    register_teacher()
    test = create_test()

    assert client.get("/api/home", headers=as_user(901)).json()["in_progress"] == []

    started = client.post(f"/api/tests/{test['code']}/start", json={}, headers=as_user(901))
    assert started.status_code == 200, started.text
    in_progress = client.get("/api/home", headers=as_user(901)).json()["in_progress"]
    assert [item["code"] for item in in_progress] == [test["code"]], in_progress

    # Topshirilgach — ro'yxatdan chiqadi
    attempt_id = started.json()["attempt_id"]
    client.post(f"/api/attempts/{attempt_id}/finish", json={"answers": {"1": "B"}}, headers=as_user(901))
    assert client.get("/api/home", headers=as_user(901)).json()["in_progress"] == []
