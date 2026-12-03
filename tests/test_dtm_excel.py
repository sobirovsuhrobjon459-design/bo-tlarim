"""DTM natijalari Excel'da: har fan — to'g'ri javoblar soni va ball; soni tuzatilsa, ballar formulada qayta hisoblanadi."""

import io
import re

from openpyxl import load_workbook

from test_api import as_user, client, create_test, register_teacher, reset_database


def _evaluate(sheet, overrides: dict) -> dict:
    """Varaqdagi formulalarni (ROUND, RANK, +, -, *, /) hisoblaydi — Excel o'rniga."""
    cells = {cell.coordinate: cell.value for row in sheet.iter_rows() for cell in row if cell.value is not None}
    cells.update(overrides)
    values: dict = {}

    def value(ref: str):
        ref = ref.replace("$", "")
        if ref not in values:
            raw = cells.get(ref)
            values[ref] = compute(raw[1:]) if isinstance(raw, str) and raw.startswith("=") else raw
        return values[ref]

    def rank(ref: str, first: str, last: str) -> int:
        column = re.match(r"\$?([A-Z]+)", first).group(1)
        start, end = int(re.search(r"\d+", first).group()), int(re.search(r"\d+", last).group())
        return 1 + sum(1 for number in range(start, end + 1) if value(f"{column}{number}") > value(ref))

    def compute(formula: str):
        ranked = re.fullmatch(r"RANK\(([$A-Z0-9]+),([$A-Z0-9]+):([$A-Z0-9]+)\)", formula)
        if ranked:
            return rank(*ranked.groups())
        formula = re.sub(r"\$?[A-Z]+\$?\d+", lambda match: f'value("{match.group()}")', formula.replace("ROUND", "round"))
        return eval(formula, {"round": round, "value": value})

    return {ref: value(ref) for ref in cells}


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
    sheet = load_workbook(io.BytesIO(content))["Natijalar"]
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

    # Excel'dagidek: formulalar hisoblansa — xuddi shu natija
    evaluated = _evaluate(sheet, {})
    letter = lambda column: sheet.cell(row=1, column=column).column_letter  # noqa: E731
    assert evaluated[f"{letter(col['DTM bali'])}2"] == 64 and evaluated[f"{letter(col['DTM bali'])}3"] == 63

    # Skaner bitta javobni xato o'qigan: Zuhraning 1-asosiy fanidan 1 ta to'g'ri qo'shiladi → 66,1, 1-o'ringa chiqadi
    fixed = _evaluate(sheet, {f"{letter(col['1-asosiy fan'])}3": 1})
    assert fixed[f"{letter(col['1-asosiy fan/ball'])}3"] == 3.1
    assert round(fixed[f"{letter(col['DTM bali'])}3"], 2) == 66.1
    assert fixed["A3"] == 1 and fixed["A2"] == 2
    assert fixed[f"{letter(col['Jami'])}3"] == 31 and fixed[f"{letter(col['Foiz %'])}3"] == 34.4
