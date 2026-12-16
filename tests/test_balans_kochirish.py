"""O'quvchi o'qituvchi bo'lganda uning puli (User.balance) yagona hisobga (Teacher.balance) ko'chadi."""

from test_api import SessionLocal, as_user, client, register_teacher, reset_database


def _set_user_balance(tg_id: int, amount: int) -> None:
    from backend.database import User

    client.get("/api/me", headers=as_user(tg_id))  # foydalanuvchi yaratiladi
    with SessionLocal() as session:
        session.query(User).filter_by(tg_id=tg_id).one().balance = amount
        session.commit()


def test_oquvchi_puli_oqituvchi_bolganda_kochadi():
    from backend.database import User

    reset_database()
    _set_user_balance(777, 15000)
    assert client.get("/api/me/account", headers=as_user(777)).json()["balance"] == 15000

    register_teacher(777, "Ali", "Valiyev")
    assert client.get("/api/me/account", headers=as_user(777)).json()["balance"] == 15000
    with SessionLocal() as session:
        assert session.query(User).filter_by(tg_id=777).one().balance == 0


def test_eski_qolib_ketgan_balans_ishga_tushishda_kochadi():
    from backend.database import Teacher, User
    from backend.main import _merge_teacher_user_balances

    reset_database()
    register_teacher(778, "Vali", "Aliyev")
    with SessionLocal() as session:
        user = session.query(User).filter_by(tg_id=778).one()
        user.balance = 7000
        session.query(Teacher).filter_by(user_id=user.id).one().balance = 1000
        session.commit()

    _merge_teacher_user_balances()
    assert client.get("/api/me/account", headers=as_user(778)).json()["balance"] == 8000
    with SessionLocal() as session:
        assert session.query(User).filter_by(tg_id=778).one().balance == 0


def test_toldirilgan_hisob_oqituvchi_bolgach_tushsa_oqituvchi_hisobiga():
    from backend.database import CreditPurchase, User
    from backend.main import _grant_purchase

    reset_database()
    client.get("/api/me", headers=as_user(779))
    with SessionLocal() as session:
        user = session.query(User).filter_by(tg_id=779).one()
        purchase = CreditPurchase(user_id=user.id, kind="user_balance", credits=0, amount=20000, method="payme")
        session.add(purchase)
        session.commit()
        purchase_id = purchase.id

    register_teacher(779, "Bek", "Toshev")  # to'lov tushguncha o'qituvchi bo'ldi
    with SessionLocal() as session:
        _grant_purchase(session.get(CreditPurchase, purchase_id))
        session.commit()
    assert client.get("/api/me/account", headers=as_user(779)).json()["balance"] == 20000
