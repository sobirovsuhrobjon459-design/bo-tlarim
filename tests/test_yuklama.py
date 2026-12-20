"""Yuklama: bir vaqtdagi API so'rovlar chegarasi va jonli testda kanal obunasi tekshiruvi (kesh, Telegram 429)."""

import asyncio

from test_api import BOT_USER_ID, as_user, client, create_test, main, register_teacher, reset_database


# ---------- Bir vaqtdagi so'rovlar chegarasi ----------

def _run_limited(limit, requests):
    """ApiConcurrencyLimit'ni soxta ilova bilan ishlatadi: requests — [(path, body_bo'laklari, kechikish)]."""
    state = {"now": 0, "max": 0, "bodies": {}, "order": []}

    async def fake_app(scope, receive, send):
        body = b""
        while True:
            message = await receive()
            body += message.get("body", b"")
            if not message.get("more_body"):
                break
        state["now"] += 1
        state["max"] = max(state["max"], state["now"])
        await asyncio.sleep(0.02)
        state["now"] -= 1
        state["bodies"][scope["path"]] = body
        state["order"].append(scope["path"])
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    async def one(limited, path, chunks, delay):
        queue = [{"type": "http.request", "body": chunk, "more_body": i < len(chunks) - 1}
                 for i, chunk in enumerate(chunks)]

        async def receive():
            await asyncio.sleep(delay)  # sekin internet: tana bo'lak-bo'lak keladi
            return queue.pop(0) if queue else {"type": "http.disconnect"}

        sent = []

        async def send(message):
            sent.append(message)

        await limited({"type": "http", "method": "POST", "path": path, "headers": []}, receive, send)
        return sent[0]["status"]

    async def main_():
        limited = main.ApiConcurrencyLimit(fake_app, limit=limit)
        return await asyncio.gather(*(one(limited, path, chunks, delay) for path, chunks, delay in requests))

    statuses = asyncio.run(main_())
    return statuses, state


def test_bir_vaqtda_ishlanadigan_sorovlar_chegaradan_oshmaydi():
    requests = [(f"/api/attempts/{i}/answers", [b'{"answers":', b"{}}"], 0) for i in range(12)]
    statuses, state = _run_limited(3, requests)
    assert statuses == [200] * 12  # hech biri rad etilmaydi — navbatda kutadi
    assert state["max"] == 3, state["max"]
    # Bo'lak-bo'lak kelgan tana ilovaga to'liq yetadi
    assert all(body == b'{"answers":{}}' for body in state["bodies"].values())


def test_sekin_yuklanayotgan_rasm_navbat_joyini_band_qilmaydi():
    # Chegara 1: sekin so'rov tanasi o'qilayotganda tez so'rov kutib qolmasligi kerak
    requests = [("/api/teacher/scan", [b"x"] * 20, 0.02), ("/api/tests/ABC", [b""], 0)]
    statuses, state = _run_limited(1, requests)
    assert statuses == [200, 200] and state["max"] == 1
    assert state["order"] == ["/api/tests/ABC", "/api/teacher/scan"]  # tez so'rov sekinini kutmadi
    assert state["bodies"]["/api/teacher/scan"] == b"x" * 20


def test_ping_va_statik_fayllar_navbatsiz():
    requests = [("/api/ping", [b""], 0), ("/js/app.js", [b""], 0), ("/api/me", [b""], 0)]
    statuses, state = _run_limited(1, requests)
    assert statuses == [200, 200, 200]
    assert state["max"] == 3  # ping va statik fayllar chegaraga kirmaydi


def test_chegara_ilovaga_ulangan_va_havzadan_kichik():
    assert any(item.cls is main.ApiConcurrencyLimit for item in main.app.user_middleware)
    assert 5 <= main.API_CONCURRENCY <= 35
    assert main.API_CONCURRENCY <= main.DB_POOL_LIMIT - 5 or main.API_CONCURRENCY == 5
    # Chegara BodySizeLimit'dan ichkarida: tana o'qilishidan oldin hajm tekshiriladi
    order = [item.cls for item in main.app.user_middleware]  # tashqaridan ichkariga
    assert order.index(main.BodySizeLimit) < order.index(main.ApiConcurrencyLimit)
    assert order.index(main.AutosaveLoadShedding) < order.index(main.ApiConcurrencyLimit)
    assert client.get("/api/ping").status_code == 200


# ---------- Kanal obunasi: kesh va Telegram 429 ----------

def _telegram(statuses: dict, calls: list, busy: bool = False):
    original = main._ask_telegram_chat_member

    def fake(channel, tg_id):
        if tg_id == BOT_USER_ID:
            return {"status": "administrator"}
        calls.append((channel, tg_id))
        if busy:
            raise main.TelegramBusy("Too Many Requests: retry after 7", 7)
        return {"status": statuses.get(tg_id, "left")}

    main._ask_telegram_chat_member = fake
    return lambda: setattr(main, "_ask_telegram_chat_member", original)


def test_telegram_cheklasa_bot_admin_emas_demaydi():
    reset_database()
    register_teacher()
    calls = []
    restore = _telegram({}, calls)
    try:
        created = create_test(required_channel="@kanal")
    finally:
        restore()

    restore = _telegram({}, calls, busy=True)
    try:
        response = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(901))
    finally:
        restore()
    assert response.status_code == 503, response.text  # o'tkazib yuborilmaydi, lekin 424 ham emas
    assert "Telegram hozir band" in response.json()["detail"] and "7 soniya" in response.json()["detail"]
    assert "administrator" not in response.json()["detail"]
    assert response.headers.get("retry-after") == "7"


def test_telegram_429_javobi_telegrambusy_boladi():
    class FakeResponse:
        status_code = 429

        def json(self):
            return {"ok": False, "error_code": 429, "description": "Too Many Requests: retry after 5",
                    "parameters": {"retry_after": 5}}

    original = main.httpx.get
    main.httpx.get = lambda *args, **kwargs: FakeResponse()
    try:
        try:
            main._ask_telegram_chat_member("@kanal", 901)
            raise AssertionError("TelegramBusy kutilgandi")
        except main.TelegramBusy as error:
            assert error.retry_after == 5
        # Haqiqiy sozlama xatosi o'zgarmaydi — ChannelUnavailable
        FakeResponse.status_code = 400
        FakeResponse.json = lambda self: {"ok": False, "error_code": 400, "description": "Bad Request: chat not found"}
        try:
            main._ask_telegram_chat_member("@kanal", 901)
            raise AssertionError("ChannelUnavailable kutilgandi")
        except main.ChannelUnavailable:
            pass
    finally:
        main.httpx.get = original


def test_tasdiqlangan_obuna_eslab_qolinadi_obuna_emasi_eslanmaydi():
    reset_database()
    register_teacher()
    statuses, calls = {}, []
    restore = _telegram(statuses, calls)
    try:
        created = create_test(required_channel="@kanal")
        code = created["code"]
        # Obuna emas — har safar qayta so'raladi (endigina obuna bo'lgan o'quvchi to'xtab qolmasin)
        assert client.post(f"/api/tests/{code}/start", json={}, headers=as_user(901)).status_code == 451
        statuses[901] = "member"
        assert client.post(f"/api/tests/{code}/start", json={}, headers=as_user(901)).status_code == 200
        asked = len(calls)
        # Obuna tasdiqlangach — Telegram'ga boshqa so'rov ketmaydi (boshqa testda ham, kanal nomi katta harfda ham)
        other = create_test(required_channel="@KANAL")
        assert client.post(f"/api/tests/{code}/start", json={}, headers=as_user(901)).status_code == 200
        assert client.post(f"/api/tests/{other['code']}/start", json={}, headers=as_user(901)).status_code == 200
        assert len(calls) == asked, calls
    finally:
        restore()


def test_test_sahifasi_ochilganda_obuna_oldindan_tekshiriladi():
    reset_database()
    register_teacher()
    calls = []
    restore = _telegram({901: "member"}, calls)

    class NowPool:  # fon ipi o'rniga darhol bajaradi
        def submit(self, fn, *args):
            fn(*args)

    original_pool, original_flag, original_token = (main._subscription_prefetch_pool, main.SUBSCRIPTION_PREFETCH,
                                                    main.BOT_TOKEN)
    main._subscription_prefetch_pool, main.SUBSCRIPTION_PREFETCH = NowPool(), True
    main.BOT_TOKEN = main.BOT_TOKEN or f"{BOT_USER_ID}:test"
    try:
        created = create_test(required_channel="@kanal")
        assert client.get(f"/api/tests/{created['code']}", headers=as_user(901)).status_code == 200
        assert calls == [("@kanal", 901)]
        # Qayta ochilsa — keshdan; "Boshlash" ham Telegram'ga so'ramaydi
        client.get(f"/api/tests/{created['code']}", headers=as_user(901))
        assert client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(901)).status_code == 200
        assert calls == [("@kanal", 901)], calls
    finally:
        main._subscription_prefetch_pool, main.SUBSCRIPTION_PREFETCH = original_pool, original_flag
        main.BOT_TOKEN = original_token
        restore()


def test_obuna_kesh_2_soatdan_keyin_qayta_tekshiriladi():
    reset_database()
    register_teacher()
    calls = []
    restore = _telegram({901: "member"}, calls)
    try:
        created = create_test(required_channel="@kanal")
        code = created["code"]
        assert main.CHANNEL_MEMBER_CACHE_SECONDS == 2 * 3600
        assert client.post(f"/api/tests/{code}/start", json={}, headers=as_user(901)).status_code == 200
        assert len(calls) == 1
        # 2 soat o'tdi: kanaldan chiqqan bo'lishi mumkin — Telegram'dan qayta so'raladi
        key = ("@kanal", 901)
        main._channel_member_cache[key] -= main.CHANNEL_MEMBER_CACHE_SECONDS + 1
        assert not main._member_cached("@kanal", 901)
        assert main._is_subscribed("@kanal", main.SimpleNamespace(tg_id=901)) is True
        assert len(calls) == 2
    finally:
        restore()


# ---------- Yakunlash: o'qituvchi qatori band bo'lsa token navbatsiz, keyinroq yechiladi ----------

def test_oqituvchi_qatori_band_bolsa_yakunlash_kutmaydi():
    from types import SimpleNamespace

    charged = []
    original = main.add_credits
    main.add_credits = lambda teacher, delta: charged.append(delta)
    try:
        attempt = SimpleNamespace(credit_pending=False)
        busy = SimpleNamespace(scalar=lambda query: None)  # SKIP LOCKED: qator boshqa yakunlashda band
        main._charge_result_token(busy, SimpleNamespace(id=1), attempt)
        assert attempt.credit_pending is True and charged == []

        attempt = SimpleNamespace(credit_pending=False)
        free = SimpleNamespace(scalar=lambda query: 1)
        main._charge_result_token(free, SimpleNamespace(id=1), attempt)
        assert attempt.credit_pending is False and charged == [-1]  # odatdagi holat — darhol
    finally:
        main.add_credits = original


def test_kutilayotgan_tokenlar_bittada_yechiladi():
    from test_api import SessionLocal, credits_of
    from backend.database import Attempt

    reset_database()
    register_teacher()
    register_teacher(556, "Boshqa", "Ustoz")
    first, second = create_test(), create_test(tg_id=556)
    before_first, before_second = credits_of(555), credits_of(556)

    for index, tg_id in enumerate((901, 902, 903)):
        started = client.post(f"/api/tests/{first['code']}/start", json={}, headers=as_user(tg_id)).json()
        client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {}}, headers=as_user(tg_id))
    started = client.post(f"/api/tests/{second['code']}/start", json={}, headers=as_user(904)).json()
    client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {}}, headers=as_user(904))
    # SQLite'da qator hech qachon band emas — token darhol yechilgan (odatdagi yo'l)
    assert credits_of(555) == before_first - 3 and credits_of(556) == before_second - 1

    # Yuklama paytidagidek: uchta natija belgi bilan kutmoqda deb olamiz
    with SessionLocal() as session:
        attempts = session.query(Attempt).order_by(Attempt.id).all()
        for attempt in attempts:
            attempt.credit_pending = True
        session.commit()

    assert main._flush_pending_credits() == 4
    assert credits_of(555) == before_first - 6 and credits_of(556) == before_second - 2
    with SessionLocal() as session:
        assert session.query(Attempt).filter(Attempt.credit_pending.is_(True)).count() == 0
    assert main._flush_pending_credits() == 0  # ikkinchi marta hech narsa yechilmaydi
