"""Bir odam bir turdan bir nechta muassasa ochadi; qaysi birida ishlayotgani X-School-Id sarlavhasida."""

from test_api import _set_name, as_user, client, reset_database

PLACE = {"region": "Toshkent shahri", "district": "Chilonzor tumani"}


def _open(tg_id: int, name: str) -> dict:
    response = client.post("/api/schools", json={**PLACE, "name": name}, headers=as_user(tg_id))
    assert response.status_code == 200, response.text
    return response.json()["school"]


def _in(tg_id: int, school_id: int) -> dict:
    return {**as_user(tg_id), "X-School-Id": str(school_id)}


def _me(headers: dict) -> dict:
    return client.get("/api/schools/me", headers=headers).json()["school"]


def test_ikkinchi_maktab_ochiladi_va_malumotlar_aralashmaydi():
    reset_database()
    _set_name(701, "Aziza", "Karimova")
    first, second = _open(701, "Birinchi maktab"), _open(701, "Ikkinchi maktab")

    mine = client.get("/api/schools/mine", headers=as_user(701)).json()["schools"]
    assert [(item["id"], item["joined"], item["role"]) for item in mine] == [
        (first["id"], True, "owner"), (second["id"], True, "owner")]
    assert _me(_in(701, first["id"]))["id"] == first["id"]
    assert _me(_in(701, second["id"]))["id"] == second["id"]
    assert _me(as_user(701))["id"] == second["id"]  # sarlavhasiz — oxirgi ochilgani

    # Sinf tanlangan maktabda ochiladi, ikkinchisida ko'rinmaydi
    made = client.post("/api/classes", json={"name": "5-A"}, headers=_in(701, first["id"])).json()
    assert [item["id"] for item in client.get("/api/classes", headers=_in(701, first["id"])).json()] == [made["id"]]
    assert client.get("/api/classes", headers=_in(701, second["id"])).json() == []
    # Bir xil nomli maktab shu tumanda baribir ochilmaydi
    assert client.post("/api/schools", json={**PLACE, "name": "birinchi maktab"}, headers=as_user(701)).status_code == 409


def test_begona_maktab_tanlansa_amal_boshqasida_bajarilmaydi():
    reset_database()
    _set_name(701, "Aziza", "Karimova")
    _set_name(702, "Bobur", "Aliyev")
    own, foreign = _open(701, "Meniki"), _open(702, "Begona")

    headers = _in(701, foreign["id"])
    assert client.post("/api/classes", json={"name": "5-A"}, headers=headers).status_code == 403
    assert client.get("/api/classes", headers=as_user(701)).json() == []
    assert _me(headers)["id"] == own["id"]  # sahifa o'z maktabiga qaytadi
    assert _me({**as_user(701), "X-School-Id": "abc"})["id"] == own["id"]


def test_bittasidan_chiqilsa_ikkinchisi_qoladi_va_qaytsa_boladi():
    reset_database()
    _set_name(701, "Aziza", "Karimova")
    first, second = _open(701, "Birinchi maktab"), _open(701, "Ikkinchi maktab")
    left = client.post("/api/schools/leave", json={"code": first["code"]}, headers=_in(701, first["id"]))
    assert left.status_code == 200, left.text
    assert _me(as_user(701))["id"] == second["id"]
    mine = client.get("/api/schools/mine", headers=as_user(701)).json()["schools"]
    assert [(item["id"], item["joined"]) for item in mine] == [(second["id"], True), (first["id"], False)]
    # Ikkinchi maktabda turib, birinchisiga kodsiz qaytadi
    back = client.post(f"/api/schools/{first['id']}/return", headers=_in(701, second["id"]))
    assert back.status_code == 200 and back.json()["school"]["id"] == first["id"], back.text
