"""Orqaga qaytish tarixi (frontend/js/app.js): haqiqiy navigatsiya kodi V8'da, sahifalar soxta."""
import json
from pathlib import Path

import pytest

APP_JS = Path(__file__).resolve().parent.parent / "frontend" / "js" / "app.js"

STUBS = r"""
var window = globalThis; window.scrollY = 0; window.scrollTo = () => {};
var requestAnimationFrame = () => {}; var exitRootPage = false;
class Element {
  constructor(kind, attributes = []) { this.kind = kind; this.attributes = attributes; }
  closest(s) { return s.split(", ").includes(this.kind) ? this : null; }
  hasAttribute(name) { return this.attributes.includes(name); }
}
var appElement = { contains: () => true, firstElementChild: {} };
var listener; var document = { addEventListener: (type, handler) => { listener = handler; } };
var showToast = () => {}; var confirmLeave = async () => true; var screen = "";
function showPage(name) { navScrollTarget(); screen = name; navRecordPage(); }
async function loadHome() { showPage("home"); }
function renderSchoolClasses() { showPage("classes"); }
function renderClassStudentsTab(c) { showPage("class" + c.id); }
function renderClassAttendanceTab(c) { showPage("class" + c.id); }
function openClassTab(c, tab) { tab === "students" ? renderClassStudentsTab(c) : renderClassAttendanceTab(c); }
async function renderClass(id, tab) { openClassTab({ id }, tab); }
async function renderStudentProfile(c, id) { await null; showPage("student" + id); }
"""

SCENARIO = r"""
installNavHistory();
async function tap(kind, action) {
  let stopped = false;
  listener({ target: new Element(kind), preventDefault() {}, stopImmediatePropagation() { stopped = true; } });
  if (!stopped && action) await action();
  for (let i = 0; i < 30; i += 1) await null;
  return screen;
}
async function run(leaveKind) {
  await loadHome();
  await tap("x", () => renderSchoolClasses({}));
  await tap("x", () => renderClass(7, "attendance"));
  await tap("[data-class-nav]", () => openClassTab({ id: 7 }, "students"));
  const seen = [];
  for (const id of [1, 2, 3, 4]) {
    seen.push(await tap("x", () => renderStudentProfile({ id: 7 }, id)));
    seen.push(await tap(leaveKind, () => renderClass(7, "students")));
  }
  seen.push(await tap(".back-button"), await tap(".back-button"));
  return seen;
}
var result = "";
run(LEAVE).then((seen) => { result = JSON.stringify(seen); }, (error) => { result = JSON.stringify(String(error.stack)); });
"""


@pytest.mark.parametrize("leave", [".back-button", "x"], ids=["orqaga", "sinf_kartasi"])
def test_sinfdan_chiqish_oquvchi_profiliga_qaytarmaydi(leave):
    """Bir necha profil ko'rilgach sinfdan chiqilsa — sinflar ro'yxati ochiladi (profildan qanday chiqilgan bo'lmasin)."""
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    source = APP_JS.read_text(encoding="utf-8")
    nav = source[source.index("const NAV_DISPATCHERS = ["):source.index("const TOAST_VISIBLE_MS")]
    context = MiniRacer()
    context.eval(STUBS + nav + f"\nvar LEAVE = {json.dumps(leave)};\n" + SCENARIO)
    assert json.loads(context.eval("result")) == [
        "student1", "class7", "student2", "class7", "student3", "class7", "student4", "class7", "classes", "home",
    ]


GAMES_SCENARIO = r"""
function renderGames() { showPage("games"); }
function renderQuizGame(n) { showPage("quiz" + n); }
function renderGameResult(n) { showPage("result" + n); }
function renderDuelIntro() { showPage("duel"); }
function renderDuelResult() { showPage("duelResult"); }
installNavHistory();
async function tap(kind, action) {
  let stopped = false;
  listener({ target: new Element(kind), preventDefault() {}, stopImmediatePropagation() { stopped = true; } });
  if (!stopped && action) await action();
  for (let i = 0; i < 30; i += 1) await null;
  return screen;
}
async function run() {
  await loadHome();
  await tap("x", () => renderSchoolClasses({}));
  await tap("x", () => renderGames());
  // Ikki marta o'ynaladi: natija vaqt tugaganda o'zi ochiladi (bosishsiz)
  await tap("x", () => renderQuizGame(1));
  renderGameResult(1);
  await tap("x", () => renderQuizGame(2));
  renderGameResult(2);
  await tap("x", () => renderGames()); // natijadagi «O'yinlar»
  // Bellashuv: kirish, o'ynash, natija, natijadagi "←" (o'z ishlovchisi — «O'yinlar»)
  await tap("x", () => renderDuelIntro());
  await tap("x", () => renderDuelResult());
  const seen = [await tap(".back-button", () => renderGames())];
  seen.push(await tap(".back-button"), await tap(".back-button"));
  return seen;
}
var result = "";
run().then((seen) => { result = JSON.stringify(seen); }, (error) => { result = JSON.stringify(String(error.stack)); });
"""


def test_oyinlardan_chiqish_oldingi_panelga_qaytaradi():
    """O'yin va bellashuvlardan keyin «O'yinlar»dagi "←" eski o'yin/natijalarga emas, kelingan panelga qaytaradi."""
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    source = APP_JS.read_text(encoding="utf-8")
    nav = source[source.index("const NAV_DISPATCHERS = ["):source.index("const TOAST_VISIBLE_MS")]
    context = MiniRacer()
    context.eval(STUBS + nav + GAMES_SCENARIO)
    assert json.loads(context.eval("result")) == ["games", "classes", "home"]


OWN_BACK_SCENARIO = r"""
installNavHistory();
async function click(attributes) {
  let stopped = false;
  listener({ target: new Element(".back-button", attributes), preventDefault() {}, stopImmediatePropagation() { stopped = true; } });
  for (let i = 0; i < 30; i += 1) await null;
  return [stopped, screen];
}
async function run() {
  await loadHome();
  navFresh = true;
  renderSchoolClasses({});
  return [await click(["data-own-back"]), await click([])];
}
var result = "";
run().then((seen) => { result = JSON.stringify(seen); }, (error) => { result = JSON.stringify(String(error.stack)); });
"""


def test_ozi_boshqaradigan_orqaga_tugmasi_ushlanmaydi():
    """data-own-back (so'rovnoma qadamlari): umumiy tarix aralashmaydi; oddiy "←" esa bir qadam ortga qaytaradi."""
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    source = APP_JS.read_text(encoding="utf-8")
    nav = source[source.index("const NAV_DISPATCHERS = ["):source.index("const TOAST_VISIBLE_MS")]
    context = MiniRacer()
    context.eval(STUBS + nav + OWN_BACK_SCENARIO)
    assert json.loads(context.eval("result")) == [[False, "classes"], [True, "home"]]
