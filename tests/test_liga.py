"""Liga: haftalik XP guruhlari, reyting, hafta yakunida ko'tarilish va tushish."""

from datetime import timedelta

from test_api import SessionLocal, as_user, client, create_test, main, register_teacher, reset_database

from backend.database import LeagueEntry, User

PUPILS = {931: "Malika Karimova", 932: "Aziz Rahimov", 933: "Nodira", 934: "Jasur Toirov"}


def _user(tg_id: int) -> User:
    client.get("/api/me", headers=as_user(tg_id))
    with SessionLocal() as db:
        user = db.query(User).filter(User.tg_id == tg_id).one()
        user.full_name = PUPILS.get(tg_id, user.full_name)
        db.commit()
        return user


def _give_xp(tg_id: int, amount: int) -> None:
    with SessionLocal() as db:
        user = db.query(User).filter(User.tg_id == tg_id).one()
        main._add_xp(db, user.id, amount, main._league_entry(db, user))
        db.commit()


def _league(tg_id: int) -> dict:
    response = client.get("/api/league", headers=as_user(tg_id))
    assert response.status_code == 200, response.text
    return response.json()


def _close_week() -> None:
    """Joriy haftani o'tgan hafta qilib qo'yadi — keyingi so'rovda guruh yakunlanadi."""
    with SessionLocal() as db:
        for entry in db.query(LeagueEntry).all():
            entry.week = entry.week - timedelta(days=7)
        db.commit()


def test_liga_guruhi_va_reyting(monkeypatch):
    reset_database()
    for tg_id in PUPILS:
        _user(tg_id)

    # XP yig'magan o'quvchi hali guruhda emas
    empty = _league(931)
    assert empty["joined"] is False and empty["tier"] == 0 and empty["rows"] == []
    assert client.get("/api/home", headers=as_user(931)).json()["league"] is None

    for tg_id, xp in ((931, 120), (932, 340), (933, 120), (934, 60)):
        _give_xp(tg_id, xp)
    data = _league(931)
    assert data["joined"] is True and data["week_xp"] == 120 and data["size"] == 4
    # 4 kishilik guruhda 1 ta ko'tariladi; Jo'ja — eng past liga, tushish yo'q
    assert (data["up"], data["down"]) == (1, 0)
    assert [row["name"] for row in data["rows"]] == ["Aziz R.", "Siz", "Nodira", "Jasur T."]  # tengda oldin yetgan yuqorida
    assert data["rank"] == 2 and data["rows"][0]["zone"] == "up" and data["rows"][1]["zone"] is None
    assert client.get("/api/home", headers=as_user(931)).json()["league"] == {
        "tier": 0, "tier_name": "Jo'ja", "rank": 2, "size": 4, "week_xp": 120}

    # Guruh to'lsa, keyingisi ochiladi
    monkeypatch.setattr(main, "LEAGUE_GROUP_SIZE", 4)
    _user(935)
    _give_xp(935, 10)
    assert _league(935)["size"] == 1


def test_liga_hafta_yakuni():
    reset_database()
    for tg_id in PUPILS:
        _user(tg_id)
    for tg_id, xp in ((931, 500), (932, 300), (933, 200)):
        _give_xp(tg_id, xp)
    _close_week()

    # Birinchi o'rin ko'tariladi; natija bir marta ko'rsatiladi
    first = _league(931)
    assert first["last"] == {"result": "up", "rank": 1, "xp": 500, "from": "Jo'ja", "to": "Chittak"}
    assert first["tier"] == 1 and first["joined"] is False
    assert _league(931)["last"] is None
    assert _league(933)["last"]["result"] == "stay"  # Jo'jadan tushib bo'lmaydi

    # Yangi haftada yuqori darajadagi guruhga tushadi
    _give_xp(931, 15)
    data = _league(931)
    assert data["tier"] == 1 and data["week_xp"] == 15 and data["size"] == 1

    # Chittak ligasida 3 kishi: birinchisi Lochinga, oxirgisi Jo'jaga
    with SessionLocal() as db:
        db.query(User).filter(User.tg_id.in_([932, 933])).update({User.league_tier: 1})
        db.commit()
    _give_xp(932, 10)
    _give_xp(933, 5)
    _close_week()
    assert _league(931)["last"]["to"] == "Lochin"
    assert _league(933)["last"] == {"result": "down", "rank": 3, "xp": 5, "from": "Chittak", "to": "Jo'ja"}
    with SessionLocal() as db:
        tiers = dict(db.query(User.tg_id, User.league_tier).filter(User.tg_id.in_([931, 932, 933])).all())
    assert tiers == {931: 2, 932: 1, 933: 0}


def test_liga_xp_vazifalardan():
    reset_database()
    register_teacher()
    _user(931)
    created = create_test()
    started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(931)).json()
    client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {"1": "B"}}, headers=as_user(931))
    streak = client.get("/api/streak", headers=as_user(931)).json()
    league = _league(931)
    assert streak["xp"] > 0 and league["week_xp"] == streak["xp"] and league["joined"] is True
    assert any(rule["title"] == "Kunlik sandiq" for rule in league["xp_rules"])
