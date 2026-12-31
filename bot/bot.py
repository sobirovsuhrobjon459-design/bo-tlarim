"""
Telegram bot.

Vazifasi: foydalanuvchi /start bosganda salomlashish va Mini App'ni ochish
uchun bitta PLAY tugmasi (chat menyusida, xabar yozish maydoni yonida)
ko'rsatish, tushunarsiz xabarlarga ham javob berish.

MUHIM: bu fayl backend bilan BIRGA, bitta jarayon ichida ishga tushadi
(backend/main.py shuni qiladi) — chunki Render'ning bepul tarifida alohida
"Background Worker" pullik. Shuning uchun standalone ishga tushirish kerak
bo'lsa ham ".config" nisbiy import orqali, paket sifatida ishga tushiriladi:
    python -m bot.bot
"""

import asyncio
import html
import logging
import re

from aiogram import Bot, Dispatcher, F
from aiogram.exceptions import TelegramUnauthorizedError
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import (
    BotCommand,
    CallbackQuery,
    CopyTextButton,
    ForceReply,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    KeyboardButton,
    MenuButtonDefault,
    MenuButtonWebApp,
    Message,
    ReplyKeyboardMarkup,
    WebAppInfo,
)

from .config import BOT_TOKEN, WEBAPP_URL
from .guide import GUIDE_INTRO, GUIDE_ROLES

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("bot")

TOKEN_IS_SET = bool(BOT_TOKEN) and BOT_TOKEN != "your_bot_token_here"

if not TOKEN_IS_SET:
    # MUHIM: bu yerda ilovani to'xtatmaymiz. Bot backend bilan BITTA jarayonda
    # ishlaydi, shuning uchun bu fayl import paytida xato ko'tarsa, Mini App
    # ham ishga tushmay qolardi. Token yo'q bo'lsa, faqat bot ishlamaydi.
    logger.error(
        "BOT_TOKEN sozlanmagan. .env faylida BOT_TOKEN=... qiymatini BotFather'dan "
        "olingan haqiqiy tokenga almashtiring. Bot ishga tushmaydi, Mini App esa ishlaydi."
    )

if TOKEN_IS_SET and not WEBAPP_URL.startswith("https://"):
    logger.warning(
        "WEBAPP_URL noto'g'ri yoki sozlanmagan (%r). Telegram Mini App faqat "
        "https:// bilan boshlanadigan manzilni qabul qiladi, aks holda PLAY tugmasi ishlamaydi.",
        WEBAPP_URL,
    )

# Murojaat uchun adminlar — savol, to'lov yoki muammo bo'lsa shularga yoziladi.
# Almashtirish kerak bo'lsa, faqat shu ro'yxat o'zgartiriladi (Mini App'da ham shunday ro'yxat bor).
SUPPORT_CONTACTS = ("saidjanovic", "Ulugbeck_dev")
SUPPORT_TEXT = "💬 Murojaat uchun: " + ", ".join(f"@{name}" for name in SUPPORT_CONTACTS)

# Pastdagi tugmalar (reply-klaviatura). Ular bor ekan, xabar maydonining o'ng
# tomonida 2×2 kub belgisi chiqadi — u tugmalarni ochadi/yopadi. Mini App
# baribir chapdagi PLAY orqali ochiladi; bu tugmalar faqat bot buyruqlari.
GUIDE_BUTTON = "📘 Qo'llanma"
RESTART_BUTTON = "🔄 Qayta ishga tushirish"
SUPPORT_BUTTON = "💬 Admin bilan bog'lanish"
MAIN_KEYBOARD = ReplyKeyboardMarkup(
    keyboard=[
        [KeyboardButton(text=GUIDE_BUTTON), KeyboardButton(text=RESTART_BUTTON)],
        [KeyboardButton(text=SUPPORT_BUTTON)],
    ],
    resize_keyboard=True,
    is_persistent=False,
    input_field_placeholder="Tugmani tanlang yoki PLAY ni bosing",
)

def _money(amount: int) -> str:
    return f"{amount:,}".replace(",", " ")


# Token yo'q bo'lsa Bot() obyekti yaratilmaydi — aiogram tokenni darhol tekshiradi
bot = Bot(token=BOT_TOKEN) if TOKEN_IS_SET else None
dispatcher = Dispatcher()


# Taklif xabarlari muassasa turiga qarab: belgi, nomi (kimning o'qituvchilari), qaratqich, tugma yozuvi
INSTITUTION_WORDS = {
    "school": ("🏫", "xususiy maktab", "maktab", "🏫 Maktabga qo'shilish"),
    "course": ("📚", "o'quv markazi", "o'quv markazi", "📚 O'quv markaziga qo'shilish"),
    "club": ("🧑‍🏫", "repetitor kabineti", "repetitor kabineti", "🧑‍🏫 Repetitor kabinetiga qo'shilish"),
}


def _institution_words(kind: str | None) -> tuple[str, str, str, str]:
    return INSTITUTION_WORDS.get(kind or "school", INSTITUTION_WORDS["school"])


def _find_school(code: str):
    """Taklif havolasidagi kod bo'yicha maktab (nomi va joylashuvi) — alohida ipda chaqiriladi."""

    from backend.database import PrivateSchool, SessionLocal
    from sqlalchemy import select

    with SessionLocal() as session:
        school = session.scalar(select(PrivateSchool).where(PrivateSchool.code == code))
        return (school.name, school.region, school.district, school.kind) if school else None


async def _handle_school_invite(message: Message, code: str) -> None:
    """
    Guruhda ulashilgan maktab taklifi bosildi (t.me/bot?start=school_KOD).
    Bot maktabni va nima qilishni tushuntiradi; tugma Mini App'ni kod bilan
    tayyor holda ochadi — o'qituvchi faqat ismi va fanlarini kiritadi.
    """

    school = await asyncio.to_thread(_find_school, code)
    if not school:
        await message.answer("❗️ Bu taklif havolasi eskirgan yoki noto'g'ri. Maktab admini'dan yangisini so'rang.")
        return

    name, region, district, kind = school
    icon, title, noun, button = _institution_words(kind)
    text = (
        f"{icon} <b>{name}</b>\n📍 {region}, {district}\n\n"
        f"Sizni shu {title} o'qituvchilari qatoriga taklif qilishdi.\n"
        f"🔑 Kirish kodi: <code>{code}</code>\n\n"
        "Ro'yxatdan o'tish uchun pastdagi tugmani bosing — ismingiz va dars beradigan fanlaringizni kiriting.\n\n"
        f"⚠️ Agar siz bu {noun} o'qituvchisi bo'lmasangiz, qo'shilmang."
    )

    if WEBAPP_URL.startswith("https://"):
        separator = "&" if "?" in WEBAPP_URL else "?"
        keyboard = InlineKeyboardMarkup(
            inline_keyboard=[[
                InlineKeyboardButton(
                    text=button,
                    web_app=WebAppInfo(url=f"{WEBAPP_URL}{separator}school_code={code}"),
                )
            ]]
        )
        await message.answer(text, parse_mode="HTML", reply_markup=keyboard)
    else:
        await message.answer(text, parse_mode="HTML")


def _find_invite(token: str):
    """Shaxsiy taklif (maktab nomi, kim taklif qilgan) — alohida ipda chaqiriladi."""

    from backend.database import PrivateSchool, SchoolInvite, SessionLocal, User, utcnow
    from sqlalchemy import select

    with SessionLocal() as session:
        invite = session.scalar(select(SchoolInvite).where(SchoolInvite.token == token))
        if not invite:
            return None, "Taklif havolasi topilmadi."
        if invite.used_at is not None:
            return None, "Bu taklif havolasi allaqachon ishlatilgan. Admindan yangisini so'rang."
        if invite.expires_at < utcnow():
            return None, "Taklif havolasining muddati tugagan. Admindan yangisini so'rang."
        school = session.get(PrivateSchool, invite.school_id)
        inviter = session.get(User, invite.created_by)
        return (school.name, school.region, school.district, inviter.full_name if inviter else "", school.kind), None


async def _handle_teacher_invite(message: Message, token: str) -> None:
    """
    Admin yuborgan shaxsiy havola bosildi (t.me/bot?start=inv_TOKEN):
    o'qituvchi KODSIZ qo'shiladi — tugma Mini App'ni shu taklif bilan ochadi.
    """

    found, error = await asyncio.to_thread(_find_invite, token)
    if not found:
        await message.answer(f"❗️ {error}\n\n{SUPPORT_TEXT}")
        return

    name, region, district, inviter, kind = found
    icon, _, noun, button = _institution_words(kind)
    text = (
        f"{icon} <b>{name}</b>\n📍 {region}, {district}\n\n"
        f"👤 {inviter} sizni shu {noun}ga o'qituvchi sifatida taklif qildi.\n"
        "Kod kerak emas — pastdagi tugmani bosing va ismingiz, fan yoki sinfingizni kiriting."
    )
    if WEBAPP_URL.startswith("https://"):
        separator = "&" if "?" in WEBAPP_URL else "?"
        keyboard = InlineKeyboardMarkup(
            inline_keyboard=[[
                InlineKeyboardButton(
                    text=button,
                    web_app=WebAppInfo(url=f"{WEBAPP_URL}{separator}invite={token}"),
                )
            ]]
        )
        await message.answer(text, parse_mode="HTML", reply_markup=keyboard)
    else:
        await message.answer(text, parse_mode="HTML")


async def _missing_channels(tg_id: int) -> list[str]:
    """Foydalanuvchi obuna bo'lmagan adminlar kanallari (@sukhrobmath)."""

    from backend.main import missing_default_channels

    return await asyncio.to_thread(missing_default_channels, tg_id)


async def _open_duel(message: Message, code: str) -> None:
    """Do'st yuborgan bellashuv havolasi (start=duel_KOD): Mini App shu bellashuv bilan ochiladi."""

    text = ("⚔️ <b>Sizni matematik bellashuvga chaqirishdi!</b>\n\n"
            "5 ta savol, har biriga 15 soniya. Ko'proq to'g'ri javob bergan yutadi, teng bo'lsa — tezrog'i.")
    if not WEBAPP_URL.startswith("https://"):
        await message.answer(text, parse_mode="HTML")
        return
    separator = "&" if "?" in WEBAPP_URL else "?"
    keyboard = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(
        text="⚔️ Bellashuvni boshlash", web_app=WebAppInfo(url=f"{WEBAPP_URL}{separator}duel={code}"),
    )]])
    await message.answer(text, parse_mode="HTML", reply_markup=keyboard)


def _find_pupil(token: str):
    """Kabinet havolasidagi o'quvchi (ismi, sinfi, maktabi) — alohida ipda chaqiriladi."""

    from backend.database import PrivateSchool, SessionLocal
    from backend.main import pupil_by_link

    with SessionLocal() as session:
        found = pupil_by_link(session, token)
        if not found:
            return None
        _, student, school_class = found
        school = session.get(PrivateSchool, school_class.school_id)
        return student.full_name, school_class.name, school.name if school else ""


async def _open_pupil_cabinet(message: Message, token: str) -> None:
    """Kurator yuborgan login-parol xabaridagi havola (start=kab_TOKEN): kabinet login yozmasdan ochiladi."""

    found = await asyncio.to_thread(_find_pupil, token)
    if not found:
        await message.answer("❗️ Bu havola eskirgan (parol almashgan bo'lishi mumkin). Kuratordan yangisini so'rang.")
        return
    name, class_name, school_name = found
    text = (f"🎒 <b>{html.escape(name)}</b>\n{html.escape(class_name)} · {html.escape(school_name)}\n\n"
            "Davomat, baholar, topshiriqlar va dars jadvali — shaxsiy kabinetda. "
            "Ochish uchun pastdagi tugmani bosing, login va parol yozish shart emas.")
    keyboard = None
    if WEBAPP_URL.startswith("https://"):
        separator = "&" if "?" in WEBAPP_URL else "?"
        keyboard = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(
            text="🎒 Kabinetni ochish", web_app=WebAppInfo(url=f"{WEBAPP_URL}{separator}kabinet={token}"),
        )]])
    await message.answer(text, parse_mode="HTML", reply_markup=keyboard)


async def _open_bot(message: Message, payload: str) -> None:
    """PLAY tugmasi va salomlashish (yoki taklif, kirish tasdig'i)."""

    if payload.startswith("login_"):
        token = payload[len("login_"):]
        if 10 <= len(token) <= 40 and all(char.isalnum() or char in "-_" for char in token):
            await _ask_app_login(message, token)
            return
    if payload.startswith("inv_"):
        token = payload[len("inv_"):]
        if token.isalnum() and 6 <= len(token) <= 40:
            await _handle_teacher_invite(message, token)
            return
    if payload.startswith("kab_"):
        await _open_pupil_cabinet(message, payload[len("kab_"):])
        return
    if payload.startswith("pupil_"):
        token = payload[len("pupil_"):]
        if 10 <= len(token) <= 40 and all(char.isalnum() or char in "-_" for char in token):
            await _ask_pupil_telegram(message, token)
            return
    if payload.startswith("school_"):
        code = payload[len("school_"):].upper()
        if code.isalnum() and 4 <= len(code) <= 20:
            await _handle_school_invite(message, code)
            return
    if payload.startswith("lead_"):
        code = payload[len("lead_"):].upper()
        if code.isalnum() and 4 <= len(code) <= 20:
            await _ask_lead_contact(message, code)
            return
    if payload.startswith("duel_"):
        code = payload[len("duel_"):].upper()
        if code.isalnum() and 4 <= len(code) <= 10:
            await _open_duel(message, code)
            return

    welcome_text = (
        f"Assalomu alaykum, {message.chat.first_name or ''}! 👋\n\n"
        "🎓 <b>Chittakka xush kelibsiz!</b>\n\n"
        "Bilimingizni sinang, natijangizni kuzating va rivojlaning.\n\n"
        "Boshlash uchun pastda, xabar yozish maydoni yonidagi <b>PLAY</b> tugmasini bosing.\n"
        "📘 Qo'llanma va ilova haqida — /yordam\n\n"
        f"{SUPPORT_TEXT}"
    )

    # Pastdagi tugmalar (Qo'llanma, Qayta ishga tushirish, Admin) — eski reply-keyboard
    # PLAY tugmasi qolib ketgan bo'lsa, shu bilan almashadi. Mini App — chapdagi PLAY'da.
    await message.answer(welcome_text, parse_mode="HTML", reply_markup=MAIN_KEYBOARD)


def _remember_user(tg_id: int, full_name: str, username: str | None, payload: str = "") -> None:
    """
    /start bosgan odamni bazaga yozadi — test e'lonlari unga ham yetib borsin.
    Referal havolasi (start=ref_ID) bilan kelgan yangi odam o'sha o'qituvchiga bog'lanadi.
    """

    from backend.database import SessionLocal
    from backend.main import remember_bot_user

    with SessionLocal() as session:
        remember_bot_user(session, tg_id, full_name, username, payload)


@dispatcher.message(CommandStart())
async def handle_start(message: Message, command: CommandObject) -> None:
    """Foydalanuvchi botga /start yuborganda ishlaydi (taklif havolasi bilan ham)."""

    payload = (command.args or "").strip()
    logger.info("Yangi /start: %s (tg_id=%s)", message.from_user.full_name, message.from_user.id)
    try:
        await asyncio.to_thread(_remember_user, message.from_user.id, message.from_user.full_name,
                                message.from_user.username, payload)
    except Exception:
        logger.warning("Foydalanuvchini saqlab bo'lmadi", exc_info=True)  # /start baribir ishlasin

    # Kanal obunasi bu yerda (ro'yxatdan o'tish/kirishda) so'ralmaydi — ilovada rol tanlanganda
    # (O'qituvchi, O'quvchi, Ta'lim muassasasi) so'raladi. Saytga/ilovaga kirish ham to'silmaydi.
    await _restore_play_button(message.chat.id)
    await _open_bot(message, payload)


# O'quv markaz yoki repetitorga yozilish (t.me/bot?start=lead_KOD): telefon raqami so'raladi, markazga lid bo'lib tushadi
_lead_waiting: dict[int, str] = {}


async def _ask_lead_contact(message: Message, code: str) -> None:
    _lead_waiting[message.from_user.id] = code
    keyboard = ReplyKeyboardMarkup(
        keyboard=[[KeyboardButton(text="📱 Telefon raqamni yuborish", request_contact=True)]],
        resize_keyboard=True, one_time_keyboard=True,
    )
    await message.answer(
        "Assalomu alaykum! 👋\n\nDarsga yozilish uchun pastdagi tugma bilan telefon raqamingizni "
        "yuboring — siz bilan tez orada bog'lanishadi.",
        reply_markup=keyboard,
    )


@dispatcher.message(F.contact)
async def handle_lead_contact(message: Message) -> None:
    """Mijoz telefonini yubordi — markazning lidlar ro'yxatiga tushadi."""
    from backend.database import SessionLocal
    from backend.main import create_lead_from_bot

    code = _lead_waiting.pop(message.from_user.id, None)
    if not code:
        await message.answer("Raqamingiz qabul qilindi.", reply_markup=MAIN_KEYBOARD)
        return
    contact = message.contact
    name = " ".join(part for part in (contact.first_name, contact.last_name) if part) or message.from_user.full_name

    def apply() -> str | None:
        with SessionLocal() as session:
            return create_lead_from_bot(session, code, name, contact.phone_number, message.from_user.id)

    school = await asyncio.to_thread(apply)
    text = (f"✅ Rahmat! <b>{html.escape(school)}</b> siz bilan tez orada bog'lanadi." if school
            else "Havola topilmadi — uni qayta tekshiring.")
    await message.answer(text, parse_mode="HTML", reply_markup=MAIN_KEYBOARD)


@dispatcher.message(Command("restart"))
async def handle_restart(message: Message) -> None:
    """
    /restart — botni "toza holatga" qaytaradi: PLAY tugmasi yo'qolgan, eski
    klaviatura qolib ketgan yoki bot javob bermayotgandek tuyulganda.
    PLAY tiklanadi va bosh xabar (pastdagi tugmalar bilan) qayta chiqadi.
    """

    logger.info("/restart: %s (tg_id=%s)", message.from_user.full_name, message.from_user.id)

    await _restore_play_button(message.chat.id)
    await message.answer("🔄 Bot qayta ishga tushirildi.")
    await _open_bot(message, "")


def _play_menu_button():
    """Mini App'ni ochadigan PLAY tugmasi (WEBAPP_URL noto'g'ri bo'lsa — umumiy sozlama)."""

    if WEBAPP_URL.startswith("https://"):
        return MenuButtonWebApp(text="PLAY", web_app=WebAppInfo(url=WEBAPP_URL))
    return MenuButtonDefault()


async def _restore_play_button(chat_id: int) -> None:
    """
    Foydalanuvchiga PLAY tugmasini qaytaradi (eski obuna ekrani yashirgan bo'lsa ham).

    MUHIM: bu yerda MenuButtonDefault() emas, aynan PLAY (MenuButtonWebApp)
    o'rnatiladi. Default umumiy sozlamaga tayanadi va Telegram ba'zan uni
    PLAY emas, oddiy "Menyu" (buyruqlar ro'yxati) qilib ko'rsatadi.
    """

    try:
        await bot.set_chat_menu_button(chat_id=chat_id, menu_button=_play_menu_button())
    except Exception:
        logger.warning("PLAY tugmasini qaytarib bo'lmadi", exc_info=True)


@dispatcher.callback_query(F.data.startswith("checksub:"))
async def handle_check_subscription(callback: CallbackQuery) -> None:
    """«✅ Obuna bo'ldim» — qayta tekshiradi; obuna bo'lsa botni ochadi."""

    from backend.main import _subscription_confirmed

    _subscription_confirmed.pop(callback.from_user.id, None)  # eski natija emas, hozirgisini so'raymiz
    missing = await _missing_channels(callback.from_user.id)
    if missing:
        await callback.answer(f"Hali obuna ko'rinmayapti: {', '.join(missing)}", show_alert=True)
        return

    await callback.answer("✅ Rahmat! Obuna tasdiqlandi")
    try:
        await callback.message.delete()
    except Exception:
        pass
    await _restore_play_button(callback.message.chat.id)
    await _open_bot(callback.message, callback.data.partition(":")[2])


@dispatcher.message(Command("yordam", "help"))
async def handle_help(message: Message) -> None:
    """
    /yordam — avval "Siz kimsiz?" so'raladi, qo'llanma tanlangan rol bo'yicha
    keladi (qarang: handle_guide_role). Ilgari hamma qism bir yo'la tashlanardi.

    Qo'llanma HIMOYALANGAN (protect_content): uni boshqaga uzatib, saqlab yoki
    nusxalab bo'lmaydi. Botning boshqa xabarlari (davomat, chek, natija) odatdagidek
    uzatiladi — himoya faqat shu xabarlarga qo'yiladi.
    """

    await message.answer(GUIDE_INTRO, parse_mode="HTML", reply_markup=_guide_roles_keyboard(), protect_content=True)


def _guide_roles_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [InlineKeyboardButton(text=label, callback_data=f"guide:{key}")] for key, (label, _) in GUIDE_ROLES.items()
        ]
    )


@dispatcher.callback_query(F.data.startswith("guide:"))
async def handle_guide_role(callback: CallbackQuery) -> None:
    """Rol tanlanganda — faqat shu rolga tegishli qo'llanma; oxirida boshqa rolni tanlash tugmasi."""

    role = GUIDE_ROLES.get(callback.data.partition(":")[2])
    if not role:
        await callback.answer("Bu tugma eskirgan — /yordam ni qayta yuboring", show_alert=True)
        return

    await callback.answer()
    _, parts = role
    back = InlineKeyboardMarkup(
        inline_keyboard=[[InlineKeyboardButton(text="🔄 Boshqa bo'limni ko'rish", callback_data="guide_menu")]]
    )
    for index, part in enumerate(parts):
        is_last = index == len(parts) - 1
        await callback.message.answer(
            part, parse_mode="HTML", protect_content=True, reply_markup=back if is_last else None
        )


@dispatcher.callback_query(F.data == "guide_menu")
async def handle_guide_menu(callback: CallbackQuery) -> None:
    await callback.answer()
    await callback.message.answer(GUIDE_INTRO, parse_mode="HTML", reply_markup=_guide_roles_keyboard(), protect_content=True)


@dispatcher.message(F.text == GUIDE_BUTTON)
async def handle_guide_button(message: Message) -> None:
    await handle_help(message)


@dispatcher.message(Command("pul"))
async def handle_money(message: Message) -> None:
    """/pul — o'qituvchi balansi; Click/Payme orqali tushgan pulni shu yerdan yechib oladi."""

    from backend.database import SessionLocal
    from backend.main import bot_withdrawal_overview

    def overview() -> tuple[str, int]:
        with SessionLocal() as session:
            return bot_withdrawal_overview(session, message.from_user.id)

    text, amount = await asyncio.to_thread(overview)
    markup = None
    if amount > 0:
        markup = InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(text=f"💸 {_money(amount)} so'mni yechish", callback_data="wd_request")
        ]])
    await message.answer(text, reply_markup=markup)


async def _ask_app_login(message: Message, token: str) -> None:
    """Ilovada yoki web saytda "Telegram orqali kirish" bosildi — shu akkaunt bilan kirishni tasdiqlash."""

    keyboard = InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="✅ Tasdiqlash", callback_data=f"applogin:{token}")
    ]])
    user = message.from_user
    account = html.escape(user.full_name or "—") + (f" (@{html.escape(user.username)})" if user.username else "")
    await message.answer(
        "📱 <b>Chittak ilovasi yoki saytiga kirish</b>\n\n"
        f"👤 Akkaunt: <b>{account}</b>\n🆔 ID: <code>{user.id}</code>\n\n"
        "SHU akkaunt bilan kirasiz — testlar, natijalar va tokenlar bir xil bo'ladi. "
        "Boshqa akkaunt kerak bo'lsa — Telegram'da o'sha akkauntga o'ting va qaytadan «Kirish»ni bosing.\n\n"
        "⚠️ Faqat HOZIR o'zingiz ilovada yoki saytda «Telegram orqali kirish»ni bosgan bo'lsangiz tasdiqlang. "
        "Bu havolani sizga boshqa odam yuborgan bo'lsa — bosmang.",
        parse_mode="HTML",
        reply_markup=keyboard,
    )


async def _ask_pupil_telegram(message: Message, token: str) -> None:
    """Maktab o'quvchisi kabinetida «Telegram'ni ulash» bosildi — kim ulanayotganini so'raymiz."""

    keyboard = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text="🎒 Men o'quvchiman", callback_data=f"pupiltg:{token}:pupil")],
        [InlineKeyboardButton(text="👨‍👩‍👧 Men ota-onaman", callback_data=f"pupiltg:{token}:parent")],
    ])
    await message.answer(
        "🔔 <b>Telegram eslatmalari</b>\n\n"
        "Yangi topshiriqlar, muddatlar, baholar va davomat haqida eslatmalar shu Telegram'ga keladi.\n\n"
        "Kim ulanmoqda?",
        parse_mode="HTML",
        reply_markup=keyboard,
    )


@dispatcher.callback_query(F.data.startswith("pupiltg:"))
async def handle_pupil_telegram(callback: CallbackQuery) -> None:
    from backend.database import SessionLocal
    from backend.main import confirm_pupil_telegram

    _, token, role = (callback.data.split(":") + ["", ""])[:3]
    user = callback.from_user

    def confirm() -> tuple[bool, str]:
        with SessionLocal() as session:
            return confirm_pupil_telegram(session, token, user.id, user.full_name, role)

    ok, text = await asyncio.to_thread(confirm)
    try:
        await callback.message.edit_text(text, parse_mode="HTML")
    except Exception:
        await callback.message.answer(text, parse_mode="HTML")
    await callback.answer("✅ Ulandi" if ok else "Ulanmadi", show_alert=not ok)


@dispatcher.callback_query(F.data.startswith("digest:"))
async def handle_teacher_digest(callback: CallbackQuery) -> None:
    """O'qituvchining har tongi xabaridagi «o'chirish» / «yoqish» tugmasi."""
    from backend.database import SessionLocal
    from backend.main import set_teacher_digest

    on = callback.data == "digest:on"
    user_id = callback.from_user.id

    def apply() -> str:
        with SessionLocal() as session:
            return set_teacher_digest(session, user_id, on)

    text = await asyncio.to_thread(apply)
    markup = None if on else InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="🔔 Qayta yoqish", callback_data="digest:on")]])
    try:
        await callback.message.edit_reply_markup(reply_markup=markup)
    except Exception:
        pass
    await callback.answer(text, show_alert=True)


@dispatcher.callback_query(F.data.startswith("mission:"))
async def handle_daily_mission(callback: CallbackQuery) -> None:
    """O'quvchining har tongi «Bugungi missiya» xabaridagi «o'chirish» / «yoqish» tugmasi."""
    from backend.database import SessionLocal
    from backend.main import set_daily_mission

    on = callback.data == "mission:on"
    user_id = callback.from_user.id

    def apply() -> str:
        with SessionLocal() as session:
            return set_daily_mission(session, user_id, on)

    text = await asyncio.to_thread(apply)
    markup = None if on else InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="🔔 Qayta yoqish", callback_data="mission:on")]])
    try:
        await callback.message.edit_reply_markup(reply_markup=markup)
    except Exception:
        pass
    await callback.answer(text, show_alert=True)


@dispatcher.callback_query(F.data.startswith("preply:"))
async def handle_parent_reply_button(callback: CallbackQuery) -> None:
    """Maktab xabaridagi «✍️ Javob yozish»: ota-onaga javob yozish ko'rsatmasi (ForceReply)."""
    from backend.database import SessionLocal
    from backend.main import parent_reply_prompt

    raw = callback.data.split(":", 1)[1]
    user_id = callback.from_user.id

    def prompt() -> str | None:
        with SessionLocal() as session:
            return parent_reply_prompt(session, user_id, int(raw)) if raw.isdigit() else None

    text = await asyncio.to_thread(prompt)
    if not text:
        await callback.answer("Bu xabarga javob yozib bo'lmaydi", show_alert=True)
        return
    await callback.message.answer(text, reply_markup=ForceReply(input_field_placeholder="Javobingiz..."))
    await callback.answer()


@dispatcher.message(F.reply_to_message & F.text)
async def handle_parent_reply(message: Message) -> None:
    """Ota-ona maktab xabariga (yoki «Javob #N» ko'rsatmasiga) reply qildi — javob maktabga yuboriladi."""
    from backend.database import SessionLocal
    from backend.main import PARENT_REPLY_PREFIX, save_parent_reply

    original = message.reply_to_message
    source = (original.text or "") if original and original.from_user and original.from_user.is_bot else ""
    if source.startswith(PARENT_REPLY_PREFIX):
        number = source[len(PARENT_REPLY_PREFIX):].split(" ", 1)[0]
        thread_id = int(number) if number.isdigit() else None
        if thread_id is None:
            return await handle_unknown(message)
    elif source.startswith("🏫"):
        thread_id = None
    else:
        return await handle_unknown(message)
    user = message.from_user

    def save() -> tuple[str, list[tuple[int, str]]]:
        with SessionLocal() as session:
            return save_parent_reply(session, user.id, user.full_name, message.text, thread_id)

    answer, notify = await asyncio.to_thread(save)
    await message.answer(answer)
    for chat_id, text in notify:
        try:
            await bot.send_message(chat_id, text)
        except Exception:
            logging.getLogger(__name__).warning("Ota-ona javobini xodimga yuborib bo'lmadi", exc_info=True)


@dispatcher.callback_query(F.data.startswith("applogin:"))
async def handle_app_login(callback: CallbackQuery) -> None:
    from backend.database import SessionLocal
    from backend.main import confirm_app_login

    token = callback.data.split(":", 1)[1]
    user = callback.from_user

    def confirm() -> tuple[bool, str]:
        with SessionLocal() as session:
            return confirm_app_login(session, token, user.id, user.full_name, user.username)

    ok, text = await asyncio.to_thread(confirm)
    # Kod ostida "📋 Kodni nusxalash" — bir bosishda nusxalanadi, ilovada esa "Qo'yish" bilan qo'yiladi
    code = re.search(r"<code>(\d{6})</code>", text) if ok else None
    keyboard = (
        InlineKeyboardMarkup(
            inline_keyboard=[[InlineKeyboardButton(text="📋 Kodni nusxalash", copy_text=CopyTextButton(text=code.group(1)))]]
        )
        if code
        else None
    )
    try:
        await callback.message.edit_text(text, parse_mode="HTML", reply_markup=keyboard)
    except Exception:
        await callback.message.answer(text, parse_mode="HTML", reply_markup=keyboard)
    await callback.answer("✅ Tasdiqlandi" if ok else "Eskirgan", show_alert=not ok)


@dispatcher.callback_query(F.data == "wd_request")
async def handle_money_request(callback: CallbackQuery) -> None:
    from backend.database import SessionLocal
    from backend.main import bot_request_withdrawal

    def request() -> tuple[bool, str]:
        with SessionLocal() as session:
            return bot_request_withdrawal(session, callback.from_user.id)

    ok, text = await asyncio.to_thread(request)
    if not ok:
        await callback.answer(text, show_alert=True)
        return
    try:
        await callback.message.edit_text(text)
    except Exception:
        await callback.message.answer(text)
    await callback.answer()


@dispatcher.message(F.text == RESTART_BUTTON)
async def handle_restart_button(message: Message) -> None:
    await handle_restart(message)


@dispatcher.message(F.text == SUPPORT_BUTTON)
async def handle_support_button(message: Message) -> None:
    await message.answer(
        f"{SUPPORT_TEXT}\n\nSavolingizni shu adminlardan biriga yozing — tez orada javob berishadi.",
        reply_markup=MAIN_KEYBOARD,
    )


@dispatcher.message()
async def handle_unknown(message: Message) -> None:
    """Yuqoridagi buyruqlarga mos kelmagan har qanday xabarga javob beradi."""

    await message.answer(
        "Buyruqni tushunmadim 🤔\nBoshlash uchun /start yuboring yoki pastdagi "
        "PLAY tugmasini bosing. Qo'llanma — /yordam\n\n"
        f"Savolingiz bo'lsa — adminlarga yozing.\n{SUPPORT_TEXT}"
    )


@dispatcher.callback_query(F.data.startswith("withdrawal_"))
async def handle_withdrawal_decision(callback: CallbackQuery) -> None:
    """Admin pul yechish xabaridagi ✅/❌ tugmasini bosganda ishlaydi."""

    # Importlar shu yerda, funksiya ichida — chunki backend hali to'liq ishga tushmagan
    # bosqichda (masalan standalone "python -m bot.bot" bilan) bu modulga ehtiyoj yo'q.
    from backend.database import SessionLocal, Teacher, WithdrawalRequest, is_admin_tg, withdraw_balance

    if not is_admin_tg(callback.from_user.id):
        await callback.answer("Bu tugma faqat admin uchun", show_alert=True)
        return

    # Tugma ma'lumoti kutilganidan boshqa ko'rinishda bo'lsa (eski xabar, qo'lda
    # yuborilgan so'rov) — xato ko'tarmasdan, tushunarli javob qaytaramiz.
    action, separator, request_id_str = callback.data.partition(":")
    if not separator or not request_id_str.isdigit():
        await callback.answer("Bu tugma eskirgan", show_alert=True)
        return

    request_id = int(request_id_str)

    session = SessionLocal()
    try:
        request = session.get(WithdrawalRequest, request_id, with_for_update=True)
        if not request or request.status != "pending":
            await callback.answer("So'rov allaqachon ko'rib chiqilgan", show_alert=True)
            return

        teacher = session.get(Teacher, request.teacher_id)
        if not teacher:
            await callback.answer("O'qituvchi topilmadi", show_alert=True)
            return

        teacher_name = teacher.user.full_name

        if action == "withdrawal_approve":
            if not withdraw_balance(teacher, request.amount):
                await callback.answer("O'qituvchi balansi yetarli emas", show_alert=True)
                return

            request.status = "approved"
            session.commit()
            try:
                await callback.bot.send_message(
                    teacher.user.tg_id,
                    f"✅ {_money(request.amount)} so'm kartangizga o'tkazildi.\n💳 {request.card_number}",
                )
            except Exception:
                logger.warning("O'qituvchiga pul yechilgani haqida xabar yuborilmadi", exc_info=True)
            await callback.message.edit_text(
                f"✅ To'landi: {teacher_name} — {request.amount} so'm\n"
                f"Karta: {request.card_number}\n"
                f"Qolgan balans: {teacher.balance} so'm"
            )
        else:
            request.status = "rejected"
            session.commit()
            try:
                await callback.bot.send_message(
                    teacher.user.tg_id,
                    f"❌ {_money(request.amount)} so'm yechish so'rovi rad etildi. Savol bo'lsa — adminga yozing.\n{SUPPORT_TEXT}",
                )
            except Exception:
                logger.warning("O'qituvchiga rad etilgani haqida xabar yuborilmadi", exc_info=True)
            await callback.message.edit_text(f"❌ Rad etildi: {teacher_name} — {request.amount} so'm")
    finally:
        session.close()

    await callback.answer()


@dispatcher.callback_query(F.data.startswith("topup_"))
async def handle_card_topup_decision(callback: CallbackQuery) -> None:
    """Admin karta chekidagi "✅ Pul tushdi" / "❌ Rad etish" tugmasini bosganda ishlaydi."""

    from backend.database import SessionLocal, is_admin_tg

    if not is_admin_tg(callback.from_user.id):
        await callback.answer("Bu tugma faqat admin uchun", show_alert=True)
        return

    action, separator, purchase_id_str = callback.data.partition(":")
    if not separator or not purchase_id_str.isdigit():
        await callback.answer("Bu tugma eskirgan", show_alert=True)
        return

    # Tasdiqlash mantig'i backend'da (admin paneli ham aynan shuni ishlatadi).
    # Bot backend bilan bitta jarayonda ishlaydi, shuning uchun bu import
    # tayyor modulni oladi, qaytadan yuklamaydi.
    from backend.main import decide_card_topup

    def decide() -> tuple[bool, str]:
        session = SessionLocal()
        try:
            return decide_card_topup(session, int(purchase_id_str), approve=action == "topup_approve")
        finally:
            session.close()

    # Baza va Telegram'ga so'rov — sinxron ishlar, botni to'xtatib qo'ymasligi
    # uchun alohida ipda bajariladi.
    ok, message = await asyncio.to_thread(decide)

    if not ok:
        await callback.answer(message, show_alert=True)
        return

    # Chek rasmi ostidagi matn natija bilan almashtiriladi, tugmalar olib tashlanadi —
    # shunda qaysi so'rov ko'rib chiqilgani chatda darhol ko'rinadi.
    try:
        await callback.message.edit_caption(caption=message)
    except Exception:
        logger.warning("Chek xabarini yangilab bo'lmadi", exc_info=True)

    await callback.answer("Bajarildi")


@dispatcher.callback_query(F.data.startswith("tpay_"))
async def handle_test_payment_decision(callback: CallbackQuery) -> None:
    """
    O'qituvchi o'quvchining test chekidagi "✅ Pul tushdi" / "❌ Rad etish" tugmasini
    bosganda. Kim bosganini backend tekshiradi: faqat o'sha testning o'qituvchisi.
    """

    from backend.database import SessionLocal

    action, separator, payment_id_str = callback.data.partition(":")
    if not separator or not payment_id_str.isdigit():
        await callback.answer("Bu tugma eskirgan", show_alert=True)
        return

    from backend.main import decide_test_payment

    def decide() -> tuple[bool, str]:
        session = SessionLocal()
        try:
            return decide_test_payment(
                session, int(payment_id_str), approve=action == "tpay_approve", teacher_tg_id=callback.from_user.id
            )
        finally:
            session.close()

    ok, message = await asyncio.to_thread(decide)
    if not ok:
        await callback.answer(message, show_alert=True)
        return

    try:
        await callback.message.edit_caption(caption=message)
    except Exception:
        logger.warning("Test cheki xabarini yangilab bo'lmadi", exc_info=True)

    await callback.answer("Bajarildi")


async def _setup_menu_button() -> None:
    """Chat ichidagi doimiy PLAY tugmasini Mini App'ga ulaydi — Mini App'ni ochishning yagona yo'li shu."""

    if not WEBAPP_URL.startswith("https://"):
        return

    try:
        await bot.set_chat_menu_button(menu_button=_play_menu_button())
    except Exception:
        # Internet uzilgan yoki Telegram javob bermagan bo'lishi mumkin. Bu
        # botning ishlashiga to'sqinlik qilmasligi kerak — tugma avvalgi
        # deploydan saqlanib qolgan bo'ladi, keyingi ishga tushishda yangilanadi.
        logger.warning("PLAY tugmasini sozlab bo'lmadi", exc_info=True)

    # "/" bosilganda chiqadigan buyruqlar ro'yxati
    try:
        from backend.main import _enabled_providers

        commands = [
            BotCommand(command="start", description="Botni ishga tushirish"),
            BotCommand(command="yordam", description="Qo'llanma va ilova haqida"),
            BotCommand(command="restart", description="Botni qayta ishga tushirish"),
        ]
        # Pul yechish faqat Click/Payme ulanganda ma'noli (pul platformaga tushadi)
        if _enabled_providers():
            commands.append(BotCommand(command="pul", description="O'qituvchi: balans va pulni yechish"))
        await bot.set_my_commands(commands)
    except Exception:
        logger.warning("Buyruqlar ro'yxatini sozlab bo'lmadi", exc_info=True)

    await _setup_profile()


# Bot profili (brend): nom, bo'sh chatdagi tavsif va profil/ulashishdagi qisqa tavsif.
# Avatar Bot API orqali o'rnatilmaydi — uni @BotFather'da /setuserpic bilan qo'yiladi.
BOT_NAME = "Chittak"
BOT_SHORT_DESCRIPTION = "Ilg'or ta'lim, tezkor natija. Maktab CRM, titul testlarini skanerlash va natijalar tahlili."
BOT_DESCRIPTION = (
    "Chittak — maktablar, o'quv markazlari va repetitorlar uchun platforma.\n\n"
    "• Testlarni yarating va titul varaqlarini telefon kamerasi bilan tekshiring\n"
    "• Natijalar, Rasch modeli va mandat hisobotlari\n"
    "• Maktab CRM: sinflar, davomat, dars jadvali, to'lovlar\n\n"
    "Boshlash uchun pastdagi «Start» tugmasini bosing."
)


async def _setup_profile() -> None:
    """Nom va tavsiflarni faqat farq qilsa yangilaydi — Telegram bu so'rovlarni cheklaydi."""

    try:
        if (await bot.get_my_name()).name != BOT_NAME:
            await bot.set_my_name(name=BOT_NAME)
        if (await bot.get_my_short_description()).short_description != BOT_SHORT_DESCRIPTION:
            await bot.set_my_short_description(short_description=BOT_SHORT_DESCRIPTION)
        if (await bot.get_my_description()).description != BOT_DESCRIPTION:
            await bot.set_my_description(description=BOT_DESCRIPTION)
    except Exception:
        logger.warning("Bot profilini (nom/tavsif) sozlab bo'lmadi", exc_info=True)


# Aloqa uzilib qolsa, bot qayta ulanishga urinadi. Har xatodan keyin kutish
# vaqti oshib boradi, 5 daqiqadan oshmaydi — shunda Telegram API'ni ham
# bezovta qilmaymiz, bot ham o'zi tiklanadi (qo'lda qayta deploy shart emas).
RETRY_DELAYS_SECONDS = [5, 15, 60, 300]


async def run_bot() -> None:
    """Botni ishga tushiradi. backend/main.py ham, standalone ishga tushirish ham shuni chaqiradi."""

    if not TOKEN_IS_SET:
        logger.error("Bot ishga tushmadi: BOT_TOKEN sozlanmagan")
        return

    attempt = 0
    try:
        while True:
            try:
                logger.info("Bot ishga tushmoqda...")
                await _setup_menu_button()
                attempt = 0  # muvaffaqiyatli ulandi — keyingi xatoda yana 5 sekunddan boshlanadi
                await dispatcher.start_polling(bot)
                return  # start_polling o'z-o'zidan tugasa (to'xtatilsa), qayta urinmaymiz
            except TelegramUnauthorizedError:
                # Token noto'g'ri — qayta urinishdan foyda yo'q, faqat vaqt va
                # so'rov limiti sarflanadi. Mini App esa ishlashda davom etadi.
                logger.error("Bot ishga tushmadi: BOT_TOKEN noto'g'ri (BotFather'dan tekshiring)")
                return
            except Exception:
                delay = RETRY_DELAYS_SECONDS[min(attempt, len(RETRY_DELAYS_SECONDS) - 1)]
                attempt += 1
                logger.warning("Bot xato bilan to'xtadi, %s sekunddan keyin qayta urinadi", delay, exc_info=True)
                await asyncio.sleep(delay)
    except asyncio.CancelledError:
        logger.info("Bot to'xtatildi")
        raise
    finally:
        # Ulanish bir marta, bot butunlay to'xtaganda yopiladi
        try:
            await bot.session.close()
        except Exception:
            pass


if __name__ == "__main__":
    asyncio.run(run_bot())
