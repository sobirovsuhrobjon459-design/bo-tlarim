"""Ustozlar bozori: test to'plami, katalog, Payme orqali xarid, 30% platforma ulushi, test kirishi."""

from test_api import balance_of, as_user, client, create_test, payme, register_teacher, reset_database


def _bundle(test_ids, **overrides):
    body = {"title": "Kasrlar: 2 ta test", "description": "Mashq uchun", "price": 20000, "test_ids": test_ids}
    body.update(overrides)
    return client.post("/api/teacher/bundles", headers=as_user(555), json=body)


def test_ustozlar_bozori(monkeypatch):
    from backend import main

    reset_database()
    register_teacher()
    monkeypatch.setattr(main, "_send_result_notice", lambda notice: None)
    free = create_test(title="Kasrlar 1")
    paid = create_test(title="Kasrlar 2", price=5000)
    closed = create_test(title="Titulli", enrollment_type="closed")
    other_teacher = register_teacher(556, "Boshqa", "Ustoz")
    assert other_teacher
    foreign = create_test(556, title="Begona")

    # Tekshiruvlar: kamida 2 ta, faqat o'z testlari, titulli emas, narx chegarasi
    assert _bundle([free["id"]]).status_code == 422
    assert _bundle([free["id"], foreign["id"]]).status_code == 422
    assert _bundle([free["id"], closed["id"]]).status_code == 422
    assert _bundle([free["id"], paid["id"]], price=500).status_code == 422
    created = _bundle([free["id"], paid["id"]])
    assert created.status_code == 200, created.text
    bundle = created.json()
    assert bundle["tests"] == 2 and bundle["subject"] == "Matematika" and bundle["price"] == 20000

    # Katalog va to'plam sahifasi: kodlar faqat xaridorga
    catalog = client.get("/api/market", headers=as_user(777)).json()
    assert [(item["title"], item["owned"], item["author"]) for item in catalog["bundles"]] == [
        ("Kasrlar: 2 ta test", False, "Ali Valiyev")]
    assert catalog["subjects"] == ["Matematika"]
    page = client.get(f"/api/market/{bundle['id']}", headers=as_user(777)).json()
    assert [item["code"] for item in page["items"]] == [None, None] and page["owned"] is False

    # Bepul test to'plamda — endi faqat xaridorga; muallifga ochiq
    info = client.get(f"/api/tests/{free['code']}", headers=as_user(777)).json()
    assert info["paid"] is False and info["bundle"]["id"] == bundle["id"]
    assert client.post(f"/api/tests/{free['code']}/pay", headers=as_user(777)).status_code == 402
    assert client.post(f"/api/tests/{free['code']}/start", headers=as_user(777)).status_code == 402
    assert client.get(f"/api/tests/{free['code']}", headers=as_user(555)).json()["paid"] is True
    assert client.post(f"/api/market/{bundle['id']}/buy", headers=as_user(555)).status_code == 400

    # Payme orqali xarid
    buy = client.post(f"/api/market/{bundle['id']}/buy?provider=payme", headers=as_user(777)).json()
    assert buy["paid"] is False and buy["amount"] == 20000
    from test_api import SessionLocal
    from backend.database import CreditPurchase
    with SessionLocal() as db:
        purchase_id = db.query(CreditPurchase).filter_by(kind="bundle").one().id
    account = {"order_id": f"c{purchase_id}"}
    checked = payme("CheckPerformTransaction", {"account": account, "amount": 2_000_000})["result"]
    assert checked["allow"] is True and "Kasrlar: 2 ta test" in checked["detail"]["items"][0]["title"]
    before = balance_of()
    payme("CreateTransaction", {"id": "tx-bozor", "time": 1, "account": account, "amount": 2_000_000})
    payme("PerformTransaction", {"id": "tx-bozor"})
    assert balance_of() == before + 14000  # 30% platformaga, 70% muallifga

    # Endi ikkala test ham ochiq (pullik testning o'z narxi ham to'lanmaydi), kodlar ko'rinadi
    assert client.get(f"/api/tests/{free['code']}", headers=as_user(777)).json()["paid"] is True
    assert client.get(f"/api/tests/{paid['code']}", headers=as_user(777)).json()["paid"] is True
    page = client.get(f"/api/market/{bundle['id']}", headers=as_user(777)).json()
    assert page["owned"] is True and [item["code"] for item in page["items"]] == [free["code"], paid["code"]]
    assert client.post(f"/api/market/{bundle['id']}/buy?provider=payme", headers=as_user(777)).json() == {"paid": True}

    shop = client.get("/api/teacher/bundles", headers=as_user(555)).json()
    assert shop["commission_percent"] == 30
    assert shop["month"] == {"sales": 1, "revenue": 20000, "earned": 14000, "platform": 6000}
    assert shop["bundles"][0]["sales"] == 1 and shop["bundles"][0]["earned"] == 14000

    # Pul qaytarilsa — ulush qaytarib olinadi, test yana yopiladi
    payme("CancelTransaction", {"id": "tx-bozor", "reason": 5})
    assert balance_of() == before
    assert client.get(f"/api/tests/{free['code']}", headers=as_user(777)).json()["paid"] is False

    # Sotuvdan olingan to'plam testni yopmaydi; begona o'qituvchi tahrirlay olmaydi
    assert client.request("DELETE", f"/api/teacher/bundles/{bundle['id']}", headers=as_user(556)).status_code == 404
    assert client.request("DELETE", f"/api/teacher/bundles/{bundle['id']}", headers=as_user(555)).json() == {"ok": True}
    assert client.get(f"/api/tests/{free['code']}", headers=as_user(777)).json()["paid"] is True
    assert client.get("/api/market", headers=as_user(777)).json()["bundles"] == []
