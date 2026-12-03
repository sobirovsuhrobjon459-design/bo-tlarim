# Chittak

Telegram Mini App + sayt + Android ilova: testlar, titul skaneri, maktab boshqaruvi.
FastAPI + SQLAlchemy (backend), oddiy JS (frontend, build yo'q), aiogram (bot), Flutter (mobile).
Foydalanuvchiga javoblar, kod izohlari va commit xabarlari o'zbekcha (lotin).

## Token tejash (majburiy)

- `backend/main.py`, `frontend/js/app.js`, `tests/test_api.py` juda katta (0,5–1 MB).
  **Hech qachon to'liq o'qima.** Avval Grep, keyin faqat kerakli 50–150 qatorni o'qi.
- Qator raqamlariga tayanma, ular tez siljiydi. Bo'lim sarlavhasi yoki funksiya nomi bilan qidir.
- Bo'limlar ro'yxati: `grep -nE '^# (=====|-----)' backend/main.py`, `grep -nE '^/\* -{3,}' frontend/js/app.js`.
- Faqat so'ralgan joyni tuzat. Yo'l-yo'lakay ko'ringan boshqa xatoni bir qatorda aytib qo'y, tuzatma.
- Agent ochma, butun loyihani tekshirma — foydalanuvchi so'ramasa.
- O'qima: `mobile.zip`, `files/`, `graphify-out/graph.json`, `graphify-out/graph.html`, `.venv/`.
- Yakuniy javob qisqa: nima o'zgardi, qaysi test o'tdi.

## Qayerda nima bor

| Mavzu | `backend/main.py` (API / sarlavha) | `frontend/js/app.js` (sarlavha) |
|---|---|---|
| Test yaratish, natijalar | `/api/teacher` · `5) O'qituvchi endpointlari` | `4) O'qituvchi oqimi`, `4.1) Test sahifasi` |
| Test ishlash | `/api/tests`, `/api/attempts` · `6) O'quvchi endpointlari` | `3) O'quvchi oqimi` |
| Titul skaneri | `Javoblar varaqasini skanerlash` + `backend/omr.py` | `Javoblar varaqasini skanerlash`, `Jonli skaner` |
| Yozma javob, esse (AI) | `Yozma javoblar` + `backend/ai_reader.py` | `Yozma javoblar` |
| Titul va PDF hisobot | `2) Statistika va PDF yordamchilari` | — |
| Maktab | `/api/schools` · `6.5) Xususiy maktablar` | `Xususiy maktab`, `Maktab bosh sahifasi` |
| Sinf, davomat | `/api/classes`, `/api/attendance` · `6.6) Sinflar va davomat` | `Sinflar va davomat`, `Davomat tabi` |
| O'qish to'lovlari | `O'qish to'lovlari` | `O'quvchi to'lovlari` |
| Dars jadvali | `Dars jadvali` + `backend/timetable.py` | `Dars jadvali`, `Jadval setkasi` |
| O'quvchi kabineti | `/api/pupil` · `Maktab o'quvchisining kabineti` | `Maktab o'quvchisining kabineti` |
| Yotoqxona | `/api/dorm` · `Yotoqxona` | `Yotoqxona` |
| Payme / Click | `6.9)`, `6.10) Click webhook`, `7) Payme webhook` | `Payme / Click orqali` |
| Admin | `/api/admin` · `8) Admin endpointlari` | `Umumiy`, `To'lovlar`, `Odamlar`, `Narxlar` |

Boshqa fayllar: `backend/database.py` (modellar va `...In` so'rov sxemalari), `auth.py` (kirish),
`rasch.py` (ball), `keymath.py` (PDF kalitda LaTeX chizish), `student_import.py` (Excel import),
`subjects.py` (fanlar), `bot/bot.py` (bot), `mobile/lib/main.dart` (ilova).
Frontend yordamchilari: `api()`, `showPage()`, `showToast()`, `openSheet()`, `escapeHtml()`, `phIcon()` (icons.js).

## Qoidalar

- Mavjud jadvalga ustun qo'shilsa, uni `main.py` dagi `_add_missing_columns` ga ham qo'sh:
  `create_all` faqat yangi jadval yaratadi.
- Foydalanuvchi matni HTML'ga faqat `escapeHtml()` orqali chiqadi.
- js/css havolalariga `?v=` ni server qo'yadi, qo'lda yozma.
- Titul dizayni skaner bilan bog'liq: o'zgarsa, skaner testlarini ham ishlat.
- `.env` ni o'qima va commit qilma.

## Testlar

Ish paytida faqat tegishli test (nomi o'zbekcha, `-k` bilan):

    .venv/Scripts/python -m pytest -q --tb=short tests -k "davomat"

`frontend/js` yoki `sw.js` o'zgarsa, albatta (node yo'q, V8 tekshiradi): `-k "sintaksis"`.
To'liq to'plam faqat push oldidan, bir marta: `.venv/Scripts/python -m pytest -q --tb=short tests`.
Uni `python tests/test_api.py` bilan ishlatma: faylning faqat bir qismi ishlaydi.
Yangi mavzuga test `tests/test_<mavzu>.py` da (namuna: `tests/test_reset_result.py`).

## Git

- Ikki qurilma va parallel Claude oynalari ishlaydi. Tahrirdan oldin `git fetch` va `git status -sb`:
  orqada bo'lsa, avval ayt; birovning commit qilinmagan o'zgarishiga tegma.
- `main` ga push darhol chittak.uz ga chiqadi. Foydalanuvchi tasdig'isiz push qilma.
- Faqat o'z fayllaringni commit qil: `git commit --only -- <fayllar>`.
