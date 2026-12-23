"""Repetitor bo'limi (kind=club): yakka o'zi dars o'tuvchi — fanlari, dars shakli va o'z guruhlari."""

from test_api import _as_kind, _set_name, as_user, client, reset_database

PLACE = {"region": "Toshkent shahri", "district": "Chilonzor tumani"}


def _open(tg_id: int, **extra):
    return client.post("/api/schools", json={**PLACE, "name": "Ali Valiyev", **extra}, headers=_as_kind(tg_id, "club"))


def test_repetitor_fan_va_dars_shakli():
    reset_database()
    _set_name(701, "Ali", "Valiyev")
    made = _open(701, subjects=["Matematika", "Fizika"], lesson_format="online")
    assert made.status_code == 200, made.text
    school = made.json()["school"]
    assert school["lesson_format"] == "online" and school["my_subjects"] == ["Matematika", "Fizika"]

    changed = client.put("/api/schools/me/profile", json={"subjects": ["Fizika"], "phone": "901112233", "lesson_format": "both"},
                         headers=_as_kind(701, "club")).json()["school"]
    assert changed["lesson_format"] == "both" and changed["my_subjects"] == ["Fizika"]
    # Yuborilmasa o'zgarmaydi, noto'g'ri qiymat olinmaydi
    kept = client.put("/api/schools/me/profile", json={"subjects": ["Fizika"]}, headers=_as_kind(701, "club")).json()["school"]
    assert kept["lesson_format"] == "both"
    assert _open(701, name="Yana", lesson_format="telepatiya").status_code == 422


def test_repetitor_guruhi_oziga_biriktiriladi_va_adash_nom_mumkin():
    reset_database()
    _set_name(701, "Ali", "Valiyev")
    _set_name(702, "Ali", "Valiyev")
    assert _open(701).status_code == 200
    assert _open(702).status_code == 200  # adash repetitor
    assert _open(701).status_code == 409  # o'zining takrori

    group = client.post("/api/classes", json={"name": "Ingliz tili B1"}, headers=_as_kind(701, "club")).json()
    assert group["is_curator"] is True and group["can_manage"] is True


def test_maktabda_dars_shakli_va_admin_fani_saqlanmaydi():
    reset_database()
    _set_name(701, "Aziza", "Karimova")
    school = client.post("/api/schools", json={**PLACE, "name": "Ilm", "subjects": ["Fizika"], "lesson_format": "online"},
                         headers=as_user(701)).json()["school"]
    assert school["lesson_format"] is None and school["my_subjects"] == []
    made = client.post("/api/classes", json={"name": "5-A"}, headers=as_user(701)).json()
    assert made["curator"] is None


def test_repetitorda_lidlar_va_moliya():
    reset_database()
    _set_name(701, "Ali", "Valiyev")
    _open(701)
    head = _as_kind(701, "club")
    made = client.post("/api/schools/leads", json={"full_name": "Olim Karimov", "phone": "901112233"}, headers=head)
    assert made.status_code == 200, made.text
    assert client.get("/api/schools/overview", headers=head).json()["center"]["leads_new"] == 1

    spent = client.post("/api/schools/expenses", json={"category": "rent", "amount": 100000}, headers=head)
    assert spent.status_code == 200, spent.text
    data = client.get("/api/schools/finance", headers=head).json()
    assert data["other_expenses"] == 100000 and data["profit"] == -100000 and data["can_edit"] is True
