"""Yordamchi «doska» (GUIDES, frontend/js/app.js): ko'rsatiladigan tugmalar sahifalarda haqiqatan bor."""
import re
from pathlib import Path

APP_JS = Path(__file__).resolve().parent.parent / "frontend" / "js" / "app.js"


def _guides_block(source: str) -> str:
    return source[source.index("const GUIDES = {"):source.index("const GUIDE_STORE_KEY")]


def test_doska_tugmalari_sahifalarda_bor():
    """Tugma id'si yoki data-atributi o'zgartirilsa, tanishtiruvdagi qadam jimgina yo'qolib qolmasin."""
    source = APP_JS.read_text(encoding="utf-8")
    block = _guides_block(source)
    markup = source.replace(block, "")
    selectors = re.findall(r'el: "([^"]+)"', block) + re.findall(r"el: '([^']+)'", block)
    assert len(selectors) >= 20, selectors
    missing = []
    for selector in selectors:
        last = selector.split()[-1]  # "#bottom-nav-host [data-nav=\"list\"]" -> oxirgi qism
        if last.startswith("#"):
            found = f'id="{last[1:]}"' in markup
        elif last.startswith("."):
            found = re.search(rf'class="[^"]*\b{re.escape(last[1:])}\b', markup) is not None
        else:
            attr, value = re.fullmatch(r'\[([\w-]+)="([^"]+)"\]', last).groups()
            found = f'{attr}="{value}"' in markup or f"{attr}=\"${{" in markup
        if not found:
            missing.append(selector)
    assert not missing, missing


def test_har_bolim_sahifasida_doska_chaqiriladi():
    source = APP_JS.read_text(encoding="utf-8")
    ids = re.findall(r'^  "?([\w-]+)"?: \[', _guides_block(source), re.M)
    assert set(ids) == {"home", "teacher-home", "test-page", "school-home", "class", "student-home", "pupil-home"}, ids
    for guide_id in ids:
        assert f'maybeGuide("{guide_id}")' in source, guide_id
