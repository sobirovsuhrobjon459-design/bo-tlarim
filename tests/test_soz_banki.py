"""So'z banki: Reading matni oldindan tarjima qilinadi, o'quvchi so'zni bankiga qo'shadi va mashq qiladi."""

from test_api import as_user, client, main
from test_assignments import _setup

GLOSSARY = {
    "brother": {"translation": "aka", "alternatives": ["uka"], "phonetic": "/ˈbrʌðər/",
                "definitions": [{"pos": "noun", "definition": "a boy who has the same parents as you", "example": ""}]},
    "name": {"translation": "ism", "alternatives": [], "phonetic": "", "definitions": []},
}


def _fake_services(calls):
    def gemini(words, context=""):
        calls.append(("gemini", tuple(words)))
        return {word: GLOSSARY.get(word, {"translation": "", "alternatives": [], "phonetic": "", "definitions": []})
                for word in words}

    def translate(word):
        calls.append(("translate", word))
        return ("olma", []) if word == "apple" else None

    def define(word):
        calls.append(("define", word))
        return ("/ˈæpəl/", [{"pos": "noun", "definition": "a round fruit", "example": ""}]) if word == "apple" else None

    return {"gemini_glossary": gemini, "translate": translate, "define": define}


def test_reading_lugati_oldindan_tayyorlanadi_va_soz_banki():
    cid, pupil = _setup()
    calls = []
    originals = {name: getattr(main.dictionary, name) for name in ("gemini_glossary", "translate", "define")}
    old_queue, old_flag = main._queue_reading_glossary, main.READING_GLOSSARY_PREFETCH
    for name, fake in _fake_services(calls).items():
        setattr(main.dictionary, name, fake)
    main.READING_GLOSSARY_PREFETCH = True
    main._queue_reading_glossary = main._build_assignment_glossary  # fon ipi o'rniga darhol
    try:
        reading = client.post(f"/api/classes/{cid}/assignments", headers=as_user(702), json={
            "kind": "reading", "subject": "Ingliz tili", "title": "My family",
            "body": "I have a brother. His name is Tom. My brother's name…",
            "questions": [{"text": "Who is Tom?", "options": ["Father", "Brother"], "answer": 1}]}).json()
        # Matndagi noyob so'zlar bitta so'rovda tarjima qilindi
        assert [call for call in calls if call[0] == "gemini"] == [
            ("gemini", ("i", "have", "a", "brother", "his", "name", "is", "tom", "my"))]

        # O'quvchi topshiriqni ochganda lug'at tayyor keladi (tarjimasiz so'zlar kirmaydi)
        view = client.get(f"/api/pupil/assignments/{reading['id']}", headers=pupil).json()
        assert set(view["glossary"]) == {"brother", "name"}
        assert view["glossary"]["brother"]["translation"] == "aka"

        # Bosilgan so'z keshdan — tashqi xizmatga so'rov ketmaydi
        calls.clear()
        looked = client.get("/api/pupil/words/lookup", params={"word": "Brother's"}, headers=pupil).json()
        assert looked["word"] == "brother" and looked["saved_id"] is None and calls == []
        # Keshda yo'q so'z — bir marta so'raladi, keyin keshdan
        assert client.get("/api/pupil/words/lookup", params={"word": "apple"}, headers=pupil).json()["translation"] == "olma"
        client.get("/api/pupil/words/lookup", params={"word": "apple"}, headers=pupil)
        assert calls == [("translate", "apple"), ("define", "apple")]
        # «Topilmadi» deb keshlangan (o'zbekcha) so'z va xizmat ishlamagan so'z
        assert client.get("/api/pupil/words/lookup", params={"word": "have"}, headers=pupil).status_code == 404
        assert client.get("/api/pupil/words/lookup", params={"word": "zzz"}, headers=pupil).status_code == 503
        assert client.get("/api/pupil/words/lookup", params={"word": "123"}, headers=pupil).status_code == 422

        # So'z bankiga qo'shish (ikki marta qo'shsa — bitta), ro'yxat, mashq
        added = client.post("/api/pupil/words", json={"word": "Brother", "assignment_id": reading["id"]}, headers=pupil).json()
        again = client.post("/api/pupil/words", json={"word": "brother"}, headers=pupil).json()
        assert added["id"] == again["id"] and added["translation"] == "aka"
        client.post("/api/pupil/words", json={"word": "apple"}, headers=pupil)
        bank = client.get("/api/pupil/words", headers=pupil).json()
        assert [item["word"] for item in bank["words"]] == ["apple", "brother"]
        assert bank["words"][1]["definitions"][0]["definition"].startswith("a boy")
        assert client.get("/api/pupil/me", headers=pupil).json()["word_count"] == 2
        assert client.get("/api/pupil/words/lookup", params={"word": "brother"}, headers=pupil).json()["saved_id"] == added["id"]

        for _ in range(4):
            result = client.post(f"/api/pupil/words/{added['id']}/review", json={"correct": True}, headers=pupil).json()
        assert result["box"] == 4 and result["learned"]
        assert client.get("/api/pupil/words", headers=pupil).json()["learned"] == 1
        result = client.post(f"/api/pupil/words/{added['id']}/review", json={"correct": False}, headers=pupil).json()
        assert result["box"] == 0 and not result["learned"]

        assert client.delete(f"/api/pupil/words/{added['id']}", headers=pupil).json()["ok"]
        assert [item["word"] for item in client.get("/api/pupil/words", headers=pupil).json()["words"]] == ["apple"]
        assert client.delete(f"/api/pupil/words/{added['id']}", headers=pupil).status_code == 404
    finally:
        for name, original in originals.items():
            setattr(main.dictionary, name, original)
        main._queue_reading_glossary, main.READING_GLOSSARY_PREFETCH = old_queue, old_flag


def test_soz_ajratish():
    words = main.dictionary.text_words("Hello, world! It's a well-known fact: HELLO again. O'zbek 123")
    assert words == ["hello", "world", "it", "a", "well-known", "fact", "again", "o'zbek"]
    assert main.dictionary.normalize_word("“Running,”") == "running"
    assert main.dictionary.normalize_word("Tom’s") == "tom"
