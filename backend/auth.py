"""
Autentifikatsiya fayli:

1) Telegram initData tekshiruvi (validate_init_data)
2) FastAPI Depends() orqali ishlatiladigan umumiy funksiyalar (get_db, get_current_user, ...)

MUHIM: o'qituvchi uchun alohida login/parol yo'q. Telegram orqali kim ekani
allaqachon aniq (tg_id) — "o'qituvchi" bo'lish shunchaki shu foydalanuvchiga
tegishli Teacher yozuvi borligini bildiradi (qarang: get_current_teacher).
"""

import hashlib
import hmac
import json
import time
from urllib.parse import parse_qsl

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .database import (
    ADMIN_ID,
    is_admin_tg,
    BOT_TOKEN,
    DEV_MODE,
    APP_SESSION_IDLE_LIMIT,
    AppSession,
    SchoolMember,
    SessionLocal,
    Teacher,
    User,
    utcnow,
    merge_user_balance,
    welcome_credits_for,
)

# Seansning oxirgi faolligi har so'rovda emas, shuncha vaqtda bir marta yoziladi (bazaga ortiqcha yuk bo'lmasin)
APP_SESSION_TOUCH_SECONDS = 10 * 60

INIT_DATA_MAX_AGE_SECONDS = 24 * 60 * 60  # 1 kun


class InitDataError(Exception):
    """initData yaroqsiz yoki soxta bo'lsa shu xato ko'tariladi."""


# ========== 1) Telegram initData tekshiruvi ==========


def validate_init_data(init_data: str) -> dict:
    """
    initData imzosini tekshiradi va ichidagi Telegram foydalanuvchisi ma'lumotini qaytaradi.

    Rasmiy algoritm: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
    """

    if not init_data:
        raise InitDataError("initData bo'sh")

    parsed_fields = dict(parse_qsl(init_data, keep_blank_values=True))

    received_hash = parsed_fields.pop("hash", None)
    if not received_hash:
        raise InitDataError("hash maydoni topilmadi")

    check_string = "\n".join(f"{key}={value}" for key, value in sorted(parsed_fields.items()))

    secret_key = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
    expected_hash = hmac.new(secret_key, check_string.encode(), hashlib.sha256).hexdigest()

    if not BOT_TOKEN:
        # Token sozlanmagan bo'lsa, yuqoridagi imzo bo'sh kalit bilan hisoblanadi —
        # ya'ni soxta initData ham o'tib ketishi mumkin. Shuning uchun to'smaymiz.
        raise InitDataError("server sozlanmagan (BOT_TOKEN yo'q)")

    if not hmac.compare_digest(expected_hash, received_hash):
        raise InitDataError("imzo noto'g'ri — bu so'rov Telegramdan kelmagan bo'lishi mumkin")

    try:
        auth_date = int(parsed_fields.get("auth_date", 0))
    except ValueError:
        raise InitDataError("auth_date noto'g'ri")

    if time.time() - auth_date > INIT_DATA_MAX_AGE_SECONDS:
        raise InitDataError("initData eskirgan, Mini App'ni qaytadan oching")

    user_json = parsed_fields.get("user")
    if not user_json:
        raise InitDataError("foydalanuvchi ma'lumoti topilmadi")

    # Buzilgan JSON kelsa, 500 emas — tushunarli 401 qaytishi kerak
    try:
        telegram_user = json.loads(user_json)
    except ValueError:
        raise InitDataError("foydalanuvchi ma'lumoti o'qilmadi")

    if not isinstance(telegram_user, dict) or not isinstance(telegram_user.get("id"), int):
        raise InitDataError("foydalanuvchi ma'lumoti noto'g'ri")

    return telegram_user


# ========== 2) FastAPI Depends() funksiyalari ==========


def get_db():
    """Har bir so'rov uchun alohida ma'lumotlar bazasi session'i ochadi va oxirida yopadi."""
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()


def app_session_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def get_current_user(
    x_init_data: str = Header(default=""),
    x_dev_user: str = Header(default=""),
    db: Session = Depends(get_db),
    x_app_session: str = Header(default=""),
    user_agent: str = Header(default=""),
) -> User:
    """
    So'rov header'idagi Telegram initData'ni tekshiradi va shu foydalanuvchini
    ma'lumotlar bazasidan topadi. Birinchi marta kelgan foydalanuvchi bo'lsa,
    avtomatik yangi yozuv yaratiladi.
    """

    telegram_user = None

    if x_init_data:
        try:
            telegram_user = validate_init_data(x_init_data)
        except InitDataError as error:
            raise HTTPException(status_code=401, detail=str(error))
    elif x_app_session:
        # Android ilova: bot orqali tasdiqlangan seans (qarang: main.py, "Android ilovaga kirish")
        session = db.scalar(
            select(AppSession).where(AppSession.token_hash == app_session_hash(x_app_session), AppSession.revoked_at.is_(None))
        )
        user = db.get(User, session.user_id) if session else None
        if not user:
            raise HTTPException(status_code=401, detail="Seans tugagan — ilovaga qaytadan kiring")
        now = utcnow()
        last_active = session.last_seen_at or session.created_at
        if now - last_active > APP_SESSION_IDLE_LIMIT:
            # 90 kun ishlatilmagan qurilma — avtomatik chiqariladi
            session.revoked_at = now
            db.commit()
            raise HTTPException(status_code=401, detail="Bu qurilmada 90 kundan beri kirilmagan — qaytadan kiring")
        if not session.last_seen_at or (now - session.last_seen_at).total_seconds() > APP_SESSION_TOUCH_SECONDS:
            session.last_seen_at = now
            if user_agent and not session.user_agent:
                session.user_agent = user_agent[:300]
            db.commit()
        return user
    elif DEV_MODE and x_dev_user:
        # Faqat lokal sinov uchun: Telegram'siz, oddiy brauzerda tekshirish imkoni
        telegram_user = {"id": int(x_dev_user), "first_name": "Dev", "last_name": x_dev_user}
    else:
        raise HTTPException(status_code=401, detail="Autentifikatsiya ma'lumoti yo'q")

    user = db.scalar(select(User).where(User.tg_id == telegram_user["id"]))

    username = (telegram_user.get("username") or "").strip() or None
    photo_url = (telegram_user.get("photo_url") or "").strip()[:500] or None

    if not user:
        full_name = f'{telegram_user.get("first_name", "")} {telegram_user.get("last_name", "")}'.strip()
        user = User(tg_id=telegram_user["id"], full_name=full_name, username=username, photo_url=photo_url)
        db.add(user)
        try:
            db.commit()
            db.refresh(user)
        except IntegrityError:
            # Ilova birinchi ochilganda bir nechta so'rovni BIR VAQTDA yuboradi —
            # ikkinchisi foydalanuvchini ham yaratmoqchi bo'lib, "tg_id band" xatosini
            # olardi (yangi o'quvchilarning ~2%ida 500 xato). Endi birinchisi yaratganini olamiz.
            db.rollback()
            user = db.scalar(select(User).where(User.tg_id == telegram_user["id"]))
            if not user:
                raise
    elif x_init_data and (user.username != username or (photo_url and user.photo_url != photo_url)):
        # Username va profil rasmi har kirishda yangilanadi
        user.username = username
        if photo_url:
            user.photo_url = photo_url
        db.commit()

    return user


def find_current_user_id(
    x_init_data: str = Header(default=""),
    x_dev_user: str = Header(default=""),
    x_app_session: str = Header(default=""),
    db: Session = Depends(get_db),
) -> int | None:
    """So'rov qaysi hisobdan kelgani; hisob bo'lmasa — None (xato bermaydi, yangi hisob ham ochmaydi)."""

    if x_init_data:
        try:
            tg_id = validate_init_data(x_init_data)["id"]
        except InitDataError:
            return None
    elif x_app_session:
        session = db.scalar(
            select(AppSession).where(AppSession.token_hash == app_session_hash(x_app_session), AppSession.revoked_at.is_(None))
        )
        if not session or utcnow() - (session.last_seen_at or session.created_at) > APP_SESSION_IDLE_LIMIT:
            return None
        return session.user_id
    elif DEV_MODE and x_dev_user.isdigit():
        tg_id = int(x_dev_user)
    else:
        return None
    return db.scalar(select(User.id).where(User.tg_id == tg_id))


def ensure_school_teacher(db: Session, user: User) -> Teacher | None:
    """
    Ta'lim muassasasi a'zosi (havola yoki kod orqali qo'shilgan o'qituvchi, maktab egasi) Test
    markazida ham o'qituvchi bo'ladi — alohida ro'yxatdan o'tish shart emas (sinfda sinov
    yaratish shunga tayanadi). Teacher yozuvi bo'lmasa, avtomatik ochiladi.
    """

    teacher = db.scalar(select(Teacher).where(Teacher.user_id == user.id))
    if teacher:
        return teacher
    member = db.scalar(select(SchoolMember.id).where(SchoolMember.user_id == user.id, SchoolMember.left_at.is_(None)))
    if not member:
        return None
    teacher = Teacher(user_id=user.id, credits=welcome_credits_for(db, user.tg_id))
    db.add(teacher)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()  # shu payt boshqa so'rov ochib qo'ydi
        teacher = db.scalar(select(Teacher).where(Teacher.user_id == user.id))
        return teacher
    # O'quvchi sifatida to'plagan puli yangi o'qituvchi hisobiga o'tadi
    if merge_user_balance(user, teacher):
        db.commit()
    return teacher


def get_current_teacher(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Teacher:
    """Joriy foydalanuvchiga tegishli Teacher yozuvi borligini tekshiradi (login/parolsiz).
    Muassasa a'zosiga yozuv avtomatik ochiladi."""

    teacher = ensure_school_teacher(db, user)
    if not teacher:
        raise HTTPException(status_code=403, detail="Siz hali o'qituvchi sifatida ro'yxatdan o'tmagansiz")

    return teacher


def get_current_admin(user: User = Depends(get_current_user)) -> User:
    """Joriy foydalanuvchining Telegram ID'si ADMIN_ID bilan mosligini tekshiradi."""

    if not is_admin_tg(user.tg_id):
        raise HTTPException(status_code=403, detail="Bu bo'lim faqat admin uchun")

    return user
