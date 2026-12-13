"""Skanerlangan titulning qo'lda yozilgan esse beti: AI matnga aylantiradi va baholaydi (AI tekshiradigan testda)."""

import os

from test_api import SessionLocal, _subject_key, as_user, client, create_test, give_pro, main, register_teacher, \
    reset_database


def test_skanerlangan_esse_ai_bilan_baholanadi():
    from backend import ai_reader
    from backend.database import Attempt, Teacher

    reset_database()
    register_teacher()
    give_pro()
    with SessionLocal() as session:
        session.query(Teacher).update({"balance": 5000})
        session.commit()
    key = _subject_key("Ona tili va adabiyot")
    with_ai = create_test(subject="Ona tili va adabiyot", key_questions=key, duration=180, essay=True, enrollment_type="closed",
                          essay_ai=True, essay_topic="Kitob — bilim manbai")
    by_teacher = create_test(subject="Ona tili va adabiyot", key_questions=key, duration=180, essay=True, enrollment_type="closed",
                             essay_topic="Kitob — bilim manbai")

    saved_env = {name: os.environ.pop(name, None) for name in ("GEMINI_API_KEY", "ANTHROPIC_API_KEY")}
    original = ai_reader.transcribe_essay, ai_reader.grade_essay, main._ai_pool.submit
    os.environ["ANTHROPIC_API_KEY"] = "test"
    read, graded = [], []
    ai_reader.transcribe_essay = lambda subject, image: read.append(image[-3:]) or f"Qo'lyozma matni {image[-3:]}"
    ai_reader.grade_essay = lambda subject, text, max_score, topic: graded.append(text) or (40, "Yaxshi")
    main._ai_pool.submit = lambda fn, *args: fn(*args)  # fon ishi testda darhol bajariladi
    image = "data:image/jpeg;base64," + "A" * 200

    def scan(test_id, picture, name="Aliyev Vali"):
        saved = client.post(f"/api/teacher/tests/{test_id}/scan/save", headers=as_user(555), json={
            "name": name, "answers": {"1": "A"}, "page_images": [{"ref": "essay", "page": 1, "image": picture}],
        })
        assert saved.status_code == 200, saved.text
        with SessionLocal() as session:
            return session.query(Attempt).filter_by(test_id=test_id, offline_name=name).one()

    try:
        attempt = scan(with_ai["id"], image + "AAA")
        assert read == ["AAA"] and graded == ["Qo'lyozma matni AAA"]
        assert (attempt.essay_text, attempt.essay_ai_score, attempt.essay_score) == ("Qo'lyozma matni AAA", 40, 40)
        assert attempt.essay_ai_paid

        # O'qituvchi ballni o'zgartiradi; tugma bilan qayta baholash ham ishlaydi (pul qayta yechilmaydi)
        url = f"/api/teacher/tests/{with_ai['id']}/students/{attempt.id}"
        assert client.put(f"{url}/essay", json={"score": 20}, headers=as_user(555)).status_code == 200
        detail = client.get(f"{url}/detail", headers=as_user(555)).json()["essay"]
        assert detail["photos"] == 1 and detail["score"] == 20 and detail["ai_score"] == 40
        with SessionLocal() as session:
            balance = session.query(Teacher).one().balance
        again = client.post(f"{url}/essay/ai", headers=as_user(555))
        assert again.status_code == 200, again.text
        assert again.json()["score"] == 40
        with SessionLocal() as session:
            assert session.query(Teacher).one().balance == balance

        # Esseni o'qituvchi tekshiradigan testda rasm AI'ga yuborilmaydi
        before = len(read)
        attempt = scan(by_teacher["id"], image + "DDD")
        assert len(read) == before and attempt.essay_text is None and attempt.essay_score is None
    finally:
        ai_reader.transcribe_essay, ai_reader.grade_essay, main._ai_pool.submit = original
        os.environ.pop("ANTHROPIC_API_KEY", None)
        for name, value in saved_env.items():
            if value is not None:
                os.environ[name] = value
