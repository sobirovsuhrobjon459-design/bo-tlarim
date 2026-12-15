"""AI ustoz: admin tekshiruv narxini va 3/5/10 talik paketlar narxini belgilaydi; paket balansdan olinadi."""

from test_api import SessionLocal, as_user, balance_of, client, main, register_teacher, reset_database

from backend import ai_advisor, ai_reader  # noqa: E402
from test_ai_maslahatchi import BODY, REVIEW, _set_balance


def _checks(tg_id: int) -> int:
    with SessionLocal() as session:
        return session.query(main.User).filter_by(tg_id=tg_id).one().ai_checks


def test_ai_ustoz_narxi_va_paketlari(monkeypatch):
    reset_database()
    register_teacher()
    admin, teacher = as_user(4242), as_user(555)
    monkeypatch.setattr(ai_reader, "essay_ai_enabled", lambda: True)
    fail = {"on": False}

    def fake_review(subject, task, text, max_score):
        if fail["on"]:
            raise ai_reader.AIReadError("AI band")
        return REVIEW

    monkeypatch.setattr(ai_advisor, "review_work", fake_review)

    # Sozlanmagan: narx 500, paketlar sotilmaydi
    info = client.get("/api/admin/advisor-price", headers=admin).json()
    assert info["price"] == 500 and all(pack["price"] == 0 for pack in info["packs"])
    home = client.get("/api/ai-advisor", headers=teacher).json()
    assert home["price"] == 500 and home["packs"] == [] and home["checks"] == 0

    # Faqat admin o'zgartiradi; noto'g'ri paket — 422
    body = {"price": 700, "packs": {"3": 1800, "5": 2800, "10": 0}}
    assert client.post("/api/admin/advisor-price", headers=teacher, json=body).status_code == 403
    assert client.post("/api/admin/advisor-price", headers=admin, json={"price": 700, "packs": {"4": 1}}).status_code == 422
    saved = client.post("/api/admin/advisor-price", headers=admin, json=body).json()
    assert saved["price"] == 700 and [p["price"] for p in saved["packs"]] == [1800, 2800, 0]

    home = client.get("/api/ai-advisor", headers=teacher).json()
    assert home["price"] == 700 and home["packs"] == [{"size": 3, "price": 1800}, {"size": 5, "price": 2800}]

    # Paket: balans yetmasa 402, sotilmaydigan — 409
    _set_balance(1000)
    assert client.post("/api/ai-advisor/pack", headers=teacher, json={"size": 3}).status_code == 402
    assert client.post("/api/ai-advisor/pack", headers=teacher, json={"size": 10}).status_code == 409
    _set_balance(2500)
    bought = client.post("/api/ai-advisor/pack", headers=teacher, json={"size": 3})
    assert bought.status_code == 200, bought.text
    assert bought.json()["checks"] == 3 and balance_of() == 700

    # Tekshiruv avval paketdan — balans o'zgarmaydi; AI xato bersa tekshiruv qaytadi
    done = client.post("/api/ai-advisor", headers=teacher, json=BODY).json()
    assert done["from_pack"] is True and done["charged"] == 0 and _checks(555) == 2 and balance_of() == 700
    fail["on"] = True
    assert client.post("/api/ai-advisor", headers=teacher, json=BODY).status_code == 502 and _checks(555) == 2
    fail["on"] = False
    client.post("/api/ai-advisor", headers=teacher, json=BODY)
    client.post("/api/ai-advisor", headers=teacher, json=BODY)
    assert _checks(555) == 0

    # Paket tugadi — yangi narx (700) balansdan
    done = client.post("/api/ai-advisor", headers=teacher, json=BODY).json()
    assert done["from_pack"] is False and done["charged"] == 700 and balance_of() == 0
    assert client.post("/api/ai-advisor", headers=teacher, json=BODY).status_code == 402


def test_ai_ustoz_paketi_payme_orqali(monkeypatch):
    """Paket Payme/Click orqali: buyurtma yaratiladi, to'lov o'tgach tekshiruvlar qo'shiladi, bekor bo'lsa olinadi."""

    reset_database()
    register_teacher()
    admin, pupil = as_user(4242), as_user(9003)
    monkeypatch.setattr(main, "_enabled_providers", lambda: ["payme"])
    client.post("/api/admin/advisor-price", headers=admin, json={"price": 1000, "packs": {"10": 7000}})

    assert client.post("/api/ai-advisor/pack", headers=pupil, json={"size": 10, "provider": "click"}).status_code == 503
    order = client.post("/api/ai-advisor/pack", headers=pupil, json={"size": 10, "provider": "payme"})
    assert order.status_code == 200, order.text
    assert order.json()["amount"] == 7000 and order.json()["checkout_url"] and _checks(9003) == 0
    with SessionLocal() as session:
        purchase = session.query(main.CreditPurchase).filter_by(kind="advisor_pack").one()
        assert purchase.amount == 7000 and purchase.credits == 10 and purchase.teacher_id is None
        assert main._purchase_label(purchase) == "AI ustoz — 10 ta tekshiruv paketi"
        main._grant_purchase(purchase)
        session.commit()
    assert _checks(9003) == 10
    with SessionLocal() as session:
        main._revoke_purchase(session.query(main.CreditPurchase).filter_by(kind="advisor_pack").one())
        session.commit()
    assert _checks(9003) == 0
