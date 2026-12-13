"""Mini o'yinlar va bellashuv: XP chegarasi, bugungi o'yin, do'st bilan va tasodifiy raqib bilan bellashuv."""

import time
from datetime import timedelta

from test_api import SessionLocal, as_user, client, main, reset_database

from backend.database import GameDuel, GamePlay, User
from backend.games import choice_questions, pair_cards, spot_questions, truefalse_questions


def _user(tg_id: int, name: str) -> int:
    client.get("/api/me", headers=as_user(tg_id))
    with SessionLocal() as db:
        user = db.query(User).filter(User.tg_id == tg_id).one()
        user.full_name = name
        db.commit()
        return user.id


def _xp(tg_id: int) -> int:
    with SessionLocal() as db:
        return db.query(User).filter(User.tg_id == tg_id).one().xp or 0


def _play(tg_id: int, game: str, topic: str, right: int = 30, wrong: int = 0) -> dict:
    started = client.get(f"/api/games/start?game={game}&topic={topic}", headers=as_user(tg_id))
    assert started.status_code == 200, started.text
    data = started.json()
    body = {"game": game, "topic": topic, "seed": data["seed"], "seconds": 60}
    if game == "pairs":
        assert len(data["board"]["left"]) == 6
        body["mistakes"] = wrong
    else:
        questions = data["questions"]
        if game == "spot":
            assert questions == spot_questions(topic, data["seed"], main.SPOT_QUESTIONS) and data["seconds"] == 90
        else:
            assert questions == (truefalse_questions if game == "truefalse" else choice_questions)(topic, data["seed"], 60)
        choices = [question["answer"] for question in questions[:right]]
        choices += [(question["answer"] + 1) % len(question["options"]) for question in questions[right:right + wrong]]
        body["choices"] = choices
    response = client.post("/api/games/finish", json=body, headers=as_user(tg_id))
    assert response.status_code == 200, response.text
    return response.json()


def test_oyin_xp_va_bugungi_oyin():
    reset_database()
    _user(951, "Malika Karimova")

    home = client.get("/api/games", headers=as_user(951)).json()
    assert home["xp_cap"] == 60 and home["xp_today"] == 0
    assert {game["key"] for game in home["games"]} == {"speed", "truefalse", "pairs", "spot"}
    today = home["today"]
    assert today["reason"] == "day" and not today["done"]

    # Bugungi o'yin: o'yin XP'si + 20 bonus, bir marta
    first = _play(951, today["game"], today["topic"])
    assert first["daily"] and first["xp"] == 30
    assert client.get("/api/games", headers=as_user(951)).json()["today"]["done"]
    second = _play(951, today["game"], today["topic"])
    assert not second["daily"] and second["xp"] == 10

    # Tasodifiy bosish (to'g'ri ≈ noto'g'ri) XP bermaydi
    spam = _play(951, "speed", "amallar", right=10, wrong=12)
    assert spam["xp"] == 0 and spam["correct"] == 10 and spam["wrong"] == 12

    # Kunlik chegara: 60 XP dan oshmaydi
    _play(951, "speed", "foizlar")
    last = _play(951, "truefalse", "foizlar")
    assert last["xp"] == 10 and last["xp_today"] == 60
    assert _play(951, "pairs", "kasrlar")["xp"] == 0
    assert _xp(951) == 60

    # Noto'g'ri so'rovlar
    assert client.get("/api/games/start?game=chess&topic=amallar", headers=as_user(951)).status_code == 422
    bad = client.post("/api/games/finish", json={"game": "speed", "topic": "amallar", "seed": 1, "choices": [7]},
                      headers=as_user(951))
    assert bad.status_code == 422

    # Juftini top: urug' bir xil — taxta ham bir xil; to'g'ri juftliklar o'rin almashtirishi
    board = pair_cards("darajalar", 77)
    assert board == pair_cards("darajalar", 77) and sorted(board["answer"]) == list(range(6))


def test_zaif_mavzu_bugungi_oyinga_tushadi():
    reset_database()
    user_id = _user(952, "Aziz Rahimov")
    with SessionLocal() as db:
        yesterday = main.utcnow() - timedelta(days=1)
        db.add(GamePlay(user_id=user_id, game="speed", topic="kasrlar", correct=4, wrong=8, created_at=yesterday))
        db.add(GamePlay(user_id=user_id, game="speed", topic="foizlar", correct=12, wrong=1, created_at=yesterday))
        db.commit()
    home = client.get("/api/games", headers=as_user(952)).json()
    assert home["today"]["topic"] == "kasrlar" and home["today"]["reason"] == "weak"
    kasr = next(topic for topic in home["topics"] if topic["key"] == "kasrlar")
    assert kasr["plays"] == 1 and kasr["accuracy"] == 33


def _answers(code: str, tg_id: int, right: int, ms: int = 3000):
    duel = client.get(f"/api/games/duels/{code}", headers=as_user(tg_id)).json()
    choices = [question["answer"] if index < right else (question["answer"] + 1) % 4
               for index, question in enumerate(duel.get("questions") or [{"answer": 0}] * 5)]
    return client.post(f"/api/games/duels/{code}/answers", json={"choices": choices, "times": [ms] * 5},
                       headers=as_user(tg_id))


def test_bellashuv_dost_bilan(monkeypatch):
    reset_database()
    sent = []
    monkeypatch.setattr(main, "_bot_username", lambda: "chittak_test_bot")
    monkeypatch.setattr(main, "_notify_user", lambda chat_id, text: sent.append((chat_id, text)))
    _user(961, "Sardor Salimov")
    _user(962, "Aziza Rustamova")
    _user(963, "Bekzod")

    created = client.post("/api/games/duels", json={"topic": "kasrlar"}, headers=as_user(961))
    assert created.status_code == 200, created.text
    duel = created.json()
    code = duel["code"]
    assert duel["status"] == "your_turn" and len(duel["questions"]) == 5 and not duel["matched"]
    assert duel["link"] == f"https://t.me/chittak_test_bot?start=duel_{code}"

    played = _answers(code, 961, right=5, ms=4000).json()
    assert played["status"] == "waiting" and played["me"]["score"] == 5
    assert _answers(code, 961, right=5).status_code == 409  # ikkinchi marta o'ynab bo'lmaydi

    # Do'st havola bilan kiradi: raqibning raund natijalari «soya» bo'lib ko'rinadi
    guest = client.get(f"/api/games/duels/{code}", headers=as_user(962)).json()
    assert guest["status"] == "join" and guest["rival"]["marks"] == [1, 1, 1, 1, 1] and guest["me"] is None
    result = _answers(code, 962, right=3).json()
    assert result["status"] == "lost" and result["xp"] == 0 and result["rival"]["name"] == "Sardor S."
    assert client.get(f"/api/games/duels/{code}", headers=as_user(961)).json()["status"] == "won"
    assert _xp(961) == 30 and _xp(962) == 0
    for _ in range(20):
        if sent:
            break
        time.sleep(0.05)
    assert sent and "Siz: 5/5" in sent[0][1] and "Aziza R.: 3/5" in sent[0][1]

    # Uchinchi odam qo'shila olmaydi; muddati o'tgan bellashuv yopiq
    assert _answers(code, 963, right=5).status_code == 409
    other = client.post("/api/games/duels", json={"topic": "amallar"}, headers=as_user(963)).json()
    with SessionLocal() as db:
        row = db.query(GameDuel).filter(GameDuel.code == other["code"]).one()
        row.created_at = main.utcnow() - timedelta(days=4)
        db.commit()
    assert _answers(other["code"], 963, right=5).status_code == 409


def test_bellashuv_raqib_topish_va_durang(monkeypatch):
    reset_database()
    monkeypatch.setattr(main, "_bot_username", lambda: None)
    monkeypatch.setattr(main, "_notify_user", lambda chat_id, text: None)
    _user(971, "Nodira")
    _user(972, "Jasur Toirov")

    # Kutayotgan raqib yo'q — yangi ochiq bellashuv ochiladi
    first = client.post("/api/games/duels", json={"topic": "foizlar", "open": True}, headers=as_user(971)).json()
    assert not first["matched"] and first["is_open"] and "duel=" in first["link"]
    # Hali o'ynamagan bellashuv boshqalarga tushmaydi
    lonely = client.post("/api/games/duels", json={"topic": "foizlar", "open": True}, headers=as_user(972)).json()
    assert not lonely["matched"]
    assert _answers(first["code"], 971, right=4, ms=5000).json()["status"] == "waiting"
    assert client.get("/api/games", headers=as_user(972)).json()["open_duels"] == 1

    matched = client.post("/api/games/duels", json={"topic": "amallar", "open": True}, headers=as_user(972)).json()
    assert matched["matched"] and matched["code"] == first["code"] and matched["status"] == "your_turn"
    assert client.get("/api/games", headers=as_user(972)).json()["open_duels"] == 0

    # Bir xil ball va bir xil vaqt — durang, ikkalasiga 10 XP
    draw = _answers(first["code"], 972, right=4, ms=5000).json()
    assert draw["status"] == "draw" and draw["xp"] == 10
    assert _xp(971) == 10 and _xp(972) == 10
    mine = client.get("/api/games", headers=as_user(971)).json()["duels"]
    assert mine[0]["status"] == "draw" and mine[0]["rival"]["name"] == "Jasur T."


def test_xatoni_top_yechimida_bitta_xato_qator():
    """«Xatoni top»: har yechimda aynan bitta qator hisobi noto'g'ri — o'sha qator javob; XP to'g'ri hisoblanadi."""
    import re

    def wrong_lines(lines: list[str]) -> list[int]:
        bad = []
        for index, line in enumerate(lines):
            # «a op b = c» ko'rinishidagi oxirgi tenglik tekshiriladi (darajada: «2^3 = 4 · 2 = 8»)
            match = re.search(r"(-?\d+) ([+−×·:]) (-?\d+) = (-?\d+)$", line)
            if not match:
                continue
            a, op, b, c = int(match[1]), match[2], int(match[3]), int(match[4])
            value = {"+": a + b, "−": a - b, "×": a * b, "·": a * b, ":": a / b if b else None}[op]
            if value != c:
                bad.append(index)
        return bad

    for topic in ("amallar", "darajalar", "foizlar"):
        for seed in range(40):
            for question in spot_questions(topic, seed, 5):
                assert wrong_lines(question["options"]) == [question["answer"]], (topic, question)
    for topic in main.GAME_TOPICS:
        questions = spot_questions(topic, 3, 30)
        assert questions == spot_questions(topic, 3, 30)  # urug' bir xil — savollar bir xil
        assert {question["answer"] for question in questions} == set(range(2 if topic == "foizlar" else 3))
        assert all(2 <= len(question["options"]) <= 4 for question in questions)

    reset_database()
    _user(955, "Xatoni Topuvchi")
    result = _play(955, "spot", "kasrlar", right=5, wrong=2)
    assert result["correct"] == 5 and result["wrong"] == 2 and result["xp"] >= 3
