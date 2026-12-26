"""Hisobni o'chirish: iPhone apostrofi bilan yozilgan tasdiq so'zi va sinov akkaunti ID'si bilan to'qnashuv."""

from test_api import SessionLocal, as_user, client, reset_database


def test_hisobni_ochirish_sinov_akkaunti_id_si_bilan_toqnashmaydi():
    import backend.main as main
    from backend.database import User

    reset_database()
    with SessionLocal() as session:
        # Google Play tekshiruvchisi (tg_id=-100) va id=100 bo'lgan oddiy foydalanuvchi
        session.add(User(tg_id=main.REVIEW_TG_ID, full_name="Demo o'qituvchi"))
        session.add(User(id=100, tg_id=777100, full_name="Ali Valiyev"))
        session.commit()

    # iPhone klaviaturasi egri apostrof (’) qo'yadi — baribir qabul qilinadi
    deleted = client.post("/api/me/delete", json={"confirm": "O’CHIRISH"}, headers=as_user(777100))
    assert deleted.status_code == 200, deleted.text
    with SessionLocal() as session:
        old = session.get(User, 100)
        assert old.deleted_at is not None and old.tg_id < 0 and old.tg_id != main.REVIEW_TG_ID
        assert session.query(User).filter_by(tg_id=main.REVIEW_TG_ID).one().deleted_at is None


def test_hisob_ochirilsa_oquvchi_kabinetidagi_telegram_uziladi():
    """Faqat o'chirilgan hisobning Telegrami uziladi — ota-onasiniki qoladi."""
    from backend.database import PupilAccount, PupilTelegram

    reset_database()
    owner = as_user(701)
    client.post("/api/schools", json={"region": "Toshkent shahri", "district": "Chilonzor tumani",
                                      "name": "Ilm maktabi"}, headers=owner)
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=owner).json()["id"]
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=owner)
    client.get(f"/api/classes/{cid}/pupil-logins", headers=owner)
    with SessionLocal() as session:
        account = session.query(PupilAccount).one()
        session.add(PupilTelegram(account_id=account.id, tg_id=777200, role="pupil"))
        session.add(PupilTelegram(account_id=account.id, tg_id=777300, role="parent"))
        session.commit()

    deleted = client.post("/api/me/delete", json={"confirm": "O'CHIRISH"}, headers=as_user(777200))
    assert deleted.status_code == 200, deleted.text
    with SessionLocal() as session:
        assert [link.tg_id for link in session.query(PupilTelegram).all()] == [777300]


def test_hisob_ochirilsa_qurilmadagi_eski_maktab_ham_unutiladi():
    """«Mening maktabim» kartasi qurilma xotirasidan chiziladi: hisob o'chgach hech narsa qolmasin."""
    import json
    from pathlib import Path

    import pytest

    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    source = (Path(__file__).parent.parent / "frontend/js/app.js").read_text(encoding="utf-8")
    start = source.index('const PUPIL_SESSION_KEY = "pupil-session"')
    block = source[start:source.index("/* --- 💳 Online to'lov", start)]
    context = MiniRacer()
    context.eval("""
      var store = {"pupil-session": "t1", "pupil-school": "{}", "home-mode": "pupil",
                   "pupil-children": JSON.stringify([{token: "t1", school_name: "A"}, {token: "t2", school_name: "B"}])};
      var localStorage = {getItem: (k) => k in store ? store[k] : null,
                          setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }};
      var closed = [];
      var fetch = (path, options) => { closed.push(path + " " + options.headers["X-Pupil-Session"]); return Promise.resolve(); };
    """)
    context.eval(block + "\nforgetAllPupils();")
    assert json.loads(context.eval("JSON.stringify([store, closed, pupilSession, pupilChildren()])")) == [
        {"home-mode": "pupil"}, ["/api/pupil/logout t1", "/api/pupil/logout t2"], "", []]

    confirm = source[source.index('await api("/api/me/delete", {'):]
    assert "forgetAllPupils();" in confirm[:confirm.index("renderAccountDeleted();")]
    # Oddiy «Chiqish»da ham: qurilmaga kirgan keyingi odam eski maktabni ko'rmasin
    logout = source[source.index("async function appLogout()"):]
    assert "forgetAllPupils();" in logout[:logout.index("renderAppLogin();")]


def test_hisob_ochirilsa_oquvchi_kabineti_hamma_qurilmada_yopiladi():
    """Shu hisobdan ochilgan kabinetlar yopiladi; hisobsiz va boshqa hisobdan ochilganlari ishlayveradi."""
    import backend.main as main
    from backend.database import User

    reset_database()
    main._pupil_ip_failures.clear()
    owner, ali, ota = as_user(701), as_user(777200), as_user(777300)
    school = client.post("/api/schools", json={"region": "Toshkent shahri", "district": "Chilonzor tumani",
                                               "name": "Ilm maktabi"}, headers=owner).json()["school"]
    cid = client.post("/api/classes", json={"name": "7-A"}, headers=owner).json()["id"]
    client.post(f"/api/classes/{cid}/students", json={"full_name": "Aliyev Vali"}, headers=owner)
    vali = client.get(f"/api/classes/{cid}/pupil-logins", headers=owner).json()["students"][0]
    client.get("/api/me", headers=ali)
    client.get("/api/me", headers=ota)

    def kirish(headers):
        response = client.post("/api/pupil/login", headers=headers, json={
            "school_id": school["id"], "login": vali["login"], "password": vali["password"]})
        assert response.status_code == 200, response.text
        return {"X-Pupil-Session": response.json()["token"]}

    telefon, kompyuter, hisobsiz, otasi = kirish(ali), kirish(ali), kirish({}), kirish(ota)
    # Hisobi yo'q yoki yaroqsiz seans kirishga xalaqit bermaydi va yangi hisob ochmaydi
    kirish({"X-App-Session": "eskirgan"})
    kirish(as_user(999888))
    with SessionLocal() as session:
        assert session.query(User).filter_by(tg_id=999888).count() == 0

    assert client.get("/api/me/delete-info", headers=ali).json()["pupil_cabinets"] == 2
    assert client.post("/api/me/delete", json={"confirm": "O'CHIRISH"}, headers=ali).status_code == 200
    statuses = [client.get("/api/pupil/me", headers=item).status_code for item in (telefon, kompyuter, hisobsiz, otasi)]
    assert statuses == [401, 401, 200, 200]
