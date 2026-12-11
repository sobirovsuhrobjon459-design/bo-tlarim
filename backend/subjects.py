"""
Fanlar "pasporti" — Milliy sertifikat (UZBMB) test tuzilishi, BITTA joyda.

Manba: uzbmb.uz/page/fanlar — har bir fanning rasmiy test spetsifikatsiyasi
(Matematika, Fizika, Tarix — 2024; Kimyo, Biologiya, Geografiya — 2025;
Rus tili, Ona tili va adabiyot — 2024). Spetsifikatsiya o'zgarsa, faqat shu fayl yangilanadi —
server (bo'limlar, natijalar, PDF, sertifikat) ham, ilova (test yaratish
shabloni, klaviatura) ham shu yerdan o'qiydi.

Maydonlar:
  tests     — variantli savollar soni (1..tests)
  options   — boshqacha variantli savollar: {savol: variantlar soni}
              (33–35 — moslashtirish topshiriqlari, A–F)
  written   — yozma (ochiq) savollar soni, tests dan keyin raqamlanadi
  parts     — har bir yozma savol nechta bandli (2 — a va b)
  part_overrides — boshqacha bandli yozma savollar: {savol: bandlar soni}
              (Kimyo, Biologiya 41–43 — yozma ish, 3–7 band; o'qituvchi [−]/[+] bilan o'zgartiradi)
  fixed_parts — qismlari boshqacha, lekin o'zgarmaydigan yozma savollar: {savol: qismlar soni}
              (Ona tili 36–39 — bitta javob, 40–44 — a va b)
  duration  — daqiqa
  keyboard  — yozma javob klaviaturasi: "math" (√, kasr, π) yoki "text" (oddiy harflar)
  sections  — bo'limlar: (nomi, "savollar") — None bo'lsa "qolgan barcha savollar"
  essay     — esse (oxirgi savol) maksimal bali; o'qituvchi yoki AI baholaydi
              (Ona tili: 12 mezon × 0–2 = 24 ball, UZBMB baholash mezoni)
  note      — test yaratishda ko'rinadigan izoh

Yozma ish (Kimyo, Biologiya 41–43) — har bandning YAKUNIY javobi o'qituvchi
kalitiga solishtiriladi; Rasch'da har band alohida baholanadi (qisman ball).
Rus tili 45 (insho) — matn, kalit bilan solishtirib bo'lmaydi, testga kirmaydi.
Ona tili 45 (esse) — 0–24 ball (o'qituvchi yoki AI), umumiy natijada 0–75 ga o'giriladi (ball / 24 × 75);
umumiy ball = (1–44 Rasch balli + esse 0–75) / 2.
"""

import re

MATCHING = {33: 6, 34: 6, 35: 6}  # moslashtirish topshiriqlari — A–F

SUBJECTS: dict[str, dict] = {
    "Matematika": {
        "tests": 35, "options": MATCHING, "written": 10, "parts": 2, "duration": 150, "keyboard": "math",
        "sections": [("Algebra", None), ("Geometriya", "24-30, 33-35, 41-44")],
        "note": "Matematika: 35 ta test (33–35 — A–F), 10 ta yozma (a, b). Bo'limlar: Algebra, Geometriya",
    },
    "Fizika": {
        "tests": 35, "options": MATCHING, "written": 10, "parts": 2, "duration": 150, "keyboard": "math",
        "sections": [
            ("Mexanika", "1-10, 36-38"),
            ("Molekulyar fizika", "11-15, 39-40"),
            ("Elektr va magnitizm", "16-25, 41-42"),
            ("Optika", "26-28, 43-44"),
            ("Atom va yadro fizikasi", "29-31, 45"),
            ("Mantiqiy va aralash", "32-35"),
        ],
        "note": "Fizika: 35 ta test (33–35 — moslashtirish, A–F), 10 ta yozma (a, b), 150 daqiqa",
    },
    "Kimyo": {
        "tests": 35, "options": MATCHING, "written": 8, "parts": 1, "duration": 180, "keyboard": "math",
        # Spetsifikatsiya (2025): 41 — 3–5 band, 42 — 3, 4 yoki 7 band, 43 — 3–5 band
        "part_overrides": {41: 3, 42: 3, 43: 3},
        "optional_work": 3,  # yozma ishsiz test ham bo'ladi: oxirgi 3 savol (41–43) tushib qoladi
        "sections": [
            ("Umumiy kimyo", "1-13, 36-37, 41"),
            ("Anorganik kimyo", "14-19, 38, 43"),
            ("Organik kimyo", "20-29, 39-40, 42"),
            ("Kimyoviy tahlil", "30-32"),
            ("Aralash", "33-35"),
        ],
        "note": "Kimyo: 35 ta test (33–35 — moslashtirish), 36–40 qisqa javob, 41–43 yozma ish "
                "(har bandning yakuniy javobi), 180 daqiqa. Yozma ishda faqat yakuniy javob tekshiriladi — "
                "imtihonda esa yechim bosqichlari ham baholanadi",
    },
    "Biologiya": {
        "tests": 35, "options": MATCHING, "written": 8, "parts": 1, "duration": 180, "keyboard": "text",
        # Spetsifikatsiya (2025): 41 — 4–6 band, 42 — 5–7 band, 43 — 3–5 band
        "part_overrides": {41: 4, 42: 5, 43: 3},
        "optional_work": 3,  # yozma ishsiz test ham bo'ladi (Kimyodagidek): 41–43 tushib qoladi
        "sections": [
            ("Hujayra va genetika", "1-11"),
            ("O'simlik va hayvonlar", "12-19"),
            ("Odam organizmi", "20-23"),
            ("Evolyutsiya va ekologiya", "24-32"),
            ("Umumbiologik qonuniyatlar", "33-43"),
        ],
        "note": "Biologiya: 35 ta test (33–35 — moslashtirish), 36–40 qisqa javob, 41–43 yozma ish "
                "(har bandning yakuniy javobi), 180 daqiqa. Yozma ishda faqat yakuniy javob tekshiriladi — "
                "imtihonda esa yechim bosqichlari ham baholanadi",
    },
    "Tarix": {
        "tests": 35, "options": MATCHING, "written": 10, "parts": 2, "duration": 90, "keyboard": "text",
        "sections": [
            ("Siyosiy tarix", "1-20, 36-44"),
            ("Ijtimoiy-iqtisodiy tarix", "21-26, 45"),
            ("Madaniy tarix", "27-32"),
            ("Aralash", "33-35"),
        ],
        "note": "Tarix: 35 ta test (33–35 — moslashtirish), 10 ta yozma (a, b), 90 daqiqa",
    },
    # Huquq — tuzilishi Tarixdagidek (titul ham bir xil: 2-betda harfma-harf katakchalar)
    "Huquq": {
        "tests": 35, "options": MATCHING, "written": 10, "parts": 2, "duration": 90, "keyboard": "text",
        "sections": [
            ("Test savollari", "1-32"),
            ("Moslashtirish", "33-35"),
            ("Yozma savollar", None),
        ],
        "note": "Huquq: 35 ta test (33–35 — moslashtirish), 10 ta yozma (a, b), 90 daqiqa",
    },
    "Geografiya": {
        "tests": 35, "options": MATCHING, "written": 10, "parts": 2, "duration": 150, "keyboard": "text",
        "sections": [
            ("Tabiiy geografiya", "1-10, 29-30, 36-40"),
            ("O'rta Osiyo va O'zbekiston", "11-15, 31-32"),
            ("Iqtisodiy geografiya", "16-21, 26-28, 41-44"),
            ("Jahon mintaqalari", "22-25, 45"),
            ("Aralash", "33-35"),
        ],
        "note": "Geografiya: 35 ta test (33–35 — moslashtirish), 10 ta yozma (a, b), 150 daqiqa",
    },
    "Ona tili va adabiyot": {
        "tests": 35, "options": MATCHING, "written": 9, "parts": 2, "duration": 180, "keyboard": "text",
        # 36–39 — bitta javob, 40–44 — ikki qismli (a, b). ATAYLAB shunday: haqiqiy imtihon varag'i shunday
        # (spetsifikatsiyadagi O-1 ta'rifi "a va b bandli" deydi, lekin amalda 36–39 bitta javobli) — tuzatmang.
        "fixed_parts": {36: 1, 37: 1, 38: 1, 39: 1},
        "essay": 24,  # esse 0–24 (12 mezon × 0–2); natijada 0–75 ga o'giriladi
        "sections": [
            ("Til (imlo, lug'at, grammatika)", "1-12"),
            ("Adabiyot", "13-17"),
            ("O'qish savodxonligi", "18-32"),
            ("Moslashtirish", "33-35"),
            ("Lingvistik va badiiy tahlil", "36-44"),
        ],
        "note": "Ona tili va adabiyot: 32 ta test (A–D), 33–35 — moslashtirish (A–F), 36–39 — yozma (1 javob), "
                "40–44 — yozma (a, b), 45 — esse (0–24 ball, natijada 0–75 ga o'giriladi), 180 daqiqa",
    },
    "Rus tili": {
        "tests": 35, "options": MATCHING, "written": 9, "parts": 2, "duration": 180, "keyboard": "text",
        "sections": [
            ("Til (grammatika)", "1-12"),
            ("Adabiyot", "13-17"),
            ("O'qish savodxonligi", "18-32"),
            ("Aralash", "33-35"),
            ("Lingvistik tahlil", "36-44"),
        ],
        "note": "Rus tili: 35 ta test (33–35 — moslashtirish), 9 ta yozma (a, b). "
                "45 (insho) imtihonchi baholaydi — ilovada tekshirilmaydi",
    },
    # Oliygohga kirish (DTM) testi: 3 ta majburiy fan (10 tadan) va 2 ta mutaxassislik fani (30 tadan),
    # hammasi 4 variantli, yozmasiz, 3 soat
    "DTM testi": {
        "tests": 90, "options": {}, "written": 0, "parts": 1, "duration": 180, "keyboard": "text",
        "sections": [
            ("Ona tili (majburiy)", "1-10"),
            ("Matematika (majburiy)", "11-20"),
            ("O'zbekiston tarixi (majburiy)", "21-30"),
            ("1-asosiy fan", "31-60"),
            ("2-asosiy fan", "61-90"),
        ],
        "note": "DTM testi: 90 ta savol — majburiy fanlar 1–30 (ona tili, matematika, O'zbekiston tarixi), "
                "1-asosiy fan 31–60, 2-asosiy fan 61–90; 180 daqiqa. Natija DTM bali bilan (189 ball)",
        # DTM bali: har to'g'ri javob shu koeffitsientga ko'paytiriladi — 30×1,1 + 30×3,1 + 30×2,1 = 189
        "weights": [("1-30", 1.1), ("31-60", 3.1), ("61-90", 2.1)],
    },
}


def subject_config(subject: str | None) -> dict | None:
    """Fan nomi bo'yicha pasport (katta-kichik harf va ortiqcha bo'shliqlarsiz)."""
    key = " ".join((subject or "").split()).lower()
    for name, config in SUBJECTS.items():
        if name.lower() == key:
            return config
    return None


def subject_keyboard(subject: str | None) -> str:
    config = subject_config(subject)
    return config["keyboard"] if config else "math"


def _numbers(ranges: str) -> list[int]:
    result: list[int] = []
    for chunk in ranges.replace(" ", "").split(","):
        if not chunk:
            continue
        low, _, high = chunk.partition("-")
        result += range(int(low), int(high or low) + 1)
    return result


def default_sections(subject: str | None, question_count: int) -> list[dict]:
    """
    Fanning Milliy sertifikat bo'limlari — faqat test tuzilishi shablonga mos
    kelsa (savollar soni bir xil). Aks holda bo'limsiz.
    """
    config = subject_config(subject)
    if not config:
        return []
    full = config["tests"] + config["written"]
    if question_count not in (full, full - config.get("optional_work", 0)):  # Kimyo: yozma ishsiz ham
        return []
    all_numbers = range(1, question_count + 1)
    explicit = {name: _numbers(ranges) for name, ranges in config["sections"] if ranges}
    taken = {number for numbers in explicit.values() for number in numbers}
    sections = []
    for name, ranges in config["sections"]:
        numbers = explicit[name] if ranges else [number for number in all_numbers if number not in taken]
        sections.append({"name": name, "numbers": sorted(number for number in set(numbers) if number <= question_count)})
    return sections


def score_weights(subject: str | None, question_count: int) -> dict[int, float] | None:
    """
    Ballik testlar (DTM) uchun har savolning bali: {savol raqami: ball}.
    Faqat test tuzilishi shablonga to'liq mos kelsa (DTM — 90 ta savol); aks holda None.
    """
    config = subject_config(subject)
    if not config or not config.get("weights") or question_count != config["tests"] + config["written"]:
        return None
    return {number: weight for ranges, weight in config["weights"] for number in _numbers(ranges)}


def essay_max(subject: str | None) -> int | None:
    """Fanda esse bo'lsa — uning maksimal bali (Ona tili: 24), aks holda None."""
    config = subject_config(subject)
    return config.get("essay") if config else None


def part_count(config: dict, number: int) -> int:
    """Yozma savol nechta qismli: [−]/[+] bilan o'zgaradigan band, belgilangan qism yoki fanning odatiy soni."""
    return config.get("part_overrides", {}).get(number) or config.get("fixed_parts", {}).get(number) or config["parts"]


def band_label(subject: str | None, label: str | None) -> str | None:
    """
    Yozma ish bandining KO'RINADIGAN nomi — imtihondagidek raqam bilan: "43a" -> "43.1".

    Faqat [−]/[+] bilan o'zgaradigan yozma ishlarda (Kimyo, Biologiya 41–43 — part_overrides);
    boshqa a/b savollar (36a, 36b) o'zgarmaydi. Bazada (kalit, o'quvchi javoblari, skaner)
    ichki nom "43a" qoladi — eski testlar va javoblar buzilmaydi, faqat ko'rinishi o'zgaradi.
    """
    match = re.fullmatch(r"(\d+)([a-z])", label or "")
    config = subject_config(subject)
    if not match or not config or int(match.group(1)) not in config.get("part_overrides", {}):
        return label
    return f"{match.group(1)}.{ord(match.group(2)) - 96}"


def frontend_config() -> dict:
    """Ilovaga beriladigan ko'rinish (JSON): savol raqamlari kalitlari matn bo'ladi."""
    return {
        name: {
            **{key: value for key, value in config.items()
               if key not in ("sections", "part_overrides", "fixed_parts", "weights")},
            "options": {str(number): count for number, count in config["options"].items()},
            "part_overrides": {str(number): count for number, count in config.get("part_overrides", {}).items()},
            "fixed_parts": {str(number): count for number, count in config.get("fixed_parts", {}).items()},
            "sections": [{"name": name_, "ranges": ranges} for name_, ranges in config["sections"]],
        }
        for name, config in SUBJECTS.items()
    }
