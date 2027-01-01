"""Hamma bo'lim «Moliya» ko'rinishida (html.ds); mehmon sahifasi va o'quvchi kabineti o'z ko'rinishida qoladi."""
import json
from pathlib import Path

import pytest

JS = Path(__file__).resolve().parent.parent / "frontend" / "js" / "app.js"

MUHIT = """
const classes = new Set();
const document = { documentElement: { classList: {
  contains: (name) => classes.has(name),
  toggle: (name, on) => { on ? classes.add(name) : classes.delete(name); },
} } };
const NEEDS_LOGIN = true;
const FIN_WIDE = { matches: false };
const appElement = { querySelectorAll: () => [] };
let appSession = "", navLastRenderer = "";
const page = { querySelector: () => null, querySelectorAll: () => [] };
function holat(session, renderer, extra) {
  classes.clear(); extra.forEach((name) => classes.add(name));
  appSession = session; navLastRenderer = renderer;
  syncDesign(page);
  return [classes.has("ds"), classes.has("school-root")];
}
"""


@pytest.mark.parametrize(
    "session, renderer, extra, kutilgan",
    [
        ("x", "renderHome", [], [True, False]),
        ("x", "renderSchoolClasses", ["school-mode"], [True, True]),
        ("x", "renderStudentProfile", ["school-mode"], [True, False]),
        ("x", "renderPupilHome", ["pupil-page"], [False, False]),
        ("", "renderWebLogin", [], [False, False]),
    ],
)
def test_umumiy_dizayn_qayerda_yonadi(session, renderer, extra, kutilgan):
    racer = pytest.importorskip("py_mini_racer")
    source = JS.read_text(encoding="utf-8")
    code = source[source.index("const SCHOOL_ROOT_PAGES") : source.index("function schoolNavElement()")]
    context = racer.MiniRacer()
    context.eval(MUHIT + code)
    result = context.eval(f"JSON.stringify(holat({json.dumps(session)}, {json.dumps(renderer)}, {json.dumps(extra)}))")
    assert json.loads(result) == kutilgan
