"""O'qish to'lovi eslatmalari: muddat kuni, ota-onaga Telegram (3 kun oldin, o'sha kun, 5 kun o'tib), qo'lda yuborish."""

from datetime import datetime, time, timedelta

from test_api import as_user, client, main, utcnow
from test_pupil_telegram import _connect, _setup


def _at(day: int):
    """Joriy oyning shu kuni, Toshkent 10:30 (UTC'da qaytariladi)."""
    today = (utcnow() + timedelta(hours=5)).date()
    return datetime.combine(today.replace(day=day), time(10, 30)) - timedelta(hours=5)


def test_tolov_eslatmalari(monkeypatch):
    cid, pupil = _setup()
    sent = []
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: sent.extend(messages))
    month = (utcnow() + timedelta(hours=5)).strftime("%Y-%m")
    client.put("/api/schools/fee", headers=as_user(701), json={"monthly_fee": 400_000, "from_month": "0000-00"})
    student_id = client.get(f"/api/classes/{cid}", headers=as_user(701)).json()["students"][0]["id"]

    # Muddat belgilanmagan — eslatma yo'q
    _connect(pupil, 9001, "Vali", "pupil")
    _connect(pupil, 9002, "Aliyev Botir", "parent")
    main._pupil_reminders_once(_at(12))
    assert sent == []

    assert client.put("/api/schools/fee-reminder", headers=as_user(701), json={"due_day": 30}).status_code == 422
    assert client.put("/api/schools/fee-reminder", headers=as_user(701), json={"due_day": 15}).json() == {"fee_due_day": 15}
    summary = client.get("/api/schools/payments/summary", headers=as_user(701)).json()
    assert summary["fee_due_day"] == 15 and summary["telegram_linked"] == 1

    # 3 kun oldin — faqat ota-onaga, bir marta
    main._pupil_reminders_once(_at(12))
    assert [chat for chat, *_ in sent] == [9002]
    assert "3 kun qoldi" in sent[0][1] and "400 000 so'm" in sent[0][1] and "«Ilm maktabi»" in sent[0][1]
    main._pupil_reminders_once(_at(12))
    main._pupil_reminders_once(_at(13))
    assert len(sent) == 1

    # Muddat kuni
    sent.clear()
    main._pupil_reminders_once(_at(15))
    assert len(sent) == 1 and "Bugun — o'qish to'lovi muddati" in sent[0][1]

    # Qisman to'lagan — 5 kun o'tib qolgan summa bilan; to'liq to'lagan — xabar yo'q
    sent.clear()
    client.post(f"/api/classes/{cid}/students/{student_id}/payments", headers=as_user(701),
                json={"month": month, "amount": 100_000})
    main._pupil_reminders_once(_at(20))
    assert len(sent) == 1 and "muddati o'tdi" in sent[0][1] and "300 000 so'm" in sent[0][1]
    assert "qisman to'langan: 100 000 so'm" in sent[0][1]

    # Qo'lda yuborish: ota-onaga, kuniga bir marta
    sent.clear()
    info = client.get(f"/api/classes/{cid}/students/{student_id}/payments", headers=as_user(701)).json()
    assert info["telegram"] == {"parents": 1, "pupils": 1}
    result = client.post(f"/api/classes/{cid}/students/{student_id}/reminder/telegram", headers=as_user(701))
    assert result.json() == {"ok": True, "sent": 1, "to": "parent"}
    assert sent[0][0] == 9002 and "300 000 so'm" in sent[0][1]
    again = client.post(f"/api/classes/{cid}/students/{student_id}/reminder/telegram", headers=as_user(701))
    assert again.status_code == 409

    # Ota-ona to'lov eslatmalarini o'chirsa — qo'lda ham yuborilmaydi
    sent.clear()
    client.put("/api/pupil/telegram/prefs", headers=pupil, json={"off": ["fee"]})
    assert client.post(f"/api/classes/{cid}/students/{student_id}/reminder/telegram",
                       headers=as_user(701)).status_code == 409
    assert sent == []

    # Qarz yo'q — eslatma yuborilmaydi
    client.put("/api/pupil/telegram/prefs", headers=pupil, json={"off": []})
    client.post(f"/api/classes/{cid}/students/{student_id}/payments", headers=as_user(701),
                json={"month": month, "amount": 300_000})
    assert client.post(f"/api/classes/{cid}/students/{student_id}/reminder/telegram",
                       headers=as_user(701)).status_code == 409


def test_tolov_muddati_oy_boshida():
    """Muddat 2-kuni bo'lsa, «3 kun oldin» o'tgan oyning oxiriga to'g'ri keladi."""
    from datetime import date

    assert main._fee_due_dates(date(2026, 3, 30), 2) == [("2026-04", "a", date(2026, 4, 2))]
    assert main._fee_due_dates(date(2026, 4, 2), 2) == [("2026-04", "b", date(2026, 4, 2))]
    assert main._fee_due_dates(date(2026, 4, 7), 2) == [("2026-04", "c", date(2026, 4, 2))]
    assert main._fee_due_dates(date(2026, 4, 8), 2) == []
