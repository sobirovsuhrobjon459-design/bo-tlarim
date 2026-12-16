"""Mavjud o'qituvchilarning 1000 dan ortiq tokeni bir marta 1000 ga tushiriladi, eski qiymatlar saqlanadi."""

import json

from test_api import SessionLocal, register_teacher, reset_database


def _teacher(session, tg_id):
    from backend.database import Teacher, User

    return session.query(Teacher).join(User, Teacher.user_id == User.id).filter(User.tg_id == tg_id).one()


def test_tokenlar_bir_marta_1000_ga_tushadi():
    from backend.database import AppSetting, CreditPurchase
    from backend.main import CREDITS_CAP_KEY, _cap_teacher_credits

    reset_database()
    for tg_id in (801, 802, 803):
        register_teacher(tg_id, "Ali", "Valiyev")
    with SessionLocal() as session:
        session.query(AppSetting).filter_by(key=CREDITS_CAP_KEY).delete()
        _teacher(session, 801).credits = 8000
        _teacher(session, 802).credits = 300
        buyer = _teacher(session, 803)
        buyer.credits = 5000
        session.add(CreditPurchase(teacher_id=buyer.id, kind="tokens", credits=5000, amount=50000, status="paid"))
        session.commit()
        rich_id = _teacher(session, 801).id

    _cap_teacher_credits()
    with SessionLocal() as session:
        assert _teacher(session, 801).credits == 1000
        assert _teacher(session, 802).credits == 300  # kami bor — o'zgarmaydi
        assert _teacher(session, 803).credits == 5000  # sotib olgan — tegilmaydi
        backup = json.loads(session.get(AppSetting, CREDITS_CAP_KEY).value)
        assert backup == {str(rich_id): 8000}
        _teacher(session, 801).credits = 4000  # keyin sotib olgan/olgan token
        session.commit()

    _cap_teacher_credits()  # ikkinchi ishga tushish hech narsa qilmaydi
    with SessionLocal() as session:
        assert _teacher(session, 801).credits == 4000
