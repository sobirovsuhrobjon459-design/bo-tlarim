"""Davomat tabi: bugungi darslar jadvaldan chiqadi va davomat olingani belgilanadi."""

from datetime import datetime, timedelta

from test_api import as_user, client, main

from test_assignments import _setup


def _today(cid, tg_id):
    data = client.get(f"/api/classes/{cid}", headers=as_user(tg_id)).json()
    return {lesson["subject"]: lesson for lesson in data["today_lessons"]}


def test_davomat_bugungi_darslar_jadvaldan():
    cid, _ = _setup()
    assert _today(cid, 701) == {}

    members = client.get("/api/schools/me", headers=as_user(701)).json()["school"]["members"]
    bobur = next(item["user_id"] for item in members if "Bobur" in item["name"])
    weekday = (main.utcnow() + main.TASHKENT_OFFSET).weekday()
    for day, start, end, subject, teacher in (
        (weekday, "08:00", "08:45", "Ingliz tili", bobur),
        (weekday, "09:00", "09:45", "Kimyo", None),
        ((weekday + 1) % 7, "08:00", "08:45", "Tarix", None),
    ):
        slot = client.post(f"/api/classes/{cid}/schedule", headers=as_user(701), json={
            "weekday": day, "start_time": start, "end_time": end, "subject": subject, "teacher_user_id": teacher})
        assert slot.status_code == 200, slot.text

    # Rahbariyat sinfning bugungi hamma darsini, fan o'qituvchisi faqat o'zinikini ko'radi
    assert list(_today(cid, 701)) == ["Ingliz tili", "Kimyo"]
    mine = _today(cid, 702)
    assert list(mine) == ["Ingliz tili"] and mine["Ingliz tili"]["mine"] and not mine["Ingliz tili"]["attendance_taken"]

    taken = client.post(f"/api/classes/{cid}/attendance", headers=as_user(702), json={
        "subject": "Ingliz tili", "marks": {}, "lesson_start": "08:00", "lesson_end": "08:45"})
    assert taken.status_code == 200, taken.text
    lessons = _today(cid, 701)
    assert lessons["Ingliz tili"]["attendance_taken"] and not lessons["Kimyo"]["attendance_taken"]

    # Kechagi davomat bugungi darsni «olingan» qilmaydi
    with main.SessionLocal() as db:
        db.get(main.Attendance, taken.json()["id"]).taken_at -= timedelta(days=1)
        db.commit()
    assert not _today(cid, 701)["Ingliz tili"]["attendance_taken"]


def test_davomat_kalendari_oy_boyicha():
    cid, _ = _setup()

    def month(value, tg_id=701):
        return client.get(f"/api/classes/{cid}/attendance?month={value}", headers=as_user(tg_id))

    assert month("2026-11").json() == {"month": "2026-11", "first_month": None, "items": []}
    ids = {}
    for name, tg_id, subject, mark in (("eski", 702, "Ingliz tili", "absent"), ("chegara", 703, "Kimyo", "present")):
        student = client.get(f"/api/classes/{cid}", headers=as_user(701)).json()["students"][0]["id"]
        taken = client.post(f"/api/classes/{cid}/attendance", headers=as_user(tg_id), json={"subject": subject, "marks": {student: mark}})
        assert taken.status_code == 200, taken.text
        ids[name] = taken.json()["id"]
    with main.SessionLocal() as db:
        db.get(main.Attendance, ids["eski"]).taken_at = datetime(2026, 10, 15, 6, 0)
        # UTC'da hali 31-oktabr, Toshkentda esa 1-noyabr 01:00
        db.get(main.Attendance, ids["chegara"]).taken_at = datetime(2026, 10, 31, 20, 0)
        db.commit()

    october, november = month("2026-10").json(), month("2026-11").json()
    assert [item["id"] for item in october["items"]] == [ids["eski"]] and october["items"][0]["counts"]["absent"] == 1
    assert [item["id"] for item in november["items"]] == [ids["chegara"]] and november["first_month"] == "2026-10"
    # Fan o'qituvchisi boshqa fannikini ko'rmaydi
    assert month("2026-10", 703).json()["items"] == [] and month("2026-10", 703).json()["first_month"] == "2026-11"
    assert month("2026-13").status_code == 400
