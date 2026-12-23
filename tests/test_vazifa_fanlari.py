"""Vazifalar bo'limi: sinfga biriktirilgan fanlar, har birining topshirig'i va tekshirish navbati."""

from test_api import as_user, client

from test_assignments import _setup


def _cards(cid, tg_id):
    data = client.get(f"/api/classes/{cid}/assignments", headers=as_user(tg_id)).json()
    return {card["subject"]: card for card in data["subject_cards"]}


def _give(cid, tg_id, subject, title="Mashq"):
    return client.post(f"/api/classes/{cid}/assignments", headers=as_user(tg_id), json={
        "kind": "task", "subject": subject, "title": title, "body": "12-mashq", "max_score": 5})


def test_vazifa_fanlari_sinfga_biriktirilganlari_chiqadi():
    cid, _ = _setup()
    # Fan biriktirilmagan: rahbarda ro'yxat bo'sh, fan o'qituvchisi esa o'z fanidan topshiriq bera oladi
    assert _cards(cid, 701) == {}
    assert list(_cards(cid, 702)) == ["Ingliz tili"] and not _cards(cid, 702)["Ingliz tili"]["attached"]

    saved = client.put(f"/api/classes/{cid}/subjects", headers=as_user(701), json={"subjects": ["Kimyo", "Ingliz tili", "Tarix"]})
    assert saved.status_code == 200, saved.text
    # Rahbariyat: biriktirilganlarning hammasi, belgilangan tartibda (o'zining biriktirilmagan fani aralashmaydi)
    admin = _cards(cid, 701)
    assert list(admin) == ["Kimyo", "Ingliz tili", "Tarix"]
    assert all(card["attached"] and card["can_create"] for card in admin.values())
    # Fan o'qituvchisi: faqat o'ziniki
    assert list(_cards(cid, 702)) == ["Ingliz tili"] and _cards(cid, 702)["Ingliz tili"]["can_create"]
    assert _give(cid, 702, "Kimyo").status_code == 403

    # Biriktirilmagan, lekin topshirig'i bor fan yo'qolib qolmaydi
    assert _give(cid, 701, "Matematika").status_code == 200
    admin = _cards(cid, 701)
    assert list(admin) == ["Kimyo", "Ingliz tili", "Tarix", "Matematika"] and not admin["Matematika"]["attached"]


def test_vazifa_fanlari_tekshirish_navbati_fan_boyicha():
    cid, pupil = _setup()
    client.put(f"/api/classes/{cid}/subjects", headers=as_user(701), json={"subjects": ["Kimyo", "Ingliz tili"]})
    english = _give(cid, 702, "Ingliz tili", "Essay").json()
    chemistry = _give(cid, 703, "Kimyo", "Formula").json()
    for item in (english, chemistry):
        assert client.post(f"/api/pupil/assignments/{item['id']}/submit", headers=pupil, json={"text": "Javob"}).status_code == 200

    assert {name: card["to_review"] for name, card in _cards(cid, 701).items()} == {"Kimyo": 1, "Ingliz tili": 1}
    url = f"/api/assignments/review-queue?class_id={cid}"
    assert client.get(url, headers=as_user(701)).json()["count"] == 2
    only = client.get(f"{url}&subject=kimyo", headers=as_user(701)).json()
    assert only["count"] == 1 and only["items"][0]["title"] == "Formula"


def test_vazifa_fanlari_oqituvchisi_oquv_rejadan():
    cid, _ = _setup()
    from test_api import main
    with main.SessionLocal() as db:
        school_class = db.get(main.SchoolClass, cid)
        teacher = db.query(main.User).filter(main.User.full_name.contains("Dilnoza")).one()
        db.add(main.ClassSubjectPlan(school_id=school_class.school_id, class_id=cid, subject="Kimyo", hours=2, teacher_user_id=teacher.id))
        db.commit()
        name = teacher.full_name
    assert _cards(cid, 701)["Kimyo"]["teachers"] == [name] and _cards(cid, 701)["Kimyo"]["attached"]
