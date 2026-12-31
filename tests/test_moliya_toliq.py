"""Muassasa «Moliya»si: boshqa kirim, o'tkazma, pul qaytarish, doimiy xarajat, chegara, qarzdorlar, oyni yopish, hisobot."""

import io
from datetime import datetime, timedelta

from test_api import _as_kind, client
from test_moliya_maktab import NOW, PREV, _add_payments, _finance, _pay_salary, _place, _row
from test_oquv_markaz import _student

from backend import main
from backend.database import ClassStudent, PrivateSchool, PupilAccount, PupilTelegram, SessionLocal
from backend.main import _local_today, _month_range, _shift_month

TODAY = _local_today().isoformat()
OTHER = lambda: _as_kind(702, "course")  # oddiy ustoz: moliyani ko'rmaydi


def _entry(headers: dict, status: int = 200, **body) -> dict:
    response = client.post("/api/schools/finance/entries", json={"happened_on": TODAY, **body}, headers=headers)
    assert response.status_code == status, response.text
    return response.json()


def _pay(headers: dict, group: dict, student: int, amount: int, month: str = NOW, **extra) -> dict:
    response = client.post(f"/api/classes/{group['id']}/students/{student}/payments",
                           json={"month": month, "amount": amount, "paid_on": TODAY, **extra}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _wallets(headers: dict) -> dict:
    return {item["key"]: item["amount"] for item in _finance(headers)["wallets"]["items"]}


def _joined(student: int, months_ago: int, **values) -> None:
    """O'quvchi shuncha oy oldin qo'shilgan."""
    with SessionLocal() as db:
        row = db.get(ClassStudent, student)
        row.created_at = datetime.combine(_month_range(_shift_month(NOW, -months_ago))[0], datetime.min.time())
        row.billing_from = None  # lid orqali qo'shilganda bugundan hisoblanardi
        for key, value in values.items():
            setattr(row, key, value)
        db.commit()


def test_boshqa_kirim_otkazma_va_egasining_puli():
    headers, group, _ = _place()
    client.put("/api/schools/finance/wallets", json={"cash": 1_000_000, "bank": 0}, headers=headers)
    books = _entry(headers, kind="income", category="books", amount=200_000, note="Darslik")
    _entry(headers, kind="transfer", amount=500_000, wallet="cash", to_wallet="bank")
    _entry(headers, kind="capital_in", category="loan", amount=3_000_000, wallet="bank")
    _entry(headers, kind="capital_out", category="owner", amount=100_000)
    data = _finance(headers)
    # Foydaga faqat kitob puli kiradi; o'tkazma va egasining puli — yo'q
    assert data["income"] == data["profit"] == data["other_income"] == 200_000 and data["tuition"] == 0
    assert data["capital_in"] == 3_000_000 and data["capital_out"] == 100_000
    assert data["income_by_category"] == [{"category": "books", "label": "Kitob va daftar", "amount": 200_000}]
    assert _wallets(headers) == {"cash": 600_000, "card": None, "bank": 3_500_000}

    income = client.get("/api/schools/finance/income", headers=headers).json()
    assert income["total"] == 200_000 and income["days"][0]["methods"]["cash"]["sum"] == 200_000
    day = client.get(f"/api/schools/finance/income/day?day={TODAY}", headers=headers).json()["items"]
    assert [(row["kind"], row["student_name"], row["note"]) for row in day] == [("income", "Kitob va daftar", "Darslik")]

    cash = client.get("/api/schools/finance/cash", headers=headers).json()
    assert len(cash["items"]) == 4 and cash["total_in"] == 3_200_000 and cash["total_out"] == 100_000
    assert {row["key"]: (row["in"], row["out"]) for row in cash["flows"]} == {
        "cash": (200_000, 600_000), "card": (0, 0), "bank": (3_500_000, 0)}

    # Tuzatish va bekor qilish
    edited = client.put(f"/api/schools/finance/entries/{books['id']}", headers=headers,
                        json={"kind": "income", "category": "food", "amount": 250_000, "happened_on": TODAY, "wallet": "card"})
    assert edited.json()["title"] == "Ovqat" and _finance(headers)["income"] == 250_000
    assert client.delete(f"/api/schools/finance/entries/{books['id']}", headers=headers).status_code == 200
    assert _finance(headers)["income"] == 0
    assert client.delete(f"/api/schools/finance/entries/{books['id']}", headers=headers).status_code == 404

    _entry(headers, 422, kind="transfer", amount=1, wallet="cash", to_wallet="cash")
    _entry(headers, 422, kind="income", category="yoq", amount=1)
    _entry(headers, 422, kind="capital_in", category="other", amount=1)
    _entry(headers, 422, kind="income", amount=1, happened_on=(_local_today() + timedelta(days=1)).isoformat())
    _entry(OTHER(), 403, kind="income", amount=1)


def test_pul_qaytarish():
    headers, group, teacher = _place()
    student = _student(headers, group)
    client.put(f"/api/schools/salary/{teacher}", json={"salary_mode": "percent", "salary_value": 50}, headers=headers)
    client.put("/api/schools/finance/wallets", json={"cash": 0}, headers=headers)
    payment = _pay(headers, group, student, 500_000)["payment"]
    url = f"/api/payments/{payment['id']}"
    assert client.post(f"{url}/refund", json={"amount": 500_001, "happened_on": TODAY}, headers=headers).status_code == 422
    info = client.post(f"{url}/refund", json={"amount": 200_000, "happened_on": TODAY, "note": "Ketdi"}, headers=headers).json()
    assert info["total_debt"] == 0 and info["payments"][0]["refunded"] == 200_000  # qarz tiklanmaydi
    data = _finance(headers)
    assert (data["tuition"], data["refunds"], data["income"]) == (500_000, 200_000, 300_000)
    assert _row(data, teacher)["accrued"] == 150_000  # ustoz foizi qaytarilgan puldan hisoblanmaydi
    assert _wallets(headers)["cash"] == 300_000
    assert client.post(f"{url}/refund", json={"amount": 300_001, "happened_on": TODAY}, headers=headers).status_code == 422
    # Ustoz (kurator) qaytara olmaydi; qaytarilgan to'lov bekor qilinmaydi
    assert client.post(f"{url}/refund", json={"amount": 1, "happened_on": TODAY}, headers=OTHER()).status_code == 403
    assert client.post(f"{url}/cancel", json={"reason": "Xato yozilgan"}, headers=headers).status_code == 409
    entry = client.get("/api/schools/finance/cash", headers=headers).json()["items"]
    refund = next(row for row in entry if row["type"] == "refund")
    assert refund["amount"] == -200_000 and client.delete(f"/api/schools/finance/entries/{refund['id']}", headers=headers).status_code == 200
    assert client.post(f"{url}/cancel", json={"reason": "Xato yozilgan"}, headers=headers).status_code == 200
    assert _finance(headers)["income"] == 0


def test_doimiy_xarajat():
    headers, _, _ = _place()
    url = "/api/schools/finance/recurring"
    rent = client.post(url, headers=headers, json={"name": "Bino ijarasi", "category": "rent", "amount": 4_000_000,
                                                   "day": 5, "wallet": "bank", "from_month": PREV}).json()
    assert [(row["month"], row["amount"]) for row in _finance(headers)["recurring_due"]] == [(PREV, 4_000_000), (NOW, 4_000_000)]

    pay = {"month": PREV, "amount": 4_200_000, "spent_on": TODAY, "wallet": "bank"}
    paid = client.post(f"{url}/{rent['id']}/pay", json=pay, headers=headers).json()
    assert paid["for_month"] == PREV and paid["note"] == "Bino ijarasi"
    assert client.post(f"{url}/{rent['id']}/pay", json=pay, headers=headers).status_code == 409
    # Kechikib to'langan ijara — o'z oyining chiqimi; pul esa shu oyda chiqqan
    old, now = _finance(headers, PREV), _finance(headers)
    assert old["costs"] == 4_200_000 and now["costs"] == 0 and now["expenses_total"] == 4_200_000
    assert [row["month"] for row in now["recurring_due"]] == [NOW]

    # Tuzatilsa ham doimiy xarajatga bog'liqligi qoladi; bekor qilinsa — yana kutiladi
    fixed = client.put(f"/api/schools/expenses/{paid['id']}", headers=headers,
                       json={"category": "rent", "amount": 4_000_000, "spent_on": TODAY, "wallet": "bank"}).json()
    assert fixed["recurring_id"] == rent["id"] and fixed["for_month"] == PREV
    client.delete(f"/api/schools/expenses/{paid['id']}", headers=headers)
    assert len(_finance(headers)["recurring_due"]) == 2

    assert client.post(f"{url}/{rent['id']}/skip", json={"month": NOW}, headers=headers).json() == {"skipped": True}
    assert [row["month"] for row in _finance(headers)["recurring_due"]] == [PREV]
    assert client.get(url, headers=headers).json()["items"][0]["state"] == "skipped"
    client.delete(f"{url}/{rent['id']}", headers=headers)
    assert _finance(headers)["recurring_due"] == [] and client.get(url, headers=headers).json()["items"] == []
    assert client.post(url, json={"name": "Oylik", "category": "salary", "amount": 1}, headers=headers).status_code == 422
    assert client.post(url, json={"name": "Ijara", "amount": 1}, headers=OTHER()).status_code == 403


def test_oz_turlari_va_chegara():
    headers, _, _ = _place()
    added = client.post("/api/schools/finance/categories", json={"kind": "expense", "name": "Qo'riqlash"}, headers=headers).json()
    key = added["key"]
    assert {"key": key, "label": "Qo'riqlash", "own": True} in added["categories"] and added["categories"][-1]["key"] == "other"
    assert client.post("/api/schools/finance/categories", json={"kind": "expense", "name": "qo'riqlash"},
                       headers=headers).status_code == 409
    expense = client.post("/api/schools/expenses", json={"category": key, "amount": 900_000, "spent_on": TODAY}, headers=headers)
    assert expense.json()["category_label"] == "Qo'riqlash"
    assert client.post("/api/schools/expenses", json={"category": "c999", "amount": 1, "spent_on": TODAY}, headers=headers).status_code == 422

    limits = {"items": {key: 600_000, "rent": 1_000_000}}
    assert client.put("/api/schools/finance/budgets", json=limits, headers=headers).json()["changed"] == 2
    assert client.put("/api/schools/finance/budgets", json=limits, headers=headers).json()["changed"] == 0
    assert [(row["label"], row["percent"]) for row in _finance(headers)["budgets"]] == [("Qo'riqlash", 150), ("Ijara", 0)]

    # Tur o'chirilsa: yangi yozuvda yo'q, eski yozuvda nomi qoladi va tuzatsa bo'ladi
    client.delete(f"/api/schools/finance/categories/{key}", headers=headers)
    data = _finance(headers)
    assert key not in [row["key"] for row in data["categories"]] and [row["category"] for row in data["budgets"]] == ["rent"]
    assert data["expenses_by_category"] == [{"category": key, "label": "Qo'riqlash", "amount": 900_000}]
    assert client.put(f"/api/schools/expenses/{expense.json()['id']}", headers=headers,
                      json={"category": key, "amount": 800_000, "spent_on": TODAY}).status_code == 200


def test_qarzdorlar_vada_va_kechirish():
    headers, group, _ = _place()
    student = _student(headers, group)
    _joined(student, 2)
    url = f"/api/classes/{group['id']}/students/{student}"
    data = client.get("/api/schools/finance/debtors", headers=headers).json()
    assert data["totals"] == {"count": 1, "total": 1_500_000, "left_count": 0, "left_total": 0, "promised": 0,
                              "overdue": 1_000_000, "overdue_count": 1}
    assert len(data["items"][0]["debts"]) == 3 and data["ages"][-1]["count"] == 1 and sum(row["sum"] for row in data["ages"]) == 1_500_000

    assert client.put(f"{url}/promise", json={"promised_on": TODAY, "note": "Bugun olib keladi"}, headers=headers).status_code == 200
    assert _finance(headers)["debt_all"]["promised"] == 1
    assert client.put(f"{url}/promise", json={"promised_on": "2020-01-01"}, headers=headers).status_code == 422
    client.put(f"{url}/promise", json={"promised_on": None}, headers=headers)
    assert client.get("/api/schools/finance/debtors", headers=headers).json()["items"][0]["promise"] is None

    first = _shift_month(NOW, -2)
    assert client.post(f"{url}/waive", json={"month": first, "amount": 500_001, "reason": "Kasal edi"}, headers=headers).status_code == 422
    info = client.post(f"{url}/waive", json={"month": first, "amount": 200_000, "reason": "Kasal edi"}, headers=headers).json()
    assert info["total_debt"] == 1_300_000 and info["waivers"][0]["reason"] == "Kasal edi"
    assert client.post(f"{url}/waive", json={"reason": "Kelishuv"}, headers=headers).json()["total_debt"] == 0
    assert client.post(f"{url}/waive", json={"reason": "Kelishuv"}, headers=headers).status_code == 409
    assert _finance(headers)["income"] == 0  # kechirilgan qarz kirim emas
    waiver = info["waivers"][0]["id"]
    assert client.delete(f"{url}/waive/{waiver}", headers=headers).json()["total_debt"] == 200_000
    assert client.post(f"{url}/waive", json={"reason": "Kelishuv"}, headers=OTHER()).status_code == 403


def test_ketgan_oquvchi_qarzi():
    headers, group, _ = _place()
    student, mistake = _student(headers, group), _student(headers, group, "Xato Yozuv")
    _joined(student, 3, removed_at=datetime.combine(_month_range(PREV)[0] + timedelta(days=9), datetime.min.time()), removed_reason="Ko'chdi")
    client.request("DELETE", f"/api/classes/{group['id']}/students/{mistake}", json={"reason": "Adashib qo'shilgan"}, headers=headers)
    data = client.get("/api/schools/finance/debtors", headers=headers).json()
    # Ketgan oyigacha 3 oy; adashib qo'shilgani ko'rinmaydi
    assert [(row["id"], row["total"], bool(row["left_on"])) for row in data["items"]] == [(student, 1_500_000, True)]
    assert data["totals"]["left_total"] == 1_500_000

    url = f"/api/classes/{group['id']}/students/{student}/payments"
    assert client.post(url, json={"month": NOW, "amount": 1, "paid_on": TODAY}, headers=headers).status_code == 422
    assert client.post(f"{url}/spread", json={"amount": 1_500_001, "paid_on": TODAY}, headers=headers).status_code == 422
    assert client.post(f"{url}/spread", json={"amount": 1_500_000, "paid_on": TODAY}, headers=headers).json()["total_debt"] == 0


def test_bitta_summa_bir_necha_oyga():
    headers, group, _ = _place()
    student = _student(headers, group)
    _joined(student, 1)
    url = f"/api/classes/{group['id']}/students/{student}/payments/spread"
    result = client.post(url, json={"amount": 1_200_000, "method": "card", "paid_on": TODAY}, headers=headers).json()
    assert [(row["month"], row["amount"]) for row in result["created"]] == [
        (PREV, 500_000), (NOW, 500_000), (_shift_month(NOW, 1), 200_000)]
    numbers = [row["receipt_no"] for row in result["created"]]
    assert numbers == list(range(numbers[0], numbers[0] + 3)) and result["total_debt"] == 0
    too_much = client.post(url, json={"amount": 2_000_000, "paid_on": TODAY}, headers=headers)
    assert too_much.status_code == 422 and "1 300 000" in too_much.json()["detail"]
    assert _finance(headers)["income"] == 1_200_000


def test_oyni_yopish():
    headers, group, teacher = _place()
    student = _student(headers, group)
    _joined(student, 2)
    first = _month_range(PREV)[0].isoformat()
    _add_payments([(_month_range(PREV)[0], 100_000, "cash")], group, student)
    rent = client.post("/api/schools/expenses", json={"category": "rent", "amount": 50_000, "spent_on": first}, headers=headers).json()
    close = lambda month, who=headers: client.put("/api/schools/finance/close", json={"month": month}, headers=who)
    assert close(NOW).status_code == 422 and close(PREV, OTHER()).status_code == 403
    assert close(PREV).json() == {"closed_month": PREV}
    data = _finance(headers, PREV)
    assert data["is_closed"] and not _finance(headers)["is_closed"]

    payment = client.get(f"/api/schools/finance/income/day?day={first}", headers=headers).json()["items"][0]["id"]
    body = {"category": "rent", "amount": 1, "spent_on": first}
    url = f"/api/classes/{group['id']}/students/{student}/payments"
    for response in (
        client.post("/api/schools/expenses", json=body, headers=headers),
        client.put(f"/api/schools/expenses/{rent['id']}", json={**body, "spent_on": TODAY}, headers=headers),
        client.delete(f"/api/schools/expenses/{rent['id']}", headers=headers),
        client.post(f"/api/payments/{payment}/cancel", json={"reason": "Xato yozilgan"}, headers=headers),
        client.post(url, json={"month": PREV, "amount": 1, "paid_on": first}, headers=headers),
        client.post("/api/schools/finance/entries", json={"kind": "income", "amount": 1, "happened_on": first}, headers=headers),
        client.put(f"/api/schools/salary/{teacher}", json={"salary_mode": "fixed", "salary_value": 1, "from_month": PREV}, headers=headers),
    ):
        assert response.status_code == 409, response.text
    _pay(headers, group, student, 100_000, PREV)  # eski oy qarzi bugun to'lansa — bugungi kirim
    _pay_salary(headers, teacher, 10_000, for_month=PREV)
    assert _finance(headers, PREV)["income"] == data["income"]
    assert close(None).json() == {"closed_month": None}
    assert client.delete(f"/api/schools/expenses/{rent['id']}", headers=headers).status_code == 200


def test_davr_hisoboti_va_excel():
    from openpyxl import load_workbook

    headers, group, _ = _place()
    student = _student(headers, group, "=Aliyev Vali")
    first = _month_range(PREV)[0]
    _add_payments([(first, 700_000, "cash")], group, student)
    _entry(headers, kind="income", category="books", amount=50_000)
    client.post("/api/schools/expenses", json={"category": "rent", "amount": 300_000, "spent_on": TODAY}, headers=headers)
    url = f"/api/schools/finance/report?from={PREV}&to={NOW}"
    data = client.get(url, headers=headers).json()
    assert [(row["income"], row["costs"], row["profit"]) for row in data["months"]] == [(700_000, 0, 700_000), (50_000, 300_000, -250_000)]
    assert data["totals"]["profit"] == 450_000 and data["by_class"] == [{"id": group["id"], "name": group["name"], "amount": 700_000}]
    assert data["expenses_by_category"] == [{"category": "rent", "label": "Ijara", "amount": 300_000}]
    assert client.get(f"/api/schools/finance/report?from={_shift_month(NOW, -12)}&to={NOW}", headers=headers).status_code == 422
    assert client.get(url, headers=OTHER()).status_code == 403

    book = load_workbook(io.BytesIO(client.get(url.replace("report?", "report/excel?"), headers=headers).content))
    page = {row[0].value.strip(): [cell.value for cell in row[1:]] for row in book["Foyda va zarar"].iter_rows(min_row=2)}
    assert page["Sof foyda"] == [700_000, -250_000, 450_000] and page["Ijara"] == [0, 300_000, 300_000]
    assert book["Kirimlar"].max_row == 3 and book["Qarzdorlar (hozir)"]["A2"].data_type == "s"
    bold = [row[0].value.strip() for row in book["Foyda va zarar"].iter_rows(min_row=2) if row[0].font.bold]
    assert bold == ["Kirim", "Chiqim", "Sof foyda"]


def test_qarzdorlarga_birdan_eslatma(monkeypatch):
    headers, group, _ = _place()
    linked, plain = _student(headers, group), _student(headers, group, "Karimov Olim")
    with SessionLocal() as db:
        account = PupilAccount(student_id=linked, school_id=db.query(PrivateSchool).one().id, login="eslatma1")
        db.add(account)
        db.flush()
        db.add(PupilTelegram(account_id=account.id, tg_id=9001, role="parent"))
        db.commit()
    sent = []
    monkeypatch.setattr(main, "_pupil_dispatch", sent.extend)
    url, body = "/api/schools/finance/debtors/remind", {"student_ids": [linked, plain]}
    assert client.post(url, json=body, headers=OTHER()).status_code == 403
    assert client.post(url, json=body, headers=headers).json() == {"sent": 1, "selected": 2}
    assert sent[0][0] == 9001 and "500 000" in sent[0][1]
    assert client.post(url, json=body, headers=headers).json()["sent"] == 0  # kuniga bir marta
