"""Animatsiya fayllari (css/motion.css, js/motion.js) sahifaga ulangan va keshi to'g'ri yangilanadi."""
import re
from pathlib import Path

from test_api import client  # noqa: F401 — avval sinov sozlamalari o'rnatiladi, keyin backend yuklanadi

from backend.main import VERSIONED_ASSETS

INDEX = (Path(__file__).resolve().parent.parent / "frontend" / "index.html").read_text(encoding="utf-8")


def test_animatsiya_fayllari_ulangan_va_versiyali():
    assets = re.findall(r'(?:src|href)="(/(?:js|css)/[^"?]+)"', INDEX)
    # Ro'yxatda bo'lmagan faylga ?v= qo'yilmaydi — telefonda eski nusxasi keshda qolib ketardi
    assert set(assets) == set(VERSIONED_ASSETS), set(assets) ^ set(VERSIONED_ASSETS)
    styles = [path for path in assets if path.endswith(".css")]
    assert styles[-1] == "/css/motion.css", "motion.css oxirgi ulanishi kerak"
    assert assets.index("/js/motion.js") > assets.index("/js/app.js")
