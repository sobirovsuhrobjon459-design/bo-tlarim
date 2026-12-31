"""Maxfiylik siyosati haqiqiy holatga mos: server, AI xizmatlari va saqlash qoidalari."""

from test_api import client


def test_maxfiylik_matni_haqiqatga_mos():
    from backend import main

    page = client.get("/maxfiylik")
    assert page.status_code == 200
    text = page.text

    # Server Oracle'da (deploy-oracle.yml); eski Render va Cloudflare yozuvlari qolmagan
    assert "Oracle Cloud" in text and "Frankfurt" in text
    assert "Render" not in text and "Cloudflare" not in text
    assert "Payme" in text and "Click" not in text  # Click ishlatilmaydi
    # AI: titul kataklari — Gemini, esse va yozma ishlar — Claude, so'zlar tarjimasi — tashqi lug'atlar
    for name in ("Google Gemini", "Anthropic Claude", "«AI ustoz»", "dictionaryapi.dev"):
        assert name in text, name
    # Zaxira nusxa Telegram'ga ketishi va parol kuratorga ko'rinishi yashirilmaydi
    assert "zaxira nusxasi" in text and "login va parolini" in text
    assert f"{main.TEST_LIFETIME.days} kun" in text and main.PRIVACY_EDITED in text
    assert "{" not in text.split("<main>")[1]  # f-string o'zgaruvchisi matnda ochiq qolmagan
