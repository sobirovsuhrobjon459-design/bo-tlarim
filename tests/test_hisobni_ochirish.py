"""Hisobni o'chirish: iPhone apostrofi bilan yozilgan tasdiq so'zi va sinov akkaunti ID'si bilan to'qnashuv."""

from test_api import SessionLocal, as_user, client, reset_database


def test_hisobni_ochirish_sinov_akkaunti_id_si_bilan_toqnashmaydi():
    import backend.main as main
    from backend.database import User

    reset_database()
    with SessionLocal() as session:
        # Google Play tekshiruvchisi (tg_id=-100) va id=100 bo'lgan oddiy foydalanuvchi
        session.add(User(tg_id=main.REVIEW_TG_ID, full_name="Demo o'qituvchi"))
        session.add(User(id=100, tg_id=777100, full_name="Ali Valiyev"))
        session.commit()

    # iPhone klaviaturasi egri apostrof (’) qo'yadi — baribir qabul qilinadi
    deleted = client.post("/api/me/delete", json={"confirm": "O’CHIRISH"}, headers=as_user(777100))
    assert deleted.status_code == 200, deleted.text
    with SessionLocal() as session:
        old = session.get(User, 100)
        assert old.deleted_at is not None and old.tg_id < 0 and old.tg_id != main.REVIEW_TG_ID
        assert session.query(User).filter_by(tg_id=main.REVIEW_TG_ID).one().deleted_at is None
