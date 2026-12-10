"""AI maslahatchi: o'qituvchi yozma ishni yuboradi — Pro va balans talab qilinadi, AI xato bersa pul qaytadi."""

from test_api import SessionLocal, as_user, balance_of, client, give_pro, main, register_teacher, reset_database

from backend import ai_advisor, ai_reader  # noqa: E402

BODY = {"subject": "Ona tili va adabiyot", "task": "Ona yurt", "max_score": 10,
        "text": "Ona yurtim go'zal va obod. Men uni juda sevaman."}

REVIEW = {"score": 7, "summary": "Yaxshi ish.", "strengths": ["Mavzu ochilgan"],
          "mistakes": [{"quote": "go'zal va obod", "fix": "go'zal, obod", "why": "Uslub"}],
          "advice": ["Misol keltiring"]}


def _set_balance(value: int) -> None:
    with SessionLocal() as session:
        user = session.query(main.User).filter_by(tg_id=555).one()
        session.query(main.Teacher).filter(main.Teacher.user_id == user.id).update({"balance": value})
        session.commit()


def test_ai_maslahatchi(monkeypatch):
    reset_database()
    register_teacher()
    teacher = as_user(555)
    calls = []

    def fake_review(subject, task, text, max_score):
        calls.append(text)
        if "xato" in text:
            raise ai_reader.AIReadError("AI band")
        return REVIEW

    monkeypatch.setattr(ai_reader, "essay_ai_enabled", lambda: True)
    monkeypatch.setattr(ai_advisor, "review_work", fake_review)

    # O'qituvchi emas — 403; Pro yo'q — 402; Pro bor, balans yetmaydi — 402
    assert client.post("/api/ai-advisor", headers=as_user(9001), json=BODY).status_code == 403
    assert client.post("/api/ai-advisor", headers=teacher, json=BODY).status_code == 402
    give_pro()
    _set_balance(100)
    assert client.post("/api/ai-advisor", headers=teacher, json=BODY).status_code == 402
    assert calls == []

    _set_balance(1000)
    done = client.post("/api/ai-advisor", headers=teacher, json=BODY)
    assert done.status_code == 200, done.text
    assert done.json()["score"] == 7 and done.json()["charged"] == 500 and balance_of() == 500

    home = client.get("/api/ai-advisor", headers=teacher).json()
    assert home["pro"] is True and home["balance"] == 500 and len(home["history"]) == 1
    review_id = home["history"][0]["id"]
    assert client.get(f"/api/ai-advisor/{review_id}", headers=teacher).json()["mistakes"] == REVIEW["mistakes"]
    assert client.get(f"/api/ai-advisor/{review_id}", headers=as_user(9001)).status_code == 404  # birovniki

    # AI xato bersa — pul qaytadi, tarixga yozilmaydi
    failed = client.post("/api/ai-advisor", headers=teacher, json={**BODY, "text": "xato " * 10})
    assert failed.status_code == 502 and balance_of() == 500
    assert len(client.get("/api/ai-advisor", headers=teacher).json()["history"]) == 1


def test_ai_maslahatchi_javobni_tozalaydi(monkeypatch):
    monkeypatch.setattr(ai_reader, "essay_ai_enabled", lambda: True)
    monkeypatch.setattr(ai_reader, "_essay_with_claude", lambda system, user_text, schema: (
        '```json\n{"score": 99, "summary": "Zo\'r", "strengths": [], "mistakes": [], "advice": []}\n```'))
    assert ai_advisor.review_work("Matematika", "", "javob", 10)["score"] == 10
