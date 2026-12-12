"""O'quv markaz: lidlar (bosqichlar, manba, konversiya), sinov darsi (qarz yozilmaydi) va faollashtirish."""

from test_api import _as_kind, _set_name, as_user, client, reset_database

from backend.database import ClassStudent, Lead, SessionLocal

OWNER = 701
PLACE = {"region": "Toshkent shahri", "district": "Chilonzor tumani"}


def _course() -> tuple[dict, dict]:
    """O'quv markaz, 500 000 so'mlik oylik narx va bitta guruh."""
    reset_database()
    _set_name(OWNER, "Aziza", "Karimova")
    headers = _as_kind(OWNER, "course")
    created = client.post("/api/schools", json={**PLACE, "name": "Ilm markazi"}, headers=headers)
    assert created.status_code == 200, created.text
    assert client.put("/api/schools/fee", json={"monthly_fee": 500_000}, headers=headers).status_code == 200
    group = client.post("/api/classes", json={"name": "IELTS B1"}, headers=headers).json()
    return headers, group


def test_lidlar_bosqichlari_va_sinov_darsi():
    headers, group = _course()

    # Lid qo'shish: ism majburiy; manba va kurs
    assert client.post("/api/schools/leads", json={"full_name": " "}, headers=headers).status_code == 422
    lead = client.post("/api/schools/leads", headers=headers, json={
        "full_name": "Aliyev  Vali", "phone": "+998901234567", "source": "instagram", "interest": "IELTS"}).json()
    assert lead["full_name"] == "Aliyev Vali" and lead["stage"] == "new" and lead["source_label"] == "Instagram"
    other = client.post("/api/schools/leads", json={"full_name": "Karimova Zebo", "source": "friend"}, headers=headers).json()

    # Bog'lanildi; rad etishda sabab majburiy
    client.patch(f"/api/schools/leads/{lead['id']}", json={"stage": "contacted"}, headers=headers)
    assert client.patch(f"/api/schools/leads/{other['id']}", json={"stage": "lost"}, headers=headers).status_code == 422
    lost = client.patch(f"/api/schools/leads/{other['id']}", json={"stage": "lost", "lost_reason": "Narx qimmat"},
                        headers=headers).json()
    assert lost["stage"] == "lost" and lost["lost_reason"] == "Narx qimmat"

    # Sinov darsiga: guruhda paydo bo'ladi, qarz yozilmaydi
    moved = client.post(f"/api/schools/leads/{lead['id']}/to-group", json={"class_id": group["id"], "trial": True},
                        headers=headers)
    assert moved.status_code == 200, moved.text
    student_id = moved.json()["student_id"]
    assert moved.json()["lead"]["stage"] == "trial" and moved.json()["lead"]["class_name"] == "IELTS B1"
    assert client.post(f"/api/schools/leads/{lead['id']}/to-group", json={"class_id": group["id"]},
                       headers=headers).status_code == 409
    detail = client.get(f"/api/classes/{group['id']}", headers=headers).json()
    assert [student["trial"] for student in detail["students"]] == [True]
    payments = client.get(f"/api/classes/{group['id']}/students/{student_id}/payments", headers=headers).json()
    assert payments["total_debt"] == 0 and payments["months"] == [] and payments["due"] == 0

    # Faollashtirish: to'lov shu oydan, lid «o'quvchi bo'ldi»
    activated = client.post(f"/api/classes/{group['id']}/students/{student_id}/activate", headers=headers)
    assert activated.status_code == 200, activated.text
    assert client.post(f"/api/classes/{group['id']}/students/{student_id}/activate", headers=headers).status_code == 409
    payments = client.get(f"/api/classes/{group['id']}/students/{student_id}/payments", headers=headers).json()
    assert payments["due"] == 500_000 and len(payments["months"]) == 1 and payments["total_debt"] == 500_000

    data = client.get("/api/schools/leads", headers=headers).json()
    stages = {item["key"]: item["count"] for item in data["stages"]}
    assert stages["won"] == 1 and stages["lost"] == 1 and stages["new"] == 0
    assert data["month"]["total"] == 2 and data["month"]["won"] == 1 and data["month"]["percent"] == 50
    assert {row["source"]: row["won"] for row in data["month"]["by_source"]} == {"instagram": 1, "friend": 0}


def test_darhol_guruhga_va_huquqlar():
    headers, group = _course()
    lead = client.post("/api/schools/leads", json={"full_name": "Sobirov Jasur"}, headers=headers).json()
    moved = client.post(f"/api/schools/leads/{lead['id']}/to-group", json={"class_id": group["id"], "trial": False},
                        headers=headers).json()
    assert moved["lead"]["stage"] == "won"
    with SessionLocal() as db:
        student = db.get(ClassStudent, moved["student_id"])
        assert student.trial is False and student.billing_from is not None

    # Oddiy o'qituvchi lidlarni ko'rmaydi
    _set_name(702, "Bobur", "Aliyev")
    from test_api import current_code

    from backend.database import PrivateSchool

    with SessionLocal() as db:
        school = {"id": db.query(PrivateSchool).one().id}
    joined = client.post("/api/schools/join", json={"code": current_code(school), "subjects": ["Ingliz tili"],
                                                     "phone": "901112233"}, headers=_as_kind(702, "course"))
    assert joined.status_code == 200, joined.text
    assert client.get("/api/schools/leads", headers=_as_kind(702, "course")).status_code == 403


def test_bot_orqali_lid():
    from backend.main import create_lead_from_bot

    from backend.database import PrivateSchool

    headers, _ = _course()
    with SessionLocal() as db:
        code = db.query(PrivateSchool).one().code
        assert create_lead_from_bot(db, code, "Nodira Aliyeva", "+998935554433", 9001) == "Ilm markazi"
        # Qayta yozilsa — o'sha lid yangilanadi
        create_lead_from_bot(db, code.lower(), "Nodira A.", "+998935554433", 9001)
        assert create_lead_from_bot(db, "YOQKOD", "X", None, 9002) is None
        leads = db.query(Lead).all()
        assert len(leads) == 1 and leads[0].source == "telegram" and leads[0].full_name == "Nodira A."
    assert client.get("/api/schools/leads", headers=headers).json()["stages"][0]["count"] == 1


def _student(headers: dict, group: dict, name: str = "Aliyev Vali") -> int:
    lead = client.post("/api/schools/leads", json={"full_name": name}, headers=headers).json()
    return client.post(f"/api/schools/leads/{lead['id']}/to-group", json={"class_id": group["id"], "trial": False},
                       headers=headers).json()["student_id"]


def test_har_dars_uchun_tolov():
    headers, group = _course()
    student_id = _student(headers, group)
    url = f"/api/classes/{group['id']}"
    assert client.put(f"{url}/billing", json={"billing_mode": "lesson"}, headers=headers).status_code == 422
    saved = client.put(f"{url}/billing", json={"billing_mode": "lesson", "lesson_price": 50_000}, headers=headers)
    assert saved.status_code == 200 and saved.json()["billing_mode"] == "lesson"
    assert client.get(url, headers=headers).json()["lesson_price"] == 50_000

    # Darsga kelmagan oy — qarz yo'q; bor + kechikdi hisoblanadi, yo'q — hisoblanmaydi
    assert client.get(f"{url}/students/{student_id}/payments", headers=headers).json()["total_debt"] == 0
    for status in ("present", "late", "absent"):
        taken = client.post(f"{url}/attendance", json={"marks": {str(student_id): status}}, headers=headers)
        assert taken.status_code == 200, taken.text
    info = client.get(f"{url}/students/{student_id}/payments", headers=headers).json()
    assert info["billing_mode"] == "lesson" and info["due"] == 100_000 and info["total_debt"] == 100_000
    # Chegirma dars narxiga ham ta'sir qiladi
    info = client.put(f"{url}/students/{student_id}/discount", json={"percent": 10}, headers=headers).json()
    assert info["due"] == 90_000
    paid = client.post(f"{url}/students/{student_id}/payments", json={"month": info["months"][0]["month"], "amount": 90_000},
                       headers=headers)
    assert paid.status_code == 200, paid.text

    # Oylikka qaytish
    client.put(f"{url}/billing", json={"billing_mode": "monthly"}, headers=headers)
    assert client.get(f"{url}/students/{student_id}/payments", headers=headers).json()["due"] == 450_000


def test_muzlatish():
    from backend.main import _current_month, _shift_month

    headers, group = _course()
    student_id = _student(headers, group)
    url = f"/api/classes/{group['id']}/students/{student_id}"
    month, next_month = _current_month(), _shift_month(_current_month(), 1)
    assert client.get(f"{url}/payments", headers=headers).json()["total_debt"] == 500_000

    frozen = client.post(f"{url}/freeze", json={"from_month": month, "to_month": month, "reason": "Kasal"}, headers=headers)
    assert frozen.status_code == 200, frozen.text
    info = frozen.json()
    assert info["total_debt"] == 0 and info["months"][0]["frozen"] and info["freezes"][0]["reason"] == "Kasal"
    # Ustma-ust, teskari, juda uzun va o'tgan oylar — rad
    assert client.post(f"{url}/freeze", json={"from_month": month, "to_month": next_month}, headers=headers).status_code == 409
    assert client.post(f"{url}/freeze", json={"from_month": next_month, "to_month": month}, headers=headers).status_code == 422
    assert client.post(f"{url}/freeze", json={"from_month": next_month, "to_month": _shift_month(month, 8)},
                       headers=headers).status_code == 422
    assert client.post(f"{url}/freeze", json={"from_month": _shift_month(month, -3), "to_month": _shift_month(month, -3)},
                       headers=headers).status_code == 422
    # To'langan oyni muzlatib bo'lmaydi
    assert client.post(f"{url}/payments", json={"month": next_month, "amount": 100_000}, headers=headers).status_code == 200
    assert client.post(f"{url}/freeze", json={"from_month": next_month, "to_month": next_month},
                       headers=headers).status_code == 409

    # Bekor qilinsa — qarz qaytadi
    info = client.delete(f"{url}/freeze/{info['freezes'][0]['id']}", headers=headers).json()
    assert info["total_debt"] == 500_000 and info["freezes"] == []


def test_ish_haqi_xarajat_va_foyda():
    from test_api import current_code

    from backend.database import PrivateSchool

    headers, group = _course()
    with SessionLocal() as db:
        school = {"id": db.query(PrivateSchool).one().id}
    _set_name(702, "Bobur", "Aliyev")
    client.post("/api/schools/join", json={"code": current_code(school), "subjects": ["Ingliz tili"], "phone": "901112233"},
                headers=_as_kind(702, "course"))
    members = client.get("/api/schools/me", headers=headers).json()["school"]["members"]
    teacher = next(item["user_id"] for item in members if item["name"].startswith("Bobur"))
    owner = next(item["user_id"] for item in members if item["name"].startswith("Aziza"))
    assert client.put(f"/api/classes/{group['id']}/curator", json={"user_id": teacher}, headers=headers).status_code == 200
    student_id = _student(headers, group)
    from backend.main import _current_month

    month = _current_month()
    client.post(f"/api/classes/{group['id']}/students/{student_id}/payments", json={"month": month, "amount": 400_000},
                headers=headers)

    # Ustoz — 40%, egasi — oyiga 1 mln
    assert client.put(f"/api/schools/salary/{teacher}", json={"salary_mode": "percent", "salary_value": 140},
                      headers=headers).status_code == 422
    assert client.put(f"/api/schools/salary/{teacher}", json={"salary_mode": "percent", "salary_value": 40},
                      headers=headers).status_code == 200
    client.put(f"/api/schools/salary/{owner}", json={"salary_mode": "fixed", "salary_value": 1_000_000}, headers=headers)
    assert client.post("/api/schools/expenses", json={"category": "salary", "amount": 100}, headers=headers).status_code == 422
    rent = client.post("/api/schools/expenses", json={"category": "rent", "amount": 300_000, "note": "Ijara"}, headers=headers)
    assert rent.status_code == 200, rent.text
    client.post("/api/schools/expenses", json={"category": "salary", "amount": 160_000, "staff_user_id": teacher}, headers=headers)

    data = client.get("/api/schools/finance", headers=headers).json()
    salaries = {row["user_id"]: row for row in data["salaries"]}
    assert data["income"] == 400_000
    assert salaries[teacher]["base"] == 400_000 and salaries[teacher]["accrued"] == 160_000 and salaries[teacher]["paid"] == 160_000
    assert salaries[owner]["accrued"] == 1_000_000
    # Ish haqi to'lovi foydadan ikki marta ayrilmaydi
    assert data["salary_accrued"] == 1_160_000 and data["other_expenses"] == 300_000
    assert data["profit"] == 400_000 - 1_160_000 - 300_000

    client.delete(f"/api/schools/expenses/{rent.json()['id']}", headers=headers)
    assert client.get("/api/schools/finance", headers=headers).json()["other_expenses"] == 0
    # Ustoz moliyani ko'rmaydi
    assert client.get("/api/schools/finance", headers=_as_kind(702, "course")).status_code == 403
