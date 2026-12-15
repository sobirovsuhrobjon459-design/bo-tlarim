"""Pullik testni umumiy hisobdan to'lash: o'quvchi (User.balance) va o'qituvchi (Teacher.balance) uchun."""

from test_api import SessionLocal, as_user, client, create_test, register_teacher, reset_database


def _set_user_balance(tg_id: int, amount: int) -> None:
    from backend.database import User

    with SessionLocal() as db:
        db.query(User).filter(User.tg_id == tg_id).one().balance = amount
        db.commit()


def test_pullik_test_hisobdan_tolanadi():
    reset_database()
    register_teacher()
    created = create_test(price=5000)
    code = created["code"]

    # O'quvchi (o'qituvchi emas): hisob yetmasa — 402, hech narsa yechilmaydi
    client.get("/api/me", headers=as_user(901))
    _set_user_balance(901, 3000)
    info = client.get(f"/api/tests/{code}", headers=as_user(901)).json()
    assert info["wallet_balance"] == 3000 and not info["paid"], info
    low = client.post(f"/api/tests/{code}/pay?provider=balance", headers=as_user(901))
    assert low.status_code == 402, low.text

    # Yetarli bo'lsa — test ochiladi, pul yechiladi, muallifga ulush tushadi
    _set_user_balance(901, 8000)
    paid = client.post(f"/api/tests/{code}/pay?provider=balance", headers=as_user(901))
    assert paid.status_code == 200 and paid.json()["paid"] and paid.json()["balance"] == 3000, paid.text
    assert client.get(f"/api/tests/{code}", headers=as_user(901)).json()["paid"]
    assert client.get("/api/me/account", headers=as_user(901)).json()["balance"] == 3000
    assert client.get("/api/teacher/balance", headers=as_user(555)).json()["balance"] > 0

    # Boshqa o'qituvchi (o'quvchi rejimida test ishlaydi) — o'z o'qituvchi hisobidan to'laydi
    register_teacher(tg_id=777, first="Olim", last="Saidov")
    from backend.database import Teacher, User

    with SessionLocal() as db:
        teacher = db.query(Teacher).join(User).filter(User.tg_id == 777).one()
        teacher.balance = 6000
        db.commit()
    paid = client.post(f"/api/tests/{code}/pay?provider=balance", headers=as_user(777))
    assert paid.status_code == 200 and paid.json()["balance"] == 1000, paid.text
