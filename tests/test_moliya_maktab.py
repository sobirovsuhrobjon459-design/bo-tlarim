"""Muassasa «Moliya»si: ish haqi oyi va tarixi, kunlik tushumlar, kassa qoldig'i, xarajatni tuzatish."""

import io
from datetime import date, datetime, timedelta

from test_api import _as_kind, client
from test_markaz_qoshimcha import _teacher
from test_oquv_markaz import _course, _student

from backend.database import Expense, PrivateSchool, SchoolMember, SessionLocal, TuitionPayment, User, utcnow
from backend.main import MONTH_NAMES, _current_month, _local_today, _month_range, _shift_month

NOW = _current_month()
PREV = _shift_month(NOW, -1)


def _finance(headers: dict, month: str = NOW) -> dict:
    response = client.get(f"/api/schools/finance?month={month}", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _row(data: dict, user_id: int) -> dict | None:
    return next((row for row in data["salaries"] if row["user_id"] == user_id), None)


def _member(user_id: int, **values) -> None:
    with SessionLocal() as db:
        row = db.query(SchoolMember).filter_by(user_id=user_id).one()
        for key, value in values.items():
            setattr(row, key, value)
        db.commit()


def _place() -> tuple[dict, dict, int]:
    headers, group = _course()
    teacher = _teacher(headers, group)
    _member(teacher, joined_at=datetime(2020, 1, 1))
    return headers, group, teacher


def _salary(headers: dict, teacher: int, value: int, **extra):
    return client.put(f"/api/schools/salary/{teacher}", json={"salary_mode": "fixed", "salary_value": value, **extra}, headers=headers)


def _pay_salary(headers: dict, teacher: int, amount: int, **extra) -> dict:
    response = client.post("/api/schools/expenses", headers=headers, json={
        "category": "salary", "amount": amount, "staff_user_id": teacher, "spent_on": _local_today().isoformat(), **extra})
    assert response.status_code == 200, response.text
    return response.json()


def test_otgan_oy_maoshi_oz_oyiga_yoziladi():
    headers, _, teacher = _place()
    assert _salary(headers, teacher, 3_000_000, from_month=PREV).status_code == 200
    paid = _pay_salary(headers, teacher, 3_000_000, for_month=PREV)
    assert paid["for_month"] == PREV and paid["wallet"] == "cash"

    old, now = _finance(headers, PREV), _finance(headers)
    assert _row(old, teacher)["left"] == 0 and _row(now, teacher)["left"] == 3_000_000
    _pay_salary(headers, teacher, 3_000_000, for_month=NOW)
    old, now = _finance(headers, PREV), _finance(headers)
    assert old["profit"] == -3_000_000 and now["profit"] == -3_000_000  # jami 6 mln, 9 emas
    # Pul shu oyda chiqqan: xarajatlar ro'yxatida ikkalasi ham bor; chiqim tarkibi esa sof foyda bilan mos
    assert now["expenses_total"] == 6_000_000
    assert now["costs"] == sum(row["amount"] for row in now["expenses_by_category"]) == 3_000_000


def test_eski_yozuvda_oy_izohdan_olinadi():
    headers, _, teacher = _place()
    _salary(headers, teacher, 3_000_000, from_month=PREV)
    with SessionLocal() as db:
        label = f"{MONTH_NAMES[int(PREV[5:]) - 1]} {PREV[:4]}"
        db.add(Expense(school_id=db.query(PrivateSchool).one().id, category="salary", amount=3_000_000,
                       spent_on=_local_today(), note=f"{label} ish haqi", staff_user_id=teacher))
        db.commit()
    assert _row(_finance(headers, PREV), teacher)["left"] == 0
    assert _row(_finance(headers), teacher)["paid"] == 0


def test_maosh_oshsa_otgan_oylar_ozgarmaydi():
    headers, _, teacher = _place()
    _member(teacher, salary_mode="fixed", salary_value=3_000_000)  # tarix yozilishidan oldingi maosh
    assert _finance(headers, PREV)["profit"] == -3_000_000
    assert _salary(headers, teacher, 5_000_000).status_code == 200
    assert _finance(headers, PREV)["profit"] == -3_000_000 and _finance(headers)["profit"] == -5_000_000

    # O'tgan oydan belgilansa: hozirgi maosh kuchda qoladi
    assert _salary(headers, teacher, 4_000_000, from_month=PREV).json()["value"] == 5_000_000
    assert _finance(headers, PREV)["profit"] == -4_000_000 and _finance(headers)["profit"] == -5_000_000
    assert _finance(headers, _shift_month(NOW, -2))["profit"] == -3_000_000
    assert _salary(headers, teacher, 1, from_month=_shift_month(NOW, 1)).status_code == 422

    info = client.get(f"/api/schools/salary/{teacher}", headers=headers).json()
    assert [row["value"] for row in info["history"]] == [5_000_000, 4_000_000, 3_000_000]
    assert info["history"][-1]["label"] == "Avvaldan" and info["value"] == 5_000_000
    assert [row["accrued"] for row in info["months"][:3]] == [5_000_000, 4_000_000, 3_000_000]


def test_ishga_kirmasdan_oldin_va_ketgandan_keyin():
    headers, _, teacher = _place()
    _member(teacher, joined_at=utcnow(), salary_mode="fixed", salary_value=3_000_000)
    assert _finance(headers, PREV)["profit"] == 0  # hali ishlamagan
    _pay_salary(headers, teacher, 3_500_000)
    assert client.delete(f"/api/schools/members/{teacher}", headers=headers).status_code == 200
    data = _finance(headers)
    row = _row(data, teacher)
    start, end = _month_range(NOW)
    assert row["left_on"] and row["accrued"] == round(3_000_000 * _local_today().day / (end - start).days)
    assert data["profit"] == -3_500_000 and row["left"] == 0  # to'langan pul yo'qolib qolmaydi
    assert _salary(headers, teacher, 100).status_code == 404


def _add_payments(rows: list[tuple[date, int, str]], group: dict, student: int) -> None:
    with SessionLocal() as db:
        school, taker = db.query(PrivateSchool).one().id, db.query(User).filter_by(tg_id=701).one().id
        for number, (day, amount, method) in enumerate(rows, 100):
            db.add(TuitionPayment(school_id=school, class_id=group["id"], student_id=student, student_name="Aliyev Vali",
                                  month=day.strftime("%Y-%m"), amount=amount, method=method, paid_on=day, receipt_no=number,
                                  created_by=taker))
        db.commit()


def test_kunlik_tushumlar():
    headers, group, _ = _place()
    student = _student(headers, group)
    first, _ = _month_range(PREV)
    second = first + timedelta(days=4)
    _add_payments([(first, 100_000, "cash"), (first, 200_000, "payme"), (second, 700_000, "cash")], group, student)

    data = client.get(f"/api/schools/finance/income?month={PREV}", headers=headers).json()
    assert data["total"] == 1_000_000 and data["count"] == 3 and data["is_current"] is False
    assert [(row["date"], row["sum"], row["count"]) for row in data["days"]] == [
        (second.isoformat(), 700_000, 1), (first.isoformat(), 300_000, 2)]
    assert data["days"][1]["methods"] == {"cash": {"count": 1, "sum": 100_000}, "payme": {"count": 1, "sum": 200_000}}
    assert data["best"] == {"date": second.isoformat(), "sum": 700_000}
    assert data["average"] == round(1_000_000 / data["days_in_month"])
    assert {row["method"]: row["amount"] for row in data["by_method"]} == {"cash": 800_000, "payme": 200_000}

    day = client.get(f"/api/schools/finance/income/day?day={first.isoformat()}", headers=headers).json()
    assert [(item["amount"], item["method"], item["class_name"]) for item in day["items"]] == [
        (200_000, "payme", group["name"]), (100_000, "cash", group["name"])]
    assert day["items"][0]["taker"].startswith("Aziza")

    # Bekor qilingan to'lov tushumga kirmaydi
    client.post(f"/api/payments/{day['items'][0]['id']}/cancel", json={"reason": "Xato kiritilgan"}, headers=headers)
    assert client.get(f"/api/schools/finance/income?month={PREV}", headers=headers).json()["total"] == 800_000

    from openpyxl import load_workbook
    book = load_workbook(io.BytesIO(client.get(f"/api/schools/finance/income/excel?month={PREV}", headers=headers).content))
    assert [cell.value for cell in book["Kunlar"][book["Kunlar"].max_row]] == ["Jami", 2, 800_000, 800_000]
    assert book["To'lovlar"].max_row == 3
    # Oddiy ustoz ko'rmaydi
    for path in ("income", f"income/day?day={first.isoformat()}", "income/excel"):
        assert client.get(f"/api/schools/finance/{path}", headers=_as_kind(702, "course")).status_code == 403


def test_bosh_ekran_qarz_bugun_va_solishtirish():
    headers, group, _ = _place()
    student = _student(headers, group)
    first, _ = _month_range(PREV)
    _add_payments([(first, 200_000, "cash")], group, student)
    client.post(f"/api/classes/{group['id']}/students/{student}/payments",
                json={"month": NOW, "amount": 300_000, "paid_on": _local_today().isoformat()}, headers=headers)
    data = _finance(headers)
    assert data["today"] == {"count": 1, "sum": 300_000}
    assert data["debt"]["remaining"] == 200_000 and data["debt"]["debtors"] == 1
    # Joriy oy — o'tgan oyning shu kunigacha bo'lgan tushumiga nisbatan
    assert data["compare"]["kind"] == "income" and data["compare"]["percent"] == 50
    assert _finance(headers, PREV)["compare"] is None  # undan oldingi oy bo'sh


def test_kassa_qoldigi():
    headers, group, _ = _place()
    student = _student(headers, group)
    url = f"/api/classes/{group['id']}/students/{student}/payments"
    today = _local_today().isoformat()
    client.post(url, json={"month": NOW, "amount": 100_000, "method": "cash", "paid_on": today}, headers=headers)
    assert _finance(headers)["wallets"]["total"] is None  # hali kiritilmagan

    saved = client.put("/api/schools/finance/wallets", json={"cash": 1_000_000, "bank": 5_000_000}, headers=headers)
    assert saved.status_code == 200 and saved.json()["total"] == 6_000_000
    # Keyingi to'lov va xarajat o'z hisobini o'zgartiradi, oldingisi (sanalgan) — yo'q
    client.post(url, json={"month": NOW, "amount": 50_000, "method": "cash", "paid_on": today}, headers=headers)
    client.post(url, json={"month": NOW, "amount": 70_000, "method": "transfer", "paid_on": today}, headers=headers)
    rent = client.post("/api/schools/expenses", json={"category": "rent", "amount": 400_000, "wallet": "bank", "spent_on": today},
                       headers=headers).json()
    amounts = lambda: {item["key"]: item["amount"] for item in _finance(headers)["wallets"]["items"]}
    assert amounts() == {"cash": 1_050_000, "card": None, "bank": 4_670_000}

    # Xarajat tuzatilsa va bekor qilinsa — qoldiq ham
    edited = client.put(f"/api/schools/expenses/{rent['id']}", headers=headers,
                        json={"category": "rent", "amount": 300_000, "wallet": "cash", "spent_on": today, "note": "Ijara"})
    assert edited.status_code == 200 and edited.json()["wallet_label"] == "Naqd"
    assert amounts() == {"cash": 750_000, "card": None, "bank": 5_070_000}
    client.delete(f"/api/schools/expenses/{rent['id']}", headers=headers)
    assert amounts()["cash"] == 1_050_000
    assert client.put(f"/api/schools/expenses/{rent['id']}", json={"amount": 1}, headers=headers).status_code == 404

    # Qayta sanash: farqi tarixda; o'zgarmagan hisob yozilmaydi
    client.put("/api/schools/finance/wallets", json={"cash": 900_000, "bank": 5_070_000}, headers=headers)
    assert amounts()["cash"] == 900_000
    log = client.get("/api/schools/audit?action=wallet", headers=headers).json()["items"]
    assert log[0]["summary"] == "Naqd: 1 050 000 so'm → 900 000 so'm"
    assert client.get("/api/schools/audit?action=expense_edit", headers=headers).json()["items"][0]["summary"].startswith("Ijara: 400 000")
    assert client.put("/api/schools/finance/wallets", json={"cash": 1}, headers=_as_kind(702, "course")).status_code == 403
