"""Oylik bepul titul tekshiruvi: avval bepul limit ishlatiladi, keyin token; limitni admin o'zgartiradi."""

from test_api import SessionLocal, as_user, client, create_test, credits_of, register_teacher, reset_database


def _scan(test_id: int, name: str, tg_id: int = 555):
    return client.post(f"/api/teacher/tests/{test_id}/scan/save", headers=as_user(tg_id),
                       json={"name": name, "answers": {"1": "B", "2": "C"}})


def _set_limit(limit: int) -> dict:
    response = client.post("/api/admin/free-checks", headers=as_user(4242), json={"limit": limit})
    assert response.status_code == 200, response.text
    return response.json()


def test_bepul_tekshiruv_limiti_va_admin_sozlamasi():
    import backend.main as main
    from backend.database import Teacher

    reset_database()
    main.FREE_CHECKS_DEFAULT = 100  # haqiqiy standart: admin hech narsa yozmagan bo'lsa — 100
    register_teacher()
    created = create_test(enrollment_type="closed")

    # Admin yozmagan — standart 100; o'qituvchiga ko'rinadi
    view = client.get("/api/admin/free-checks", headers=as_user(4242)).json()
    assert view["limit"] == 100 and view["default"] == 100
    stats = client.get("/api/teacher/stats", headers=as_user(555)).json()
    assert stats["free_checks"] == {"limit": 100, "left": 100}

    # Admin 2 ga tushiradi: ikkita varaq tokensiz, uchinchisi token bilan
    assert _set_limit(2)["limit"] == 2
    before = credits_of()
    assert _scan(created["id"], "Aliyev Vali").status_code == 200
    assert _scan(created["id"], "Karimova Zuhra").status_code == 200
    assert credits_of() == before
    assert client.get("/api/teacher/stats", headers=as_user(555)).json()["free_checks"] == {"limit": 2, "left": 0}
    assert _scan(created["id"], "Sobirov Jasur").status_code == 200
    assert credits_of() == before - 1

    # Javobni qayta kiritish (tahrir) bepul hisobni ham, tokenni ham olmaydi
    from backend.database import Attempt
    with SessionLocal() as session:
        attempt_id = session.query(Attempt).filter_by(offline_name="Aliyev Vali").one().id
    again = client.post(f"/api/teacher/tests/{created['id']}/scan/save", headers=as_user(555),
                        json={"attempt_id": attempt_id, "answers": {"1": "A"}})
    assert again.status_code == 200, again.text
    assert credits_of() == before - 1

    # Bepul tugagan va token yo'q — 402, xabarda limit aytiladi
    with SessionLocal() as session:
        session.query(Teacher).update({"credits": 0})
        session.commit()
    blocked = _scan(created["id"], "Yo'ldosheva Malika")
    assert blocked.status_code == 402 and "2 ta bepul" in blocked.text, blocked.text

    # Yangi oy — hisob noldan: o'tgan oyda ishlatilganlar hisobga olinmaydi
    with SessionLocal() as session:
        session.query(Teacher).update({"free_checks_period": "2000-01"})
        session.commit()
    assert _scan(created["id"], "Yo'ldosheva Malika").status_code == 200
    assert credits_of() == 0
    admin_view = client.get("/api/admin/free-checks", headers=as_user(4242)).json()
    assert admin_view["teachers_used"] == 1 and admin_view["checks_used"] == 1

    # 0 — bepul tekshiruv yo'q; o'qituvchiga ham ko'rsatilmaydi
    _set_limit(0)
    assert client.get("/api/teacher/stats", headers=as_user(555)).json()["free_checks"]["limit"] == 0
    assert _scan(created["id"], "Qodirov Bekzod").status_code == 402

    # Faqat admin o'zgartiradi
    assert client.post("/api/admin/free-checks", headers=as_user(555), json={"limit": 5}).status_code == 403
    assert client.post("/api/admin/free-checks", headers=as_user(4242), json={"limit": -1}).status_code == 422


def test_bepul_limit_onlayn_testga_taalluqli_emas():
    import backend.main as main

    reset_database()
    main.FREE_CHECKS_DEFAULT = 100
    register_teacher()
    online = create_test()
    before = credits_of()
    started = client.post(f"/api/tests/{online['code']}/start", json={}, headers=as_user(901)).json()
    client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {"1": "B"}}, headers=as_user(901))
    assert credits_of() == before - 1
    assert client.get("/api/teacher/stats", headers=as_user(555)).json()["free_checks"]["left"] == 100
