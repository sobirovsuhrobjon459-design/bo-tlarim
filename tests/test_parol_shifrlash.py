"""O'quvchi paroli bazada va zaxira nusxada shifrlangan turadi; kurator va o'quvchi uni avvalgidek ko'radi."""

import json

import pytest
from sqlalchemy import text

# test_api — birinchi: vaqtinchalik test bazasini u tanlaydi, backend undan oldin import qilinsa haqiqiy baza ochilardi
from test_api import DB_PATH, SessionLocal, as_user, client, engine, main, register_teacher, reset_database  # isort: skip
from backend import restore_backup, secret_text

assert str(engine.url).endswith(DB_PATH.name) and DB_PATH.parent.name in str(engine.url), "Test bazasi emas"


def _raw(column: str = "initial_password") -> list:
    with engine.begin() as connection:
        return list(connection.execute(text(f"SELECT {column} FROM pupil_accounts ORDER BY id")).scalars())


def _class_with_pupils() -> tuple[int, int, list[dict]]:
    reset_database()
    register_teacher(555)
    school = client.post("/api/schools", headers=as_user(555), json={
        "region": "Toshkent shahri", "district": "Yunusobod tumani", "name": "Parol maktabi", "phone": "+998901112233"})
    assert school.status_code == 200, school.text
    created = client.post("/api/classes", headers=as_user(555), json={"name": "7-A"})
    assert created.status_code == 200, created.text
    class_id = created.json()["id"]
    for name in ("Aliyev Ali", "Valiyev Vali"):
        added = client.post(f"/api/classes/{class_id}/students", headers=as_user(555), json={"full_name": name})
        assert added.status_code == 200, added.text
    logins = client.get(f"/api/classes/{class_id}/pupil-logins", headers=as_user(555)).json()
    return class_id, logins["school_id"], logins["students"]


def _login(school_id: int, login: str, password: str):
    return client.post("/api/pupil/login", json={"school_id": school_id, "login": login, "password": password})


def test_parol_bazada_va_nusxada_ochiq_turmaydi():
    class_id, school_id, pupils = _class_with_pupils()
    first, second = pupils
    assert first["password"].isdigit() and len(first["password"]) == 6
    assert all(value.startswith("enc1:") for value in _raw())

    session = {"X-Pupil-Session": _login(school_id, first["login"], first["password"]).json()["token"]}
    changed = client.post("/api/pupil/password", headers=session,
                          json={"old_password": first["password"], "new_password": "Maxfiy-so'z-7"})
    assert changed.status_code == 200, changed.text
    assert client.get("/api/pupil/credentials", headers=session).json()["password"] == "Maxfiy-so'z-7"
    shown = client.get(f"/api/classes/{class_id}/pupil-logins", headers=as_user(555)).json()["students"]
    assert [row["password"] for row in shown] == ["Maxfiy-so'z-7", second["password"]]
    assert _login(school_id, first["login"], "Maxfiy-so'z-7").status_code == 200
    assert _login(school_id, first["login"], first["password"]).status_code == 401

    with SessionLocal() as db:
        exported = main.export_database(db).decode()
    accounts = json.loads(exported)["tables"]["pupil_accounts"]
    assert "Maxfiy-so'z-7" not in exported
    assert accounts[0]["own_password"].startswith("enc1:") and accounts[1]["initial_password"].startswith("enc1:")


def test_eski_ochiq_parollar_ishga_tushishda_shifrlanadi():
    _, school_id, pupils = _class_with_pupils()
    with SessionLocal() as db:
        links = [main._pupil_link_token(row) for row in db.query(main.PupilAccount).order_by(main.PupilAccount.id)]
    with engine.begin() as connection:  # shifrlashdan oldingi holat
        connection.execute(text("UPDATE pupil_accounts SET initial_password = :p WHERE login = :l"),
                           [{"p": row["password"], "l": row["login"]} for row in pupils])
    assert _raw() == [row["password"] for row in pupils]

    main._encrypt_pupil_passwords()
    stored = _raw()
    assert all(value.startswith("enc1:") for value in stored)
    main._encrypt_pupil_passwords()
    assert _raw() == stored, "Ikkinchi marta hech narsa qayta yozilmasligi kerak"
    for row in pupils:
        assert _login(school_id, row["login"], row["password"]).status_code == 200
    with SessionLocal() as db:  # ota-onalarga tarqatilgan kabinet havolalari o'zgarmaydi
        assert links == [main._pupil_link_token(row) for row in db.query(main.PupilAccount).order_by(main.PupilAccount.id)]


def _use_keys(monkeypatch, keys: str) -> None:
    ciphers = secret_text._ciphers(keys)
    monkeypatch.setattr(secret_text, "_current", ciphers[0])
    monkeypatch.setattr(secret_text, "_any", secret_text.MultiFernet(ciphers))


def test_kalit_almashishi_va_notogri_kalit(monkeypatch):
    _, school_id, pupils = _class_with_pupils()
    before = _raw()

    _use_keys(monkeypatch, "begona-kalit")
    main._encrypt_pupil_passwords()
    assert _raw() == before, "Ochilmagan parolga tegilmasin — to'g'ri kalit qaytsa, yana ochiladi"
    assert _login(school_id, pupils[0]["login"], pupils[0]["password"]).status_code == 401

    _use_keys(monkeypatch, "yangi-kalit,test-parol-kaliti")
    main._encrypt_pupil_passwords()
    _use_keys(monkeypatch, "yangi-kalit")  # eski kalit olib tashlandi
    assert _raw() != before
    assert _login(school_id, pupils[0]["login"], pupils[0]["password"]).status_code == 200


def test_tiklash_kalit_bilan_va_kalitsiz(monkeypatch):
    _, school_id, pupils = _class_with_pupils()
    with SessionLocal() as db:
        backup = json.loads(main.export_database(db))

    restore_backup.restore(backup, force=True)
    assert all(value.startswith("enc1:") for value in _raw())
    assert _login(school_id, pupils[0]["login"], pupils[0]["password"]).status_code == 200

    _use_keys(monkeypatch, "begona-kalit")
    with pytest.raises(RuntimeError, match="PASSWORD_KEY"):
        restore_backup.restore(backup, force=True)
    assert len(_raw()) == 2, "Kalit topilmasa, baza o'zgarmay qolishi kerak"
    restore_backup.restore(backup, force=True, skip_passwords=True)
    assert _raw() == [None, None]


def test_kalit_fayli_bir_marta_yaratiladi(tmp_path):
    path = tmp_path / ".password_key"
    key = secret_text._key_from_file(path)
    assert len(key) >= 40 and secret_text._key_from_file(path) == key
