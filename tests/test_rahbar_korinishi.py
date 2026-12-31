"""«Rahbar» ko'rinishi (frontend/js/app.js): kim ko'radi, tanlov qanday eslanadi, ilova muassasadan ochiladi."""

import json
from pathlib import Path

import pytest

APP_JS = (Path(__file__).resolve().parents[1] / "frontend" / "js" / "app.js").read_text(encoding="utf-8")


def _function(name: str) -> str:
    start = APP_JS.index(f"function {name}(")
    if APP_JS[start - 6:start] == "async ":
        start -= 6
    return APP_JS[start:APP_JS.index("\n}\n", start) + 3]


def _context(saved: str = ""):
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    context = MiniRacer()
    mode = APP_JS[APP_JS.index("const HOME_MODE_KEY"):APP_JS.index("async function switchHomeMode(")]
    context.eval(f"var store = {json.dumps({'home-mode': saved} if saved else {})};" + """
      var localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
      var log = [], server = null, offline = false;
      var NEEDS_LOGIN = false, appSession = "", initDataExpired = false, isTeacher = true, homeSnapshot = { full_name: "Ali Valiyev" };
      var currentSchool = null, homeData = null;
      var setInstKind = (k) => log.push("kind:" + k), setSchoolId = (id) => log.push("id:" + id), renderSkeleton = () => {};
      var api = async () => { if (offline) throw new Error("internet"); return { school: server }; };
      var renderMySchool = (s) => log.push("maktab:" + s.id), renderWebSidebar = () => {}, refreshHomePlaces = () => {};
      var phIcon = (n) => n, memberAvatarHtml = () => "", VERIFIED_BADGE = "[v]", escapeHtml = (t) => String(t).replace(/</g, "&lt;");
      var ROLE_ICONS = { privateSchool: "maktab-belgi", course: "markaz-belgi" }, POSITION_TITLES = { director: "Direktor", deputy: "Zam direktor" };
    """ + mode + "".join(_function(n) for n in ("homeModeChipHtml", "leaderPlaceIcon", "leaderPlaces", "modeSwitcherListHtml")))
    return context


def _open(context) -> str:
    context.eval("var opened = '?'; openLeaderHome().then((v) => { opened = String(v); }, (e) => { opened = String(e.stack); });")
    return context.eval("opened")


PLACES = [
    {"school_id": 1, "kind": "school", "name": "Ziyo <b>", "role": "owner", "position": None, "verified": True},
    {"school_id": 2, "kind": "course", "name": "Markaz", "role": "teacher", "position": "deputy", "verified": False},
    {"school_id": 3, "kind": "school", "name": "Oddiy", "role": "teacher", "position": None, "verified": False},
    {"school_id": 4, "kind": "school", "name": "Moliyachi", "role": "teacher", "position": "accountant", "verified": False},
    {"school_id": 5, "kind": "club", "name": "Repetitor", "role": "owner", "position": None, "verified": False},
]


def test_royxatda_faqat_rahbar_bolgan_muassasalar():
    context = _context()
    context.eval(f"homeData = {{ places: {json.dumps(PLACES)} }}")
    html = context.eval("modeSwitcherListHtml('Ali', '')")
    assert html.count('data-mode-pick="leader"') == 2
    assert 'data-mode-school="1"' in html and 'data-mode-school="2"' in html
    assert "Maktab admini" in html and "Zam direktor" in html and "Ziyo &lt;b>" in html
    # Muassasasi yo'q yoki oddiy o'qituvchi — oyna avvalgidek ikki qatorli
    context.eval(f"homeData = {{ places: {json.dumps(PLACES[2:])} }}")
    html = context.eval("modeSwitcherListHtml('Ali', '')")
    assert html.count("data-mode-pick=") == 2 and "leader" not in html


def test_tanlov_eslanadi_va_belgi_bitta_qatorda():
    context = _context()
    context.eval(f"homeData = {{ places: {json.dumps(PLACES)} }}; setLeaderHome('course', '2')")
    assert context.eval("store['home-mode']") == "leader:course:2"
    html = context.eval("modeSwitcherListHtml('Ali', '')")
    assert html.count("mode-item-check") == 1
    assert "mode-item-check" in html.split('data-mode-school="2"', 1)[1].split("</button>", 1)[0]
    assert "Rahbar" in context.eval("homeModeChipHtml()")
    context.eval("setPupilMode(false)")
    assert context.eval("leaderHome === null && !('home-mode' in store)") is True


@pytest.mark.parametrize("saved, leader, pupil", [
    ("leader:school:12", '{"kind":"school","id":12}', False), ("pupil", "null", True), ("", "null", False),
    ("leader:club:3", "null", False), ("leader:school:x", "null", False),
])
def test_ilova_qayta_ochilganda_tanlov_oqiladi(saved, leader, pupil):
    context = _context(saved)
    assert context.eval("JSON.stringify(leaderHome)") == leader and context.eval("pupilMode") is pupil


def test_ilova_muassasadan_ochiladi():
    context = _context("leader:course:2")
    context.eval("server = { id: 2, kind: 'course', my_role: 'teacher', my_position: 'director' }")
    assert _open(context) == "true"
    assert context.eval("log.join()") == "kind:course,id:2,maktab:2"


@pytest.mark.parametrize("server", [
    "null", "{ id: 9, kind: 'school', my_role: 'owner' }", "{ id: 2, kind: 'school', my_role: 'teacher', my_position: null }",
], ids=["chiqqan", "boshqa_maktab", "lavozimi_olingan"])
def test_endi_rahbar_bolmasa_oqituvchi_sahifasiga_qaytadi(server):
    context = _context("leader:school:2")
    context.eval(f"server = {server}")
    assert _open(context) == "false"
    assert context.eval("leaderHome === null && !('home-mode' in store)") is True
    # Tanlangan muassasa ham bekor bo'ladi — keyingi so'rovlar unga ketmaydi
    assert context.eval("log.join()").endswith("id:null,kind:school")


def test_internet_yoqligida_tanlov_ochib_ketmaydi():
    context = _context("leader:school:2")
    context.eval("offline = true")
    assert _open(context) == "false"
    assert context.eval("leaderHome === null && store['home-mode']") == "leader:school:2"
