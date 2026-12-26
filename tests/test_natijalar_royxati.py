"""O'qituvchiga onlayn test natijalari bitta umumiy ro'yxat bo'lib boradi: yangisi yuboriladi, eskisi o'chiriladi."""

import json
import time

import pytest
from test_api import SessionLocal, as_user, client, create_test, main, register_teacher, reset_database

ALL_CORRECT = {"1": "B", "2": "C", "3": "A,C", "4": r"2\sqrt{3}"}


class FakeTelegram:
    """Chatni taqlid qiladi: yuborish, o'chirish va tahrirlash so'rovlari."""

    def __init__(self):
        self.chat: dict[int, str] = {}
        self.sent = 0
        self.undeletable: set[int] = set()
        self.fail_send = False

    def post(self, url, json=None, **_):
        method = url.rsplit("/", 1)[1]
        if method == "sendMessage":
            if self.fail_send:
                return main.httpx.Response(403, json={"ok": False})
            self.sent += 1
            self.chat[self.sent] = json["text"]
            return main.httpx.Response(200, json={"ok": True, "result": {"message_id": self.sent}})
        if method == "deleteMessage":
            if json["message_id"] in self.undeletable:
                return main.httpx.Response(400, json={"ok": False, "description": "message can't be deleted"})
            self.chat.pop(json["message_id"], None)
        elif method == "editMessageText":
            self.chat[json["message_id"]] = json["text"]
        return main.httpx.Response(200, json={"ok": True, "result": True})


@pytest.fixture
def telegram(monkeypatch):
    fake = FakeTelegram()
    monkeypatch.setattr(main.httpx, "post", fake.post)
    monkeypatch.setattr(main, "NOTICE_BATCH_WINDOW", 0.05)
    monkeypatch.setattr(main, "NOTICE_CHAT_INTERVAL", 0.0)
    reset_database()
    register_teacher()
    # Oldingi testlardan navbatda qolgan xabarlar tugasin — belgi xabar yetsa, navbat bo'sh
    main._send_result_notice((999, "navbat bo'sh"))
    _wait(lambda: "navbat bo'sh" in fake.chat.values(), seconds=90)
    fake.chat.clear()
    fake.sent = 0
    yield fake
    time.sleep(0.2)  # navbatdagi ish tugasin — keyingi testga o'tib ketmasin


def _wait(condition, seconds: float = 10):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if condition():
            return
        time.sleep(0.02)
    raise AssertionError("kutilgan holat bo'lmadi")


def _finish(code: str, tg_id: int, name: str, answers: dict) -> None:
    client.post("/api/me/name", json={"first_name": name, "last_name": "Karimov"}, headers=as_user(tg_id))
    started = client.post(f"/api/tests/{code}/start", json={}, headers=as_user(tg_id)).json()
    response = client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": answers},
                           headers=as_user(tg_id))
    assert response.status_code == 200, response.text


def _only(telegram) -> str:
    assert len(telegram.chat) == 1, telegram.chat
    return next(iter(telegram.chat.values()))


@pytest.mark.parametrize("test_type", ["boshlangich", "rash"])
def test_royxat_yangilanadi_eskisi_ochiriladi_va_baland_ball_tepada(telegram, test_type):
    code = create_test(test_type=test_type)["code"]
    _finish(code, 901, "Past", {"1": "B"})
    _wait(lambda: telegram.sent == 1)
    assert "Past Karimov — 1/4 (25%)" in _only(telegram)

    _finish(code, 902, "Baland", ALL_CORRECT)
    _wait(lambda: telegram.sent == 2 and len(telegram.chat) == 1)
    _finish(code, 903, "Orta", {"1": "B", "2": "C"})
    _wait(lambda: telegram.sent == 3 and len(telegram.chat) == 1)

    text = _only(telegram)
    assert "Topshirdi: 3 ta" in text and code in text, text
    lines = [line for line in text.split("\n") if "Karimov" in line]
    assert [line.split(" Karimov")[0] for line in lines] == ["1. Baland", "2. Orta", "3. Past"], text
    assert all(("ball" in line) == (test_type == "rash") for line in lines), text


def test_har_testning_royxati_alohida(telegram):
    first, second = create_test(title="Birinchi")["code"], create_test(title="Ikkinchi")["code"]
    _finish(first, 901, "Ali", ALL_CORRECT)
    _wait(lambda: telegram.sent == 1)
    _finish(second, 901, "Ali", ALL_CORRECT)
    _wait(lambda: telegram.sent == 2)
    time.sleep(0.2)
    assert len(telegram.chat) == 2, telegram.chat


def test_48_soatdan_eski_xabar_ochmasa_izohga_almashadi(telegram):
    code = create_test()["code"]
    _finish(code, 901, "Ali", ALL_CORRECT)
    _wait(lambda: telegram.sent == 1)
    telegram.undeletable.add(1)
    _finish(code, 902, "Vali", {"1": "B"})
    _wait(lambda: telegram.sent == 2 and "Ali" not in telegram.chat[1])
    assert "eskirgan" in telegram.chat[1] and "Ali" in telegram.chat[2] and "Vali" in telegram.chat[2]


def test_yangi_royxat_yetmasa_eskisi_qoladi(telegram):
    code = create_test()["code"]
    _finish(code, 901, "Ali", ALL_CORRECT)
    _wait(lambda: telegram.sent == 1)
    telegram.fail_send = True
    _finish(code, 902, "Vali", {"1": "B"})
    time.sleep(0.5)
    assert "Ali" in _only(telegram)
    telegram.fail_send = False
    _finish(code, 903, "Gani", {"1": "B"})
    _wait(lambda: telegram.sent == 2 and len(telegram.chat) == 1)
    assert all(name in _only(telegram) for name in ("Ali", "Vali", "Gani"))


def test_uzun_royxat_bolinadi_va_hammasi_almashtiriladi(telegram):
    from backend.database import Attempt, Test

    created = create_test()
    with SessionLocal() as session:
        for index in range(150):
            session.add(Attempt(test_id=created["id"], offline_name=f"O'quvchi {index:03d} " + "x" * 40,
                                status="done", correct=1, wrong=3, percent=25))
        session.commit()
    _finish(created["code"], 901, "Ali", ALL_CORRECT)
    _wait(lambda: telegram.sent >= 3)
    time.sleep(0.3)
    parts = telegram.sent
    assert all(len(text) <= 4096 for text in telegram.chat.values())
    assert sum(text.count("O'quvchi ") for text in telegram.chat.values()) == 150

    _finish(created["code"], 902, "Vali", ALL_CORRECT)
    _wait(lambda: telegram.sent == parts * 2 and len(telegram.chat) == parts)
    with SessionLocal() as session:
        saved = json.loads(session.get(Test, created["id"]).results_messages)
    assert saved == {"chat": 555, "ids": sorted(telegram.chat)}
