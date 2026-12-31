"""Birinchi kirishda «Maktab yoki o'quv markazi» roli: maktab ochish va undan keyingi holat."""

from pathlib import Path

import pytest

from test_api import as_user, client, reset_database

APP_JS = (Path(__file__).resolve().parents[1] / "frontend" / "js" / "app.js").read_text(encoding="utf-8")


def _open(tg_id: int, name: str = "Yulduz maktabi"):
    headers = as_user(tg_id)
    client.post("/api/me/name", json={"first_name": "Ali", "last_name": "Valiyev"}, headers=headers)
    region = client.get("/api/regions").json()[0]
    return client.post("/api/schools", headers=headers, json={
        "region": region["name"], "district": region["districts"][0], "name": name, "phone": "+998901234567",
        "birth_date": "1990-01-01",
    })


def test_maktab_ochgach_rol_qayta_soralmaydi():
    reset_database()
    assert client.get("/api/me", headers=as_user(7401)).json()["needs_survey"] is True
    assert _open(7401).status_code == 200
    me = client.get("/api/me", headers=as_user(7401)).json()
    assert me["is_teacher"] is True and me["needs_survey"] is False, me
    # Ilova ham eslangan holatni darhol yangilaydi — «o'z rolingizni tanlang» eslatmasi qolib ketmaydi
    body = APP_JS.split("function renderMySchool(", 1)[1].split("showPage(", 1)[0]
    assert "needs_survey: false, is_teacher: true" in body


def test_takror_nomda_togri_yol_korsatiladi():
    reset_database()
    assert _open(7402).status_code == 200
    own, other = _open(7402), _open(7403)
    assert own.status_code == other.status_code == 409
    assert "maktabingiz" in own.json()["detail"], own.text
    assert "taklif havolasini" in other.json()["detail"] and "kod bilan" not in other.json()["detail"], other.text


def test_forma_hamma_bosh_maydonni_belgilab_birinchisiga_qaytaradi():
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    source = "function readFormOrThrow(" + APP_JS.split("function readFormOrThrow(", 1)[1].split("\n}", 1)[0] + "\n}"
    context = MiniRacer()
    context.eval("""
      const marked = [], log = [];
      const field = (id) => ({ id, scrollIntoView: () => log.push("scroll:" + id), focus: () => log.push("focus:" + id) });
      const order = ["viloyat", "nom", "telefon"];
      const appElement = { querySelector: () => { const id = order.find((x) => marked.includes(x)); return id ? field(id) : null; } };
      const bad = (id) => () => { marked.push(id); const e = new Error(id); e.shownInField = true; throw e; };
    """ + source)
    # Telefon oldin tekshirilsa ham, ekran sahifada yuqoriroq turgan «nom»ga boradi
    context.eval("let failed = ''; try { readFormOrThrow(bad('telefon'), () => 1, bad('nom')); } catch (e) { failed = String(e.shownInField); }")
    assert context.eval("failed + '|' + marked.join() + '|' + log.join()") == "true|telefon,nom|scroll:nom,focus:nom"
    assert context.eval("readFormOrThrow(() => 'a', () => 'b').join()") == "a,b"


def test_maktab_ochgach_oldingi_akkauntdan_qolgan_oquvchi_rejimi_ochadi():
    """Qurilmada boshqa akkauntdan o'quvchi rejimi qolgan: maktab ochilgach «←» o'quvchi sahifasiga olib bormasin."""
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    set_mode = "".join(
        f"function {name}(" + APP_JS.split(f"function {name}(", 1)[1].split("\n}", 1)[0] + "\n}\n"
        for name in ("setPupilMode", "setLeaderHome", "isLeaderPlace")
    )
    body = APP_JS.split("function renderMySchool(", 1)[1].split("showPage(", 1)[0]
    context = MiniRacer()
    context.eval("""
      const store = { "home-mode": "pupil" };
      const localStorage = { setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
      const setInstKind = () => {}, setSchoolId = () => {};
      const HOME_MODE_KEY = "home-mode";
      let leaderHome = null, pupilMode = true, isTeacher = false, currentSchool = null, schoolMembershipKnown = false, homeSnapshot = null;
    """ + set_mode + "\nfunction renderMySchool(" + body + "}")
    # Roli allaqachon bor o'qituvchi o'quvchi rejimini o'zi tanlagan — maktabiga kirishi uni o'chirmaydi
    context.eval("homeSnapshot = { needs_survey: false, is_teacher: true }; renderMySchool({ id: 1, kind: 'school' });")
    assert context.eval("pupilMode + '|' + store['home-mode']") == "true|pupil"
    context.eval("homeSnapshot = { needs_survey: true, is_teacher: false }; renderMySchool({ id: 1, kind: 'school' });")
    assert context.eval("[pupilMode, 'home-mode' in store, isTeacher].join()") == "false,false,true"
    # Yangi maktab egasi — ilova bundan keyin ham maktabidan ochiladi; repetitor esa o'qituvchi sahifasidan
    context.eval("homeSnapshot = { needs_survey: true }; renderMySchool({ id: 5, kind: 'school', my_role: 'owner' });")
    assert context.eval("store['home-mode']") == "leader:school:5"
    context.eval("homeSnapshot = { needs_survey: true }; renderMySchool({ id: 6, kind: 'club', my_role: 'owner' });")
    assert context.eval("'home-mode' in store") is False
