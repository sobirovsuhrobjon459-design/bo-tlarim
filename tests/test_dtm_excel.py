"""DTM natijalari Excel'da: har fan — to'g'ri javoblar soni va ball; soni tuzatilsa, ballar formulada qayta hisoblanadi."""

import io
import re

from openpyxl import load_workbook

from test_api import as_user, client, create_test, register_teacher, reset_database


def _evaluate(workbook, overrides: dict) -> dict:
    """
    Kitobdagi formulalarni Excel o'rniga hisoblaydi (ROUND, RANK, COUNTIF, INDEX, MATCH, + - * /).
    overrides: {("Natijalar", "J3"): 1} — qo'lda tuzatilgan katak. Natija: {("Reyting", "C2"): "Ism", ...}.
    """
    cells = {(sheet.title, cell.coordinate): cell.value
             for sheet in workbook.worksheets for row in sheet.iter_rows() for cell in row if cell.value is not None}
    cells.update(overrides)
    values: dict = {}

    def value(sheet: str, ref: str):
        key = (sheet, ref.replace("$", ""))
        if key not in values:
            raw = cells.get(key)
            values[key] = compute(sheet, raw[1:]) if isinstance(raw, str) and raw.startswith("=") else raw
        return values[key]

    def span(sheet: str, first: str, last: str) -> list:
        column = re.search(r"[A-Z]+", first).group()
        start, end = int(re.search(r"\d+", first).group()), int(re.search(r"\d+", last).group())
        return [value(sheet, f"{column}{number}") for number in range(start, end + 1)]

    functions = {
        "ROUND": round,
        "RANK": lambda number, numbers: 1 + sum(1 for item in numbers if item > number),
        "COUNTIF": lambda items, wanted: sum(1 for item in items if item == wanted),
        "INDEX": lambda items, position: items[position - 1],
        "MATCH": lambda wanted, items, _exact: items.index(wanted) + 1,
    }

    def compute(sheet: str, formula: str):
        def reference(match: re.Match) -> str:
            target = match.group(1) or sheet
            if match.group(3):
                return f'span("{target}","{match.group(2)}","{match.group(3)}")'
            return f'value("{target}","{match.group(2)}")'

        python = re.sub(r"(?:(\w+)!)?(\$?[A-Z]+\$?\d+)(?::(\$?[A-Z]+\$?\d+))?", reference, formula)
        return eval(python, {**functions, "span": span, "value": value})

    return {key: value(*key) for key in cells}


def test_dtm_exceli_fanlar_boyicha_va_tuzatsa_qayta_hisoblanadi():
    reset_database()
    register_teacher()
    key = [{"number": n, "question_type": "single", "option_count": 4, "correct": "A"} for n in range(1, 91)]
    created = create_test(enrollment_type="closed", subject="DTM testi", duration=180, key_questions=key, test_type="dtm")
    base = f"/api/teacher/tests/{created['id']}"
    client.post(f"{base}/students", json={"names": ["Hasan Hasanov", "Zuhra Karimova"]}, headers=as_user(555))
    by_name = {s["name"]: s["id"] for s in client.get(base, headers=as_user(555)).json()["students"]}
    # Hasan: majburiy 30 ta (33) + 1-asosiy fandan 10 ta (31) = 64; Zuhra: 2-asosiy fan 30 ta (63)
    hasan = {str(n): "A" for n in range(1, 41)} | {str(n): "B" for n in range(41, 91)}
    zuhra = {str(n): "B" for n in range(1, 61)} | {str(n): "A" for n in range(61, 91)}
    for name, answers in (("Hasan Hasanov", hasan), ("Zuhra Karimova", zuhra)):
        assert client.post(f"{base}/students/{by_name[name]}/answers", json={"answers": answers},
                           headers=as_user(555)).status_code == 200

    content = client.get(f"{base}/excel", headers=as_user(555)).content
    workbook = load_workbook(io.BytesIO(content))
    assert workbook.sheetnames == ["Natijalar", "Reyting", "Javoblar", "Savollar tahlili"]
    sheet = workbook["Natijalar"]
    titles = [cell.value for cell in sheet[1]]
    assert titles[:5] == ["O'rin", "Raqam", "Ism-familiya", "Ona tili (majburiy)\nto'g'ri (10 tadan)",
                          "Ona tili (majburiy)\nball (×1,1)"], titles
    assert "1-asosiy fan\nball (×3,1)" in titles and "DTM bali\n(189 dan)" in titles, titles
    assert "Ball" not in titles and "Daraja" not in titles  # Rasch bali DTM'da chalg'itardi
    col = {title.split("\n")[0] + ("/ball" if "ball" in title.split("\n")[-1] else ""): index + 1
           for index, title in enumerate(titles)}

    # Fayl ochilganda (telefonda ham) natijalar ko'rinadi — formulalarning hisoblangan qiymati yozilgan
    shown = load_workbook(io.BytesIO(content), data_only=True)["Natijalar"]
    hasan_row = [cell.value for cell in shown[2]]
    assert hasan_row[2] == "Hasan Hasanov" and hasan_row[0] == 1, hasan_row
    assert hasan_row[col["Ona tili (majburiy)"] - 1] == 10 and hasan_row[col["Ona tili (majburiy)/ball"] - 1] == 11
    assert hasan_row[col["1-asosiy fan"] - 1] == 10 and hasan_row[col["1-asosiy fan/ball"] - 1] == 31
    assert hasan_row[col["DTM bali"] - 1] == 64 and hasan_row[col["Jami"] - 1] == 40 and hasan_row[col["Xato /"] - 1] == 50

    # Reyting varag'i ham telefonda to'ldirilgan holda ko'rinadi
    shown_ranking = load_workbook(io.BytesIO(content), data_only=True)["Reyting"]
    assert [shown_ranking.cell(row=row, column=3).value for row in (2, 3)] == ["Hasan Hasanov", "Zuhra Karimova"]

    # Excel'dagidek: formulalar hisoblansa — xuddi shu natija
    letter = lambda column: sheet.cell(row=1, column=column).column_letter  # noqa: E731
    cell = lambda name, row: ("Natijalar", f"{letter(col[name])}{row}")  # noqa: E731
    evaluated = _evaluate(workbook, {})
    assert evaluated[cell("DTM bali", 2)] == 64 and evaluated[cell("DTM bali", 3)] == 63
    ranking = workbook["Reyting"]
    ranking_titles = [item.value for item in ranking[1]]
    name_col, dtm_col = ranking_titles.index("Ism-familiya") + 1, ranking_titles.index("DTM bali\n(189 dan)") + 1

    def ranking_rows(result: dict) -> list:
        return [(result[("Reyting", f"A{row}")], result[("Reyting", f"{letter(name_col)}{row}")],
                 round(result[("Reyting", f"{letter(dtm_col)}{row}")], 2)) for row in (2, 3)]

    assert ranking_rows(evaluated) == [(1, "Hasan Hasanov", 64), (2, "Zuhra Karimova", 63)]

    # Skaner bitta javobni xato o'qigan: Zuhraning 1-asosiy fanidan 1 ta to'g'ri qo'shiladi → 66,1, 1-o'ringa chiqadi
    fixed = _evaluate(workbook, {cell("1-asosiy fan", 3): 1})
    assert fixed[cell("1-asosiy fan/ball", 3)] == 3.1
    assert round(fixed[cell("DTM bali", 3)], 2) == 66.1
    assert fixed[("Natijalar", "A3")] == 1 and fixed[("Natijalar", "A2")] == 2
    assert fixed[cell("Jami", 3)] == 31 and fixed[cell("Foiz %", 3)] == 34.4
    # Reyting o'zi qayta tartiblandi: Zuhra tepaga chiqdi
    assert ranking_rows(fixed) == [(1, "Zuhra Karimova", 66.1), (2, "Hasan Hasanov", 64)]

    # Bali tushsa — pastga tushadi: Hasanning ona tili 10 tadan 0 taga (64 → 53)
    lowered = _evaluate(workbook, {cell("Ona tili (majburiy)", 2): 0})
    assert ranking_rows(lowered) == [(1, "Zuhra Karimova", 63), (2, "Hasan Hasanov", 53)]

    # Teng ball (64 = 64): ikkalasi ham 1-o'rin, reytingda ikkalasi ham alohida qatorda (biri yo'qolib qolmaydi)
    same_as_hasan = {cell(name, 3): count for name, count in (
        ("Ona tili (majburiy)", 10), ("Matematika (majburiy)", 10), ("O'zbekiston tarixi (majburiy)", 10),
        ("1-asosiy fan", 10), ("2-asosiy fan", 0))}
    tied = _evaluate(workbook, same_as_hasan)
    assert round(tied[cell("DTM bali", 3)], 2) == 64
    assert sorted(ranking_rows(tied)) == [(1, "Hasan Hasanov", 64), (1, "Zuhra Karimova", 64)]
