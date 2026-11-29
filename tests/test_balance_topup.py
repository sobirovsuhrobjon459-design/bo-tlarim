"""O'qituvchi pul balansini Payme/Click orqali to'ldiradi (AI esse tekshiruvi shu balansdan to'lanadi)."""

from test_api import SessionLocal, as_user, balance_of, client, main, register_teacher, reset_database


def test_pul_balansini_toldirish():
    from backend.database import CreditPurchase

    reset_database()
    register_teacher()
    assert client.post("/api/teacher/balance/topup", json={"amount": 1000}, headers=as_user(555)).status_code == 422
    order = client.post("/api/teacher/balance/topup", json={"amount": 20000, "provider": "click"}, headers=as_user(555))
    assert order.status_code == 200 and order.json()["checkout_url"], order.text
    assert balance_of() == 0  # to'lov o'tmaguncha qo'shilmaydi

    with SessionLocal() as session:
        purchase = session.query(CreditPurchase).one()
        assert purchase.kind == "balance" and purchase.amount == 20000 and purchase.method == "click"
        assert "20 000" in main._purchase_label(purchase)
        main._grant_purchase(purchase)  # to'lov tasdiqlandi (webhook)
        session.commit()
    assert balance_of() == 20000

    with SessionLocal() as session:  # pul qaytarilsa — balansdan olib tashlanadi
        main._revoke_purchase(session.query(CreditPurchase).one())
        session.commit()
    assert balance_of() == 0
