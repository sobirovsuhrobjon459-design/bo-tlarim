"""Ro'yxatdan o'tish voronkasi (admin statistikasi) va kirish manbai (sayt / ilova)."""

from test_api import SessionLocal, as_user, client, main, register_teacher, reset_database


def test_admin_royxatdan_otish_voronkasi():
    from backend.database import AppLogin

    reset_database()
    started = [client.post("/api/app-login", json={"source": "web"}).json()["token"] for _ in range(2)]
    started.append(client.post("/api/app-login", json={"source": "app"}).json()["token"])
    old_client = client.post("/api/app-login").json()["token"]  # eski ilova body yubormaydi — "web"
    with SessionLocal() as session:
        main.confirm_app_login(session, started[0], 7301, "Bir", None)
        main.confirm_app_login(session, started[1], 7302, "Ikki", None)
        code = session.query(AppLogin).filter(AppLogin.token == started[0]).one().code
        sources = {row.token: row.source for row in session.query(AppLogin)}
    assert sources == {started[0]: "web", started[1]: "web", started[2]: "app", old_client: "web"}
    assert client.post(f"/api/app-login/{started[0]}/verify", json={"code": code}).status_code == 200
    register_teacher(7301, "Bir", "Ustoz")

    funnel = client.get("/api/admin/stats", headers=as_user(4242)).json()["signup_funnel"]["week"]
    assert (funnel["login_started"], funnel["login_confirmed"], funnel["login_finished"]) == (4, 2, 1), funnel
    assert funnel["new_teachers"] == 1 and funnel["teachers_with_test"] == 0, funnel
    assert "login_widget" not in funnel and funnel["new_users"] >= 2, funnel
