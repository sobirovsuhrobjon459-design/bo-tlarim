"""
Mini o'yinlar uchun savollar generatori.

Savollar bazasi yo'q — matematik savollar urug'dan (seed) tuziladi: bir xil urug' har doim bir xil
savollarni beradi. Shu sababli server savollarni saqlamaydi, javobni tekshirishda ularni qayta tuzadi,
bellashuvda esa ikki o'yinchi bir xil savollarni oladi.
"""

from __future__ import annotations

import random
from fractions import Fraction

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
