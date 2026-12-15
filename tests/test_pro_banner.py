"""Bosh sahifadagi Chittak Pro banneri: shu oyning natijalari va ular token bilan qanchaga tushishi."""

from test_api import as_user, client, create_test, register_teacher, reset_database


def test_pro_banneri_uchun_oylik_hisob():
    reset_database()
    register_teacher()
    stats = client.get("/api/teacher/stats", headers=as_user(555)).json()
    assert stats["month_results"] == 0 and stats["month_token_cost"] == 0
    assert "pro_month_price" in stats

    created = create_test()
    for user_id in (901, 902):
        started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(user_id)).json()
        client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {"1": "B"}}, headers=as_user(user_id))

    stats = client.get("/api/teacher/stats", headers=as_user(555)).json()
    assert stats["month_results"] == 2
    assert stats["month_token_cost"] == 2 * 1200  # 1–100 ta: tokeni 1 200 so'm
    balance = client.get("/api/teacher/balance", headers=as_user(555)).json()
    assert balance["month_results"] == 2

    # Boshqa o'qituvchining natijalari hisobga kirmaydi
    register_teacher(556, "Boshqa", "Ustoz")
    assert client.get("/api/teacher/stats", headers=as_user(556)).json()["month_results"] == 0
