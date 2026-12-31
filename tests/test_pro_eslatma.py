"""Chittak Pro: tugashi haqida bot eslatmasi, oylik bepul AI tekshiruvlar va bosh sahifadagi ommaviy narxlar."""

from datetime import datetime, timedelta

import pytest

from test_api import SessionLocal, _subject_key, as_user, balance_of, client, credits_of, register_teacher, reset_database

from backend import ai_reader, main  # noqa: E402
from backend.database import AppSetting, Attempt, Teacher  # noqa: E402

NOON = datetime(2027, 3, 10, 7, 0)  # Toshkentda 12:00


def _teacher(session) -> Teacher:
    return session.query(Teacher).join(main.User, main.User.id == Teacher.user_id).filter(main.User.tg_id == 555).one()


def _set(**fields) -> None:
    with SessionLocal() as session:
        teacher = _teacher(session)
        for name, value in fields.items():
            setattr(teacher, name, value)
        session.commit()


def _sell_pro(price: int = 29000) -> None:
    with SessionLocal() as session:
        session.merge(AppSetting(key="sub_price_1", value=str(price)))
        session.commit()


def test_pro_tugashidan_oldin_va_tugagach_bittadan_eslatma(monkeypatch):
    monkeypatch.setattr(main, "_pupil_dispatch", lambda messages: None)
    monkeypatch.setattr(main, "WEBAPP_URL", "https://chittak.test")
    reset_database()
    register_teacher()
    _sell_pro()

    assert main._pro_reminders_once(NOON) == []  # Pro umuman bo'lmagan
    until = NOON + timedelta(days=5)
    _set(subscription_until=until)
    assert main._pro_reminders_once(NOON) == []  # hali 5 kun bor

    soon = NOON + timedelta(days=2)
    assert main._pro_reminders_once(soon.replace(hour=20)) == []  # Toshkentda 01:00 — tunda yozilmaydi
    [(chat_id, text, markup)] = main._pro_reminders_once(soon)
    assert chat_id == 555 and "15.03.2027" in text and "29 000 so'm" in text, text
    assert markup["inline_keyboard"][0][0]["web_app"]["url"].endswith("?open=pro")
    assert main._pro_reminders_once(soon + timedelta(hours=1)) == []  # ikkinchi marta emas

    [(_, text, _)] = main._pro_reminders_once(until + timedelta(minutes=5))
    assert "muddati tugadi" in text and f"{credits_of()} ta token" in text, text
    assert main._pro_reminders_once(until + timedelta(hours=1)) == []

    # Uzaytirildi — yangi muddat uchun yana o'zi eslatadi
    _set(subscription_until=until + timedelta(days=30))
    assert main._pro_reminders_once(until + timedelta(days=1)) == []
    assert len(main._pro_reminders_once(until + timedelta(days=28))) == 1

    # Ancha oldin tugaganlar bezovta qilinmaydi
    _set(subscription_until=NOON - timedelta(days=20), pro_ended_for=None)
    assert main._pro_reminders_once(NOON) == []


@pytest.fixture
def essay_test(monkeypatch):
    """Pro o'qituvchi, oyiga 2 ta bepul AI tekshiruvi va AI baholaydigan bepul test."""
    monkeypatch.setattr(main, "PRO_FREE_AI_CHECKS", 2)
    monkeypatch.setattr(ai_reader, "essay_ai_enabled", lambda: True)
    monkeypatch.setattr(main, "_submit_essay_ai", lambda session: None)
    monkeypatch.setattr(main._ai_pool, "submit", lambda *args, **kwargs: None)  # fonda emas — testda qo'lda baholanadi
    reset_database()
    register_teacher()
    _set(subscription_until=main.utcnow() + timedelta(days=30), balance=600)
    created = client.post("/api/teacher/tests", headers=as_user(555), json={
        "title": "Esse", "mode": "key", "enrollment_type": "open", "price": 0, "subject": "Ona tili va adabiyot",
        "duration": 180, "essay": True, "essay_topic": "Ona yurt", "essay_ai": True,
        "key_questions": _subject_key("Ona tili va adabiyot"),
    })
    assert created.status_code == 200, created.text
    return created.json()


def _essay(test: dict, tg_id: int) -> str:
    attempt_id = client.post(f"/api/tests/{test['code']}/start", json={}, headers=as_user(tg_id)).json()["attempt_id"]
    done = client.post(f"/api/attempts/{attempt_id}/finish", headers=as_user(tg_id),
                       json={"answers": {"essay": "Ona yurt haqida esse. " * 30}})
    assert done.status_code == 200, done.text
    return f"/api/teacher/tests/{test['id']}/students/{attempt_id}"


def _free_left() -> int:
    return client.get("/api/teacher/balance", headers=as_user(555)).json()["pro_ai"]["left"]


def test_pro_da_oylik_bepul_ai_tekshiruv(essay_test, monkeypatch):
    teacher = as_user(555)
    monkeypatch.setattr(ai_reader, "grade_essay", lambda *args: (20, "Yaxshi"))
    first, second, third = (_essay(essay_test, tg_id) for tg_id in (8401, 8402, 8403))
    assert _free_left() == 2

    # AI xato berdi — bepul tekshiruv qaytadi, pulga tegilmaydi
    def broken(*args):
        raise ai_reader.AIReadError("AI band")

    monkeypatch.setattr(ai_reader, "grade_essay", broken)
    assert client.post(f"{first}/essay/ai", headers=teacher).status_code == 502
    assert _free_left() == 2 and balance_of() == 600
    monkeypatch.setattr(ai_reader, "grade_essay", lambda *args: (20, "Yaxshi"))

    for url in (first, first, second):  # qayta baholash ikkinchi marta hisoblanmaydi
        assert client.post(f"{url}/essay/ai", headers=teacher).status_code == 200
    assert _free_left() == 0 and balance_of() == 600

    # Bepuli tugadi — endi balansdan, u ham yetmasa — 402
    assert client.post(f"{third}/essay/ai", headers=teacher).status_code == 200
    assert balance_of() == 600 - main.AI_ESSAY_PRICE_PRO
    fourth = _essay(essay_test, 8404)
    assert client.post(f"{fourth}/essay/ai", headers=teacher).status_code == 402
    essay = client.get(f"{fourth}/detail", headers=teacher).json()["essay"]
    assert essay["ai_free"] == {"limit": 2, "left": 0} and essay["ai_score"] is None, essay

    # Yangi oy — hisob noldan; Pro tugasa — bepul tekshiruv ham yo'q
    _set(pro_ai_period="2020-01")
    assert _free_left() == 2
    assert client.post(f"{fourth}/essay/ai", headers=teacher).status_code == 200 and _free_left() == 1
    _set(subscription_until=main.utcnow() - timedelta(days=1))
    assert _free_left() == 0
    with SessionLocal() as session:
        assert session.query(Attempt).filter(Attempt.essay_ai_paid.is_(True)).count() == 4


def test_ommaviy_narxlar_kirishsiz_va_sotuvdagilari():
    reset_database()
    assert client.get("/api/prices").json()["plans"] == []  # narx belgilanmagan — bo'lim yashirin
    _sell_pro()
    prices = client.get("/api/prices").json()
    assert prices["plans"] == [{"months": 1, "days": 30, "price": 29000}]
    assert prices["welcome_credits"] == main.WELCOME_CREDITS and prices["free_checks"] == main.FREE_CHECKS_DEFAULT
