"""AI ustoz: yozma ish yuboriladi — Pro shart emas, faqat balans talab qilinadi, AI xato bersa pul qaytadi."""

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

    # Balans yetmaydi — 402 (o'quvchida ham, o'qituvchida ham). Pro shart emas
    assert client.post("/api/ai-advisor", headers=as_user(9001), json=BODY).status_code == 402
    _set_balance(100)
    assert client.post("/api/ai-advisor", headers=teacher, json=BODY).status_code == 402
    assert calls == []

    _set_balance(1000)  # Pro'siz, faqat balans bilan
    done = client.post("/api/ai-advisor", headers=teacher, json=BODY)
    assert done.status_code == 200, done.text
    assert done.json()["score"] == 7 and done.json()["charged"] == 500 and balance_of() == 500

    home = client.get("/api/ai-advisor", headers=teacher).json()
    assert "pro" not in home and home["balance"] == 500 and len(home["history"]) == 1
    review_id = home["history"][0]["id"]
    assert client.get(f"/api/ai-advisor/{review_id}", headers=teacher).json()["mistakes"] == REVIEW["mistakes"]
    assert client.get(f"/api/ai-advisor/{review_id}", headers=as_user(9001)).status_code == 404  # birovniki

    # AI xato bersa — pul qaytadi, tarixga yozilmaydi
    failed = client.post("/api/ai-advisor", headers=teacher, json={**BODY, "text": "xato " * 10})
    assert failed.status_code == 502 and balance_of() == 500
    assert len(client.get("/api/ai-advisor", headers=teacher).json()["history"]) == 1


def _user_balance(tg_id: int) -> int:
    with SessionLocal() as session:
        return session.query(main.User).filter_by(tg_id=tg_id).one().balance


def test_ai_ustoz_oquvchi_balansi(monkeypatch):
    """O'qituvchi bo'lmagan foydalanuvchi o'z balansini to'ldiradi va AI ustozdan foydalanadi."""

    reset_database()
    register_teacher()
    pupil = as_user(9002)
    monkeypatch.setattr(ai_reader, "essay_ai_enabled", lambda: True)
    monkeypatch.setattr(ai_advisor, "review_work", lambda subject, task, text, max_score: REVIEW)
    monkeypatch.setattr(main, "_enabled_providers", lambda: ["payme", "click"])

    home = client.get("/api/ai-advisor", headers=pupil).json()
    assert home["is_teacher"] is False and home["balance"] == 0 and home["providers"] == ["payme", "click"]
    assert client.post("/api/ai-advisor", headers=pupil, json=BODY).status_code == 402

    # To'ldirish: o'quvchi xaridi — user_balance, o'qituvchisiz; to'lov o'tgach balansga qo'shiladi
    order = client.post("/api/ai-advisor/topup", headers=pupil, json={"amount": 5000, "provider": "payme"})
    assert order.status_code == 200, order.text
    assert order.json()["checkout_url"]
    assert client.post("/api/ai-advisor/topup", headers=pupil, json={"amount": 100}).status_code == 422
    with SessionLocal() as session:
        purchase = session.query(main.CreditPurchase).order_by(main.CreditPurchase.id.desc()).first()
        assert purchase.kind == "user_balance" and purchase.teacher_id is None and purchase.user.tg_id == 9002
        assert main._purchase_label(purchase).startswith("Balansni to'ldirish")
        main._grant_purchase(purchase)
        session.commit()
    assert _user_balance(9002) == 5000

    done = client.post("/api/ai-advisor", headers=pupil, json=BODY)
    assert done.status_code == 200, done.text
    assert _user_balance(9002) == 4500 and balance_of() == 0  # o'qituvchi balansiga tegilmadi

    # O'qituvchining to'ldirishi — avvalgidek o'qituvchi balansiga
    client.post("/api/ai-advisor/topup", headers=as_user(555), json={"amount": 5000, "provider": "click"})
    with SessionLocal() as session:
        purchase = session.query(main.CreditPurchase).order_by(main.CreditPurchase.id.desc()).first()
        assert purchase.kind == "balance" and purchase.teacher_id and purchase.user_id is None

    # Pul qaytarilsa (Payme bekor qildi) — balansdan olinadi
    with SessionLocal() as session:
        purchase = session.query(main.CreditPurchase).filter_by(kind="user_balance").one()
        main._revoke_purchase(purchase)
        session.commit()
    assert _user_balance(9002) == 0


def test_ai_maslahatchi_javobni_tozalaydi(monkeypatch):
    monkeypatch.setattr(ai_reader, "essay_ai_enabled", lambda: True)
    monkeypatch.setattr(ai_reader, "_essay_with_claude", lambda system, user_text, schema: (
        '```json\n{"score": 99, "summary": "Zo\'r", "strengths": [], "mistakes": [], "advice": []}\n```'))
    assert ai_advisor.review_work("Matematika", "", "javob", 10)["score"] == 10


def _fake_claude(monkeypatch, payload: dict, seen: list | None = None):
    import json

    def fake(system, user_text, schema):
        if seen is not None:
            seen.append((system, user_text))
        return json.dumps(payload, ensure_ascii=False)

    monkeypatch.setattr(ai_reader, "essay_ai_enabled", lambda: True)
    monkeypatch.setattr(ai_reader, "_essay_with_claude", fake)


COMMON = {"summary": "Xulosa", "strengths": [], "mistakes": [], "advice": ["Ko'proq o'qing"]}


def test_ona_tili_esse_mezon_boyicha(monkeypatch):
    criteria = [{"name": "x", "score": 1.5, "max": 2, "comment": "izoh"}] * 12
    _fake_claude(monkeypatch, {**COMMON, "criteria": criteria, "special_rule": "none"})
    essay = "So'z " * 120
    result = ai_advisor.review_native_essay("Vaziyat", essay)
    # 12 × 1,5 = 18 ball; nomlar serverdan (BBA mezoni), 0–75 ga o'giriladi
    assert result["score"] == 18 and result["criteria"][0]["name"].startswith("1. Publitsistik")
    assert result["words"] == 120 and result["scaled"] == 56.2

    assert ai_advisor.review_native_essay("Vaziyat", "Qisqa esse matni " * 10)["score"] == 2  # <100 so'z
    assert ai_advisor.review_native_essay("Vaziyat", "Бу эссе кирилл ёзувида " * 30)["score"] == 0

    _fake_claude(monkeypatch, {**COMMON, "criteria": criteria, "special_rule": "two_points"})
    assert ai_advisor.review_native_essay("Vaziyat", essay)["score"] == 2  # mavzuga mos emas

    _fake_claude(monkeypatch, {**COMMON, "criteria": criteria[:5], "special_rule": "none"})
    try:
        ai_advisor.review_native_essay("Vaziyat", essay)
        raise AssertionError("chala mezonlar qabul qilinmasligi kerak")
    except ai_reader.AIReadError:
        pass


def test_ingliz_tili_writing_standart_ball(monkeypatch):
    parts = [{"name": "a", "score": 4, "max": 5, "comment": "B1"}, {"name": "b", "score": 3, "max": 5, "comment": "B2"},
             {"name": "c", "score": 4, "max": 6, "comment": "B2"}]
    _fake_claude(monkeypatch, {**COMMON, "criteria": parts})
    result = ai_advisor.review_english_writing("Club email", ["Hi Tom, " * 10, "Dear Sir, " * 30, "Online work " * 60])
    # Ekspert bali 11 / 16 → jadval bo'yicha 57 / 75, B2
    assert result["score"] == 11 and result["max_score"] == 16
    assert result["standard"] == 57 and result["level"] == "B2"

    _fake_claude(monkeypatch, {**COMMON, "criteria": parts[2:]})
    only_essay = ai_advisor.review_english_writing("Topic", ["", "", "Online work " * 60])
    assert only_essay["max_score"] == 6 and only_essay["criteria"][0]["name"].startswith("Part 2")
    assert "standard" not in only_essay


def test_kimyo_yozma_ish_25_ball(monkeypatch):
    seen = []
    bands = [{"name": "1-band", "score": 5, "max": 10, "comment": ""},
             {"name": "2-band", "score": 10, "max": 10, "comment": ""},
             {"name": "3-band", "score": 2, "max": 10, "comment": ""}]
    _fake_claude(monkeypatch, {**COMMON, "criteria": bands}, seen)
    result = ai_advisor.review_science("Kimyo", "Shart", "Yechim")
    # Ulushlar 30 deb kelsa ham 25 ga keltiriladi: 17 / 30 → 14,2 ≈ 14
    assert sum(item["max"] for item in result["criteria"]) == 25
    assert result["score"] == 14
    assert "Kimyo" in seen[0][0] and "25 points" in seen[0][0]


def test_ai_maslahatchi_rejimlar_endpoint(monkeypatch):
    reset_database()
    register_teacher()
    teacher = as_user(555)
    give_pro()
    _set_balance(2000)
    criteria = [{"name": "x", "score": 2, "max": 2, "comment": ""}] * 12
    _fake_claude(monkeypatch, {**COMMON, "criteria": criteria, "special_rule": "none"})

    done = client.post("/api/ai-advisor", headers=teacher,
                       json={"mode": "ona_tili_esse", "task": "Vaziyat", "text": "Mustaqil fikr " * 60})
    assert done.status_code == 200, done.text
    body = done.json()
    assert body["score"] == 24 and body["max_score"] == 24 and body["mode"] == "ona_tili_esse"
    assert body["subject"] == "Ona tili va adabiyot (esse)" and len(body["criteria"]) == 12

    parts = [{"name": "a", "score": 5, "max": 5, "comment": ""}]
    _fake_claude(monkeypatch, {**COMMON, "criteria": parts})
    english = client.post("/api/ai-advisor", headers=teacher,
                          json={"mode": "english_writing", "parts": ["Hi Tom, I am glad to write you " * 3, "", ""]})
    assert english.status_code == 200, english.text
    assert english.json()["max_score"] == 5 and english.json()["text"].startswith("Task 1.1")

    # Umumiy rejimda fan shart; noma'lum rejim — 422; pul yechilmaydi
    assert client.post("/api/ai-advisor", headers=teacher, json={"text": "Matn " * 10}).status_code == 422
    assert client.post("/api/ai-advisor", headers=teacher, json={"mode": "fizika", "text": "Matn " * 10}).status_code == 422
    assert balance_of() == 1000
