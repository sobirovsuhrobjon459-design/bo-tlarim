"""Pro va tokenni umumiy hisobdagi puldan to'lash: pul yechiladi, xarid kuchga kiradi, yetmasa — aniq xabar."""

from test_api import (
    SessionLocal, _set_subscription_prices, _set_teacher, as_user, balance_of, client, credits_of, main,
    register_teacher, reset_database,
)

URL = "/api/teacher/credit-purchases/from-balance"


def test_balansdan_token_va_pro_tolash():
    reset_database()
    register_teacher()
    _set_subscription_prices({"1": 29000, "3": 69000, "12": 0})
    _set_teacher(balance=50000)
    credits_before = credits_of()

    # Token: narxni server hisoblaydi, balansdan yechiladi, token qo'shiladi
    bought = client.post(URL, json={"credits": 10}, headers=as_user(555))
    assert bought.status_code == 200, bought.text
    price = bought.json()["amount"]
    assert price > 0 and balance_of() == 50000 - price
    assert credits_of() == credits_before + 10

    # Pro 1 oy: balansdan yechiladi, Pro yoqiladi
    pro = client.post(URL, json={"months": 1}, headers=as_user(555))
    assert pro.status_code == 200, pro.text
    assert balance_of() == 50000 - price - 29000
    info = client.get("/api/teacher/balance", headers=as_user(555)).json()
    assert info["subscription_active"] is True

    # Pul yetmaydi: 402, aniq xabar, hech narsa o'zgarmaydi
    left = balance_of()
    short = client.post(URL, json={"months": 3}, headers=as_user(555))
    assert short.status_code == 402
    assert "yetarli emas" in short.json()["detail"] and "69 000" in short.json()["detail"]
    assert balance_of() == left

    # Sotilmaydigan muddat — 409
    assert client.post(URL, json={"months": 12}, headers=as_user(555)).status_code == 409

    # Tarixda "balance" usuli bilan ko'rinadi
    history = client.get("/api/teacher/credit-purchases", headers=as_user(555)).json()
    assert {p["method"] for p in history} == {"balance"} and len(history) == 2

    # Admin daromadiga ikkinchi marta qo'shilmaydi
    with SessionLocal() as session:
        total = session.scalar(main.select(main.func.sum(main.CreditPurchase.amount)).where(
            main.CreditPurchase.status == "paid", main._NEW_MONEY)) or 0
    assert total == 0
