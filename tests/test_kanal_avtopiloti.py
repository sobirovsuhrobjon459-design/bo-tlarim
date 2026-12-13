"""Kanal avtopiloti: kanalni ulash, ertalab «Kun savoli», obunachilar javobi, kechqurun javob va natija."""

from datetime import datetime, time, timedelta

from test_api import SessionLocal, _set_name, as_user, client, main, reset_database, utcnow

from backend.database import ChannelQuestion

CHANNEL_ID = -1001234567890


def _fake_telegram(calls, bot_status="administrator", owner_status="creator"):
    def call(method, body):
        calls.append((method, body))
        if method == "getChat":
            return {"id": CHANNEL_ID, "type": "channel", "title": "Sukhrob Math", "username": "sukhrobmath"}
        if method == "getChatMember":
            if body["user_id"] == 701:
                return {"status": owner_status}
            return {"status": bot_status, "can_post_messages": True}
        if method == "sendMessage":
            return {"message_id": 100 + len(calls)}
        return True

    return call


def _at(day, hour):
    return datetime.combine(day, time(hour, 15)) - timedelta(hours=5)


def test_kanal_avtopiloti(monkeypatch):
    reset_database()
    _set_name(701, "Suxrob", "Sobirov")
    calls = []
    monkeypatch.setattr(main, "_telegram_call", _fake_telegram(calls, bot_status="member"))
    refused = client.post("/api/channel-autopilot", headers=as_user(701), json={"channel": "t.me/sukhrobmath"})
    assert refused.status_code == 409 and "admin emas" in refused.json()["detail"]

    monkeypatch.setattr(main, "_telegram_call", _fake_telegram(calls, owner_status="member"))
    assert client.post("/api/channel-autopilot", headers=as_user(701), json={"channel": "@sukhrobmath"}).status_code == 403

    monkeypatch.setattr(main, "_telegram_call", _fake_telegram(calls))
    assert client.post("/api/channel-autopilot", headers=as_user(701), json={"channel": "salom"}).status_code == 422
    data = client.post("/api/channel-autopilot", headers=as_user(701), json={"channel": "https://t.me/sukhrobmath"}).json()
    assert data["connected"] and data["channel"] == {"title": "Sukhrob Math", "username": "sukhrobmath"}
    assert len(data["preview"]["options"]) == 4 and data["topic"] == "aralash"
    assert client.put("/api/channel-autopilot", headers=as_user(701), json={"topic": "yoq"}).status_code == 422
    assert client.put("/api/channel-autopilot", headers=as_user(701), json={"topic": "kasrlar"}).json()["topic"] == "kasrlar"

    today = (utcnow() + timedelta(hours=5)).date()
    calls.clear()
    assert main._channel_autopilot_once(_at(today, 7)) == []  # hali erta
    assert main._channel_autopilot_once(_at(today, 8)) == [("question", 1)]
    assert main._channel_autopilot_once(_at(today, 9)) == []  # bir kunda bir marta
    post = calls[0][1]
    assert calls[0][0] == "sendMessage" and post["chat_id"] == CHANNEL_ID and "Kun savoli" in post["text"]
    assert len(post["reply_markup"]["inline_keyboard"]) == 3  # 2 qator variant + Chittak havolasi

    with SessionLocal() as db:
        question = db.query(ChannelQuestion).one()
        right, wrong = question.answer, (question.answer + 1) % 4
        assert "qabul qilindi" in main.channel_vote(db, f"cq:{question.id}:{right}", 9001, "Ali")
        assert "allaqachon" in main.channel_vote(db, f"cq:{question.id}:{wrong}", 9001, "Ali")
        assert "qabul qilindi" in main.channel_vote(db, f"cq:{question.id}:{wrong}", 9002, "Vali")
        assert main.channel_vote(db, "cq:999:0", 9003, "X") == "Savol topilmadi"

    calls.clear()
    assert main._channel_autopilot_once(_at(today, 20)) == [("answer", 1)]
    assert main._channel_autopilot_once(_at(today, 21)) == []
    answer = calls[0][1]
    assert answer["reply_to_message_id"] and "2 kishi javob berdi, 1 tasi to'g'ri (50%)" in answer["text"]
    assert "Birinchi topganlar: Ali" in answer["text"]
    assert calls[1][0] == "editMessageReplyMarkup" and len(calls[1][1]["reply_markup"]["inline_keyboard"]) == 1
    with SessionLocal() as db:
        question = db.query(ChannelQuestion).one()
        assert "e'lon qilingan" in main.channel_vote(db, f"cq:{question.id}:0", 9004, "Sami")

    stats = client.get("/api/channel-autopilot", headers=as_user(701)).json()["recent"]
    assert stats[0]["votes"] == 2 and stats[0]["right"] == 1

    # To'xtatilsa — post chiqmaydi; uzilsa — hammasi o'chadi
    client.put("/api/channel-autopilot", headers=as_user(701), json={"paused": True})
    assert main._channel_autopilot_once(_at(today + timedelta(days=1), 8)) == []
    assert client.delete("/api/channel-autopilot", headers=as_user(701)).json()["connected"] is False
