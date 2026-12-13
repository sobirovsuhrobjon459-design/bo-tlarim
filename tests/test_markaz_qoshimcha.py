"""O'quv markaz: darsbay ish haqi, xonalar bandligi, filiallar va o'zgarishlar tarixi."""

from datetime import datetime

from test_api import _as_kind, _set_name, client, current_code
from test_oquv_markaz import _course, _student

from backend.database import Attendance, PrivateSchool, SessionLocal
from backend.main import _current_month, _local_today


def _teacher(headers: dict, group: dict) -> int:
    with SessionLocal() as db:
        school = {"id": db.query(PrivateSchool).one().id}
    _set_name(702, "Bobur", "Aliyev")
    client.post("/api/schools/join", json={"code": current_code(school), "subjects": ["Ingliz tili"], "phone": "901112233"},
                headers=_as_kind(702, "course"))
    members = client.get("/api/schools/me", headers=headers).json()["school"]["members"]
    teacher = next(item["user_id"] for item in members if item["name"].startswith("Bobur"))
    assert client.put(f"/api/classes/{group['id']}/curator", json={"user_id": teacher}, headers=headers).status_code == 200
    return teacher


def test_darsbay_ish_haqi():
    headers, group = _course()
    teacher = _teacher(headers, group)
    student_id = _student(headers, group)
    url = f"/api/classes/{group['id']}/attendance"
    teacher_headers = _as_kind(702, "course")
    for _ in range(2):  # bir kunda ikki marta olingan davomat — bitta dars
        assert client.post(url, json={"marks": {str(student_id): "present"}}, headers=teacher_headers).status_code == 200
    with SessionLocal() as db:
        first = db.query(Attendance).order_by(Attendance.id).first()
        first.taken_at = datetime(_local_today().year, _local_today().month, 1, 6, 0)
        db.commit()
    lessons = 1 if _local_today().day == 1 else 2

    assert client.put(f"/api/schools/salary/{teacher}", json={"salary_mode": "lesson", "salary_value": 0},
                      headers=headers).status_code == 422
    assert client.put(f"/api/schools/salary/{teacher}", json={"salary_mode": "lesson", "salary_value": 50_000},
                      headers=headers).status_code == 200
    data = client.get("/api/schools/finance", headers=headers).json()
    row = next(item for item in data["salaries"] if item["user_id"] == teacher)
    assert data["month"] == _current_month()
    assert row["mode"] == "lesson" and row["lessons"] == lessons and row["accrued"] == lessons * 50_000


def test_xonalar_bandligi():
    headers, group = _course()
    second = client.post("/api/classes", json={"name": "Math A1"}, headers=headers)
    assert second.status_code == 200, second.text
    second = second.json()
    lesson = {"weekday": 0, "start_time": "14:00", "end_time": "15:30", "subject": "Ingliz tili", "room": "  12 "}
    created = client.post(f"/api/classes/{group['id']}/schedule", json=lesson, headers=headers)
    assert created.status_code == 200, created.text
    assert created.json()["slots"][0]["room"] == "12"

    # Bir xonada bir vaqtda ikki guruh bo'lmaydi; boshqa xona yoki boshqa vaqt — mumkin
    clash = client.post(f"/api/classes/{second['id']}/schedule",
                        json={**lesson, "start_time": "15:00", "end_time": "16:00", "subject": "Matematika"}, headers=headers)
    assert clash.status_code == 409 and "12" in clash.json()["detail"]
    for room, start, end in (("14", "15:00", "16:00"), ("12", "16:00", "17:00")):
        ok = client.post(f"/api/classes/{second['id']}/schedule",
                         json={"weekday": 0, "start_time": start, "end_time": end, "subject": "Matematika", "room": room},
                         headers=headers)
        assert ok.status_code == 200, ok.text

    data = client.get("/api/schools/rooms?weekday=0", headers=headers).json()
    assert [room["name"] for room in data["rooms"]] == ["12", "14"] and data["busy_days"] == [0]
    assert [slot["class_name"] for slot in data["rooms"][0]["slots"]] == [group["name"], "Math A1"]
    empty_day = client.get("/api/schools/rooms?weekday=2", headers=headers).json()
    assert [room["slots"] for room in empty_day["rooms"]] == [[], []]
    assert client.get("/api/schools/rooms?weekday=9", headers=headers).status_code == 422


def test_filiallar():
    headers, group = _course()
    second = client.post("/api/classes", json={"name": "Math A1"}, headers=headers).json()
    student_id = _student(headers, group)
    _student(headers, second, "Karimov Sardor")
    client.post(f"/api/classes/{group['id']}/students/{student_id}/payments",
                json={"month": _current_month(), "amount": 500_000}, headers=headers)
    client.post(f"/api/classes/{group['id']}/attendance", json={"marks": {str(student_id): "absent"}}, headers=headers)

    # Filial yo'q — «filialsiz» bo'lagi ham chiqmaydi
    assert client.get("/api/schools/branches", headers=headers).json()["unassigned"] is None
    assert client.post("/api/schools/branches", json={"name": "  "}, headers=headers).status_code == 422
    data = client.post("/api/schools/branches", json={"name": "Chilonzor", "address": "Bunyodkor 5"}, headers=headers).json()
    assert client.post("/api/schools/branches", json={"name": "chilonzor"}, headers=headers).status_code == 409
    data = client.post("/api/schools/branches", json={"name": "Yunusobod"}, headers=headers).json()
    chilonzor, yunusobod = (row["id"] for row in data["branches"])

    assert client.put(f"/api/classes/{group['id']}/branch", json={"branch_id": chilonzor}, headers=headers).status_code == 200
    assert client.put(f"/api/classes/{group['id']}/branch", json={"branch_id": 9999}, headers=headers).status_code == 404
    data = client.get("/api/schools/branches", headers=headers).json()
    rows = {row["name"]: row for row in data["branches"]}
    assert rows["Chilonzor"] == {"id": chilonzor, "name": "Chilonzor", "address": "Bunyodkor 5", "groups": 1,
                                 "students": 1, "income": 500_000, "attendance": 0}
    assert rows["Yunusobod"]["groups"] == 0 and rows["Yunusobod"]["attendance"] is None
    assert data["unassigned"]["names"] == ["Math A1"] and data["can_edit"] is True

    # Ustoz o'zgartira olmaydi; filial yopilsa guruh filialsiz qoladi
    _teacher(headers, group)
    teacher_headers = _as_kind(702, "course")
    assert client.post("/api/schools/branches", json={"name": "Sergeli"}, headers=teacher_headers).status_code == 403
    assert client.get("/api/schools/branches", headers=teacher_headers).json()["branches"][0]["income"] is None
    client.delete(f"/api/schools/branches/{chilonzor}", headers=headers)
    data = client.get("/api/schools/branches", headers=headers).json()
    assert [row["name"] for row in data["branches"]] == ["Yunusobod"]
    assert sorted(data["unassigned"]["names"]) == ["IELTS B1", "Math A1"]
    assert yunusobod


def test_ozgarishlar_tarixi():
    headers, group = _course()
    student_id = _student(headers, group)
    paid = client.post(f"/api/classes/{group['id']}/students/{student_id}/payments",
                       json={"month": _current_month(), "amount": 200_000}, headers=headers)
    assert paid.status_code == 200, paid.text
    payment_id = paid.json()["payment"]["id"]
    assert client.post(f"/api/payments/{payment_id}/cancel", json={"reason": "Xato summa"}, headers=headers).status_code == 200
    client.post("/api/schools/expenses", json={"category": "rent", "amount": 300_000, "note": "Dekabr"}, headers=headers)
    client.post("/api/schools/branches", json={"name": "Chilonzor"}, headers=headers)

    data = client.get("/api/schools/audit", headers=headers).json()
    actions = [item["action"] for item in data["items"]]
    assert actions == ["branch", "expense", "payment_cancel", "payment", "fee"]  # narx — _course() da
    assert data["items"][0]["user_name"].startswith("Aziza")
    assert "200 000 so'm" in data["items"][3]["summary"] and "Xato summa" in data["items"][2]["summary"]
    assert data["items"][1]["summary"] == "Ijara: 300 000 so'm, Dekabr"
    only = client.get("/api/schools/audit?action=payment", headers=headers).json()["items"]
    assert [item["action"] for item in only] == ["payment"]

    _teacher(headers, group)
    assert client.get("/api/schools/audit", headers=_as_kind(702, "course")).status_code == 403
