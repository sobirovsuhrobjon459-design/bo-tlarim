"""«Moliya»: o'qituvchining balansi, obunasi, pullik test va do'kon tushumlari (maktab to'lovlarisiz)."""

from test_api import SessionLocal, as_user, client, create_test, register_teacher, reset_database


def test_moliya_tushumlar():
    from backend.database import CreditPurchase, Payment, Teacher, TestBundle, User
    from backend.main import utcnow

    reset_database()
    register_teacher()
    paid_test = create_test(title="Pullik test", price=10000)
    create_test(title="Bepul")
    register_teacher(556, "Boshqa", "Ustoz")
    foreign = create_test(556, title="Begona", price=5000)

    empty = client.get("/api/teacher/finance", headers=as_user(555)).json()
    assert empty["tests"]["total"] == {"count": 0, "sum": 0} and empty["history"] == []

    now = utcnow()
    with SessionLocal() as db:
        user_id = db.query(User).filter_by(tg_id=555).one().id
        teacher = db.query(Teacher).filter_by(user_id=user_id).one()
        bundle = TestBundle(teacher_id=teacher.id, title="To'plam", price=20000)
        db.add(bundle)
        db.flush()
        db.add_all([
            Payment(user_id=user_id, test_id=paid_test["id"], amount=10000, status="paid", teacher_share=9000, performed_at=now),
            Payment(user_id=user_id, test_id=paid_test["id"], amount=10000, status="pending"),
            # Boshqa o'qituvchining testi — hisobga kirmaydi
            Payment(user_id=user_id, test_id=foreign["id"], amount=5000, status="paid", teacher_share=4500, performed_at=now),
            CreditPurchase(kind="bundle", user_id=user_id, bundle_id=bundle.id, credits=0, amount=20000,
                           seller_share=14000, status="paid", performed_at=now),
            CreditPurchase(kind="subscription", teacher_id=teacher.id, months=1, credits=0, amount=30000,
                           status="paid", performed_at=now),
        ])
        db.commit()

    money = client.get("/api/teacher/finance", headers=as_user(555)).json()
    assert money["tests"]["month"] == {"count": 1, "sum": 9000} == money["tests"]["total"]
    assert money["bundles"]["total"] == {"count": 1, "sum": 14000}
    assert money["subscription"]["spent"] == 30000 and money["subscription"]["purchases"] == 1
    assert sorted((item["kind"], item["amount"]) for item in money["history"]) == [
        ("bundle", 14000), ("subscription", -30000), ("test", 9000)]
    assert client.get("/api/teacher/finance", headers=as_user(777)).status_code in (401, 403, 404)
