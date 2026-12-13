"""
Mini o'yinlar uchun savollar generatori.

Savollar bazasi yo'q — matematik savollar urug'dan (seed) tuziladi: bir xil urug' har doim bir xil
savollarni beradi. Shu sababli server savollarni saqlamaydi, javobni tekshirishda ularni qayta tuzadi,
bellashuvda esa ikki o'yinchi bir xil savollarni oladi.
"""

from __future__ import annotations

import random
from fractions import Fraction
from math import gcd

TOPICS = {
    "amallar": "Amallar",
    "kasrlar": "Kasrlar",
    "foizlar": "Foizlar",
    "darajalar": "Darajalar",
    "tenglamalar": "Tenglamalar",
}


def _fraction_text(value: Fraction) -> str:
    return str(value.numerator) if value.denominator == 1 else f"{value.numerator}/{value.denominator}"


def _amallar(rng: random.Random) -> tuple[str, str, list[str]]:
    op = rng.choice("+-×:")
    if op == "+":
        a, b = rng.randint(12, 99), rng.randint(12, 99)
        answer, near = a + b, [a + b + 10, a + b - 1, a + b + 1]
    elif op == "-":
        a, b = rng.randint(40, 150), rng.randint(11, 39)
        answer, near = a - b, [a - b - 10, a - b + 1, a + b]
    elif op == "×":
        a, b = rng.randint(3, 15), rng.randint(3, 15)
        answer, near = a * b, [a * b + a, a * b - b, a + b]
    else:
        b, answer = rng.randint(2, 12), rng.randint(3, 15)
        a = b * answer
        near = [answer + 1, answer - 1, answer * 2]
    return f"{a} {op} {b}", str(answer), [str(item) for item in near]


def _kasrlar(rng: random.Random) -> tuple[str, str, list[str]]:
    b, d = rng.randint(2, 9), rng.randint(2, 9)
    a, c = rng.randint(1, b - 1) if b > 2 else 1, rng.randint(1, d - 1) if d > 2 else 1
    x, y = Fraction(a, b), Fraction(c, d)
    op = rng.choice("+-×")
    if op == "-" and x < y:
        x, y, a, b, c, d = y, x, c, d, a, b
    answer = x + y if op == "+" else x - y if op == "-" else x * y
    near = {
        "+": [Fraction(a + c, b + d), answer + Fraction(1, b * d), x * y],
        "-": [Fraction(abs(a - c), abs(b - d) or 1), answer + Fraction(1, b * d), x + y],
        "×": [Fraction(a * c, b + d), x + y, answer * 2],
    }[op]
    return f"{a}/{b} {op} {c}/{d}", _fraction_text(answer), [_fraction_text(item) for item in near]


def _foizlar(rng: random.Random) -> tuple[str, str, list[str]]:
    percent = rng.choice([5, 10, 15, 20, 25, 30, 40, 50, 60, 75])
    number = rng.choice([20, 40, 60, 80, 120, 160, 200, 240, 300, 400, 500, 800])
    answer = number * percent // 100
    near = [answer + number // 10, answer * 2, number - answer]
    return f"{number} ning {percent}% i", str(answer), [str(item) for item in near]


def _darajalar(rng: random.Random) -> tuple[str, str, list[str]]:
    if rng.random() < 0.5:
        base, power = rng.choice([(2, rng.randint(3, 8)), (3, rng.randint(2, 4)), (rng.randint(4, 12), 2), (5, 3)])
        answer = base ** power
        near = [base * power, answer + base, base ** (power - 1) if power > 2 else answer - base]
        return f"{base}^{power}", str(answer), [str(item) for item in near]
    root = rng.randint(4, 20)
    return f"√{root * root}", str(root), [str(root + 1), str(root * 2), str(root - 2)]


def _tenglamalar(rng: random.Random) -> tuple[str, str, list[str]]:
    x, a = rng.randint(-9, 12), rng.randint(2, 9)
    b = rng.randint(-20, 20)
    c = a * x + b
    sign = f"+ {b}" if b >= 0 else f"− {-b}"
    near = [x + 1, -x if x else 2, c - b]
    return f"{a}x {sign} = {c},  x = ?", str(x), [str(item) for item in near]


GENERATORS = {
    "amallar": _amallar,
    "kasrlar": _kasrlar,
    "foizlar": _foizlar,
    "darajalar": _darajalar,
    "tenglamalar": _tenglamalar,
}


def _one(rng: random.Random, topic: str) -> tuple[str, str, list[str]]:
    """Savol, to'g'ri javob va 3 ta farqli noto'g'ri variant (takrorlansa — yaqin sonlar bilan to'ldiriladi)."""
    text, answer, near = GENERATORS[topic](rng)
    wrong: list[str] = []
    for item in near:
        if item != answer and item not in wrong and not (item.startswith("-") and not answer.startswith("-")):
            wrong.append(item)
    step = 1
    while len(wrong) < 3:
        try:
            candidate = str(int(answer) + step * (1 if step % 2 else -1) * 2)
        except ValueError:
            value = Fraction(answer) + Fraction(step, 7)
            candidate = _fraction_text(value)
        # Javob manfiy bo'lmasa, manfiy variant ham bo'lmaydi (foizda «-2» bema'ni ko'rinadi)
        if candidate != answer and candidate not in wrong and not (candidate.startswith("-") and not answer.startswith("-")):
            wrong.append(candidate)
        step += 1
    return text, answer, wrong[:3]


def choice_questions(topic: str, seed: int, count: int) -> list[dict]:
    """4 variantli savollar: [{"text", "options": [4], "answer": to'g'ri variant indeksi}]."""
    rng = random.Random(f"{topic}:{seed}")
    questions, seen, tries = [], set(), 0
    while len(questions) < count:
        text, answer, wrong = _one(rng, topic)
        tries += 1
        if text in seen and tries < count * 20:  # mavzuda savol kam bo'lsa — keyin takrorlanishiga yo'l qo'yiladi
            continue
        seen.add(text)
        options = [answer, *wrong]
        rng.shuffle(options)
        questions.append({"text": text, "options": options, "answer": options.index(answer)})
    return questions


def truefalse_questions(topic: str, seed: int, count: int) -> list[dict]:
    """«To'g'ri yoki noto'g'ri»: [{"text": "3/4 + 1/4 = 1", "options": ["Noto'g'ri", "To'g'ri"], "answer": 0|1}]."""
    rng = random.Random(f"tf:{topic}:{seed}")
    questions, seen, tries = [], set(), 0
    while len(questions) < count:
        text, answer, wrong = _one(rng, topic)
        tries += 1
        if text in seen and tries < count * 20:
            continue
        seen.add(text)
        truth = rng.random() < 0.5
        shown = answer if truth else rng.choice(wrong)
        statement = text.replace(",  x = ?", f",  x = {shown}") if "x = ?" in text else f"{text} = {shown}"
        questions.append({"text": statement, "options": ["Noto'g'ri", "To'g'ri"], "answer": int(truth)})
    return questions


def _slip(rng: random.Random, value: int) -> int:
    """Hisobdagi «tipik» xato: ±1, ±2, ±10 yoki o'nlik xonada chalkashlik — har doim boshqa son."""
    if abs(value) < 30:  # kichik sonda ±10 xatosi juda yaqqol (masalan, 3 · 3 = -1)
        return value + rng.choice([1, -1, 2, -2, 3])
    return value + rng.choice([1, -1, 2, -2, 10, -10])


def _spot_amallar(rng: random.Random, wrong: int) -> tuple[str, list[str]]:
    a, b, c, d = rng.randint(12, 60), rng.randint(3, 9), rng.randint(3, 9), rng.randint(2, 30)
    m = b * c
    m = _slip(rng, m) if wrong == 0 else m
    n = a + m
    n = _slip(rng, n) if wrong == 1 else n
    r = n - d
    r = _slip(rng, r) if wrong == 2 else r
    return f"{a} + {b} × {c} − {d}", [f"{b} × {c} = {m}", f"{a} + {m} = {n}", f"{n} − {d} = {r}", f"Javob: {r}"]


def _spot_kasrlar(rng: random.Random, wrong: int) -> tuple[str, list[str]]:
    b, d = rng.choice([(2, 3), (3, 4), (2, 5), (4, 6), (3, 5), (6, 8), (4, 5), (2, 7)])
    a, c = rng.randint(1, b - 1), rng.randint(1, d - 1)
    common = b * d // gcd(b, d)
    x, y = a * (common // b), c * (common // d)
    if wrong == 0:
        x = a + common // b  # ko'paytirish o'rniga qo'shib yuborilgan
        x = x if x != a * (common // b) else x + 1
    total = x + y
    total = _slip(rng, total) if wrong == 1 else total
    result = Fraction(total, common)
    shown = _fraction_text(result)
    if wrong == 2:
        shown = _fraction_text(Fraction(total + rng.choice([1, -1]) or 1, common))
        shown = shown if shown != _fraction_text(result) else f"{total}/{common + 1}"
    lines = [f"{a}/{b} = {x}/{common},  {c}/{d} = {y}/{common}", f"{x}/{common} + {y}/{common} = {total}/{common}",
             f"{total}/{common} = {shown}"]
    return f"{a}/{b} + {c}/{d}", lines


def _spot_foizlar(rng: random.Random, wrong: int) -> tuple[str, list[str]]:
    percent = rng.choice([5, 15, 20, 25, 30, 40, 60, 75])
    number = rng.choice([40, 60, 80, 120, 160, 200, 240, 300, 400, 500])
    product = number * percent
    product = product + rng.choice([100, 200, 1000]) * rng.choice([1, -1]) if wrong == 0 else product
    product = product if product > 0 else number * percent + 100
    answer = product // 100 if wrong != 1 else product // 10  # 100 o'rniga 10 ga bo'lingan
    if wrong == 1 and answer == product // 100:
        answer += 1
    return f"{number} ning {percent}% i", [f"{number} × {percent} = {product}", f"{product} : 100 = {answer}",
                                          f"Javob: {answer}"]


def _spot_darajalar(rng: random.Random, wrong: int) -> tuple[str, list[str]]:
    base = rng.choice([2, 3, 4, 5])
    power = 5 if base == 2 else 4  # kamida 3 qator: xato har qaysi qatorda bo'lishi mumkin
    lines, value = [], base
    for step in range(2, power + 1):
        previous, value = value, value * base
        if step - 2 == wrong:
            value = _slip(rng, value)
        lines.append(f"{base}^{step} = {previous} · {base} = {value}")
    return f"{base}^{power}", lines


def _spot_tenglamalar(rng: random.Random, wrong: int) -> tuple[str, list[str]]:
    x, a = rng.randint(-6, 9), rng.randint(2, 7)
    b = rng.choice([value for value in range(-15, 16) if value])
    c = a * x + b
    right = c - b
    moved = c + b if wrong == 0 else right  # ishorasini o'zgartirmay o'tkazilgan
    if wrong == 1:
        moved = _slip(rng, right)
    root = Fraction(moved, a)
    root = root + rng.choice([1, -1]) if wrong == 2 else root
    sign = f"+ {b}" if b > 0 else f"− {-b}"
    b_text = f"− {b}" if b > 0 else f"+ {-b}"
    if wrong == 0:  # xato shu qatorda: qo'shiluvchi boshqa tomonga ishorasi o'zgarmay o'tgan
        b_text = f"+ {b}" if b > 0 else f"− {-b}"
    return f"{a}x {sign} = {c}", [f"{a}x = {c} {b_text}", f"{a}x = {moved}", f"x = {moved} : {a} = {_fraction_text(root)}"]


SPOT_GENERATORS = {
    "amallar": (_spot_amallar, 3),  # (generator, xato bo'lishi mumkin bo'lgan qatorlar soni)
    "kasrlar": (_spot_kasrlar, 3),
    "foizlar": (_spot_foizlar, 2),
    "darajalar": (_spot_darajalar, 3),
    "tenglamalar": (_spot_tenglamalar, 3),
}


def spot_questions(topic: str, seed: int, count: int) -> list[dict]:
    """
    «Xatoni top»: bosqichma-bosqich yechim, bitta qatorida xato (keyingi qatorlar shu xato bilan izchil davom
    etadi). [{"text": misol, "options": [qatorlar], "answer": xato qator indeksi}].
    """
    rng = random.Random(f"spot:{topic}:{seed}")
    maker, wrong_lines = SPOT_GENERATORS[topic]
    questions = []
    for _ in range(count):
        wrong = rng.randrange(wrong_lines)
        text, lines = maker(rng, wrong)
        questions.append({"text": text, "options": lines, "answer": wrong})
    return questions


def pair_cards(topic: str, seed: int, count: int = 6) -> dict:
    """«Juftini top»: chapda ifodalar, o'ngda aralash javoblar. Javoblari har xil bo'lgan ifodalar olinadi."""
    rng = random.Random(f"pairs:{topic}:{seed}")
    left, answers, guard = [], [], 0
    while len(left) < count and guard < 500:
        guard += 1
        text, answer, _ = _one(rng, topic)
        if answer in answers or text in left:
            continue
        left.append(text)
        answers.append(answer)
    order = list(range(len(answers)))
    rng.shuffle(order)
    return {"left": left, "right": [answers[index] for index in order],
            # to'g'ri juftlik: chapdagi i-ifoda → o'ngdagi qaysi indeks
            "answer": [order.index(index) for index in range(len(answers))]}
