"""Natija kartasi: o'quvchi yakunlangan test natijasini rasm qilib saqlaydi yoki bot orqali oladi."""

import io

from test_api import SessionLocal, _capture_result_notices, as_user, client, create_test, main, register_teacher, \
    reset_database


def _finished(code: str, tg_id: int, answers: dict) -> int:
    started = client.post(f"/api/tests/{code}/start", json={}, headers=as_user(tg_id)).json()
    client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": answers}, headers=as_user(tg_id))
    return started["attempt_id"]


def test_natija_kartasi_rasmi_va_botga_yuborish():
    from PIL import Image

    from backend.database import Test

    reset_database()
    register_teacher()
    created = create_test(title="Jonli test №11 — juda uzun nom bilan sinab ko'ramiz")
    sent, restore = _capture_result_notices()
    try:
        mine = _finished(created["code"], 901, {"1": "B"})
        _finished(created["code"], 902, {"1": "A"})
    finally:
        restore()
    url = f"/api/me/attempts/{mine}/card"

    # Test yopilmaguncha karta yo'q, boshqa odam ham ololmaydi
    assert client.get(url, headers=as_user(901)).status_code == 403
    with SessionLocal() as session:
        session.get(Test, created["id"]).status = "closed"
        session.commit()
    assert client.get(url, headers=as_user(902)).status_code == 404

    for size, expected in main.RESULT_CARD_SIZES.items():
        for flags in ("", "&name=false&rank=false"):
            response = client.get(f"{url}?size={size}{flags}", headers=as_user(901))
            assert response.status_code == 200 and response.headers["content-type"] == "image/png"
            assert Image.open(io.BytesIO(response.content)).size == expected

    photos = []
    original = main._send_photo_to_telegram
    main._send_photo_to_telegram = lambda chat_id, name, data, caption="": photos.append((chat_id, data[:8], caption))
    try:
        response = client.post(f"{url}/send", json={"size": "story", "name": False}, headers=as_user(901))
    finally:
        main._send_photo_to_telegram = original
    assert response.status_code == 200, response.text
    assert photos and photos[0][0] == 901 and photos[0][1] == b"\x89PNG\r\n\x1a\n" and "chittak.uz" in photos[0][2]
