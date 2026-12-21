"""O'qituvchi ro'yxatdan o'tish so'rovnomasi: javoblar saqlanadi, /api/me fanlarni qaytaradi, admin statistikasi."""

from test_api import SessionLocal, as_user, client, reset_database


def test_oqituvchi_royxat_sorovnomasi_saqlanadi():
    from backend.database import Teacher

    reset_database()
    response = client.post("/api/teacher/register", headers=as_user(3101), json={
        "first_name": "Ali", "last_name": "Valiyev",
        "subjects": ["Matematika", "Fizika", "Matematika", "  Robo,texnika "],
        "workplace": "center", "goals": ["scan", "tests", "nomalum"], "heard_from": "colleague",
    })
    assert response.status_code == 200, response.text
    with SessionLocal() as session:
        teacher = session.query(Teacher).one()
        assert teacher.subjects == "Matematika,Fizika,Robo texnika"
        assert teacher.workplace == "center"
        assert teacher.goals == "tests,scan"
        assert teacher.heard_from == "colleague"

    me = client.get("/api/me", headers=as_user(3101)).json()
    assert me["teacher_subjects"] == ["Matematika", "Fizika", "Robo texnika"]

    stats = client.get("/api/admin/stats", headers=as_user(4242)).json()
    survey = stats["signup_funnel"]["month"]["survey"] if "month" in stats["signup_funnel"] else next(
        iter(stats["signup_funnel"].values()))["survey"]
    assert survey["answered"] == 1
    assert survey["workplace"] == {"center": 1}
    assert survey["goals"] == {"tests": 1, "scan": 1}
    assert survey["subjects"]["Matematika"] == 1


def test_oqituvchi_royxat_sorovnomasiz_ham_ishlaydi():
    """Eski ilova faqat ism-familiya yuboradi; noma'lum tanlovlar xato bermaydi, saqlanmaydi."""
    from backend.database import Teacher

    reset_database()
    assert client.post("/api/teacher/register", headers=as_user(3102),
                       json={"first_name": "Ali", "last_name": "Valiyev"}).status_code == 200
    assert client.post("/api/teacher/register", headers=as_user(3103), json={
        "first_name": "Vali", "last_name": "Aliyev", "workplace": "kosmos", "heard_from": "x",
    }).status_code == 200
    with SessionLocal() as session:
        for teacher in session.query(Teacher).all():
            assert teacher.subjects is None and teacher.workplace is None
            assert teacher.goals is None and teacher.heard_from is None
    assert client.get("/api/me", headers=as_user(3102)).json()["teacher_subjects"] == []


def test_birinchi_kirish_sorovnomasi():
    """Yangi foydalanuvchiga needs_survey; o'quvchi so'rovnomasi yoki o'qituvchi bo'lish uni yopadi."""
    from backend.database import User

    reset_database()
    assert client.get("/api/me", headers=as_user(3201)).json()["needs_survey"] is True
    saved = client.post("/api/me/survey", headers=as_user(3201), json={
        "first_name": "Ali", "last_name": "Valiyev", "grade": "11", "goals": ["dtm", "x"],
        "subjects": ["Matematika"], "heard_from": "instagram",
    })
    assert saved.status_code == 200, saved.text
    me = client.get("/api/me", headers=as_user(3201)).json()
    assert me["needs_survey"] is False and me["full_name"] == "Ali Valiyev"
    with SessionLocal() as session:
        user = session.query(User).filter_by(tg_id=3201).one()
        assert (user.pupil_grade, user.pupil_goals, user.pupil_subjects, user.heard_from) == (
            "11", "dtm", "Matematika", "instagram")

    # O'qituvchi bo'lgan — so'rovnoma qaytib chiqmaydi
    assert client.get("/api/me", headers=as_user(3202)).json()["needs_survey"] is True
    client.post("/api/teacher/register", headers=as_user(3202), json={"first_name": "Vali", "last_name": "Aliyev"})
    assert client.get("/api/me", headers=as_user(3202)).json()["needs_survey"] is False

    stats = client.get("/api/admin/stats", headers=as_user(4242)).json()
    pupil = next(iter(stats["signup_funnel"].values()))["pupil_survey"]
    assert pupil["answered"] == 1 and pupil["grade"] == {"11": 1}


def test_maktab_ochgan_rahbarga_rol_tanlash_qayta_chiqmaydi():
    """«Maktab» tanlab hech narsa ochmagan odamga rol tanlash chiqaveradi; maktab ochsa — server uni yopadi."""
    reset_database()
    assert client.get("/api/me", headers=as_user(3203)).json()["needs_survey"] is True
    assert client.get("/api/schools/me", headers=as_user(3203)).status_code == 200
    assert client.get("/api/me", headers=as_user(3203)).json()["needs_survey"] is True

    client.post("/api/me/name", headers=as_user(3203), json={"first_name": "Ali", "last_name": "Valiyev"})
    opened = client.post("/api/schools", headers=as_user(3203), json={
        "name": "Ilm maktabi", "region": "Samarqand viloyati", "district": "Urgut tumani", "subjects": [],
        "phone": "+998901234567", "birth_date": "1980-01-01",
    })
    assert opened.status_code == 200, opened.text
    me = client.get("/api/me", headers=as_user(3203)).json()
    assert me["is_teacher"] is True and me["needs_survey"] is False
