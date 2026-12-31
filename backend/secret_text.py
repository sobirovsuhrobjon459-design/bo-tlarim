"""
Bazada shifrlab saqlanadigan matn (hozircha — maktab o'quvchilarining paroli).

Kurator va o'quvchining o'zi parolni ko'rib turishi kerak, shuning uchun faqat izini (hash) saqlab bo'lmaydi.
Ustun turi `EncryptedText` bo'lsa, kod odatdagidek oddiy matn bilan ishlaydi, bazaga esa shifr yoziladi.

Kalit bazada ham, zaxira nusxada ham YO'Q — faqat serverda turadi:
  1) .env dagi PASSWORD_KEY (istalgan uzun tasodifiy matn). Almashtirilsa — "yangi,eski" ko'rinishida yoziladi:
     server ishga tushganda parollar yangi kalitga o'tadi, keyin eskisini olib tashlash mumkin;
  2) u bo'lmasa — loyiha papkasidagi `.password_key` fayli (birinchi ishga tushishda o'zi yaratiladi).
Kalit bot tokenidan olinmaydi: zaxira nusxa Telegram'ga boradi, token esa o'sha akkauntdagi BotFather'da ko'rinadi.

Kalit yo'qolsa, parollar o'qilmaydi — kurator o'quvchiga yangisini beradi (qolgan ma'lumotga ta'siri yo'q).
"""

from __future__ import annotations

import base64
import hashlib
import logging
import os
import secrets
import time
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from sqlalchemy import Text
from sqlalchemy.types import TypeDecorator

PREFIX = "enc1:"  # shifrlangan qiymat belgisi; usul almashsa — enc2:
KEY_FILE = Path(__file__).resolve().parent.parent / ".password_key"


def _key_from_file(path: Path) -> str:
    """Kalit faylini o'qiydi, bo'lmasa yaratadi. Ikki jarayon birga yaratsa ham kalit bitta bo'ladi (O_EXCL)."""

    try:
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        for _ in range(50):  # boshqa jarayon hali yozib ulgurmagan bo'lishi mumkin
            if key := path.read_text(encoding="ascii").strip():
                return key
            time.sleep(0.1)
        raise RuntimeError(f"Parol kaliti fayli bo'sh: {path}")
    key = secrets.token_urlsafe(32)
    with os.fdopen(descriptor, "w", encoding="ascii") as file:
        file.write(key + "\n")
    logging.getLogger("backend").warning("Parol kaliti yaratildi: %s — nusxasini xavfsiz joyda saqlang", path)
    return key


def _ciphers(keys: str) -> list[Fernet]:
    return [Fernet(base64.urlsafe_b64encode(hashlib.sha256(b"chittak-password:" + key.strip().encode()).digest()))
            for key in keys.split(",") if key.strip()]


_all = _ciphers(os.getenv("PASSWORD_KEY", "")) or _ciphers(_key_from_file(KEY_FILE))
_current, _any = _all[0], MultiFernet(_all)


def encrypt(value: str) -> str:
    return PREFIX + _current.encrypt(value.encode()).decode("ascii")


def decrypt(stored: str) -> str:
    """Shifrni ochadi; shifrlanmagan (eski) qiymat o'zicha qaytadi. Kalit mos kelmasa — ValueError."""

    if not stored.startswith(PREFIX):
        return stored
    try:
        return _any.decrypt(stored[len(PREFIX):].encode()).decode()
    except InvalidToken:
        raise ValueError("Parol kaliti mos emas") from None


def is_current(stored: str) -> bool:
    """Qiymat hozirgi asosiy kalit bilan shifrlanganmi (yo'q bo'lsa — qayta yozish kerak)."""

    if not stored.startswith(PREFIX):
        return False
    try:
        _current.decrypt(stored[len(PREFIX):].encode())
        return True
    except InvalidToken:
        return False


class EncryptedText(TypeDecorator):
    """Kodda — oddiy matn, bazada — shifr. Bu ustun bo'yicha SQL'da qidirib bo'lmaydi (shifr har safar boshqacha)."""

    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return None if value is None else encrypt(value)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        try:
            return decrypt(value)
        except ValueError:
            logging.getLogger("backend").error("O'quvchi paroli ochilmadi: PASSWORD_KEY yoki .password_key mos emas")
            return None
