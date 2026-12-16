"""Bosh sahifa bannerlari: admin qo'shadi, o'quvchi/o'qituvchi rejimiga va muddatga qarab chiqadi."""

from datetime import timedelta

from test_api import as_user, client, create_test, register_teacher, reset_database, utcnow

ADMIN = as_user(4242)
PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


def _banner(**extra) -> dict:
    body = {"title": "Yangilik", "action": "none", "audience": "all", **extra}
    response = client.post("/api/admin/banners", headers=ADMIN, json=body)
    assert response.status_code == 200, response.text
    return response.json()


def _titles(mode: str, tg_id: int = 901) -> list[str]:
    response = client.get(f"/api/banners?mode={mode}", headers=as_user(tg_id))
    assert response.status_code == 200, response.text
    return [banner["title"] for banner in response.json()["banners"]]


def test_banner_rejim_va_muddat_boyicha_chiqadi():
    reset_database()
    now = utcnow()
    _banner(title="Hammaga")
    _banner(title="O'quvchiga", audience="pupil")
    _banner(title="Ustozga", audience="teacher", action="pro")
    _banner(title="O'chiq", enabled=False)
    _banner(title="Hali erta", starts_at=(now + timedelta(days=1)).isoformat() + "Z")
    _banner(title="Tugagan", ends_at=(now - timedelta(hours=1)).isoformat() + "Z")

    assert _titles("pupil") == ["Hammaga", "O'quvchiga"]
    assert _titles("teacher") == ["Hammaga", "Ustozga"]

    # Oddiy foydalanuvchi admin ro'yxatini ko'ra olmaydi va qo'sha olmaydi
    assert client.get("/api/admin/banners", headers=as_user(901)).status_code == 403
    assert client.post("/api/admin/banners", headers=as_user(901), json={"title": "x"}).status_code == 403
    assert len(client.get("/api/admin/banners", headers=ADMIN).json()["banners"]) == 6


def test_banner_tartibi_tahrirlash_va_ochirish():
    reset_database()
    first, second = _banner(title="Birinchi"), _banner(title="Ikkinchi")
    assert _titles("pupil") == ["Birinchi", "Ikkinchi"]

    ordered = client.post("/api/admin/banners/order", headers=ADMIN, json={"ids": [second["id"], first["id"]]})
    assert ordered.status_code == 200
    assert _titles("pupil") == ["Ikkinchi", "Birinchi"]

    edited = client.put(f"/api/admin/banners/{first['id']}", headers=ADMIN, json={
        "title": "Havola", "action": "link", "action_value": "https://t.me/chittak", "audience": "all",
    })
    assert edited.status_code == 200, edited.text
    assert edited.json()["action_value"] == "https://t.me/chittak"

    assert client.delete(f"/api/admin/banners/{second['id']}", headers=ADMIN).status_code == 200
    assert _titles("pupil") == ["Havola"]


def test_banner_notogri_qiymatlar_rad_etiladi():
    reset_database()
    bad = [
        {"title": "x", "action": "link", "action_value": "javascript:alert(1)"},
        {"title": "x", "action": "test", "action_value": ""},
        {"title": "x", "action": "boshqa"},
        {"title": "x", "audience": "hamma"},
        {"title": "x", "image": "data:text/html;base64,PGI+"},
    ]
    for body in bad:
        response = client.post("/api/admin/banners", headers=ADMIN, json=body)
        assert response.status_code == 422, body


def test_banner_rasmi_alohida_manzildan_keshlanib_beriladi():
    reset_database()
    banner = _banner(title="Rasmli", image=PNG)
    url = banner["image_url"]
    assert url.startswith(f"/api/banners/{banner['id']}/image?v=")

    image = client.get(url)  # ochiq: <img> header yubora olmaydi
    assert image.status_code == 200
    assert image.headers["content-type"] == "image/png"
    assert "max-age" in image.headers["cache-control"]
    assert image.content.startswith(b"\x89PNG")

    # Bosh sahifa ro'yxatida rasmning o'zi emas, faqat manzili bor
    listed = client.get("/api/banners?mode=pupil", headers=as_user(901)).json()["banners"][0]
    assert listed["image_url"] == url and "image" not in listed

    # "" — rasm olib tashlanadi, fon rangi qoladi
    client.put(f"/api/admin/banners/{banner['id']}", headers=ADMIN, json={"title": "Rasmli", "image": "", "color": "purple"})
    assert client.get(url).status_code == 404


def test_jonli_test_bannerida_sanoq_malumoti():
    reset_database()
    register_teacher()
    start = utcnow() + timedelta(hours=2)
    live = create_test(
        live=True,
        start_time=start.replace(microsecond=0).isoformat(),
        end_time=(start + timedelta(hours=1)).replace(microsecond=0).isoformat(),
    )
    _banner(title="Jonli", action="test", action_value=live["code"].lower())
    listed = client.get("/api/banners?mode=pupil", headers=as_user(901)).json()["banners"][0]
    assert listed["action_value"] == live["code"]  # kod katta harfga o'tadi
    assert listed["live"]["start_time"]
