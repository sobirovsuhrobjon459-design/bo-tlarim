"""
Zaxira nusxadan (admin'ga Telegram orqali keladigan backup_*.json.gz, uning qismlari
backup_*.json.gz.part1of2 … yoki eski backup_*.json) bazani tiklash.

Ishlatish (loyihaning bosh papkasidan):

    # 1) DATABASE_URL — tiklanadigan (yangi, BO'SH) baza manzili
    # 2) Fayl — botdan kelgan zaxira nusxa. Qismlarga bo'lingan bo'lsa, hammasini bitta papkaga
    #    qo'ying va istalgan bittasini ko'rsating — qolganlari yonidan o'zi topiladi
    python -m backend.restore_backup backup_2026-10-08_12-00.json.gz

O'quvchi parollari nusxada shifrlangan. Tiklashdan OLDIN eski serverning kalitini qo'ying: .env dagi PASSWORD_KEY
(yoki loyiha papkasiga .password_key fayli). Kalit yo'qolgan bo'lsa: --skip-passwords — parollarsiz tiklanadi,
kuratorlar o'quvchilarga yangi parol beradi.

Xavfsizlik: baza bo'sh bo'lmasa, skript hech narsa yozmaydi (mavjud
ma'lumotlarni ustidan yozib, aralashtirib yubormaslik uchun). Ataylab
ustiga yozish kerak bo'lsa: --force (avval eski bazaning nusxasini oling!).
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import Boolean, Date, DateTime, func, insert, select, text

from .database import IS_SQLITE, Base, SessionLocal, engine
from .secret_text import EncryptedText, decrypt


def _convert(value, column, skip_passwords: bool = False):
    """JSON'dagi matnni ustun turiga qaytaradi (sana/vaqt, mantiqiy qiymat)."""

    if value is None:
        return None
    column_type = column.type
    if isinstance(column_type, EncryptedText):
        try:
            return decrypt(value)  # yozishda hozirgi kalit bilan qayta shifrlanadi
        except ValueError:
            if skip_passwords:
                return None
            raise RuntimeError("O'quvchi parollarini ochadigan kalit topilmadi. Eski serverdagi PASSWORD_KEY ni .env ga "
                               "(yoki .password_key faylini) qo'ying. Kalit yo'qolgan bo'lsa: --skip-passwords") from None
    if isinstance(column_type, DateTime) and isinstance(value, str):
        return datetime.fromisoformat(value)
    if isinstance(column_type, Date) and isinstance(value, str):
        return date.fromisoformat(value[:10])
    if isinstance(column_type, Boolean) and isinstance(value, str):
        return value.lower() in ("1", "true", "t", "yes")
    return value


def restore(backup: dict, force: bool = False, skip_passwords: bool = False) -> dict[str, int]:
    """Zaxira nusxadagi barcha jadvallarni bazaga yozadi. Har jadvalga yozilgan qatorlar sonini qaytaradi."""

    Base.metadata.create_all(engine)
    tables = backup.get("tables") or {}

    with SessionLocal() as session:
        existing = {
            table.name: session.scalar(select(func.count()).select_from(table))
            for table in Base.metadata.sorted_tables
        }
        if any(existing.values()) and not force:
            busy = ", ".join(f"{name}={count}" for name, count in existing.items() if count)
            raise RuntimeError(
                f"Baza bo'sh emas ({busy}). Ma'lumotlar aralashib ketmasligi uchun tiklash to'xtatildi. "
                "Bo'sh bazaga tiklang yoki --force bilan ishga tushiring."
            )

        restored: dict[str, int] = {}
        # Bog'liqlik tartibida (avval users, keyin teachers, tests ...) — tashqi kalitlar buzilmasin
        if force:
            for table in reversed(Base.metadata.sorted_tables):
                session.execute(table.delete())

        for table in Base.metadata.sorted_tables:
            rows = tables.get(table.name) or []
            columns = {column.name: column for column in table.columns}
            prepared = [
                {name: _convert(value, columns[name], skip_passwords) for name, value in row.items() if name in columns}
                for row in rows
            ]
            if prepared:
                session.execute(insert(table), prepared)
            restored[table.name] = len(prepared)

        # PostgreSQL: id hisoblagichlari tiklangan eng katta id'dan davom etsin,
        # aks holda keyingi yangi yozuv "duplicate key" xatosi bilan yiqiladi.
        if not IS_SQLITE:
            for table in Base.metadata.sorted_tables:
                if "id" in table.columns and restored.get(table.name):
                    session.execute(
                        text(
                            f"SELECT setval(pg_get_serial_sequence('{table.name}', 'id'), "
                            f"(SELECT MAX(id) FROM {table.name}))"
                        )
                    )

        session.commit()
    return restored


def backup_files(file: str | Path) -> list[Path]:
    """Nusxaning fayllari tartib bilan: oddiy nusxa — o'zi, qismga bo'lingani — hamma qismlari."""

    path = Path(file)
    match = re.fullmatch(r"(.+)\.part\d+of(\d+)", path.name)
    if not match:
        return [path]
    base, total = match.group(1), int(match.group(2))
    parts = [path.with_name(f"{base}.part{number}of{total}") for number in range(1, total + 1)]
    missing = [part.name for part in parts if not part.is_file()]
    if missing:
        raise RuntimeError(f"Zaxira nusxaning qismlari yetishmayapti: {', '.join(missing)}")
    return parts


def load_backup(file: str | Path) -> dict:
    """Nusxani o'qiydi: siqilgan (.gz), qismlarga bo'lingan yoki eski oddiy .json."""

    data = b"".join(part.read_bytes() for part in backup_files(file))
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    return json.loads(data)


def main() -> int:
    parser = argparse.ArgumentParser(description="Zaxira nusxadan bazani tiklash")
    parser.add_argument("file", help="botdan kelgan backup_*.json.gz fayli yoki uning istalgan qismi")
    parser.add_argument("--force", action="store_true", help="bo'sh bo'lmagan bazani tozalab, ustiga yozish")
    parser.add_argument("--skip-passwords", action="store_true",
                        help="parol kaliti yo'qolgan bo'lsa: o'quvchi parollarisiz tiklash")
    args = parser.parse_args()

    try:
        backup = load_backup(args.file)
        print(f"Zaxira sanasi: {backup.get('exported_at', '?')}")
        restored = restore(backup, force=args.force, skip_passwords=args.skip_passwords)
    except (RuntimeError, OSError, EOFError, ValueError) as error:
        print(f"TO'XTATILDI: {error}")
        return 1

    for name, count in restored.items():
        print(f"  {name}: {count} ta")
    print(f"Tayyor — jami {sum(restored.values())} ta yozuv tiklandi.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
