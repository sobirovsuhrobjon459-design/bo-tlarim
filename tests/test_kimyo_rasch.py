"""Kimyo: formulalarni solishtirish, yozma ish bandlariga ½ ball va savollar tahlili (Rasch)."""

from test_api import SessionLocal, as_user, client, create_test, register_teacher, reset_database


def test_kimyo_formulalari_solishtiriladi():
    from backend.main import _text_answer_is_correct as check

    # Pastki indeks qanday yozilishidan qat'i nazar bir xil
    assert check("H2SO4", "H₂SO₄", "Kimyo")
    assert check("H_{2}SO_4", "H₂SO₄", "Kimyo")
    assert check(r"\mathrm{H_2O}", "H2O", "Kimyo")
    assert check("CuSO4*5H2O", "CuSO₄·5H₂O", "Kimyo")
    assert check("SO_4^{2-}", "SO₄²⁻", "Kimyo")
    assert check("Fe(OH)3", "Fe(OH)₃", "Kimyo")
    # Harf katta-kichikligi muhim: kobalt ≠ is gazi
    assert not check("CO", "Co", "Kimyo")
    assert not check("Co", "CO", "Kimyo")
    assert not check("h2so4", "H2SO4", "Kimyo")
    assert not check("H2SO3", "H2SO4", "Kimyo")
    # Formula bo'lmagan javoblar avvalgidek
    assert check("22.4", "22,4", "Kimyo")
    assert check("Natriy xlorid", "NaCl|natriy xlorid", "Kimyo")
    assert check("NaCl", "NaCl|natriy xlorid", "Kimyo")
    assert check("h2so4", "h2so4", "Kimyo")  # kalit kichik harfda (eski testlar) — harf farqlanmaydi
    # Boshqa fanlarda o'zgarish yo'q (Tarixda "IV" — rim raqami, element emas)
    assert check("iv", "IV", "Tarix")
    assert check("co", "CO", "Matematika")


def test_kimyo_onlayn_testda_formula_kaliti():
    reset_database()
    register_teacher()
    created = create_test(subject="Kimyo", key_questions=[
        {"number": 1, "question_type": "single", "option_count": 4, "correct": "B"},
        {"number": 2, "question_type": "text", "correct": "H₂SO₄"},
        {"number": 3, "question_type": "text", "correct": "CO"},
    ])
    started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(901)).json()
    finished = client.post(f"/api/attempts/{started['attempt_id']}/finish",
                           json={"answers": {"1": "B", "2": "H_2SO_4", "3": "Co"}}, headers=as_user(901))
    assert finished.status_code == 200, finished.text
    results = client.get(f"/api/teacher/tests/{created['id']}/results", headers=as_user(555)).json()
    assert results["rows"][0]["correct"] == 2  # H₂SO₄ — to'g'ri, "Co" — xato (kalit "CO")


def _kimyo_offline_test() -> dict:
    return create_test(subject="Kimyo", enrollment_type="closed", key_questions=[
        {"number": 1, "question_type": "single", "option_count": 4, "correct": "B"},
        {"number": 2, "question_type": "text", "label": "36", "correct": "5"},
        {"number": 3, "question_type": "text", "label": "41a", "correct": "0,5"},
        {"number": 4, "question_type": "text", "label": "41b", "correct": "NaCl"},
    ])


def test_yozma_ish_bandiga_yarim_ball():
    from backend.database import WrittenAnswer

    reset_database()
    register_teacher()
    created = _kimyo_offline_test()
    base = f"/api/teacher/tests/{created['id']}"
    image = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
    saved = client.post(f"{base}/scan/save", headers=as_user(555), json={
        "name": "Aliyev Vali", "answers": {"1": "B"}, "written": {"2": image, "3": image, "4": image},
    })
    assert saved.status_code == 200, saved.text
    attempt_id = saved.json().get("attempt_id") or client.get(base, headers=as_user(555)).json()["students"][0]["id"]

    # 41a — yozma ish bandi: ½ tugmasi bor; 36 — oddiy yozma savol: yo'q
    band = client.get(f"{base}/written/3", headers=as_user(555)).json()
    assert band["half_allowed"] is True and band["label"] == "41.1"
    assert client.get(f"{base}/written/2", headers=as_user(555)).json()["half_allowed"] is False
    refused = client.post(f"{base}/written/2/{attempt_id}", json={"verdict": None, "half": True}, headers=as_user(555))
    assert refused.status_code == 400

    given = client.post(f"{base}/written/3/{attempt_id}", json={"verdict": None, "half": True}, headers=as_user(555))
    assert given.status_code == 200, given.text
    assert given.json()["half"] is True and given.json()["verdict"] is False
    assert client.get(f"{base}/written/3", headers=as_user(555)).json()["items"][0]["half"] is True

    # Rasch jadvalida band 0,5; to'g'ri javoblar soniga kirmaydi
    results = client.get(f"{base}/results", headers=as_user(555)).json()
    items = {item["label"]: item for item in results["items"]}
    assert items["41.1"]["correct"] == 0.5 and items["41.1"]["share"] == 50.0
    assert results["rows"][0]["correct"] == 1

    # ✓ qo'yilsa — ½ olib tashlanadi
    full = client.post(f"{base}/written/3/{attempt_id}", json={"verdict": True}, headers=as_user(555))
    assert full.json()["half"] is False and full.json()["verdict"] is True
    with SessionLocal() as session:
        row = session.query(WrittenAnswer).filter_by(attempt_id=attempt_id, question_ref=3).one()
        assert row.half is False and row.verdict is True


def test_savollar_tahlili_mos_kelmaydigan_savolni_topadi():
    from backend.rasch import item_analysis, rasch_scores

    # 20 o'quvchi, qobiliyati o'sib boradi; 5-savol teskari: kuchsizlar yechgan, kuchlilar yo'q (kalit xato)
    matrix = []
    for person in range(20):
        row = [1 if person >= threshold else 0 for threshold in (3, 6, 9, 12)]
        row.append(1 if person < 8 else 0)
        row.append(1)  # hamma yechgan
        matrix.append(row)
    rasch = rasch_scores(matrix)
    analysis = item_analysis(matrix, rasch["thetas"], rasch["difficulties"])
    assert analysis[4]["flag"] in ("misfit", "weak") and analysis[4]["discrimination"] < 0
    assert analysis[5]["flag"] == "all"
    assert all(item["flag"] is None for item in analysis[:4])

    # Qatnashchilar kam — faqat "hamma / hech kim yechgan" belgisi
    few = item_analysis(matrix[:5], rasch["thetas"][:5], rasch["difficulties"])
    assert few[0]["infit"] is None and few[5]["flag"] == "all"


def test_natijalarda_savollar_tahlili_bor():
    reset_database()
    register_teacher()
    created = create_test(subject="Kimyo")
    started = client.post(f"/api/tests/{created['code']}/start", json={}, headers=as_user(901)).json()
    client.post(f"/api/attempts/{started['attempt_id']}/finish", json={"answers": {"1": "B"}}, headers=as_user(901))
    results = client.get(f"/api/teacher/tests/{created['id']}/results", headers=as_user(555)).json()
    assert results["analysis_min"] == 10
    assert {"label", "share", "difficulty", "infit", "outfit", "discrimination", "flag"} <= set(results["items"][0])
