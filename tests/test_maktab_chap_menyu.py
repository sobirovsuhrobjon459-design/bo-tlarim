"""Maktabning chap menyusi (saytda, kompyuterda) va «O'quvchi to'lovlari» plitkasi (frontend/js/app.js, V8)."""
import json
from pathlib import Path

import pytest

APP = (Path(__file__).resolve().parent.parent / "frontend" / "js" / "app.js").read_text(encoding="utf-8")

STUBS = r"""
var currentSchool = null, currentClass = null, navLastRenderer = "", lastClassesScope = "mine", schoolOverviewCache = null;
var solo = false;
function isSoloTutor() { return solo; }
function isLeader(school) { return Boolean(school && school.is_leader); }
function isCenterBoard() { return false; }
function svgIcon() { return ""; }
function formatNumber(value) { return String(value); }
function schoolMenuItem(target) { return target; }
"""


def _block(start: str, end: str) -> str:
    begin = APP.index(start)
    return APP[begin:APP.index(end, begin)]


def _run(scenario: str):
    MiniRacer = pytest.importorskip("py_mini_racer").MiniRacer
    code = (
        STUBS
        + _block("const SCHOOL_NAV_PAGES", "// Har sahifa chizilganda (showPage): menyu")
        + _block("function schoolPaymentsTileHtml", "// Sinf tanlash oynasi")
        + scenario
    )
    return json.loads(MiniRacer().eval(code))


def test_moliyani_koradiganga_oquvchi_tolovlari_alohida_chiqmaydi():
    result = _run(r"""
    const overview = { can: { payments: true }, stats: {}, unassigned: null };
    schoolOverviewCache = overview;
    const director = { is_leader: true, can_see_all_payments: true };
    const curator = { is_leader: false, can_see_all_payments: false };
    const keys = (school) => schoolNavItems(school).map((item) => item[0]);
    JSON.stringify({
      directorTile: schoolPaymentsTileHtml(overview, director),
      curatorTile: schoolPaymentsTileHtml(overview, curator),
      director: keys(director),
      curator: keys(curator),
    });
    """)
    assert result["directorTile"] == ""
    assert result["curatorTile"] == "payments"
    assert "finance" in result["director"] and "payments" not in result["director"]
    assert "payments" in result["curator"] and "finance" not in result["curator"]


def test_yonib_turadigan_band():
    result = _run(r"""
    const seen = [];
    const at = (renderer) => { navLastRenderer = renderer; seen.push(schoolNavActiveId()); };
    currentSchool = { can_see_all_payments: true };
    at("renderMySchool");
    lastClassesScope = "all"; at("renderSchoolClasses");
    currentClass = { is_group: true }; at("renderClassStudentsTab");
    currentClass = { is_group: false }; at("renderClassStudentsTab");
    at("renderClassPayments");
    at("renderTeacherDashboard");
    JSON.stringify(seen);
    """)
    # Direktorga sinf to'lovlari — «Moliya» bandi; maktabdan tashqari sahifada menyu yo'q (null)
    assert result == ["school", "classes-all", "groups", "classes-all", "finance", None]
