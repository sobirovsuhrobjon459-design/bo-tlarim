"""Muassasa «Moliya»si, kengaytirilgan qism: shartnoma, hisob-faktura, tasdiqlash, hujjat, smena, mukofot-jarima,
kassir va kadrlar ruxsatlari, ko'rsatkichlar, harakatlar hisoboti va eksport."""

import base64
import io
from datetime import timedelta

import pytest
from test_api import _as_kind, client
from test_moliya_maktab import NOW, PREV, _finance, _pay_salary, _place, _row, _salary
from test_moliya_toliq import OTHER, TODAY, _entry, _joined, _pay, _wallets
from test_oquv_markaz import _student

from backend import main
from backend.database import ClassStudent, PrivateSchool, SchoolMember, SessionLocal, TuitionPayment
from backend.main import _local_today, _month_range, _shift_month

LAST = _shift_month(NOW, 5)


def _call(method: str, url: str, headers: dict, status: int = 200, **json):
    response = client.request(method, url, headers=headers, **({"json": json} if json or method != "GET" else {}))
    assert response.status_code == status, response.text
    return response.json()


def _position(teacher: int, position: str | None) -> dict:
    """Ustozga lavozim beradi, uning sarlavhalarini qaytaradi."""
    with SessionLocal() as db:
        db.query(SchoolMember).filter_by(user_id=teacher).one().position = position
        db.commit()
    return OTHER()


def _fee(headers: dict, group: dict, amount: int = 500_000) -> None:
    _call("PUT", f"/api/classes/{group['id']}/fee", headers, monthly_fee=amount, from_month="0000-00")


def _card(headers: dict, group: dict, student: int) -> dict:
    return _call("GET", f"/api/classes/{group['id']}/students/{student}/payments", headers)


def _school(**values) -> None:
    with SessionLocal() as db:
        row = db.query(PrivateSchool).one()
        for key, value in values.items():
            setattr(row, key, value)
        db.commit()


def test_shartnoma_oylik_va_yillik():
    headers, group, _ = _place()
    _fee(headers, group)
    student = _student(headers, group)
    _joined(student, 2)
    url = f"/api/classes/{group['id']}/students/{student}"
    assert _card(headers, group, student)["total_debt"] == 1_500_000

    # Oylik shartnoma: guruh narxi o'rniga 400 000, 25% grant — 300 000; o'tgan oylarga tegmaydi
    body = {"kind": "monthly", "amount": 400_000, "discount": 25, "from_month": NOW, "to_month": LAST, "due_day": 5}
    card = _call("POST", f"{url}/contracts", headers, **body)
    assert card["total_debt"] == 1_300_000 and card["due"] == 300_000
    contract = card["contract"]
    assert (contract["number"], contract["monthly"], contract["months"], contract["total"]) == (1, 300_000, 6, 1_800_000)
    assert next(row for row in card["months"] if row["month"] == NOW)["due_on"] == f"{NOW}-05"
    _call("POST", f"{url}/contracts", headers, 409, **body)  # ustma-ust
    _call("POST", f"{url}/contracts", headers, 422, **{**body, "from_month": LAST, "to_month": NOW})
    _call("POST", f"{url}/contracts", OTHER(), 403, **body)
    # Ortiqcha to'lov shartnoma summasidan oshmaydi
    response = client.post(f"{url}/payments", headers=headers, json={"month": NOW, "amount": 400_000, "paid_on": TODAY})
    assert response.status_code == 422 and "300 000" in response.json()["detail"]

    # Bekor qilinsa — yana guruh narxi
    card = _call("PUT", f"{url}/contracts/{contract['id']}/end", headers, to_month=None)
    assert card["total_debt"] == 1_500_000 and card["contracts"] == []

    # Yillik: 1 000 000 uch oyga — qoldig'i oxirgi oyda, jami aniq
    card = _call("POST", f"{url}/contracts", headers, kind="yearly", amount=1_000_000, from_month=_shift_month(NOW, -2), to_month=NOW)
    assert [row["due"] for row in card["months"]] == [333_334, 333_333, 333_333] and card["total_debt"] == 1_000_000
    # Erta tugatilsa, o'tgan oylar summasi o'zgarmaydi
    card = _call("PUT", f"{url}/contracts/{card['contracts'][0]['id']}/end", headers, to_month=PREV)
    assert [row["due"] for row in card["months"]] == [500_000, 333_333, 333_333] and card["contracts"][0]["total"] == 666_666


def test_guruhga_shartnoma_va_hisob_faktura():
    headers, group, _ = _place()
    _fee(headers, group)
    first, second = _student(headers, group), _student(headers, group, "Karimov Olim")
    url = f"/api/classes/{group['id']}"
    body = {"amount": 450_000, "from_month": NOW, "to_month": LAST}
    _call("POST", f"{url}/students/{first}/contracts", headers, **body)
    assert _call("POST", f"{url}/contracts", headers, **body) == {"created": 1, "skipped": 1}
    _pay(headers, group, first, 450_000)
    pdf = client.get(f"{url}/invoices?month={NOW}", headers=headers)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    assert client.get(f"{url}/invoices?month={NOW}&student_id={first}", headers=headers).status_code == 200
    _pay(headers, group, second, 450_000)
    assert client.get(f"{url}/invoices?month={NOW}", headers=headers).status_code == 409
    assert _finance(headers)["contracts_ending"] == []
    # Tugash muddati yaqin shartnoma ogohlantiradi, uzaytirilgach — yo'q
    contract = _card(headers, group, first)["contract"]["id"]
    _call("PUT", f"{url}/students/{first}/contracts/{contract}/end", headers, to_month=NOW)
    assert [row["name"] for row in _finance(headers)["contracts_ending"]] == ["Aliyev Vali"]
    _call("POST", f"{url}/students/{first}/contracts", headers, amount=500_000, from_month=_shift_month(NOW, 1), to_month=LAST)
    assert _finance(headers)["contracts_ending"] == []


def test_shartnomalar_royxati():
    headers, group, _ = _place()
    _fee(headers, group)
    url = "/api/schools/finance/contracts"
    assert _call("GET", url, headers)["items"] == []
    first, second = _student(headers, group), _student(headers, group, "Karimov Olim")
    third, _ = _student(headers, group, "Nazarov Jasur"), _student(headers, group, "Shartnomasiz Bola")
    contracts = lambda student: f"/api/classes/{group['id']}/students/{student}/contracts"
    _call("POST", contracts(first), headers, amount=450_000, from_month=NOW, to_month=NOW)
    _call("POST", contracts(second), headers, amount=400_000, discount=25, from_month=NOW, to_month=LAST)
    _call("POST", contracts(third), headers, amount=600_000, from_month=_shift_month(NOW, 1), to_month=LAST)
    data = _call("GET", url, headers)
    rows = {row["name"]: (row["state"], row["ending"], row["monthly"]) for row in data["items"]}
    assert rows == {"Aliyev Vali": ("active", True, 450_000), "Karimov Olim": ("active", False, 300_000),
                    "Nazarov Jasur": ("next", False, 600_000)}
    # Keyin boshlanadigan shartnoma hali amalda emas: o'quvchi shartnomasizlar qatorida
    assert data["totals"] == {"active": 2, "monthly": 750_000, "ending": 1, "without": 2} and data["can_edit"]
    # Bekor qilingani ro'yxatda qolmaydi, begona markaz esa ko'rmaydi
    contract = next(row["id"] for row in data["items"] if row["student_id"] == second)
    _call("PUT", f"{contracts(second)}/{contract}/end", headers, to_month=None)
    assert [row["name"] for row in _call("GET", url, headers)["items"]] == ["Nazarov Jasur", "Aliyev Vali"]
    assert client.get(url, headers=OTHER()).status_code in (403, 404)


def test_shartnoma_muddati_boyicha_eslatma():
    from test_fee_reminders import _at

    headers, group, _ = _place()
    _fee(headers, group)
    student = _student(headers, group)
    _joined(student, 0)
    _call("POST", f"/api/classes/{group['id']}/students/{student}/contracts", headers, amount=400_000, from_month=NOW, to_month=LAST, due_day=20)
    items = lambda day: _fee_items(student, (_at(day) + timedelta(hours=5)).date())
    # Muassasada muddat yo'q — faqat shartnomadagi kun; keyin umumiy muddat ham shartnomani bosib ketmaydi
    assert len(items(17)) == 1 and items(12) == []
    _school(fee_due_day=15)
    assert len(items(17)) == 1 and items(12) == [] and len(items(20)) == 1


def _fee_items(student: int, today) -> list:
    from types import SimpleNamespace

    with SessionLocal() as db:
        return main._fee_items(db, SimpleNamespace(id=0), db.get(ClassStudent, student), today, {})


def test_xarajatni_tasdiqlash():
    headers, _, teacher = _place()
    accountant = _position(teacher, "accountant")
    client.put("/api/schools/finance/wallets", json={"cash": 5_000_000}, headers=headers)
    _call("PUT", "/api/schools/finance/approval", accountant, 403, limit=1_000_000)
    _call("PUT", "/api/schools/finance/approval", headers, limit=1_000_000)
    expense = lambda who, amount: _call("POST", "/api/schools/expenses", who, category="rent", amount=amount, spent_on=TODAY)

    assert expense(accountant, 900_000)["pending"] is False
    big, other = expense(accountant, 2_000_000), expense(accountant, 3_000_000)
    assert big["pending"] and other["pending"]
    assert expense(headers, 1_500_000)["pending"] is False  # adminning o'zi yozsa — tasdiq shart emas
    data = _finance(headers)
    # Tasdiq kutayotgani hech qayerda hisoblanmaydi
    assert data["costs"] == 2_400_000 and _wallets(headers)["cash"] == 2_600_000 and len(data["expenses"]) == 2
    assert [row["id"] for row in data["pending"]] == [big["id"], other["id"]] and data["can_approve"]
    assert _finance(accountant)["can_approve"] is False

    _call("POST", f"/api/schools/expenses/{big['id']}/approve", accountant, 403)
    assert _call("POST", f"/api/schools/expenses/{big['id']}/approve", headers)["approved_by"]
    _call("POST", f"/api/schools/expenses/{big['id']}/approve", headers, 409)
    _call("POST", f"/api/schools/expenses/{other['id']}/reject", headers, reason="Hozircha kerak emas")
    data = _finance(headers)
    assert data["costs"] == 4_400_000 and _wallets(headers)["cash"] == 600_000 and data["pending"] == []
    actions = [row["summary"] for row in client.get("/api/schools/audit", headers=headers).json()["items"]]
    assert any(text.startswith("Rad etildi") for text in actions) and any(text.startswith("Tasdiqlandi") for text in actions)


def test_hujjat_biriktirish():
    from PIL import Image

    headers, group, _ = _place()
    _fee(headers, group)
    student = _student(headers, group)
    payment = _pay(headers, group, student, 100_000)["payment"]["id"]
    entry = _entry(headers, kind="income", amount=50_000)["id"]
    picture = io.BytesIO()
    Image.new("RGB", (3000, 200), "white").save(picture, "PNG")
    image, pdf = (base64.b64encode(data).decode() for data in (picture.getvalue(), b"%PDF-1.4 sinov"))
    add = lambda who, status=200, **body: _call("POST", "/api/schools/finance/files", who, status, **body)

    row = add(headers, kind="payment", ref_id=payment, name="chek.png", file_base64=f"data:image/png;base64,{image}")
    add(headers, kind="entry", ref_id=entry, name="hisob.pdf", file_base64=pdf)
    add(headers, 422, kind="entry", ref_id=entry, file_base64=base64.b64encode(b"<script>alert(1)</script>").decode())
    add(headers, 404, kind="expense", ref_id=999, file_base64=pdf)
    assert _card(headers, group, student)["payments"][0]["files"] == [
        {"id": row["id"], "name": "chek.png", "image": True}]
    cash = client.get("/api/schools/finance/cash", headers=headers).json()["items"]
    assert [len(item["files"]) for item in cash if item["type"] == "income"] == [1]
    file = client.get(f"/api/schools/finance/files/{row['id']}", headers=headers)
    assert file.headers["content-type"] == "image/jpeg" and Image.open(io.BytesIO(file.content)).width == 1600
    # Begona muassasa xodimi ocholmaydi
    assert client.get(f"/api/schools/finance/files/{row['id']}", headers=_as_kind(799, "course")).status_code in (403, 404)
    _call("DELETE", f"/api/schools/finance/files/{row['id']}", headers)
    assert client.get(f"/api/schools/finance/files/{row['id']}", headers=headers).status_code == 404


def test_kassa_smenasi():
    headers, group, _ = _place()
    _fee(headers, group)
    student = _student(headers, group)
    shift = lambda action, status=200, **body: _call("POST", f"/api/schools/finance/shifts/{action}", headers, status, **body)
    shift("close", 409, counted=0)
    assert shift("open", counted=200_000)["open"]["opening"] == 200_000
    shift("open", 409, counted=0)
    _pay(headers, group, student, 300_000)
    _pay(headers, group, student, 100_000, method="card")
    _call("POST", "/api/schools/expenses", headers, category="food", amount=50_000, spent_on=TODAY)
    current = _call("GET", "/api/schools/finance/shifts", headers)
    assert current["cash"] == 450_000 and (current["open"]["count"], current["open"]["tuition"], current["open"]["expenses"]) == (1, 300_000, 50_000)
    shift("close", 422, counted=440_000)  # farq bor — sabab shart
    closed = shift("close", counted=440_000, note="Qaytimda adashildi")
    row = closed["items"][0]
    assert closed["open"] is None and (row["expected"], row["counted"], row["difference"]) == (450_000, 440_000, -10_000)
    assert _wallets(headers)["cash"] == 440_000


def test_payme_terminal_alohida_hisob():
    headers, group, _ = _place()
    _fee(headers, group)
    student = _student(headers, group)
    client.put("/api/schools/finance/wallets", json={"bank": 1_000_000}, headers=headers)
    _pay(headers, group, student, 100_000, method="terminal")
    data = _finance(headers)["wallets"]
    # Alohida yuritilmaguncha — hisob raqamda
    assert _wallets(headers)["bank"] == 1_100_000 and [row["key"] for row in data["more"]] == ["terminal", "payme"]
    client.put("/api/schools/finance/wallets", json={"terminal": 0}, headers=headers)
    _pay(headers, group, student, 200_000, method="terminal")
    wallets = _wallets(headers)
    assert wallets["terminal"] == 200_000 and wallets["bank"] == 1_100_000
    _entry(headers, kind="transfer", amount=150_000, wallet="terminal", to_wallet="bank")
    wallets = _wallets(headers)
    assert wallets["terminal"] == 50_000 and wallets["bank"] == 1_250_000


def test_mukofot_jarima_va_kadrlar():
    headers, _, teacher = _place()
    assert _salary(headers, teacher, 3_000_000).status_code == 200
    url = f"/api/schools/salary/{teacher}/adjustments"
    _call("POST", url, headers, kind="bonus", month=NOW, amount=500_000, reason="Olimpiada g'olibi")
    details = _call("POST", url, headers, kind="fine", month=NOW, amount=200_000, reason="Kechikish")
    assert details["months"][0]["accrued"] == 3_300_000 and len(details["adjustments"]) == 2
    _pay_salary(headers, teacher, 1_000_000)
    data = _finance(headers)
    row = _row(data, teacher)
    assert (row["basic"], row["bonus"], row["fine"], row["accrued"], row["left"]) == (3_000_000, 500_000, 200_000, 3_300_000, 2_300_000)
    assert data["salary_cost"] == 3_300_000
    fine = next(item["id"] for item in details["adjustments"] if item["kind"] == "fine")
    assert _call("DELETE", f"{url}/{fine}", headers)["months"][0]["accrued"] == 3_500_000

    # Kadrlar: vedomostni ko'radi va mukofot yozadi, moliyaning boshqa joyiga kirolmaydi
    hr = _position(teacher, "hr")
    assert _call("GET", "/api/schools/finance/payroll", hr)["salary_accrued"] == 3_500_000
    _call("POST", url, hr, kind="reward", month=NOW, amount=100_000, reason="Yil yakuni")
    assert client.get("/api/schools/finance/export/payroll?format=pdf", headers=hr).content.startswith(b"%PDF")
    for path in ("finance", "finance/overview", "finance/debtors", "finance/cash", "finance/export/pnl"):
        assert client.get(f"/api/schools/{path}", headers=hr).status_code == 403, path
    _call("POST", "/api/schools/expenses", hr, 403, category="rent", amount=1, spent_on=TODAY)
    _call("GET", "/api/schools/finance/payroll", _position(teacher, None), 403)


def test_kassir_ruxsatlari():
    headers, group, teacher = _place()
    _fee(headers, group)
    student = _student(headers, group)
    cashier = _position(teacher, "cashier")
    payment = _pay(cashier, group, student, 300_000)["payment"]["id"]
    desk = _call("GET", "/api/schools/finance/desk", cashier)
    assert desk["total"] == 300_000 and desk["items"][0]["student_name"] == "Aliyev Vali"
    _call("POST", "/api/schools/finance/shifts/open", cashier, counted=0)
    url = f"/api/classes/{group['id']}/students/{student}"
    assert _card(cashier, group, student)["can_cancel"] is False
    _call("POST", f"/api/payments/{payment}/cancel", cashier, 403, reason="Xato kiritildi")
    _call("PUT", f"{url}/discount", cashier, 403, percent=50)
    _call("POST", f"{url}/waive", cashier, 403, month=NOW, reason="Kechirildi")
    _call("POST", f"{url}/contracts", cashier, 403, amount=1, from_month=NOW, to_month=NOW)
    _call("POST", f"/api/payments/{payment}/refund", cashier, 403, amount=1, happened_on=TODAY)
    for path in ("finance", "finance/overview", "finance/payroll", "finance/debtors", "finance/contracts", "finance/operations?from=2026-01-01&to=2026-01-02"):
        assert client.get(f"/api/schools/{path}", headers=cashier).status_code == 403, path


def test_korsatkichlar_va_prognoz():
    headers, group, teacher = _place()
    _fee(headers, group)
    first, second = _student(headers, group), _student(headers, group, "Karimov Olim")
    for student in (first, second):
        _joined(student, 1)
    before = (_month_range(PREV)[0]).isoformat()
    _pay(headers, group, first, 500_000, PREV, paid_on=before)
    _pay(headers, group, first, 500_000)
    _pay(headers, group, second, 200_000)
    _call("POST", "/api/schools/expenses", headers, category="rent", amount=300_000, spent_on=before)
    data = _call("GET", "/api/schools/finance/overview", headers)
    kpi = {row["key"]: row for row in data["kpis"]}
    assert len(kpi) == 12 and kpi["month"]["value"] == 700_000 and kpi["month"]["change"] == 40
    assert kpi["today"]["value"] == 700_000 and kpi["debt"]["value"] == 800_000
    assert (kpi["paid"]["value"], kpi["unpaid"]["value"], kpi["expected"]["value"], kpi["average"]["value"]) == (1, 1, 300_000, 350_000)
    overdue = 500_000 + (300_000 if _local_today() > _month_range(NOW)[1] - timedelta(days=1) else 0)
    assert kpi["overdue"]["value"] == overdue
    assert data["series"]["month"][-1]["sum"] == 700_000 and data["series"]["month"][-2] ["costs"] == 300_000
    assert data["series"]["day"][-1]["sum"] == 700_000 and data["series"]["week"][-1]["sum"] >= 700_000
    assert data["debt"][-1]["sum"] == 800_000 and data["debt"][-2]["sum"] == 500_000
    # O'tgan oyda 1 000 000 hisoblandi, 500 000 tushdi — 50%; keyingi oy hisobi 1 000 000
    forecast = data["forecast"]
    assert forecast["rate"] == 50 and forecast["items"][0]["income"] == 500_000 and forecast["items"][0]["costs"] == 300_000
    assert _call("GET", "/api/schools/finance/overview", OTHER(), 403)


def test_harakatlar_hisoboti_va_eksport(monkeypatch):
    from openpyxl import load_workbook

    headers, group, _ = _place()
    _fee(headers, group)
    student = _student(headers, group)
    _pay(headers, group, student, 300_000)
    _pay(headers, group, student, 100_000, method="card")
    _entry(headers, kind="income", category="clubs", amount=70_000)
    _call("POST", "/api/schools/expenses", headers, category="rent", amount=150_000, spent_on=TODAY, note="=1+1")
    base = f"from={PREV}-01&to={TODAY}"
    get = lambda extra="": _call("GET", f"/api/schools/finance/operations?{base}{extra}", headers)
    data = get()
    assert (data["count"], data["income"], data["costs"], data["net"]) == (4, 470_000, 150_000, 320_000)
    assert get("&method=card")["income"] == 100_000 and get("&kind=expense")["count"] == 1
    assert get(f"&class_id={group['id']}")["income"] == 400_000 and get("&category=clubs")["income"] == 70_000
    assert get("&q=vali")["count"] == 2 and get("&size=3&page=2")["pages"] == 2
    assert get("&sort=amount&order=asc")["items"][0]["amount"] == 70_000
    assert data["groups"]["classes"][0]["income"] == 400_000 and data["groups"]["students"][0]["count"] == 2
    assert client.get(f"/api/schools/finance/operations?from=2020-01-01&to={TODAY}", headers=headers).status_code == 422
    for report in ("operations", "pnl", "debtors", "payroll", "cash", "classes", "students"):
        pdf = client.get(f"/api/schools/finance/export/{report}?{base}", headers=headers)
        assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF"), report
        excel = client.get(f"/api/schools/finance/export/{report}?{base}&format=excel", headers=headers)
        assert excel.status_code == 200, report
    # Telegram ichida — bot chatiga
    sent = []
    monkeypatch.setattr(main, "_send_pdf_to_telegram", lambda chat, name, data, caption="", mime="": sent.append((name, data[:4])))
    assert client.post(f"/api/schools/finance/export/pnl/send?{base}", headers=headers).json() == {"ok": True}
    assert client.post(f"/api/schools/finance/export/debtors/send?format=excel", headers=headers).status_code == 200
    assert client.post(f"/api/schools/finance/export/pnl/send?{base}", headers=OTHER()).status_code == 403
    assert sent == [("pnl.pdf", b"%PDF"), ("debtors.xlsx", b"PK\x03\x04")]
    book = load_workbook(io.BytesIO(client.get(f"/api/schools/finance/export/operations?{base}&format=excel", headers=headers).content))
    cells = [cell for row in book["Harakatlar"].iter_rows(min_row=2) for cell in row]
    assert sum(cell.value for cell in cells if isinstance(cell.value, int)) == 320_000
    assert all(cell.data_type != "f" for cell in cells)


@pytest.mark.parametrize("due_day, days", [(None, 0), (1, None)])
def test_qarz_kunlari(due_day, days):
    """Qarz yoshi to'lov muddatidan boshlab kunlarda; muddat yo'q bo'lsa — oy oxiridan."""
    headers, group, _ = _place()
    _fee(headers, group)
    _joined(_student(headers, group), 0)
    _school(fee_due_day=due_day)
    row = _call("GET", "/api/schools/finance/debtors", headers)["items"][0]
    expected = 0 if due_day is None else _local_today().day - 1
    assert row["days"] == expected and row["overdue"] == (500_000 if expected else 0)
    assert row["reminders"] == 0


def test_eski_bazada_yangi_ustunlar():
    """Ustun ro'yxati modelga mos: eski bazaga ham qo'shiladi (create_all faqat yangi jadval yaratadi)."""
    import inspect as pyinspect

    source = pyinspect.getsource(main._add_missing_columns)
    for name in ("pending", "approved_by", "approved_at", "reject_reason", "expense_limit"):
        assert f'"{name}"' in source
    assert TuitionPayment.__tablename__ == "tuition_payments"
