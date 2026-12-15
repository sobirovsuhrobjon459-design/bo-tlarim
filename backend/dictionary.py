"""
Inglizcha so'zning tarjimasi (o'zbekcha) va izohlari — Reading matnidagi so'zlar va o'quvchining so'z banki uchun.

Asosiy yo'l: o'qituvchi Reading topshirig'ini yaratganda matndagi BARCHA so'zlar fonda bir marta tarjima qilinadi
(Google Translate'ga bir nechta so'rov bilan, guruhlab) va izohlari olinadi, natija bazaga (WordLookup) yoziladi.
O'quvchi so'zga bosganda tarjima topshiriq bilan birga kelgan tayyor lug'atdan chiqadi — tashqi xizmatga so'rov
ketmaydi. Keshda yo'q so'z (masalan, fon ishi hali tugamagan) bo'lsa — o'sha so'z bir marta so'raladi va keshlanadi.

Tarjima — Google Translate:
  GOOGLE_TRANSLATE_API_KEY bo'lsa — rasmiy Cloud Translation API (v2). Kalit console.cloud.google.com da
  «Cloud Translation API» yoqilib, «Credentials → API key» orqali olinadi (oyiga 500 000 belgi bepul).
  Kalit bo'lmasa — Google'ning ochiq (norasmiy) manzili. U ishlaydi, lekin server IP'sidan ko'p so'ralsa
  Google vaqtincha to'xtatib qo'yishi mumkin — doimiy ish uchun kalit qo'yish tavsiya qilinadi.
Izohlar (definitions, talaffuz) — dictionaryapi.dev (bepul, kalitsiz).

Funksiyalar xatoda None qaytaradi (keyinroq qayta so'raladi), «topilmadi» bo'lsa — bo'sh natija (keshlanadi).
"""

from __future__ import annotations

import logging
import os
import re
import time

import httpx

log = logging.getLogger(__name__)

WORD_RE = re.compile(r"^[a-z][a-z'\-]{0,39}$")
TOKEN_RE = re.compile(r"[A-Za-z][A-Za-z'’]*(?:-[A-Za-z]+)*")
TIMEOUT = httpx.Timeout(8.0, connect=4.0)
MAX_DEFINITIONS = 6
MAX_TEXT_WORDS = 800  # bitta matndan oldindan tarjima qilinadigan noyob so'zlar chegarasi
BATCH = 100  # bitta Google so'rovidagi so'zlar


def normalize_word(raw: str) -> str:
    """«Running,» → «running». Inglizcha so'z bo'lmasa — bo'sh satr."""

    word = (raw or "").strip().lower().replace("’", "'").replace("‘", "'")
    word = re.sub(r"^[^a-z]+|[^a-z]+$", "", word)
    if word.endswith("'s"):
        word = word[:-2]
    return word if WORD_RE.match(word) else ""


def text_words(text: str) -> list[str]:
    """Matndagi noyob so'zlar (kichik harf, uchrash tartibida)."""

    seen: dict[str, None] = {}
    for token in TOKEN_RE.findall(text or ""):
        word = normalize_word(token)
        if word and word not in seen:
            seen[word] = None
            if len(seen) >= MAX_TEXT_WORDS:
                break
    return list(seen)


def _clean(word: str, translation: str) -> str:
    translation = (translation or "").strip()
    # Tarjima so'zning o'zi bo'lsa (Google tanimagan, masalan o'zbekcha so'z) — tarjima yo'q
    return "" if translation.lower() == word else translation[:300]


def _google_official(words: list[str], key: str) -> list[str]:
    response = httpx.post(
        "https://translation.googleapis.com/language/translate/v2",
        params={"key": key},
        data={"q": words, "source": "en", "target": "uz", "format": "text"},
        timeout=TIMEOUT,
    )
    response.raise_for_status()
    items = response.json().get("data", {}).get("translations", [])
    if len(items) != len(words):
        raise ValueError("javoblar soni mos emas")
    return [item.get("translatedText") or "" for item in items]


def _google_free(text: str, with_alternatives: bool) -> tuple[str, list[str]]:
    response = httpx.get(
        "https://translate.googleapis.com/translate_a/single",
        params={"client": "gtx", "sl": "en", "tl": "uz", "dt": ["t", "bd"] if with_alternatives else ["t"], "q": text},
        timeout=TIMEOUT,
        follow_redirects=False,
    )
    response.raise_for_status()
    data = response.json()
    main = "".join(part[0] for part in (data[0] or []) if part and part[0])
    alternatives: list[str] = []
    if with_alternatives:
        for group in (data[1] if len(data) > 1 and data[1] else []):
            for item in (group[1] if len(group) > 1 else [])[:4]:
                if isinstance(item, str):
                    alternatives.append(item)
    return main, alternatives


def translate_many(words: list[str]) -> dict[str, str]:
    """{so'z: tarjima} — guruhlab. Xato bo'lgan guruh natijaga kirmaydi (keyin qayta so'raladi)."""

    key = os.getenv("GOOGLE_TRANSLATE_API_KEY", "").strip()
    result: dict[str, str] = {}
    for start in range(0, len(words), BATCH):
        chunk = words[start:start + BATCH]
        try:
            if key:
                translated = _google_official(chunk, key)
            else:
                # Ochiq manzil: har so'z alohida qatorda — javob ham qatorma-qator keladi
                main, _ = _google_free("\n".join(chunk), with_alternatives=False)
                translated = main.split("\n")
                if len(translated) != len(chunk):
                    raise ValueError("qatorlar soni mos emas")
        except (httpx.HTTPError, ValueError, IndexError, TypeError) as error:
            log.warning("Google Translate (guruh, %d so'z) ishlamadi: %s", len(chunk), error)
            continue
        for word, translation in zip(chunk, translated):
            result[word] = _clean(word, translation)
    return result


def translate(word: str) -> tuple[str, list[str]] | None:
    """Bitta so'z: (tarjima, muqobillar). Xato — None."""

    key = os.getenv("GOOGLE_TRANSLATE_API_KEY", "").strip()
    main, alternatives, ok = "", [], False
    if key:
        try:
            main, ok = _google_official([word], key)[0], True
        except (httpx.HTTPError, ValueError) as error:
            log.warning("Google Translate (kalit) ishlamadi: %s", error)
    try:
        free_main, alternatives = _google_free(word, with_alternatives=True)
        main, ok = main or free_main, True
    except (httpx.HTTPError, ValueError, IndexError, TypeError) as error:
        log.info("Google Translate (ochiq) ishlamadi: %s", error)
    if not ok:
        return None
    main = _clean(word, main)
    seen = {main.lower(), word}
    unique = []
    for item in alternatives:
        if item.lower() not in seen:
            seen.add(item.lower())
            unique.append(item)
    return main, unique[:6]


def define(word: str) -> tuple[str, list[dict]] | None:
    """(talaffuz, izohlar [{pos, definition, example}]). Lug'atda yo'q — ("", []); xato — None."""

    try:
        response = httpx.get(f"https://api.dictionaryapi.dev/api/v2/entries/en/{word}", timeout=TIMEOUT)
        if response.status_code == 404:
            return "", []
        response.raise_for_status()
        entries = response.json()
    except (httpx.HTTPError, ValueError) as error:
        log.info("Lug'at (dictionaryapi.dev) ishlamadi: %s", error)
        return None
    phonetic = ""
    definitions: list[dict] = []
    for entry in entries if isinstance(entries, list) else []:
        phonetic = phonetic or entry.get("phonetic") or next(
            (item.get("text") for item in entry.get("phonetics", []) if item.get("text")), "")
        for meaning in entry.get("meanings", []):
            for item in meaning.get("definitions", [])[:2]:
                if len(definitions) >= MAX_DEFINITIONS:
                    break
                definitions.append({
                    "pos": (meaning.get("partOfSpeech") or "")[:20],
                    "definition": (item.get("definition") or "")[:400],
                    "example": (item.get("example") or "")[:300],
                })
    return phonetic[:80], definitions


def define_many(words: list[str], pause: float = 0.15) -> dict[str, tuple[str, list[dict]]]:
    """Izohlar ketma-ket (lug'at xizmati guruh so'rovini bilmaydi). Xato bo'lganlar natijaga kirmaydi."""

    result = {}
    failures = 0
    for word in words:
        found = define(word)
        if found is None:
            failures += 1
            if failures >= 5:  # xizmat ishlamayapti — qolganlari keyin, o'quvchi bosganda
                break
            continue
        result[word] = found
        time.sleep(pause)
    return result


# ---------- Gemini: bitta so'rovda tarjima ham, izoh ham ----------

GEMINI_CHUNK = 120
GEMINI_PROMPT = (
    "You build a glossary for Uzbek school pupils reading an English text. For EVERY word in the list return: "
    "uz — its most common Uzbek (Latin script) translation in the given text context, 1–4 words; "
    "alt — up to 3 other Uzbek meanings; pos — part of speech in English (noun, verb, adjective …); "
    "def — a short simple English definition (learner dictionary style); example — a short English example "
    "sentence; ipa — IPA transcription like /ˈwɜːrd/. If a word is not English (for example an Uzbek word), "
    "return it with all other fields empty. Keep the words exactly as given."
)
GEMINI_SCHEMA = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "word": {"type": "string"}, "uz": {"type": "string"}, "alt": {"type": "array", "items": {"type": "string"}},
            "pos": {"type": "string"}, "def": {"type": "string"}, "example": {"type": "string"}, "ipa": {"type": "string"},
        },
        "required": ["word", "uz", "pos", "def"],
    },
}


def gemini_glossary(words: list[str], context: str = "") -> dict[str, dict]:
    """{so'z: {translation, alternatives, phonetic, definitions}} — GEMINI_API_KEY bo'lsa. Xato bo'lgan qism tashlanadi."""

    if not os.getenv("GEMINI_API_KEY") or not words:
        return {}
    import json

    from .ai_reader import GEMINI_MODEL, GEMINI_URL, AIReadError, _gemini_call, _gemini_error

    headers = {"x-goog-api-key": os.getenv("GEMINI_API_KEY", ""), "Content-Type": "application/json"}
    result: dict[str, dict] = {}
    for start in range(0, len(words), GEMINI_CHUNK):
        chunk = words[start:start + GEMINI_CHUNK]
        body = {
            "systemInstruction": {"parts": [{"text": GEMINI_PROMPT}]},
            "contents": [{"role": "user", "parts": [{"text": (
                f"Text (for context):\n{context[:6000]}\n\nWords:\n" + "\n".join(chunk))}]}],
            "generationConfig": {"responseMimeType": "application/json", "responseJsonSchema": GEMINI_SCHEMA,
                                 "maxOutputTokens": 32768},
        }
        try:
            response, _ = _gemini_call(GEMINI_URL.format(model=GEMINI_MODEL), body, headers)
            if response.status_code != 200:
                log.warning("Gemini lug'ati ishlamadi (%s): %s", response.status_code, _gemini_error(response))
                continue
            parts = response.json()["candidates"][0]["content"]["parts"]
            items = json.loads("".join(part.get("text", "") for part in parts if not part.get("thought")))
        except (AIReadError, KeyError, IndexError, ValueError, TypeError) as error:
            log.warning("Gemini lug'ati ishlamadi: %s", error)
            continue
        wanted = set(chunk)
        for item in items if isinstance(items, list) else []:
            word = normalize_word(str(item.get("word", "")))
            if word not in wanted:
                continue
            definition = str(item.get("def") or "").strip()[:400]
            result[word] = {
                "translation": _clean(word, str(item.get("uz") or "")),
                "alternatives": [str(alt)[:80] for alt in (item.get("alt") or [])][:3],
                "phonetic": str(item.get("ipa") or "")[:80],
                "definitions": [{"pos": str(item.get("pos") or "")[:20], "definition": definition,
                                 "example": str(item.get("example") or "")[:300]}] if definition else [],
            }
    return result
