"""O'qituvchi (xodim) maktabdan o'zi chiqadi — kodsiz; admin esa bu yo'l bilan chiqa olmaydi."""

from test_api import SessionLocal, _set_name, as_user, client, current_code, reset_database


def test_oqituvchi_maktabdan_ozi_chiqadi():
    from backend.database import SchoolClass, SchoolMember

    reset_database()
    _set_name(701, "Aziza", "Karimova")
    _set_name(702, "Bobur", "Aliyev")
    school = client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Samarqand viloyati",
                                               "district": "Urgut tumani", "name": "Ilm maktabi"},
                         headers=as_user(701)).json()["school"]
    joined = client.post("/api/schools/join", json={"phone": "901234567", "subjects": ["Matematika"],
                                                    "code": current_code(school)}, headers=as_user(702))
    assert joined.status_code == 200, joined.text

    with SessionLocal() as session:
        teacher = session.query(SchoolMember).filter_by(school_id=school["id"], role="teacher").one()
        session.add(SchoolClass(school_id=school["id"], name="5-A", teacher_user_id=teacher.user_id,
                                curator_user_id=teacher.user_id))
        session.commit()
        teacher_user_id = teacher.user_id

    # Admin bu yo'l bilan chiqa olmaydi — unga adminlikni topshirish kerak
    assert client.post("/api/schools/me/leave", headers=as_user(701)).status_code == 422

    left = client.post("/api/schools/me/leave", headers=as_user(702))
    assert left.status_code == 200, left.text
    assert client.get("/api/schools/me", headers=as_user(702)).json()["school"] is None
    # Ikkinchi marta — a'zo emas
    assert client.post("/api/schools/me/leave", headers=as_user(702)).status_code == 404

    with SessionLocal() as session:
        member = session.query(SchoolMember).filter_by(school_id=school["id"], user_id=teacher_user_id).one()
        assert member.left_at is not None  # yozuv o'chmaydi
        assert session.query(SchoolClass).filter_by(name="5-A").one().curator_user_id is None

    # Admin maktabida qoldi, a'zolar ro'yxatida faqat o'zi
    owner_view = client.get("/api/schools/me", headers=as_user(701)).json()["school"]
    assert len(owner_view["members"]) == 1
