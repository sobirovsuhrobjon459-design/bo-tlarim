"""Namunaviy (demo) maktab imkoniyati olib tashlandi: avval ochilganlari server ishga tushganda o'chiriladi."""

from test_api import SessionLocal, as_user, client, main, register_teacher, reset_database


def _open_school(tg_id: int, name: str) -> int:
    register_teacher(tg_id)
    created = client.post("/api/schools", headers=as_user(tg_id), json={
        "region": "Toshkent shahri", "district": "Yunusobod tumani", "name": name, "phone": "+998901112233"})
    assert created.status_code == 200, created.text
    return created.json()["school"]["id"]


def test_namunaviy_maktab_ishga_tushishda_ochiriladi():
    from backend.database import PrivateSchool, PupilAccount

    reset_database()
    demo_id = _open_school(555, "Namunaviy maktab (demo)")
    real_id = _open_school(556, "Haqiqiy maktab")
    with SessionLocal() as session:
        session.get(PrivateSchool, demo_id).is_demo = True
        session.add(PupilAccount(school_id=demo_id, student_id=987654, login="demo1", initial_password="demo2026"))
        session.commit()

    assert client.post("/api/schools/demo", headers=as_user(555)).status_code in (404, 405)
    main._remove_demo_schools()
    main._remove_demo_schools()  # ikkinchi marta — hech narsa qilmaydi

    assert client.get("/api/schools/me", headers=as_user(555)).json()["school"] is None
    assert client.get("/api/schools/me", headers=as_user(556)).json()["school"]["id"] == real_id
    with SessionLocal() as session:
        assert session.get(PrivateSchool, demo_id).deleted_at is not None
        assert session.get(PrivateSchool, real_id).deleted_at is None
        assert session.query(PupilAccount).filter_by(school_id=demo_id).count() == 0
