"""Maktab kassasi: ota-ona o'qish to'lovini maktabning o'z Payme kassasiga to'laydi."""

import base64
import io
from datetime import datetime

from test_api import SessionLocal, as_user, client, main, utcnow
from test_review_queue import _setup

from backend.database import ClassStudent, TuitionPayment


def _payme(school_id, method, params, secret="maktab-kalit"):
    auth = base64.b64encode(f"Paycom:{secret}".encode()).decode()
    return client.post(f"/api/school-pay/{school_id}/payme", headers={"Authorization": f"Basic {auth}"},
                       json={"id": 1, "method": method, "params": params}).json()


def test_maktab_kassasi(monkeypatch):
    sent = []
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: sent.extend(messages))
    cid, pupils = _setup()
    school_id = client.get("/api/schools/me", headers=as_user(701)).json()["school"]["id"]
    client.put("/api/schools/fee", headers=as_user(701), json={"monthly_fee": 400_000, "from_month": "0000-00"})
    students = client.get(f"/api/classes/{cid}", headers=as_user(701)).json()["students"]
    vali = next(item["id"] for item in students if item["full_name"] == "Aliyev Vali")
    current = main._current_month()
    months = [main._shift_month(current, -2), main._shift_month(current, -1), current]
    with SessionLocal() as db:  # Vali 2 oy oldin (oy o'rtasida) qo'shilgan — test qaysi kuni ishlasa ham 3 oy qarz
        db.get(ClassStudent, vali).created_at = datetime.strptime(f"{months[0]}-15", "%Y-%m-%d")
        db.commit()

    # Kassa ulanmagan — online to'lov yo'q
    me = client.get("/api/pupil/me", headers=pupils[0]).json()
    assert me["payments"]["online"] == [] and me["payments"]["total_debt"] == 1_200_000
    assert client.post("/api/pupil/pay", headers=pupils[0], json={"provider": "payme", "months": [current]}).status_code == 503

    # Kassani faqat admin/direktor ulaydi; kalit qaytarilmaydi
    assert client.put("/api/schools/me/cashbox", headers=as_user(702), json={"payme_merchant_id": "x"}).status_code == 403
    box = client.put("/api/schools/me/cashbox", headers=as_user(701), json={
        "payme_merchant_id": "m-123", "payme_secret": "maktab-kalit", "payme_test": True}).json()
    assert box["enabled"] == ["payme"] and "click" not in box and box["payme"]["secret_set"] and "maktab-kalit" not in str(box)
    assert box["payme"]["webhook"].endswith(f"/api/school-pay/{school_id}/payme")
    # Kalitni yubormasdan saqlash — eski kalit qoladi
    box = client.put("/api/schools/me/cashbox", headers=as_user(701), json={
        "payme_merchant_id": "m-123", "payme_test": True}).json()
    assert box["enabled"] == ["payme"]

    me = client.get("/api/pupil/me", headers=pupils[0]).json()
    assert [row["month"] for row in me["payments"]["open_months"]] == months
    assert client.post("/api/pupil/pay", headers=pupils[0], json={"provider": "payme", "months": ["2020-01"]}).status_code == 409

    # Payme: ikki oy uchun buyurtma → Check → Create → Perform
    order = client.post("/api/pupil/pay", headers=pupils[0], json={"provider": "payme", "months": months[:2]}).json()
    assert order["amount"] == 800_000 and order["url"].startswith("https://checkout.test.paycom.uz/")
    decoded = base64.b64decode(order["url"].split("paycom.uz/", 1)[1]).decode()
    assert decoded.startswith(f"m=m-123;ac.order_id={order['order']};a=80000000") and f"?paid={order['order']}" in decoded
    account = {"order_id": order["order"]}
    assert _payme(school_id, "CheckPerformTransaction", {"amount": 80_000_000, "account": account}, secret="xato")["error"]["code"] == -32504
    assert _payme(school_id + 1, "CheckPerformTransaction", {"amount": 80_000_000, "account": account})["error"]["code"] == -32504
    assert _payme(school_id, "CheckPerformTransaction", {"amount": 100, "account": account})["error"]["code"] == -31001
    assert _payme(school_id, "CheckPerformTransaction", {"amount": 80_000_000, "account": account})["result"]["allow"] is True
    created = _payme(school_id, "CreateTransaction", {"id": "pm-1", "time": 1, "amount": 80_000_000, "account": account})
    assert created["result"]["state"] == 1
    assert _payme(school_id, "PerformTransaction", {"id": "pm-1"})["result"]["state"] == 2
    assert _payme(school_id, "PerformTransaction", {"id": "pm-1"})["result"]["state"] == 2  # takror — ikki marta yozilmaydi
    assert client.get(f"/api/pupil/pay/{order['order']}", headers=pupils[0]).json()["status"] == "paid"
    assert client.get(f"/api/pupil/pay/{order['order']}", headers=pupils[1]).status_code == 404  # boshqa o'quvchiniki

    # Online to'lovlar hisoboti — rahbariyat va moliyachi
    report = client.get("/api/schools/payments/online", headers=as_user(701)).json()
    assert report["totals"]["payme"] == 800_000 and report["totals"]["count"] == 2
    assert client.get("/api/schools/payments/online", headers=as_user(702)).status_code == 403
    assert client.get("/api/schools/payments/online/excel", headers=as_user(701)).content[:2] == b"PK"

    pays = client.get(f"/api/classes/{cid}/students/{vali}/payments", headers=as_user(701)).json()
    online = [item for item in pays["payments"] if item["method"] == "payme"]
    assert len(online) == 2 and sum(item["amount"] for item in online) == 800_000
    assert pays["total_debt"] == 400_000

    # Payme bekor qilsa (pul qaytarildi) — yozuvlar ham bekor
    assert _payme(school_id, "CancelTransaction", {"id": "pm-1", "reason": 5})["result"]["state"] == -2
    assert client.get(f"/api/classes/{cid}/students/{vali}/payments", headers=as_user(701)).json()["total_debt"] == 1_200_000

    # Click olib tashlangan: yangi to'lov ochilmaydi, eskisi hisobda va hisobotda qoladi
    assert client.post("/api/pupil/pay", headers=pupils[0], json={"provider": "click", "months": [current]}).status_code == 422
    assert client.get("/api/schools/payments/online", headers=as_user(701)).json()["totals"]["click"] == 0
    with SessionLocal() as db:
        student = db.get(ClassStudent, vali)
        db.add(TuitionPayment(school_id=school_id, class_id=cid, student_id=vali, student_name=student.full_name, month=current,
                              amount=400_000, method="click", paid_on=(utcnow() + main.TASHKENT_OFFSET).date(), receipt_no=99,
                              created_by=db.get(main.PrivateSchool, school_id).owner_user_id))
        db.commit()
    pays = client.get(f"/api/classes/{cid}/students/{vali}/payments", headers=as_user(701)).json()
    assert pays["total_debt"] == 800_000 and "Click (online)" in [item["method_label"] for item in pays["payments"]]
    totals = client.get("/api/schools/payments/online", headers=as_user(701)).json()["totals"]
    assert totals["click"] == 400_000 and totals["total"] == 400_000
    from openpyxl import load_workbook

    excel = client.get("/api/schools/payments/online/excel", headers=as_user(701)).content
    assert "Click: 400000" in load_workbook(io.BytesIO(excel)).active["A2"].value

    # To'langan oy uchun yangi buyurtma ochilmaydi
    assert client.post("/api/pupil/pay", headers=pupils[0], json={"provider": "payme", "months": [current]}).status_code == 409
