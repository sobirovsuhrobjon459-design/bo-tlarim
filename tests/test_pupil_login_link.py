"""O'quvchi kabinetining kirish havolasi: kurator nusxalaydi, ota-ona bosganda kabinet login yozmasdan ochiladi."""

import json
from pathlib import Path

import pytest

from test_api import _set_name, as_user, client, main, reset_database

APP_JS = Path(__file__).resolve().parent.parent / "frontend" / "js" / "app.js"


def _js_function(source: str, name: str) -> str:
    start = source.index(f"function {name}(")
    return source[start:source.index("\n}\n", start) + 3]


def test_kirish_havolasi_parolni_aynan_tiklaydi():
    """Havoladan o'qilgan maktab, login va parol — berilganining o'zi; buzilgan havola rad etiladi."""
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    source = APP_JS.read_text(encoding="utf-8")
    context = MiniRacer()
    context.eval(_js_function(source, "pupilLoginLink") + _js_function(source, "parsePupilLoginLink"))

    for password in ("405190", "bahor<2027>", "a.b).!", "o'qish 100%", "Парол№1", "🔑kalit"):
        link = context.eval(f"pupilLoginLink(12, '1101', {json.dumps(password)})")
        # Parol «#» dan keyin — serverga yuborilmaydi; ochiq ko'rinishda ham yozilmaydi
        assert link.startswith("https://www.chittak.uz/#kirish=12.1101.") and link.rsplit(".", 1)[1].isalnum(), link
        parsed = json.loads(context.eval(f"JSON.stringify(parsePupilLoginLink({json.dumps(link[link.index('#'):])}))"))
        assert parsed == {"schoolId": 12, "login": "1101", "password": password}

    for broken in ("", "#", "#kirish=", "#kirish=12.1101", "#kirish=12.1101.4", "#kirish=x.1101.34", "#kirish=12.1101.ff"):
        assert context.eval(f"parsePupilLoginLink({json.dumps(broken)}) === null"), broken


def test_kurator_royxatida_havola_uchun_maktab_idsi_bor():
    """Ro'yxatdagi maktab ID'si va login-parol bilan kiriladi; parol yangilansa, eski havoladagisi ishlamaydi."""
    reset_database()
    main._pupil_ip_failures.clear()
    _set_name(701, "Aziza", "Karimova")
    client.post("/api/schools", json={"subjects": ["Matematika"], "region": "Toshkent shahri",
                                      "district": "Chilonzor tumani", "name": "Ilm maktabi"}, headers=as_user(701))
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=as_user(701)).json()["id"]
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=as_user(701))
    data = client.get(f"/api/classes/{cid}/pupil-logins", headers=as_user(701)).json()
    vali = data["students"][0]
    assert data["class_name"] == "7-A" and data["school_name"] == "Ilm maktabi"

    body = {"school_id": data["school_id"], "login": vali["login"], "password": vali["password"]}
    assert client.post("/api/pupil/login", json=body).status_code == 200
    client.post(f"/api/classes/{cid}/students/{vali['id']}/pupil-password", headers=as_user(701), json={})
    assert client.post("/api/pupil/login", json=body).status_code == 401
