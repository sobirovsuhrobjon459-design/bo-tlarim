"""Sahifa qayta chizilganda (filtr, oy, fan tanlansa) kirish animatsiyasi qaytadan o'ynamaydi (frontend/js/app.js, V8)."""
import json
import re
from pathlib import Path

import pytest

FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
APP = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

STUBS = r"""
var window = globalThis; window.matchMedia = () => ({ matches: false });
var navReplaying = false, navReplace = false, navIntent = null, navHistory = []; // navigatsiya qismi bu yerda kerak emas
function countUpStats() {}
function anim(name) { return { animationName: name, done: false, finish() { this.done = true; } }; }
function strip(left) { return { className: "audit-chips", scrollLeft: left }; }
function makePage(title, left) {
  const classes = [], anims = ["fade-in", "card-in", "game-shake"].map(anim), strips = [strip(0), strip(left)];
  return {
    anims, strips, classes, children: [], dataset: {}, classList: { add: (name) => classes.push(name) },
    querySelector: () => ({ textContent: title }),
    querySelectorAll: (selector) => (selector === SIDE_SCROLLERS ? strips : []),
    getAnimations: () => anims,
  };
}
"""

SCENARIO = r"""
function open(previous, title) {
  const page = makePage(title, 0);
  rememberSideScrolls(previous);
  animatePageEntrance(page);
  return page;
}
const view = (page) => ({ enter: page.classes.includes("page-enter"), done: page.anims.map((a) => a.done), left: page.strips.map((s) => s.scrollLeft) });
const first = open(null, "Moliya");
const firstView = view(first);
first.strips[1].scrollLeft = 120;
const again = open(first, "Moliya");
const other = open(again, "Lidlar");
JSON.stringify([firstView, view(again), view(other)]);
"""


def _block() -> str:
    start = APP.index('let lastPageSignature = "";')
    return APP[start:APP.index("\n}\n", APP.index("function animatePageEntrance(page)")) + 3]


def test_qayta_chizilgan_sahifa_miltillamaydi():
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    first, again, other = json.loads(MiniRacer().eval(STUBS + _block() + SCENARIO))
    assert first == {"enter": True, "done": [False] * 3, "left": [0, 0]}
    # O'sha sahifa: kirish animatsiyalari tugatiladi, javob animatsiyasi (game-shake) qoladi, lenta joyida turadi
    assert again == {"enter": False, "done": [True, True, False], "left": [0, 120]}
    # Boshqa sahifa: avvalgidek animatsiya bilan ochiladi, lenta boshidan
    assert other == {"enter": True, "done": [False] * 3, "left": [0, 0]}


def test_royxatdagi_animatsiyalar_cssda_bor():
    """CSS'da nomi o'zgarsa, ro'yxat jimgina ishlamay qolardi."""
    names = re.findall(r'"([\w-]+)"', APP[APP.index("const ENTRANCE_ANIMATIONS"):].split("]")[0])
    css = "".join(path.read_text(encoding="utf-8") for path in (FRONTEND / "css").glob("*.css"))
    assert "fade-in" in names
    assert [name for name in names if f"@keyframes {name} " not in css] == []


def test_tanlov_savollari_sahifani_qayta_chizmaydi():
    """So'rovnoma va «AI ustoz»da tanlov joyida belgilanadi — bosilganda butun sahifa chizilmaydi."""
    assert APP.count("drawAiAdvisor(") == 2  # faqat e'loni va sahifani ochish
    assert APP.count("markSurveyPicks(") == 3  # e'loni, o'qituvchi va o'quvchi so'rovnomasi
