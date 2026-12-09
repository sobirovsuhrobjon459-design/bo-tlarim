/*
  Mini App'ning butun ekran mantig'i shu faylda.

  Tuzilishi:
  0) Telegram tema (dark/light) sozlash
  1) Yordamchi funksiyalar (api so'rovi, matnni xavfsiz chiqarish, formatlash)
  2) Bosh sahifa
  3) O'quvchi oqimi: qidirish → to'lov → test ishlash → natija → reyting
  4) O'qituvchi oqimi: kirish/ro'yxatdan o'tish → dashboard → yangi test → natijalar/PDF
*/

const appElement = document.getElementById("app");
const telegram = window.Telegram?.WebApp;

/*
  Android ilova (APK): sayt WebView ichida ochiladi, user-agent'ga "TestWayApp"
  qo'shiladi. Telegram yo'q — kirish bot orqali tasdiqlanadi va seans tokeni
  shu telefonda saqlanadi (X-App-Session header'i bilan yuboriladi).
*/
const IN_APP = /TestWayApp/i.test(navigator.userAgent);
/*
  Web sayt (oddiy brauzer): Telegram ham, ilova ham emas — ilovadagi kabi bot orqali
  kiriladi (botda "Tasdiqlash"). Lokal sinovda (localhost) avvalgidek X-Dev-User ishlaydi.
*/
const ON_WEB = !IN_APP && !telegram?.initData && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
// Sayt bosh ekranga qo'shilib, alohida ilova bo'lib ochilgan (iPhone: Safari → Ulashish → "Bosh ekranga")
const AS_PWA = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
// Seans bilan kiriladi (Telegram initData yo'q): ilova yoki web sayt
const NEEDS_LOGIN = (IN_APP || ON_WEB) && !telegram?.initData;
if (ON_WEB) document.documentElement.classList.add("web-mode");
// Chittak ilovasining Play Market havolasi
const APP_DOWNLOAD_URL = "https://play.google.com/store/apps/details?id=uz.bato.chittak";
const IS_IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const APP_SESSION_KEY = "app-session";
let appSession = "";
try {
  appSession = localStorage.getItem(APP_SESSION_KEY) || "";
} catch (_) {
  /* xotira yopiq — har safar kiriladi */
}

function setAppSession(value) {
  appSession = value || "";
  try {
    if (appSession) localStorage.setItem(APP_SESSION_KEY, appSession);
    else localStorage.removeItem(APP_SESSION_KEY);
  } catch (_) {
    /* xotira yopiq */
  }
}

// Har bir so'rov uchun kimligini bildiruvchi header'lar
function authHeaders() {
  const headers = { "X-Init-Data": telegram?.initData || "" };
  if (!telegram?.initData) {
    if (appSession) headers["X-App-Session"] = appSession;
    else headers["X-Dev-User"] = DEV_USER_ID;
  }
  // Qaysi ta'lim muassasasi bo'limida ekanimiz — server "maktabim" deganda shu turdagisini oladi
  if (instKind !== "school") headers["X-Inst-Kind"] = instKind;
  return headers;
}

/*
  Ta'lim muassasalari uch turda: Xususiy maktab, O'quv kurslari (o'quv markazi)
  va To'garaklar. Uchalasi ham bitta tizimda ishlaydi (sinflar, davomat, to'lov,
  jadval, testlar); farqi — atamalar va har guruhning o'z narxi.

  Atamalar ekranga chizilgandan keyin moslanadi: kurs/to'garak bo'limida
  "maktab" → "markaz", "sinf" → "guruh", "kurator" → "ustoz"/"rahbar".
  O'zbekcha qo'shimchalar o'zakka to'g'ri qo'shiladi (sinfga → guruhga,
  maktabingiz → markazingiz), shuning uchun har bir matnni alohida yozish shart emas.
*/
let instKind = "school";

const INST_KINDS = {
  school: { title: "Xususiy maktab", place: "maktab", group: "sinf", lead: "kurator" },
  course: { title: "O'quv kurslari", place: "markaz", group: "guruh", lead: "ustoz" },
  club: { title: "To'garaklar", place: "markaz", group: "guruh", lead: "rahbar" },
};

function instTerms(kind = instKind) {
  return INST_KINDS[kind] || INST_KINDS.school;
}

function matchCase(sample, word) {
  if (sample === sample.toUpperCase() && sample !== sample.toLowerCase()) return word.toUpperCase();
  if (sample[0] === sample[0].toUpperCase()) return word[0].toUpperCase() + word.slice(1);
  return word;
}

const INST_WORDS_RE = /xususiy maktab|sinf \/ guruh|maktab|sinf|kurator/gi;

function localizeInstText(text) {
  if (instKind === "school" || !text) return text;
  const terms = instTerms();
  return text.replace(INST_WORDS_RE, (found, offset, whole) => {
    const lower = found.toLowerCase();
    // "Xususiy maktab" — bo'lim nomi; "xususiy maktabi" esa oddiy so'z birikmasi → "markazi"
    if (lower === "xususiy maktab" && /^[a-z'ʻ’]/i.test(whole.slice(offset + found.length))) {
      return matchCase(found.slice(0, 8), "xususiy ") + matchCase(found.slice(8), terms.place);
    }
    if (lower === "xususiy maktab") return matchCase(found, terms.title);
    if (lower === "sinf / guruh") return matchCase(found, terms.group);
    if (lower === "maktab") return matchCase(found, terms.place);
    if (lower === "kurator") return matchCase(found, terms.lead);
    // "9-sinf", "11 sinf" — guruh nomining bir qismi, o'zgarmaydi ("B1 sinfida" esa — qo'shimchali, almashadi)
    const afterNumber = /\d[-\s]?$/.test(whole.slice(Math.max(0, offset - 2), offset));
    if (afterNumber && !/^[a-z'ʻ’]/i.test(whole.slice(offset + found.length))) return found;
    return matchCase(found, terms.group);
  });
}

const LOCALIZED_ATTRIBUTES = ["placeholder", "title", "aria-label"];

function localizeInstTree(root) {
  if (instKind === "school" || !root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    const next = localizeInstText(root.nodeValue);
    if (next !== root.nodeValue) root.nodeValue = next;
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || root.closest?.("script, style, textarea, [data-raw]")) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.currentNode; node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.parentElement?.closest("script, style, textarea, [data-raw]")) continue;
      const next = localizeInstText(node.nodeValue);
      if (next !== node.nodeValue) node.nodeValue = next;
    } else if (!node.closest("[data-raw]")) {
      LOCALIZED_ATTRIBUTES.forEach((name) => {
        const value = node.getAttribute(name);
        if (value) {
          const next = localizeInstText(value);
          if (next !== value) node.setAttribute(name, next);
        }
      });
    }
  }
}

// Kurs/to'garak bo'limida ekranga qo'shilgan har bir matn (sahifa, oyna, xabar) moslanadi
const instObserver =
  typeof MutationObserver !== "undefined"
    ? new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
          if (mutation.type === "characterData") localizeInstTree(mutation.target);
          else mutation.addedNodes.forEach((node) => localizeInstTree(node));
        });
      })
    : null;

// Bo'lim almashganda: eslangan "maktabim" ma'lumotlari boshqa muassasaniki — tozalanadi
function setInstKind(kind) {
  const next = INST_KINDS[kind] ? kind : "school";
  if (next === instKind) return;
  instKind = next;
  currentSchool = null;
  schoolMembershipKnown = false;
  schoolOverviewCache = null;
  myClassesCache = null;
  pageDataCache.clear();
  staleDataCache.clear();
  classDetailCache.clear();
  instObserver?.disconnect();
  if (instKind !== "school" && instObserver) {
    instObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    localizeInstTree(document.body);
  }
}

// Telegram akkaunti aniq (Mini App yoki ilova) — fayllar bot chatiga yuboriladi
function sendsViaBot() {
  return Boolean(telegram?.initData || appSession);
}

/* ---------- 0) Telegram tema (dark/light) ---------- */

function applyTheme() {
  // Ilova doim yorug' (oq) ko'rinadi — Telegram qorong'i rejimda bo'lsa ham
  document.documentElement.setAttribute("data-theme", "light");
  try {
    // Telegram'ning tepa paneli va fon rangi ham ilovaga mos (oq) bo'lsin
    if (telegram?.isVersionAtLeast?.("6.1")) {
      telegram.setHeaderColor?.("#f3faf5");
      telegram.setBackgroundColor?.("#f3faf5");
    }
    if (telegram?.isVersionAtLeast?.("7.10")) telegram.setBottomBarColor?.("#f3faf5");
  } catch (_) {
    /* eski Telegram versiyasi */
  }
}

if (telegram) {
  telegram.ready();
  telegram.expand();
  telegram.onEvent("themeChanged", applyTheme);

  // Sahifani pastga aylantirayotganda Mini App tasodifan yopilib ketmasin
  // (ayniqsa test ishlayotganda). Yopish faqat tepadagi "×" tugmasi orqali.
  try {
    telegram.disableVerticalSwipes?.();
  } catch (_) {
    /* eski Telegram versiyasida bu imkoniyat yo'q */
  }
  // Mini App tasodifan yopilib qolmasin: yopishda Telegram DOIM "Rostdan yopasizmi?" deb so'raydi
  try {
    telegram.enableClosingConfirmation?.();
  } catch (_) {
    /* eski Telegram versiyasida bu imkoniyat yo'q */
  }
}

/*
  Tasodifan chiqib ketishdan himoya.

  Mini App'ni YOPISH — har doim so'raladi (yuqorida yoqilgan). Ilova ichida
  orqaga qaytish esa faqat saqlanmagan forma bo'lsa so'raladi (confirmLeave).
*/
let unsavedChanges = false;

function setExitProtection(enabled) {
  // Yopish tasdig'i doimiy yoqilgan — bu yerda faqat yoqiladi, hech qachon o'chirilmaydi
  if (!enabled) return;
  try {
    telegram?.enableClosingConfirmation?.();
  } catch (_) {
    /* Telegram'dan tashqarida — e'tiborsiz */
  }
}

function markUnsaved() {
  if (unsavedChanges) return;
  unsavedChanges = true;
  setExitProtection(true);
}

async function confirmLeave() {
  if (!unsavedChanges) return true;
  return askConfirm("Saqlanmagan ma'lumotlar yo'qoladi. Baribir chiqasizmi?");
}

applyTheme();

// Telegram'siz (oddiy brauzerda) sinash uchun shartli foydalanuvchi ID
const DEV_USER_ID = "1";

let isAdmin = false;
let isTeacher = false;
let quizState = null;
let quizTimerId = null;

// O'qituvchi dashboard'idagi testlar ro'yxati qaysi bo'limda turibdi: "active" | "closed"
let teacherTestsTab = "active";
// O'quvchi profilidagi tab: ma'lumotlar / natijalar / davomat (qayta chizilganda saqlanadi)
let studentProfileTab = { id: null, tab: "info" };

/* ---------- 1) Yordamchi funksiyalar ---------- */

/*
  Sahifalar uchun eslangan ma'lumot ("oldin ko'rsat, keyin yangila").
  Bo'limga kirish darhol bo'lishi uchun oxirgi ma'lumot shu yerda turadi;
  har qanday o'zgartiruvchi so'rovdan (POST/PUT/DELETE) keyin tozalanadi —
  eski holat ko'rinib qolmasin.
*/
const pageDataCache = new Map();
// O'zgartirishdan keyingi "eski" nusxa: bo'lim shu bilan DARHOL ochiladi,
// yangisi fonda keladi va almashtiriladi (ekran bo'sh turib qolmasin)
const staleDataCache = new Map();
// Sinf tafsilotlari (id → sinf) — qayta kirganda darhol ochish uchun
const classDetailCache = new Map();

async function api(path, { method = "GET", body, keepalive = false } = {}) {
  if (method !== "GET") {
    pageDataCache.forEach((value, key) => staleDataCache.set(key, value));
    pageDataCache.clear();
    // O'zgartirishdan keyin sinf eskirgan ma'lumot bilan ochilmasin
    classDetailCache.clear();
  }

  // Alohida o'qituvchi tokeni yo'q — Telegram initData o'zi kifoya,
  // "o'qituvchi" ekanligi backend'da shu odamga tegishli Teacher yozuvi
  // borligi orqali aniqlanadi.
  const headers = authHeaders();
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const send = () =>
    fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      // keepalive: sahifa yopilayotganda ham so'rov oxirigacha yetib boradi.
      // Oddiy so'rov bu paytda uzilib ketardi — javoblarni oxirgi marta
      // saqlash uchun aynan shu kerak.
      keepalive,
    });
  let response;
  try {
    response = await send();
  } catch (error) {
    // Tarmoq uzilishi (server qayta ishga tushayotgan, aloqa bir zum yo'qolgan): o'qish so'rovi
    // bir marta qayta yuboriladi. O'zgartiruvchi so'rov qayta yuborilmaydi — ikki marta bajarilmasin
    if (method === "GET") {
      await new Promise((resolve) => setTimeout(resolve, 800));
      response = await send().catch(() => null);
    }
    if (!response) {
      // "Failed to fetch" o'rniga tushunarli xabar (TypeError — isOfflineError uni taniydi)
      throw new TypeError("📶 Internet aloqasi uzildi — qayta urinib ko'ring");
    }
  }

  if (!response.ok) {
    let message = "Xatolik yuz berdi";
    try {
      const errorData = await response.json();
      if (typeof errorData.detail === "string") message = errorData.detail;
      // Pydantic tekshiruvi (422): [{msg: "Value error, Telefon raqam noto'g'ri..."}] — o'zbekcha matnni ko'rsatamiz
      else if (Array.isArray(errorData.detail) && typeof errorData.detail[0]?.msg === "string" && errorData.detail[0].msg.startsWith("Value error, "))
        message = errorData.detail[0].msg.slice("Value error, ".length);
    } catch (_) {
      /* javobda JSON bo'lmasligi mumkin — standart xabar qoladi */
    }

    // Holat kodi xatoga biriktiriladi: chaqiruvchi ayrim xatolarni
    // (masalan "obuna bo'lmagansiz") alohida ko'rsatishi uchun kerak.
    // Ilovada seans tugagan (chiqilgan yoki bekor qilingan) — qaytadan kirish
    if (response.status === 401 && NEEDS_LOGIN && appSession) {
      setAppSession("");
      renderAppLogin();
    }
    // Telegram'da Mini App 24 soatdan ko'p ochiq turgan — kirish ma'lumoti eskirgan, qayta ochish kerak
    if (response.status === 401 && telegram?.initData && message.includes("eskirgan")) {
      renderInitDataExpired();
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return response.status === 204 ? null : response.json();
}

/*
  Telegram kirish ma'lumoti (initData) 24 soat amal qiladi. Mini App uzoq ochiq qolsa
  (masalan, Telegram Desktop'da kechadan beri), server so'rovlarni rad etadi. Sahifani
  yangilash yordam bermaydi — Telegram o'sha eski ma'lumotni beradi; Mini App'ni yopib,
  botdan qayta ochish kerak.
*/
let initDataExpired = false;

function renderInitDataExpired() {
  if (initDataExpired) return;
  initDataExpired = true;
  showPage(`
    <div class="result-number">🔄</div>
    <h2 style="text-align:center">Sessiya eskirdi</h2>
    <div class="card" style="cursor:default">
      <div class="card-body">
        <p style="margin:0">Ilova uzoq vaqt (bir kundan ko'p) ochiq turdi. Xavfsizlik uchun uni yopib, bot orqali qayta oching — ma'lumotlaringiz joyida.</p>
      </div>
    </div>
    <button class="btn" id="reopen-mini-app">🔄 Qayta ochish</button>
  `);
  document.getElementById("reopen-mini-app").addEventListener("click", () => {
    if (telegram?.close) telegram.close();
    else window.location.reload();
  });
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function formatNumber(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function formatDuration(totalSeconds) {
  // Uzoq testlarda "147:42" tushunarsiz — "2 soat 27 min" deb yozamiz.
  const total = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;

  if (hours) return `${hours} soat ${minutes} min`;
  if (minutes) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
}

function parseUtc(isoString) {
  // Backend vaqtni har doim UTC'da saqlaydi va mintaqasiz yuboradi
  // ("2026-10-06T10:35:00"). JavaScript bunday matnni MAHALLIY vaqt deb
  // o'qiydi, shuning uchun "Z" qo'shamiz — aks holda vaqt mintaqa farqicha
  // (Toshkentda 5 soat) xato bo'lib, boshlangan test "hali boshlanmagan"
  // bo'lib ko'rinardi.
  if (!isoString) return null;

  const hasTimezone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(isoString);
  return new Date(hasTimezone ? isoString : `${isoString}Z`);
}

function formatDateTime(isoString) {
  const date = parseUtc(isoString);
  if (!date) return "";

  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} - ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function utcIsoToLocalInput(isoString) {
  // localTimeToUtcIso ning teskarisi: <input type="datetime-local"> uchun mahalliy vaqt
  const date = parseUtc(isoString);
  if (!date) return "";
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localTimeToUtcIso(value) {
  // <input type="datetime-local"> mahalliy vaqtni beradi — uni backend
  // kutayotgan UTC ko'rinishiga o'tkazamiz.
  return value ? new Date(value).toISOString().slice(0, 19) : null;
}

/*
  Ro'yxatdagi kartochkalar (xodimlar, sinflar, o'quvchilar) aylantirilganda
  ekranga kirib kelishi bilan pastdan silliq chiqadi. Birinchi ko'ringanlar
  ketma-ket (biroz kechikish bilan) chiqadi.
*/
const REVEAL_SELECTOR = ".member-cards .member-line, .class-list .class-row, .student-list .student-card, .school-tiles .school-tile, .panel.pick-list .pick-item, .result-cards .result-line";
let revealObserver = null;
let revealBatch = 0; // bir vaqtda ko'ringanlar ketma-ket chiqishi uchun

function revealListItems() {
  const items = document.querySelectorAll(REVEAL_SELECTOR);
  if (!items.length) return;
  if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  // Bitta kuzatuvchi — qayta chizilganda ham pastdagi kartochkalar "yo'qolib" qolmaydi
  revealObserver = revealObserver || new IntersectionObserver(
    (entries) => {
      entries
        .filter((entry) => entry.isIntersecting)
        .forEach((entry) => {
          const item = entry.target;
          revealObserver.unobserve(item);
          item.classList.remove("reveal");
          // Web Animations — CSS holatiga bog'liq emas, har doim silliq chiqadi
          item.animate(
            [
              { opacity: 0, transform: "translateY(14px) scale(0.98)" },
              { opacity: 1, transform: "none" },
            ],
            { duration: 380, delay: Math.min(revealBatch, 6) * 45, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" }
          );
          revealBatch += 1;
        });
      setTimeout(() => {
        revealBatch = 0;
      }, 120);
    },
    { rootMargin: "0px 0px -20px 0px", threshold: 0.05 }
  );
  items.forEach((item) => {
    if (item.dataset.revealed) return;
    item.dataset.revealed = "1";
    item.classList.add("reveal"); // ko'ringuncha yashirin
    revealObserver.observe(item);
  });
}

// Sahifa yoki ro'yxat qayta chizilganda — yangi kartochkalar kuzatiladi
new MutationObserver(() => {
  if (document.querySelector(REVEAL_SELECTOR.split(", ").map((s) => `${s}:not([data-revealed])`).join(", "))) {
    requestAnimationFrame(revealListItems);
  }
}).observe(appElement, { childList: true, subtree: true });

/*
  Telegram'ning tepadagi "‹ Back" tugmasi (va Android'ning orqaga tugmasi):
  ichki sahifalarda — ilovadagi "←" bilan bir xil, bir qadam orqaga qaytaradi.
  Faqat bosh sahifalarda (o'qituvchining "Testlar" sahifasi, "←" bo'lmagan sahifalar)
  yashiriladi — shunda Telegram o'zining "Yopish" tugmasini ko'rsatadi va ilovadan chiqiladi.
*/
let exitRootPage = false;

function syncTelegramBackButton() {
  const button = telegram?.BackButton;
  if (!button || !telegram.isVersionAtLeast?.("6.1")) return;
  if (!exitRootPage && appElement.querySelector(".back-button")) button.show();
  else button.hide();
}

function handleTelegramBack() {
  // Ochiq tanishtiruv (doska) — avval o'shani yopadi
  if (guideState) {
    closeGuide(true);
    return;
  }
  // Ochiq tasdiq oynasi yoki oyna (sheet) bo'lsa — avval o'shani yopadi
  if (closeActiveConfirm) {
    closeActiveConfirm(false);
    return;
  }
  const sheet = document.querySelector(".sheet-backdrop");
  if (sheet) {
    (sheet.querySelector("[data-sheet-close]") || sheet).click();
    return;
  }
  appElement.querySelector(".back-button")?.click();
}

try {
  if (telegram?.isVersionAtLeast?.("6.1")) telegram.BackButton.onClick(handleTelegramBack);
} catch (_) {
  /* eski Telegram versiyasi */
}

/*
  Sahifa animatsiyasi faqat YANGI sahifa ochilganda: o'sha sahifa fonda yangi
  ma'lumot bilan qayta chizilsa (sarlavha o'zgarmagan), qayta o'ynamaydi —
  aks holda har yangilanishda ekran "miltillardi".
*/
let lastPageSignature = "";
const reducedMotion = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

function animatePageEntrance(page) {
  const heading = page.querySelector("h1, h2");
  const signature = heading ? heading.textContent.trim() : page.textContent.trim().slice(0, 60);
  const isNewPage = signature !== lastPageSignature;
  lastPageSignature = signature;
  if (!isNewPage || reducedMotion()) return;

  page.classList.add("page-enter");
  Array.from(page.children).forEach((child, index) => child.style.setProperty("--i", Math.min(index, 8)));
  // Statistika raqamlari 0 dan sanab chiqadi (12, 43.7%, 8)
  page.querySelectorAll(".hero-stat b, .stat-value").forEach((element) => {
    const match = element.textContent.trim().match(/^(\d+(?:\.\d+)?)(%?)$/);
    if (!match || element.children.length) return;
    const target = Number(match[1]);
    const decimals = (match[1].split(".")[1] || "").length;
    const suffix = match[2];
    if (!target) return;
    const started = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - started) / 800);
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = `${(target * eased).toFixed(decimals)}${suffix}`;
      if (progress < 1 && element.isConnected) requestAnimationFrame(step);
    };
    element.textContent = `${(0).toFixed(decimals)}${suffix}`;
    requestAnimationFrame(step);
  });
}

// Har sahifa sarlavhasining o'ng tomonida Chittak logosi turadi (sarlavha o'zi qo'ymagan bo'lsa).
// Hero ichida logo bor sahifalarga (o'qituvchi/o'quvchi bosh sahifasi) qo'shilmaydi — ikki marta chiqmasin.
function addPageBrand(page) {
  const header = page?.querySelector(".page-header");
  if (!header || header.querySelector(".page-brand") || page.querySelector(".hero-brand")) return;
  header.insertAdjacentHTML("beforeend", `<span class="page-brand is-compact"><img src="/img/chittak-icon.png" alt="Chittak"></span>`);
}

function showPage(html, { exitRoot = false } = {}) {
  const scrollTarget = navScrollTarget();
  stopLiveScan(); // jonli skaner kamerasi boshqa sahifada yonib qolmasin
  // Menyu avval yashiriladi — kerak bo'lsa, sahifa o'zi qaytadan ko'rsatadi.
  // Ikkalasi bitta qadamda bo'lgani uchun ekranda miltillash sezilmaydi.
  hideBottomNav();
  document.querySelector(".sheet-backdrop")?.remove();
  unsavedChanges = false;
  setExitProtection(false);
  // Ochiq matematik klaviatura yangi sahifa ustida qolib ketmasin
  if (activeMathField || window.mathVirtualKeyboard?.visible) closeMathKeyboard();
  appElement.innerHTML = `<div class="page">${html}</div>`;
  // Suzuvchi "+" tugmasi (.fab) animatsiyali sahifa blokidan tashqariga chiqariladi: kirish
  // animatsiyasi (transform) paytida u blokka nisbatan joylashib, chapda chiqib keyin sakrardi
  appElement.firstElementChild.querySelectorAll(".fab").forEach((fab) => appElement.appendChild(fab));
  addPageBrand(appElement.firstElementChild);
  animatePageEntrance(appElement.firstElementChild);
  window.scrollTo(0, scrollTarget);
  exitRootPage = exitRoot;
  syncTelegramBackButton();
  navRecordPage();
  // Ochiq tanishtiruv (doska) — sahifa fonda qayta chizilsa, belgilar yangi joyiga ko'chadi
  if (guideState) requestAnimationFrame(guideRelayout);
}

/*
  Orqaga qaytish — har doim BIR QADAM ortga (ilovadagi "←", Telegram'ning
  "‹ Back" va Android'ning orqaga tugmasi — uchalasi ham "←" ni bosadi).

  Sahifa chizuvchi funksiyalar (render…, enter…) o'raladi: foydalanuvchi
  bosgandan keyingi BIRINCHI chaqiruv — "u qaysi sahifani ochdi" (nomi va
  argumentlari) — sahifa chizilganda tarixga yoziladi. "←" bosilsa oldingi
  yozuv xuddi shu argumentlar bilan qayta chaqiriladi (ma'lumot yangidan).
    • Forma (yaratish, tahrirlash, natija kiritish, o'chirish tasdig'i)
      saqlangach tarixdan chiqadi — orqaga qaytilganda bo'sh forma ochilmaydi;
    • pastki menyu bo'limlari (O'quvchilar / Davomat / Sinov) va bir sahifaning
      o'zi (oy almashtirish kabi) yangi qadam emas — joriy yozuv almashadi;
    • tarixda turgan sinfga qayta kirilsa (o'quvchi profilidagi "SINF" kartasi) — o'sha
      yozuvga qaytiladi: sinfdan chiqishda oldin ko'rilgan profillar ochilmaydi;
    • test ishlash va skanerlash oynalari tarixga yozilmaydi — ulardagi "←"
      o'z ishini qiladi (masalan, testdan chiqishni so'raydi).
  Tarix bo'sh bo'lsa, "←" avvalgidek o'z manziliga olib boradi.
*/
const NAV_DISPATCHERS = [
  "enterInstitution", "enterTeacherArea", "loadHome", "openClassTab", "openSchoolTab", "openPaymentsEntry", "renderClass",
  "renderStudentHome", "renderTeacherDashboard", "renderTeacherTests",
];
const NAV_UNTRACKED = new Set([
  "showPage", "startLiveScan", "renderSkeleton", "renderWithCache", "renderFullQuizQuestion", "renderKeyQuizQuestion",
  "renderQuizQuestion", "renderQuizResult", "renderScanReview", "renderScanSaved", "renderScanQueue", "renderChannelGate",
  "renderAppLogin", "renderWebLogin", "renderReviewLogin",
]);
const NAV_FORM_PAGE = /Form$|Create|New|Join|Register|Edit|Delete|Leave|Choice|Return/;
const NAV_MAX = 60;

let navHistory = []; // [{ name, args }] — eng oxirgisi joriy sahifa
let navIntent = null; // shu bosishdan keyin ochilayotgan sahifa
let navFresh = false; // foydalanuvchi hozirgina bosdi — keyingi sahifa chaqiruvi yoziladi
let navReplace = false; // pastki menyu — joriy yozuv almashadi
let navReplaying = false; // "←" — oldingi sahifa qayta chizilmoqda (yozilmaydi)
let navUntrackedPage = false; // joriy sahifa tarixda yo'q (test ishlash, skaner)
let navLastRenderer = ""; // sahifani haqiqatda chizgan funksiya — bir xil ekran ikki marta yozilmasin
let navReplayScroll = 0; // "←" bilan qaytilayotgan sahifa qayerda qoldirilgan edi

/*
  Sahifa qayerdan ko'rsatiladi:
    • "←" — qoldirilgan joyidan (bo'limga kirib qaytganda sahifa tepaga sakramaydi);
    • fonda yangilangan ma'lumot bilan qayta chizish (bosishsiz) — joyi o'zgarmaydi;
    • yangi sahifa — tepasidan.
*/
function navScrollTarget() {
  if (navReplaying) return navReplayScroll;
  if (!navIntent && !navFresh && navHistory.length) return window.scrollY;
  // Shu sahifaning o'zi qayta chizilyapti (saqlash, tanlov, sinf almashtirish) — joyida qoladi
  const top = navHistory[navHistory.length - 1];
  const sameEntry =
    navIntent?.name === top?.name && (!NAV_DISPATCHERS.includes(top?.name) || navIntent.args[0] === top.args[0]);
  if (navIntent && top && (sameEntry || navLastRenderer === top.page)) return window.scrollY;
  return 0;
}

// Ro'yxatlar fonda yuklanib, sahifa keyin uzayadi — joyga yetguncha bir necha marta urinib ko'riladi
function navRestoreScroll(y) {
  if (!y) return;
  const page = appElement.firstElementChild;
  let tries = 0;
  const attempt = () => {
    if (appElement.firstElementChild !== page) return; // boshqa sahifa ochildi
    if (Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
    if (Math.abs(window.scrollY - y) > 2 && tries++ < 12) setTimeout(attempt, 120);
  };
  requestAnimationFrame(attempt);
}

// Sinf sahifasi (istalgan tabi) bo'lsa — sinf id'si, aks holda null
function navClassId(entry) {
  if (!/^renderClass(Attendance|Students|Results)Tab$/.test(entry.page)) return null;
  const target = entry.args[0];
  return Number(target?.id ?? target) || null;
}

function navRecordPage() {
  const intent = navIntent;
  navIntent = null;
  if (!intent || navReplaying) return;
  navUntrackedPage = false;
  intent.page = navLastRenderer || intent.name;
  let top = navHistory[navHistory.length - 1];
  // Forma (saqlandi) yoki pastki menyu bo'limi — joriy yozuv o'rniga
  if (top && (navReplace || NAV_FORM_PAGE.test(top.page))) {
    navHistory.pop();
    top = navHistory[navHistory.length - 1];
  }
  // Xuddi shu sahifa (forma ostida turgani ham) — ikki marta yozilmaydi
  if (top && top.page === intent.page) navHistory.pop();
  // Shu sinf tarixda bor — unga qaytildi: ustidagi sahifalar (profil va h.k.) tarixdan chiqadi
  const classId = navClassId(intent);
  const classIndex = classId ? navHistory.findIndex((entry) => navClassId(entry) === classId) : -1;
  if (classIndex >= 0) navHistory.length = classIndex;
  navReplace = false;
  navHistory.push(intent);
  if (navHistory.length > NAV_MAX) navHistory.splice(1, navHistory.length - NAV_MAX);
}

function installNavHistory() {
  const names = Object.getOwnPropertyNames(window).filter(
    (name) =>
      /^(render|enter|load|draw)[A-Z]/.test(name) || NAV_DISPATCHERS.includes(name) || NAV_UNTRACKED.has(name)
  );
  names.forEach((name) => {
    const original = window[name];
    if (typeof original !== "function" || name === "showPage") return;
    const isPage = NAV_DISPATCHERS.includes(name) || String(original).includes("showPage(");
    if (!isPage && !NAV_UNTRACKED.has(name)) return;
    const drawsPage = String(original).includes("showPage(");
    window[name] = function (...args) {
      if (drawsPage) navLastRenderer = name;
      if (NAV_UNTRACKED.has(name)) {
        if (!navReplaying) navUntrackedPage = true;
      } else if (name === "loadHome") {
        // Bosh sahifa — tarixning boshi
        navHistory = [];
        navIntent = { name, args };
        navFresh = false;
      } else if (navFresh && !navIntent && !navReplaying) {
        navIntent = { name, args };
        navFresh = false;
      }
      return original.apply(this, args);
    };
  });
}

async function navBack() {
  if (!(await confirmLeave())) return;
  navHistory.pop();
  // Oldingi sahifa ochilmasa (masalan, o'chirilgan sinf) — undan oldingisiga
  while (navHistory.length) {
    const previous = navHistory[navHistory.length - 1];
    // Bosh sahifa — oddiy ochiladi (pastda): u tarixni boshidan boshlaydi va o'zini yozib qo'yadi.
    // Qayta chizish rejimida ochilsa, tarix bo'sh qolib, keyingi "←" bosh sahifaga qaytmasdi.
    if (previous.name === "loadHome") break;
    navReplaying = true;
    navReplayScroll = previous.scroll || 0;
    try {
      navIntent = null;
      await window[previous.name](...previous.args);
      navUntrackedPage = false;
      navRestoreScroll(previous.scroll || 0);
      return;
    } catch (error) {
      navHistory.pop();
    } finally {
      navReplaying = false;
    }
  }
  await loadHome();
}

// Har bir bosish: "←" bo'lsa — bir qadam ortga; aks holda keyingi sahifa tarixga yoziladi
document.addEventListener(
  "click",
  (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const back = target?.closest(".back-button");
    if (back && appElement.contains(back) && !navUntrackedPage && navHistory.length > 1 && !exitRootPage) {
      event.preventDefault();
      event.stopImmediatePropagation();
      navBack().catch((error) => showToast(error.message || "Orqaga qaytib bo'lmadi"));
      return;
    }
    const current = navHistory[navHistory.length - 1];
    if (current && !navUntrackedPage) current.scroll = window.scrollY;
    navFresh = true;
    navIntent = null;
    navReplace = Boolean(target?.closest(".bottom-nav, [data-class-nav], [data-school-nav]"));
  },
  true
);

const TOAST_VISIBLE_MS = 2400;
const TOAST_FADE_MS = 220; // CSS'dagi .toast.is-leaving davomiyligi bilan bir xil

function showToast(message) {
  // Avvalgi xabar hali turgan bo'lsa olib tashlanadi — aks holda ikkalasi
  // ustma-ust tushib, o'qib bo'lmay qolardi.
  document.querySelector(".toast")?.remove();

  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  document.body.appendChild(toast);

  // Avval asta so'nadi, keyin o'chiriladi — birdan yo'qolib qolmaydi
  setTimeout(() => {
    toast.classList.add("is-leaving");
    setTimeout(() => toast.remove(), TOAST_FADE_MS);
  }, TOAST_VISIBLE_MS);
}

/*
  Yozma javoblar — MathLive maydoni (<math-field>) va uning standart
  matematik klaviaturasi (raqamlar, √, kasr, daraja, π, sin/cos/log, harflar).

  Klaviaturani ochish va yopishni MathLive'ning o'ziga emas, shu yerdagi kodga
  topshiramiz (math-virtual-keyboard-policy="manual"). Sabab: Telegram ichida
  bo'sh joyga bosish maydondan fokusni olmaydi, shuning uchun MathLive'ning
  "fokus ketsa yopilsin" mantig'i ishlamay, klaviatura ochiq qolib ketardi.
  Endi klaviatura quyidagi hollarda albatta yopiladi:
    • maydon va klaviaturadan tashqariga bosilganda;
    • "✕ Yopish" tugmasi yoki klaviaturadagi "Enter" bosilganda;
    • boshqa sahifaga o'tilganda (showPage);
    • ilova yashirilganda (Telegram yopilsa yoki fonga o'tsa).

  MathLive CDN'dan yuklanmay qolsa, maydon oddiy matn maydoniga aylanadi va
  o'quvchi "2sqrt3", "pi/5" kabi yozadi — server ikkalasini ham tushunadi
  (qarang: backend _normalize_text_answer).
*/

// Yozma javob klaviaturasi fanga qarab: "math" (√, kasr, π — Matematika, Fizika,
// Kimyo) yoki "text" (oddiy harflar — Biologiya, Tarix, Geografiya, Rus tili).
// Har bir sahifa (test ishlash, kalit kiritish) o'zi o'rnatadi — fanlar pasporti
// serverda: backend/subjects.py.
let answerKeyboard = "math";

function isMathLiveReady() {
  return Boolean(window.customElements?.get("math-field") && window.mathVirtualKeyboard);
}

// MathLive faqat matematik yozma maydon birinchi marta chizilganda yuklanadi
// (ilova har ochilganda ~230 KB yuklamasin). Kelguncha maydon oddiy matn
// maydoni bo'lib turadi, keyin pastdagi whenDefined bloki uni almashtiradi.
const MATHLIVE_SCRIPT_URL = "https://cdn.jsdelivr.net/npm/mathlive@0.111.0/mathlive.min.js";
let mathLiveRequested = false;

function loadMathLive() {
  if (mathLiveRequested || isMathLiveReady()) return;
  mathLiveRequested = true;
  const script = document.createElement("script");
  script.src = MATHLIVE_SCRIPT_URL;
  script.async = true;
  document.head.appendChild(script);
}

function answerInputHint() {
  if (answerKeyboard === "text") return "Javobni oddiy yozing (so'z yoki son)";
  return isMathLiveReady()
    ? "Maydonga bosing — matematik klaviatura ochiladi (√, kasr, daraja, π)"
    : "Yozish namunalari: 2sqrt3 · pi/5 · 1/2 · x^2 · 0,5";
}

function latexToPlain(value) {
  /*
    LaTeX javobni oddiy matnga aylantiradi ("2\sqrt{3}" -> "2√(3)",
    "\frac{\pi}{5}" -> "(π)/(5)"). Natijalar ro'yxatida va MathLive
    yuklanmagan holatda oddiy maydonda ko'rsatish uchun.
  */
  let text = String(value ?? "").trim();
  if (!text.includes("\\")) return text; // allaqachon oddiy matn

  text = text
    .replace(/\\left|\\right/g, "")
    .replace(/\\placeholder\{\}/g, "")
    .replace(/\\[,;!]/g, "")
    .replace(/\\[dt]frac/g, "\\frac")
    .replace(/\^\{?\\circ\}?|\\degree/g, "°");

  for (let step = 0; step < 5; step += 1) {
    const next = text.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)");
    if (next === text) break;
    text = next;
  }

  return text
    .replace(/\\sqrt/g, "√")
    .replace(/\\pi/g, "π")
    .replace(/\\(cdot|times)/g, "×")
    .replace(/\\exponentialE/g, "e")
    .replace(/\\([a-zA-Z]+)/g, "$1") // qolgan buyruqlar: "\sin" -> "sin"
    .replace(/\{/g, "(")
    .replace(/\}/g, ")");
}

function mathFieldHtml(initialValue, extraAttributes = "") {
  if (answerKeyboard === "text") {
    // Oddiy matn: telefonning odatiy klaviaturasi (matematik belgilar kerak emas)
    return `<input class="input math-input text-answer" type="text" autocomplete="off" spellcheck="false"
                   enterkeyhint="done" value="${escapeHtml(latexToPlain(initialValue))}" ${extraAttributes} />`;
  }
  if (isMathLiveReady()) {
    return `<math-field class="math-input" math-virtual-keyboard-policy="manual" ${extraAttributes}>${escapeHtml(
      initialValue || ""
    )}</math-field>`;
  }

  // MathLive hali yuklanmagan: yuklashni boshlaymiz, kelguncha oddiy maydon.
  // autocapitalize/autocorrect o'chiriladi — telefon "sqrt" ni boshqa so'zga
  // "tuzatib" yubormasligi uchun.
  loadMathLive();
  return `<input class="input math-input" type="text" autocomplete="off" autocorrect="off"
                 autocapitalize="off" spellcheck="false" enterkeyhint="done"
                 value="${escapeHtml(latexToPlain(initialValue))}" ${extraAttributes} />`;
}

function readMathValue(field) {
  return String(field.value || "").trim();
}

/* ---------- Klaviaturani boshqarish ---------- */

let activeMathField = null;
let keyboardPaddingTimer = null;

function isTouchScreen() {
  return window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window;
}

function keyboardCloseButton() {
  let button = document.getElementById("math-keyboard-close");
  if (button) return button;

  button = document.createElement("button");
  button.id = "math-keyboard-close";
  button.className = "keyboard-close";
  button.type = "button";
  button.hidden = true;
  button.textContent = "✕ Yopish";
  // pointerdown'da yopamiz: "click" kutilsa, ba'zi telefonlarda tugma
  // bosilishi bilan fokus o'zgarib, bosish boshqa joyga tushib qolardi.
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    closeMathKeyboard();
  });
  document.body.appendChild(button);
  return button;
}

function syncKeyboardLayout() {
  const keyboard = window.mathVirtualKeyboard;
  const isVisible = Boolean(keyboard?.visible);

  keyboardCloseButton().hidden = !isVisible;
  clearTimeout(keyboardPaddingTimer);

  if (isVisible) {
    const height = Math.round(keyboard.boundingRect?.height || 0) || 280;
    document.documentElement.style.setProperty("--keyboard-height", `${height}px`);
    document.body.classList.add("keyboard-open");
  } else {
    // Sahifa tagidagi bo'sh joy biroz kechikib olinadi: aks holda sahifa
    // sakrab, o'quvchi bosgan tugma barmog'i ostidan qochib ketardi.
    document.body.classList.remove("keyboard-open");
    keyboardPaddingTimer = setTimeout(() => {
      document.documentElement.style.setProperty("--keyboard-height", "0px");
    }, 400);
  }
}

function scrollFieldIntoView(field) {
  // Klaviatura chiqib bo'lgach maydon uning ustida ko'rinsin
  [80, 350].forEach((delay) =>
    setTimeout(() => {
      if (activeMathField !== field || !field.isConnected) return;
      const keyboardHeight = Math.round(window.mathVirtualKeyboard?.boundingRect?.height || 0);
      const visibleBottom = window.innerHeight - keyboardHeight - 56; // 56 — "Yopish" tugmasi uchun joy
      const rect = field.getBoundingClientRect();
      if (rect.bottom > visibleBottom || rect.top < 0) {
        window.scrollBy({ top: rect.bottom - visibleBottom + 12, behavior: "smooth" });
      }
    }, delay)
  );
}

function openMathKeyboard(field) {
  activeMathField = field;
  if (document.activeElement !== field) field.focus();

  // Kompyuterda (Telegram Desktop) jismoniy klaviatura bor — ekrandagisi
  // o'zi ochilmaydi, kerak bo'lsa maydondagi klaviatura belgisi bilan ochiladi.
  if (!isTouchScreen()) return;

  window.mathVirtualKeyboard.show({ animate: true });
  syncKeyboardLayout();
  scrollFieldIntoView(field);
}

function closeMathKeyboard() {
  const field = activeMathField;
  activeMathField = null;

  window.mathVirtualKeyboard?.hide?.({ animate: true });
  // Fokus ham olinadi — aks holda maydonga qayta bosilganda "focus" hodisasi
  // bo'lmaydi va ba'zi telefonlarda klaviatura qayta ochilmay qolardi.
  if (field?.isConnected) field.blur();
  if (document.activeElement?.tagName === "MATH-FIELD") document.activeElement.blur();

  if (document.getElementById("math-keyboard-close")) syncKeyboardLayout();
}

let mathKeyboardWatchersReady = false;

function setupMathKeyboardWatchers() {
  if (mathKeyboardWatchersReady || !isMathLiveReady()) return;
  mathKeyboardWatchersReady = true;

  // Ovoz fayllari yuklanmasin (Telegram ichida keraksiz va sekinlashtiradi)
  try {
    window.MathfieldElement.soundsDirectory = null;
  } catch (error) {
    /* eski versiyada bu xossa bo'lmasligi mumkin */
  }

  const keyboard = window.mathVirtualKeyboard;
  // Klaviatura qaysi yo'l bilan ochilmasin/yopilmasin (maydondagi klaviatura
  // belgisi, klaviaturaning o'z tugmasi) — "Yopish" tugmasi va pastki bo'sh
  // joy har doim uning haqiqiy holatiga moslanadi.
  ["virtual-keyboard-toggle", "geometrychange"].forEach((eventName) =>
    keyboard.addEventListener(eventName, syncKeyboardLayout)
  );

  // Maydon va klaviaturadan tashqariga bosilsa — yopiladi
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!keyboard.visible && !activeMathField) return;
      const target = event.target;
      if (target.closest?.("math-field, .ML__keyboard, #math-keyboard-close")) return;
      closeMathKeyboard();
    },
    true
  );

  // Har qanday maydon fokus olganda (kim qo'shgan bo'lmasin) — "manual".
  // MathLive fokusdan 300 ms keyin aynan shu xossani tekshiradi.
  document.addEventListener(
    "focusin",
    (event) => {
      const field = event.target.closest?.("math-field");
      if (field && field.mathVirtualKeyboardPolicy !== "manual") field.mathVirtualKeyboardPolicy = "manual";
    },
    true
  );

  // Telegram fonga o'tsa yoki yopilsa — klaviatura ochiq qolib ketmasin
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) closeMathKeyboard();
  });
}


// Har bir maydonning "o'zgardi" funksiyasi — MathLive kech yuklanib, oddiy
// maydon almashtirilganda yangisiga ham ulash uchun kerak.
const mathFieldHandlers = new WeakMap();

function setupMathField(field, onChange) {
  if (mathFieldHandlers.has(field)) return; // ikki marta ulanib qolmasin
  mathFieldHandlers.set(field, onChange);

  field.addEventListener("input", () => onChange(field, readMathValue(field)));

  if (field.tagName !== "MATH-FIELD") {
    // Oddiy maydon: "Tayyor" (Enter) bosilganda telefon klaviaturasi yopiladi
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        field.blur();
      }
    });
    return;
  }

  // Atributning o'zi yetmaydi: MathLive ba'zan yangi maydonga "auto" ni
  // qo'yib yuboradi va keyin har fokusda klaviaturani o'zi ochardi.
  field.mathVirtualKeyboardPolicy = "manual";

  // MathLive menyusi ("≡" tugmasi) Telegram ichida chalkashtiradi — o'chiriladi
  field.menuItems = [];

  // Klaviatura maydonga BOSILGANDA ochiladi ("focus"da emas): shunda Telegram
  // qayta ochilib, fokus o'z-o'zidan qaytganda klaviatura kutilmaganda chiqmaydi.
  field.addEventListener("pointerup", () => openMathKeyboard(field));

  // Kompyuterda Tab bilan kelinganda ham shu maydon "faol" hisoblansin
  field.addEventListener("focus", () => {
    activeMathField = field;
  });

  // Klaviaturadagi Enter (⏎) — javob tayyor, klaviatura yopiladi
  field.addEventListener("change", () => {
    if (window.mathVirtualKeyboard?.visible) closeMathKeyboard();
  });
}

function setupMathFields(container, onChange) {
  setupMathKeyboardWatchers();
  container.querySelectorAll(".math-input").forEach((field) => setupMathField(field, onChange));
}

/*
  MathLive sahifa ochilgandan keyin yuklanadi ("defer"). Agar shu orada yozma
  maydonli sahifa (masalan, test) ochilib bo'lgan bo'lsa, undagi oddiy
  maydonlar MathLive maydoniga almashtiriladi — kiritilgan qiymat saqlanadi.
*/
// MathLive shriftlar manzilini o'zi noto'g'ri topadi (".../mathlive.min.js/fonts/"
// — 404), shunda formulalar va klaviatura belgilari buzuq chiqardi. Shuning
// uchun aniq ko'rsatamiz; versiya index.html'dagi bilan bir xil bo'lsin.
const MATHLIVE_FONTS_URL = "https://cdn.jsdelivr.net/npm/mathlive@0.111.0/fonts";

window.customElements?.whenDefined?.("math-field").then(() => {
  try {
    window.MathfieldElement.fontsDirectory = MATHLIVE_FONTS_URL;
  } catch (error) {
    /* shriftsiz ham ishlaydi, faqat ko'rinishi oddiyroq bo'ladi */
  }

  // mathVirtualKeyboard element ro'yxatdan o'tgan zahoti tayyor bo'lmasligi mumkin
  setTimeout(() => {
    if (!isMathLiveReady()) return;
    setupMathKeyboardWatchers();

    document.querySelectorAll("input.math-input:not(.text-answer)").forEach((input) => {
      const holder = document.createElement("div");
      holder.innerHTML = mathFieldHtml(input.value);
      const replacement = holder.firstElementChild;

      ["placeholder", "data-ref", "data-text-ref"].forEach((name) => {
        if (input.hasAttribute(name)) replacement.setAttribute(name, input.getAttribute(name));
      });

      const onChange = mathFieldHandlers.get(input);
      input.replaceWith(replacement);
      if (onChange) setupMathField(replacement, onChange);
    });

    document.querySelectorAll(".answer-hint").forEach((hint) => {
      hint.textContent = answerInputHint();
    });
  }, 0);
});

async function copyToClipboard(text, message = null) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (_) {
    // Ba'zi webview'larda clipboard API yopiq — zaxira yo'l
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }

  telegram?.HapticFeedback?.notificationOccurred?.("success");
  // Uzun matnni (masalan, taklif xabari) butunlay ko'rsatmaslik uchun o'z xabari berilishi mumkin
  showToast(message || `📋 Nusxalandi: ${text}`);
}

// Kod yozilgan joyni bir bosish bilan nusxalash. Tinglovchi "capture"
// bosqichida ishlaydi — shunda test kartasining ichidagi kodni bosganda
// karta ochilib ketmaydi.
appElement.addEventListener(
  "click",
  (event) => {
    const target = event.target.closest("[data-copy]");
    if (!target) return;

    event.stopPropagation();
    event.preventDefault();
    copyToClipboard(target.dataset.copy);
  },
  true
);

function openExternalLink(url) {
  // Telegram ichida havolani brauzerda ochish uchun alohida usul bor; oddiy
  // brauzerda esa window.open ishlatiladi. t.me havolalari Telegram ilovasida
  // ochilishi kerak, qolganlari (masalan Payme to'lov sahifasi) brauzerda.
  if (!url) return;

  // Ilovada havolani Android o'zi ochadi (t.me — Telegram ilovasida, qolgani brauzerda).
  // window.open emas: Android WebView yangi oynaning manzilini ilovaga bermaydi va
  // havola ochilmay qolardi. Oddiy o'tishni esa ilova ushlab, tashqarida ochadi.
  if (IN_APP && !telegram?.initData) {
    window.location.href = url;
    return;
  }

  // Web saytda Telegram skripti bor, lekin Telegram yo'q: uning openTelegramLink'i saytning
  // o'zini t.me ga almashtirib yuboradi — havola yangi oynada ochiladi, sayt joyida qoladi
  if (ON_WEB) {
    window.open(url, "_blank", "noopener");
    return;
  }

  const isTelegramLink = /^https?:\/\/t\.me\//.test(url);

  if (isTelegramLink && telegram?.openTelegramLink) {
    telegram.openTelegramLink(url);
  } else if (telegram?.openLink) {
    telegram.openLink(url);
  } else {
    window.open(url, "_blank");
  }
}

/*
  Tasdiq oynasi — ilovaning o'zida, xira fon ustida ochiladi (brauzer yoki Telegram'ning
  tepadan tushadigan "OK / Cancel" so'rovi o'rniga). Brauzerda, Telegram'da va telefon
  ilovasida bir xil ko'rinadi. Javob: true — tasdiqlandi; false — "Bekor qilish",
  fonga bosish, Esc yoki "orqaga" tugmasi.
  Savol o'chirish / chiqarish / rad etish haqida bo'lsa — tugma qizil va amal nomi bilan.
*/
const CONFIRM_WARNING_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>
</svg>`;
const CONFIRM_QUESTION_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>
</svg>`;
// [savoldagi so'z, tugma yozuvi] — birinchi mos kelgani olinadi
const CONFIRM_DANGER_ACTIONS = [
  [/o['ʻ’‘]chir/i, "O'chirish"],
  [/chiqaril/i, "Chiqarish"],
  [/olib tashla/i, "Olib tashlash"],
  [/rad eta/i, "Rad etish"],
  [/yo['ʻ’‘]qoladi/i, "Chiqish"],
];
let closeActiveConfirm = null; // ochiq tasdiq oynasini "bekor" deb yopadi

// yes/no — tugmalar nomi; dismissed — oyna tashqarisi, Escape yoki "orqaga" bosilganda qaytadigan
// qiymat (odatda false; "saqlansinmi?" kabi savolda null — "hech biri, sahifada qolaman")
function askConfirm(message, { yes = null, no = "Bekor qilish", dismissed = false } = {}) {
  closeActiveConfirm?.(false); // oldingisi ochiq qolgan bo'lsa — bekor
  const text = String(message ?? "").trim();
  // Birinchi savol ("…?") — qalin sarlavha, qolgani ostida izoh bo'lib turadi
  const split = text.match(/^([\s\S]*?\?)(?=\s|$)\s*([\s\S]*)$/);
  const [title, details] = split && split[1].length <= 140 ? [split[1], split[2]] : [text, ""];
  // Qo'shtirnoqdagi nomlar (test, sinf nomi) amal turini aniqlashga xalaqit bermasin
  const question = title.replace(/«[^»]*»|"[^"]*"/g, "");
  const danger = CONFIRM_DANGER_ACTIONS.find(([pattern]) => pattern.test(question));
  const icon = danger ? (/o['ʻ’‘]chir/i.test(question) ? TRASH_ICON : CONFIRM_WARNING_ICON) : CONFIRM_QUESTION_ICON;

  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "confirm-backdrop";
    backdrop.innerHTML = `
      <div class="confirm-dialog${danger ? " is-danger" : ""}" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <div class="confirm-icon">${icon}</div>
        <p class="confirm-title${title.length > 140 ? " is-long" : ""}" id="confirm-title">${escapeHtml(title)}</p>
        ${details ? `<p class="confirm-text">${escapeHtml(details)}</p>` : ""}
        <div class="confirm-actions">
          <button type="button" class="btn btn-ghost" data-confirm="no">${escapeHtml(no)}</button>
          <button type="button" class="btn confirm-ok" data-confirm="yes">${escapeHtml(yes || (danger ? danger[1] : "Ha"))}</button>
        </div>
      </div>`;
    // Ochiq klaviatura yopilsin — oyna to'liq ko'rinsin
    const opener = document.activeElement;
    if (opener && opener !== document.body) opener.blur?.();
    document.body.appendChild(backdrop);
    requestAnimationFrame(() => backdrop.classList.add("open"));
    const buttons = [...backdrop.querySelectorAll("[data-confirm]")];

    let done = false;
    const finish = (answer) => {
      if (done) return;
      done = true;
      if (closeActiveConfirm === dismiss) closeActiveConfirm = null;
      document.removeEventListener("keydown", onKey, true);
      backdrop.style.pointerEvents = "none"; // so'nib borayotgan oyna bosishni ushlamasin
      backdrop.classList.remove("open");
      setTimeout(() => backdrop.remove(), 200);
      // Klaviatura bilan ishlayotganga: fokus bosilgan tugmaga qaytadi
      if (opener?.tagName === "BUTTON" && opener.isConnected) opener.focus({ preventScroll: true });
      resolve(answer);
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      } else if (event.key === "Tab") {
        // Fokus oynadan tashqariga chiqmasin
        event.preventDefault();
        const index = buttons.indexOf(document.activeElement);
        buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
    };
    // Oyna tashqarisi, Escape va telefon/Telegram "orqaga" tugmasi — "javob berilmadi"
    const dismiss = () => finish(dismissed);
    closeActiveConfirm = dismiss;
    document.addEventListener("keydown", onKey, true);
    backdrop.addEventListener("click", (event) => {
      const button = event.target.closest("[data-confirm]");
      if (button) finish(button.dataset.confirm === "yes");
      else if (event.target === backdrop) dismiss();
    });
    // Enter — xavfsiz tugmada: o'chirishda "Bekor qilish", boshqasida "Ha"
    buttons[danger ? 0 : 1].focus({ preventScroll: true });
  });
}

const TRASH_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M10 11v6M14 11v6"/>
</svg>`;

const COPY_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="9" y="9" width="12" height="12" rx="2"/>
  <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>
</svg>`;

function deleteButton(attribute, value) {
  return `<button class="delete-button" type="button" ${attribute}="${value}" title="O'chirish">${TRASH_ICON}</button>`;
}

function copyCodeChip(code) {
  return `<span class="copy-code" data-copy="${code}"><b>${code}</b>${COPY_ICON}</span>`;
}

// Asosiy ekranlardagi ikonkalar — Phosphor duotone (icons.js); qisqa nom -> ikonka nomi
const ICON_NAMES = {
  school: "buildings",
  user: "user",
  users: "users-three",
  userPlus: "user-plus",
  clipboard: "clipboard-text",
  chart: "chart-bar",
  cash: "money",
  wallet: "wallet",
  file: "note-pencil",
  plus: "plus",
  layers: "stack",
  star: "star",
  calendar: "calendar-blank",
  megaphone: "megaphone",
  cap: "graduation-cap",
  cake: "cake",
};
const svgIcon = (name) => phIcon(ICON_NAMES[name] || name);

// O'qituvchi bo'limining pastki menyusi: Bosh sahifa | Yaratish | Testlar.
// Natijalar alohida bo'lim emas — har bir testning ichida («📊 Natijalar»).
const TEACHER_TABS = [
  { id: "tests", label: "Bosh sahifa", icon: svgIcon("house") },
  { id: "create", label: "Yaratish", icon: svgIcon("plus") },
  { id: "list", label: "Testlar", icon: svgIcon("exam") },
];

function navMarkup() {
  return TEACHER_TABS.map(
    (tab) => `
      <button class="nav-item" type="button" data-nav="${tab.id}">
        <span class="nav-icon">${tab.icon}</span>
        <span>${tab.label}</span>
      </button>`
  ).join("");
}

function showBottomNav(activeTab) {
  // Menyu sahifadan TASHQARIDA turadi: bo'lim almashganda u qayta
  // chizilmaydi, faqat belgilangan tugma o'zgaradi — shunda sakrash bo'lmaydi.
  let host = document.getElementById("bottom-nav-host");

  if (!host) {
    host = document.createElement("div");
    host.id = "bottom-nav-host";
    host.className = "bottom-nav";
    host.innerHTML = navMarkup();
    document.body.appendChild(host);

    host.addEventListener(
      "click",
      guarded(async (event) => {
        const button = event.target.closest("[data-nav]");
        if (!button || button.classList.contains("active")) return;
        if (!(await confirmLeave())) return;

        // Avval tugma darhol belgilanadi — bosilgani shu zahoti bilinadi
        const tab = button.dataset.nav;
        host.querySelectorAll(".nav-item").forEach((item) => {
          item.classList.toggle("active", item === button);
        });

        if (tab === "create") {
          renderNewTestKindChoice();
          return;
        }

        // Ma'lumot yuklanguncha bo'sh karta ko'rinadi
        renderSkeleton(tab);
        if (tab === "tests") await renderTeacherDashboard();
        else await renderTeacherTests();
      })
    );
  }

  host.hidden = false;
  host.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.nav === activeTab);
  });
}

function hideBottomNav() {
  // O'qituvchi bo'limi va maktab bo'limi menyulari — ikkalasi ham yashiriladi
  ["bottom-nav-host", "school-nav-host", "class-nav-host"].forEach((id) => {
    const host = document.getElementById(id);
    if (host) host.hidden = true;
  });
}

function pageHeader(title) {
  // Chapdagi "←" — kelgan sahifaga (tarix bo'yicha); tarix bo'lmasa — bosh menyuga
  return `
    <div class="page-header">
      <button class="back-button" type="button" data-action="back" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">${escapeHtml(title)}</h2>
    </div>`;
}

function wireTeacherChrome(activeTab) {
  document.querySelector('[data-action="back"]')?.addEventListener(
    "click",
    guarded(async () => {
      if (await confirmLeave()) await loadHome();
    })
  );
  showBottomNav(activeTab);
}

function testBadges(test) {
  const enrollment =
    test.enrollment_type === "closed"
      ? `<span class="badge badge-purple">Offline test</span>`
      : `<span class="badge badge-blue">Online test</span>`;

  const status =
    test.status === "closed"
      ? `<span class="badge badge-gray">Yopilgan</span>`
      : `<span class="badge badge-green">Faol</span>`;

  return `${enrollment}${status}`;
}

// Hozir bajarilayotgan tugmalar — ikkinchi bosish e'tiborsiz qoldiriladi
const busyElements = new WeakSet();

/*
  Yuklanish belgisi: amal 0.15 soniyadan uzoq cho'zilsa — ekran tepasida
  yuguruvchi chiziq va bosilgan tugma/kartada aylanuvchi doiracha. Shunda
  sekin internetda ham ilova "qotib qolgandek" ko'rinmaydi.
*/
let topLoaderCount = 0;

function startTopLoader() {
  topLoaderCount += 1;
  let bar = document.getElementById("top-loader");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "top-loader";
    document.body.appendChild(bar);
  }
  bar.classList.add("active");
}

function stopTopLoader() {
  topLoaderCount = Math.max(topLoaderCount - 1, 0);
  if (!topLoaderCount) document.getElementById("top-loader")?.classList.remove("active");
}

function guarded(handler) {
  /*
    Xatoni chiroyli xabar qilib ko'rsatadi va IKKI MARTA BOSISHDAN himoya
    qiladi: amal tugaguncha o'sha tugma qayta ishlamaydi. Ilgari sekin
    internetda tugma ikki marta bosilsa, so'rov (to'lov, yakunlash, pul
    yechish) ikki marta ketishi mumkin edi.
  */
  return async (...args) => {
    // currentTarget birinchi "await"gacha olinishi shart — keyin u null bo'ladi
    const target = args[0]?.currentTarget || null;
    if (target && busyElements.has(target)) return;
    if (target) busyElements.add(target);
    const isButton = target instanceof HTMLButtonElement;
    if (isButton) target.disabled = true;
    let loading = false;
    const loaderTimer = setTimeout(() => {
      loading = true;
      target?.classList.add("is-loading");
      startTopLoader();
    }, 150);

    try {
      await handler(...args);
    } catch (error) {
      showToast(error.message || "Xatolik yuz berdi");
    } finally {
      clearTimeout(loaderTimer);
      if (loading) {
        target?.classList.remove("is-loading");
        stopTopLoader();
      }
      if (target) busyElements.delete(target);
      if (isButton) target.disabled = false;
    }
  };
}

function animateCountUp(element, targetValue) {
  const startTime = performance.now();
  const duration = 1200;

  function step(now) {
    const progress = Math.min(1, (now - startTime) / duration);
    element.textContent = Math.round(targetValue * progress) + "%";
    if (progress < 1) requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}

/* ---------- 2) Bosh sahifa ---------- */

function renderSkeleton(activeTab) {
  showPage(`
    <div class="skeleton skeleton-line" style="width:65%;height:26px"></div>
    <div class="skeleton skeleton-line" style="width:45%;margin-bottom:24px"></div>
    <div class="skeleton skeleton-card"></div>
    <div class="skeleton skeleton-card"></div>
  `);

  // Yuklanayotganda ham pastki menyu joyida qolsin
  if (activeTab) showBottomNav(activeTab);
}

// Bosh sahifadagi rol ikonkalari (emoji o'rniga — har qurilmada bir xil chiqadi)
const ROLE_ICONS = {
  student: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path d="M22 10 12 5 2 10l10 5 10-5Z"/>
    <path d="M6 12v5c0 1 2.7 2.5 6 2.5s6-1.5 6-2.5v-5"/></svg>`,
  teacher: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="13" rx="2"/>
    <path d="M8 9h8M8 12.5h5M12 17v3"/></svg>`,
  admin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v5c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V6l-8-3Z"/>
    <path d="m9 12 2 2 4-4"/></svg>`,
  folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>
    <path d="M8 13h8"/></svg>`,
  school: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V10l7-5 7 5v11"/>
    <path d="M10 21v-5h4v5M9 11h.01M15 11h.01"/></svg>`,
  privateSchool: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V11l7-5 7 5v10"/>
    <path d="m12 9.5.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2-1.45-1.4 2-.3.9-1.8Z"/><path d="M10 21v-3h4v3"/></svg>`,
  course: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z"/>
    <path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5M9 8h7M9 11.5h5"/></svg>`,
  club: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/>
    <path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18M3.5 9h17M3.5 15h17"/></svg>`,
};

function roleCard(action, icon, title, description) {
  return `
    <div class="card card-entrance role-card" data-action="${action}">
      <div class="card-icon">${icon}</div>
      <div class="card-body"><h3>${title}</h3><p>${description}</p></div>
    </div>`;
}

/*
  Murojaat uchun adminlar — savol, to'lov yoki muammo bo'lsa shularga yoziladi.
  Almashtirish kerak bo'lsa, faqat shu ro'yxat o'zgartiriladi (botda ham shunday ro'yxat bor).
*/
const SUPPORT_CONTACTS = ["saidjanovic", "Ulugbeck_dev"];

/*
  Admin rasmi (Telegram profil rasmi). Ostida doim bosh harf turadi — rasm
  bo'lmasa yoki yuklanmasa ham bo'sh joy emas, chiroyli harf ko'rinadi.
*/
function supportAvatarHtml(username, size, className) {
  return `
    <span class="support-avatar ${className}">
      <span>${escapeHtml(username.charAt(0).toUpperCase())}</span>
      <img src="https://t.me/i/userpic/${size}/${username}.jpg" alt="" loading="lazy" onerror="this.remove()" />
    </span>`;
}

// Kichkina "Murojaat uchun" tugmasi — bosilsa adminlar profillari chiqadi
function supportCardHtml(note = "Savol, taklif yoki muammo bo'lsa — yozing", { bottom = false } = {}) {
  return `
    <div class="support-row${bottom ? " support-row-bottom" : ""}">
      <button type="button" class="support-pill" data-open-support="${escapeHtml(note)}">
        <span class="support-avatars">
          ${SUPPORT_CONTACTS.map((username) => supportAvatarHtml(username, 160, "support-mini")).join("")}
        </span>
        💬 Murojaat uchun
      </button>
    </div>`;
}

function openSupportSheet(note) {
  openSheet(`
    <h3 style="margin:0 0 4px">💬 Murojaat uchun</h3>
    <p class="subtitle" style="margin:0 0 12px">${escapeHtml(note || "Savol, taklif yoki muammo bo'lsa — yozing")}</p>
    ${SUPPORT_CONTACTS.map(
      (username) => `
        <div class="support-profile">
          ${supportAvatarHtml(username, 320, "support-photo")}
          <div class="support-profile-info">
            <b>@${username}</b>
            <small>Platforma admini</small>
          </div>
          <button type="button" class="btn support-write" data-support-user="${username}">✉️ Yozish</button>
        </div>`
    ).join("")}
    <button class="btn btn-ghost" data-sheet-close style="margin-top:10px">Yopish</button>
  `);
}

// Bitta umumiy tinglovchi — kontakt tugmasi qaysi sahifada bo'lmasin ishlaydi
document.addEventListener("click", (event) => {
  const opener = event.target.closest("[data-open-support]");
  if (opener) {
    openSupportSheet(opener.dataset.openSupport);
    return;
  }
  const link = event.target.closest("[data-support-user]");
  if (link) openExternalLink(`https://t.me/${link.dataset.supportUser}`);
});

/*
  Bosh menyu: tepada uchta bo'lim — Ta'lim muassasasi, O'qituvchi, O'quvchi (adminga yana "Admin panel"),
  ostida "Mening maktabim" — a'zo bo'lgan muassasalari (ma'lumot: /api/home). Ma'lumot eslab qolinadi:
  qaytganda sahifa darhol chiziladi, yangisi fonda olinadi.
*/
let homeData = null;

function homeDateText(data) {
  const [, month, day] = String(data?.today || "").split("-").map(Number);
  return month ? `${data.weekday_label}, ${day}-${FEE_MONTH_NAMES[month - 1].toLowerCase()}` : "";
}

// Bosh sahifa bo'limi: rangli blok — yuqorida ikonka, pastda nomi va qisqa izoh
function homeTile(attrs, icon, label, note = "", badge = "") {
  return `<button type="button" class="home-tile" ${attrs}>
      <span class="card-icon">${icon}</span>${badge}
      <span class="home-tile-text"><b>${label}</b>${note ? `<small>${note}</small>` : ""}</span>
    </button>`;
}

function homeCard(icon, title, note, attrs) {
  return `
    <div class="card home-card" ${attrs}>
      <div class="card-icon">${icon}</div>
      <div class="card-body"><h3>${title}</h3><p>${note}</p></div>
      <span class="home-chevron" aria-hidden="true">›</span>
    </div>`;
}

// "Mening maktabim": har bir muassasa — nomi, lavozimi, sinflari (rahbarga) va kuratorlik sinfi
function homePlacesHtml(data) {
  const places = data?.places || [];
  if (!places.length) return "";
  const titles = { school: "MENING MAKTABIM", course: "MENING O'QUV MARKAZIM", club: "MENING TO'GARAGIM" };
  const icons = { school: ROLE_ICONS.privateSchool, course: ROLE_ICONS.course, club: ROLE_ICONS.club };
  const cards = places.map((place) => {
    const terms = INST_KINDS[place.kind] || INST_KINDS.school;
    const leader = place.role === "owner" || ["director", "deputy"].includes(place.position);
    const parts = [
      place.role === "owner" ? `${terms.place[0].toUpperCase()}${terms.place.slice(1)} admini` : POSITION_TITLES[place.position] || "O'qituvchi",
      leader ? `${place.classes} ta ${terms.group}` : "",
      place.curated.length ? `${place.curated.join(", ")} ${terms.lead}i` : "",
    ];
    return homeCard(
      icons[place.kind] || ROLE_ICONS.school,
      escapeHtml(place.name) + (place.verified ? VERIFIED_BADGE : ""),
      escapeHtml(parts.filter(Boolean).join(" · ")),
      `data-home-place="${place.kind}"`
    );
  });
  const label = places.length > 1 ? "MENING MUASSASALARIM" : titles[places[0].kind] || titles.school;
  return `<p class="section-label">${label}</p><div class="home-list">${cards.join("")}</div>`;
}

function drawHomePlaces(container) {
  container.innerHTML = homePlacesHtml(homeData);
  const dateLine = document.getElementById("home-date");
  if (dateLine && homeDateText(homeData)) dateLine.textContent = homeDateText(homeData);
  container.querySelectorAll("[data-home-place]").forEach((element) =>
    element.addEventListener("click", guarded(() => enterInstitution(element.dataset.homePlace)))
  );
}

async function refreshHomePlaces() {
  try {
    const fresh = await api("/api/home");
    const changed = JSON.stringify(fresh) !== JSON.stringify(homeData);
    homeData = fresh;
    const container = document.getElementById("home-places");
    if (container && changed) drawHomePlaces(container);
  } catch (_) {
    /* internet yo'q — eslangan holat qoladi */
  }
}

function renderHome(userName, backendOk) {
  const firstName = String(userName || "").trim().split(/\s+/)[0];
  const greeting = firstName ? `Salom, ${escapeHtml(firstName)}` : "Chittakka xush kelibsiz";

  // Hammasi joyida bo'lganda hech narsa ko'rsatilmaydi — faqat haqiqiy xatoda ogohlantirish chiqadi.
  const statusHtml = backendOk ? "" : `<p class="status">Backend bilan aloqa yo'q ❌</p>`;

  showPage(`
    <div class="home-head fade-up">
      <div class="home-head-text">
        <small id="home-date">${homeDateText(homeData) || "Chittak"}</small>
        <h1>${greeting}</h1>
      </div>
      <button type="button" class="home-account" id="home-account-button" aria-label="Akkaunt" title="Akkaunt">
        ${memberAvatarHtml({ name: userName, photo_url: homeSnapshot?.photo_url || telegram?.initDataUnsafe?.user?.photo_url }, 42)}
      </button>
    </div>

    <p class="section-label">BO'LIMLAR</p>
    <div class="home-tiles home-menu">
      ${homeTile('data-action="school-folder"', ROLE_ICONS.school, "Ta'lim muassasasi", "Maktab, kurs, to'garak")}
      ${homeTile('data-action="teacher"', ROLE_ICONS.teacher, "O'qituvchi", "Testlar, titul, natijalar")}
      ${homeTile('data-action="student"', ROLE_ICONS.student, "O'quvchi", "Test ishlash, natijalar")}
      ${isAdmin ? homeTile('data-action="admin"', ROLE_ICONS.admin, "Admin panel", "Statistika va boshqaruv") : ""}
    </div>

    <section id="home-places" class="home-places"></section>

    ${statusHtml}
    ${supportCardHtml(undefined, { bottom: true })}
  `);

  document.getElementById("home-account-button").addEventListener("click", guarded(renderAccount));
  renderWebSidebar("home", userName);

  // Rol bo'limlari — to'g'ridan-to'g'ri o'z bo'limiga; birinchi kirishda kanal obunasi so'raladi
  document.querySelector('[data-action="school-folder"]').addEventListener("click", guarded(() => withChannelGate(renderSchoolFolder)));
  document.querySelector('[data-action="teacher"]').addEventListener("click", guarded(() => withChannelGate(enterTeacherArea)));
  document.querySelector('[data-action="student"]').addEventListener("click", guarded(() => withChannelGate(renderStudentHome)));
  document.querySelector('[data-action="admin"]')?.addEventListener(
    "click",
    guarded(async () => {
      await renderAdminDashboard();
    })
  );

  // Mening maktabim: eslangani darhol, yangisi fonda
  drawHomePlaces(document.getElementById("home-places"));
  refreshHomePlaces();
  maybeGuide("home");
}

/*
  "Ta'lim muassasalari" papkasi — Xususiy maktab, O'quv kurslari, To'garaklar (bosh menyudagi "Ta'lim muassasasi").
  O'qituvchi va O'quvchi bo'limlari — bosh menyuda alohida tugma ("Test markazi" papkasi olib tashlangan).
  Bo'limlar ichidagi "←" tugmalari o'z papkasiga qaytaradi (bosh sahifaga emas).
*/
function renderSchoolFolder() {
  // Bo'limlar ro'yxati — yangisini qo'shish uchun shu yerga bitta qator yetadi
  // Oxirgi ustun — bo'lim ochilganda nima bo'lishi (hozircha tayyorlari kam)
  const sections = [
    ["private-school", ROLE_ICONS.privateSchool, "XUSUSIY MAKTAB", "Maktab oching yoki taklif bilan qo'shiling", () => enterInstitution("school")],
    ["course", ROLE_ICONS.course, "O'QUV KURSLARI", "O'quv markazlari va kurslar", () => enterInstitution("course")],
    ["club", ROLE_ICONS.club, "TO'GARAKLAR", "Sport, san'at va boshqa to'garaklar", () => enterInstitution("club")],
  ];

  // Papkaning o'zida uch tur yonma-yon turadi — atamalar moslanmaydi
  setInstKind("school");
  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="home" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Ta'lim muassasalari</h2>
    </div>
    <p class="subtitle fade-up">Bo'limni tanlang</p>

    ${sections.map(([action, icon, title, description]) => roleCard(action, icon, title, description)).join("")}
  `);

  document.querySelector('[data-action="home"]').addEventListener("click", loadHome);
  sections.forEach(([action, , , , open]) => {
    document.querySelector(`[data-action="${action}"]`).addEventListener("click", guarded(open));
  });
}

/* ---------- Sinflar va davomat ---------- */

// Davomat holatlari: bosilganda shu tartibda almashadi
const ATTENDANCE_STATES = [
  { id: "present", label: "Bor", icon: "✅" },
  { id: "absent", label: "Yo'q", icon: "❌" },
  { id: "excused", label: "Sababli", icon: "🟡" },
  { id: "late", label: "Kechikdi", icon: "⏰" },
];
const ATTENDANCE_STATE_BY_ID = Object.fromEntries(ATTENDANCE_STATES.map((state) => [state.id, state]));

function nextAttendanceState(current) {
  const index = ATTENDANCE_STATES.findIndex((state) => state.id === current);
  return ATTENDANCE_STATES[(index + 1) % ATTENDANCE_STATES.length].id;
}

// Davomat tugmalaridagi belgilar: bor ✓, yo'q ✕, sababli S, kechikdi — soat
const ATTENDANCE_PICK_MARKS = {
  present: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
  absent: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>`,
  excused: `<b aria-hidden="true">S</b>`,
  late: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/></svg>`,
};

// Davomat sonlari: har holat o'z rangli blokida — katta raqam, ostida nomi
function attendanceCountsHtml(counts) {
  return `
    <div class="att-counts">
      ${ATTENDANCE_STATES.map(
        (state) => `<span class="att-count ${state.id}"><b>${counts[state.id] || 0}</b>${state.label.toLowerCase()}</span>`
      ).join("")}
    </div>`;
}

function formatBirthDate(value) {
  if (!value) return "";
  const [year, month, day] = String(value).split("-");
  return `${day}.${month}.${year}`;
}

// Profil tabidagi "Sinflarim" bo'limi — eslangan ro'yxat darhol, yangisi fonda
let myClassesCache = null;

function curatorLine(item) {
  // Fan guruhida kurator o'rnida — asosiy va yordamchi o'qituvchi
  if (item.is_group) {
    const main = item.is_curator
      ? "👩‍🏫 Siz — asosiy o'qituvchi"
      : item.curator ? `👩‍🏫 ${escapeHtml(item.curator.name)}` : "⚠️ O'qituvchi tayinlanmagan";
    const helper = item.is_assistant
      ? "🤝 Siz — yordamchi o'qituvchi"
      : item.assistant ? `🤝 Yordamchi: ${escapeHtml(item.assistant.name)}` : "";
    return [main, helper].filter(Boolean).join(" · ");
  }
  if (item.is_curator) return "🎓 Siz — kurator";
  return item.curator ? `🎓 Kurator: ${escapeHtml(item.curator.name)}` : "⚠️ Kurator tayinlanmagan";
}

// Ro'yxatdagi kurator qatori: o'zi kurator bo'lsa — "Sizning sinfingiz"
function classCuratorNote(item) {
  if (item.is_curator) return "⭐ Sizning sinfingiz";
  return item.curator ? `🎓 Kurator: ${escapeHtml(item.curator.name)}` : "⚠️ Kurator tayinlanmagan";
}

/*
  Sinflar ro'yxati: chapda o'quvchilar soni, o'rtada sinf nomi va
  ostida kurator (o'zingizniki bo'lsa — "Sizning sinfingiz").
*/
function classListHtml(classes, scope = "mine") {
  if (!classes.length) {
    return `<p class="subtitle" style="margin:6px 0 0">${
      scope === "mine" ? "Siz hali hech qaysi sinfning kuratori emassiz." : "Maktabda hali sinf yo'q."
    }</p>`;
  }
  return `
    <div class="class-list">
      ${classes
        .map(
          (item) => `
            <button type="button" class="class-row${item.is_curator ? " is-mine" : ""}" data-class-id="${item.id}">
              <span class="class-count"><b>${item.students_count}</b><small>o'quvchi</small></span>
              <span class="class-info">
                <b>${escapeHtml(item.name)}</b>
                <small>${classCuratorNote(item)}</small>
              </span>
              <span class="class-arrow">›</span>
            </button>`
        )
        .join("")}
    </div>`;
}

function wireClassList(container) {
  container.querySelectorAll("[data-class-id]").forEach((item) => {
    item.addEventListener("click", guarded(() => renderClass(Number(item.dataset.classId), "students")));
  });
}

async function loadMyClassesInto(container, scope = "mine") {
  // "Mening sinflarim" — faqat kuratorligim; "Barcha sinflar" — hammasi (o'zimniki ham, ⭐ bilan)
  const pick = (all) => {
    const classes = all.filter((item) => !item.is_group); // fan guruhlari — "Fan guruhlari" bo'limida
    return scope === "mine" ? classes.filter((item) => item.is_curator) : classes;
  };
  const draw = (classes) => {
    container.innerHTML = classListHtml(pick(classes), scope);
    wireClassList(container);
    prefetchClassDetails(pick(classes));
  };
  if (myClassesCache) draw(myClassesCache);
  try {
    const classes = await api("/api/classes");
    const changed = JSON.stringify(classes) !== JSON.stringify(myClassesCache);
    myClassesCache = classes;
    if (changed && container.isConnected) draw(classes);
  } catch (error) {
    if (!myClassesCache && container.isConnected) container.innerHTML = `<p class="subtitle">${escapeHtml(error.message)}</p>`;
  }
}

/*
  Fan guruhlari (masalan ingliz tili darajalari): admin ochadi, guruh o'qituvchisi o'quvchilarni maktab
  ro'yxatidan qo'shadi (yotoqxonadagidek). Guruh sinfdagidek ishlaydi — davomat, test natijalari, jadval;
  o'quvchi o'z sinfida qoladi, bir fanda — bitta guruhda.
*/
function renderSchoolGroups(school) {
  currentSchool = school;
  showPage(`
    <div data-school-tab="groups">
      ${schoolSubHeader("Fan guruhlari")}
      ${school.can_create_classes ? `<button class="btn" id="create-group-button" style="margin:0 0 12px">+ Guruh ochish</button>` : ""}
      <p class="subtitle" style="margin:0">Masalan, ingliz tili darajalari bo'yicha: o'quvchilar turli sinflardan, har biri o'z sinfida ham qoladi. ⭐ — siz o'qituvchi bo'lgan guruh.</p>
      <div id="groups-list" style="margin-top:14px"><p class="subtitle" style="margin:6px 0 0">⏳ Yuklanmoqda...</p></div>
    </div>
  `);
  wireSchoolSubPage();
  document.getElementById("create-group-button")?.addEventListener("click", () => openCreateGroupSheet(school));

  const container = document.getElementById("groups-list");
  const draw = (all) => {
    const groups = all.filter((item) => item.is_group);
    if (!groups.length) {
      container.innerHTML = `<p class="subtitle" style="margin:6px 0 0">Hali guruh ochilmagan.${
        school.can_create_classes ? " Tepadagi \"+ Guruh ochish\" bilan boshlang." : ""
      }</p>`;
      return;
    }
    // Fan bo'yicha: INGLIZ TILI → A1, A2, B1 ...
    const subjects = [...new Set(groups.map((item) => item.subject))].sort((a, b) => a.localeCompare(b));
    container.innerHTML = subjects
      .map((subject) => {
        const rows = groups
          .filter((item) => item.subject === subject)
          .map(
            (item) => `
              <button type="button" class="class-row${item.is_curator || item.is_assistant ? " is-mine" : ""}" data-class-id="${item.id}">
                <span class="class-count"><b>${item.students_count}</b><small>o'quvchi</small></span>
                <span class="class-info">
                  <b>${escapeHtml(item.name)}</b>
                  <small>${item.is_curator || item.is_assistant ? "⭐ Sizning guruhingiz" : curatorLine(item)}</small>
                </span>
                <span class="class-arrow">›</span>
              </button>`
          )
          .join("");
        return `<p class="section-label">${escapeHtml(subject.toUpperCase())}</p><div class="class-list">${rows}</div>`;
      })
      .join("");
    wireClassList(container);
  };
  if (myClassesCache) draw(myClassesCache);
  api("/api/classes")
    .then((classes) => {
      myClassesCache = classes;
      if (container.isConnected) draw(classes);
    })
    .catch((error) => {
      if (!myClassesCache && container.isConnected) container.innerHTML = `<p class="subtitle">${escapeHtml(error.message)}</p>`;
    });
}

function openCreateGroupSheet(school) {
  const teachers = school.members || []; // admin ham dars berishi mumkin
  const teacherOptions = teachers
    .map((member) => `<option value="${member.user_id}">${escapeHtml(member.name)}${member.subjects?.length ? ` — ${subjectsText(member.subjects)}` : ""}</option>`)
    .join("");
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 10px">+ Fan guruhi ochish</h3>
    <label class="field-label" for="group-subject">Fan</label>
    <input class="input" id="group-subject" maxlength="100" value="Ingliz tili" />
    <label class="field-label" for="group-name">Guruh nomi</label>
    <input class="input" id="group-name" maxlength="100" placeholder="Masalan: Ingliz tili — A1" />
    <label class="field-label" for="group-teacher">👩‍🏫 Asosiy o'qituvchi</label>
    <select id="group-teacher">
      <option value="">— Keyin tayinlayman —</option>
      ${teacherOptions}
    </select>
    <label class="field-label" for="group-assistant">🤝 Yordamchi o'qituvchi</label>
    <select id="group-assistant">
      <option value="">— Yo'q —</option>
      ${teacherOptions}
    </select>
    <p class="subtitle" style="margin:6px 0 0">Ikkala o'qituvchi ham guruhga o'quvchilarni maktab ro'yxatidan qo'shadi, chiqaradi va davomat oladi.</p>
    <button class="btn" id="group-create" style="margin-top:14px">+ Ochish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  const nameInput = sheet.querySelector("#group-name");
  // Fan yozilganda nom namunasi ham shunga moslashadi
  sheet.querySelector("#group-subject").addEventListener("input", (event) => {
    nameInput.placeholder = `Masalan: ${event.target.value.trim() || "Ingliz tili"} — A1`;
  });
  sheet.querySelector("#group-create").addEventListener(
    "click",
    guarded(async () => {
      const subject = sheet.querySelector("#group-subject").value.trim();
      const name = nameInput.value.trim();
      if (!subject) throw new Error("Fanni kiriting");
      if (!name) throw new Error("Guruh nomini kiriting");
      let created = await api("/api/classes", { method: "POST", body: { name, subject } });
      const teacherId = Number(sheet.querySelector("#group-teacher").value) || null;
      const assistantId = Number(sheet.querySelector("#group-assistant").value) || null;
      if (teacherId && teacherId === assistantId) throw new Error("Asosiy va yordamchi o'qituvchi bir kishi bo'lmasin");
      if (teacherId) created = await api(`/api/classes/${created.id}/curator`, { method: "PUT", body: { user_id: teacherId } });
      if (assistantId) created = await api(`/api/classes/${created.id}/assistant`, { method: "PUT", body: { user_id: assistantId } });
      close();
      myClassesCache = null;
      showToast(`✅ «${created.name}» ochildi — endi o'quvchilarni qo'shing`);
      openClassTab(created, "students");
    })
  );
}

// Guruhga o'quvchi qo'shish — yotoqxonadagidek: maktab ro'yxatidan belgilab, bir yo'la
async function openGroupAddSheet(group) {
  const candidates = await api(`/api/classes/${group.id}/candidates`);
  const picked = new Set();
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">+ «${escapeHtml(group.name)}» guruhiga qo'shish</h3>
    <p class="subtitle" style="margin:0 0 10px">O'quvchi o'z sinfida ham qoladi. Shu fanning boshqa guruhidagi o'quvchi qo'shilsa — o'sha guruhdan bu yerga o'tadi.</p>
    <input class="input is-search" id="group-add-search" placeholder="Ism, sinf yoki ID bo'yicha qidirish" />
    <div class="panel pick-list" id="group-add-list" style="max-height:50vh;overflow:auto">
      ${
        candidates.length
          ? candidates
              .map(
                (student) => `
                  <label class="pick-item" data-name="${escapeHtml(`${student.name} ${student.class_name} ${student.code || ""}`.toLowerCase())}">
                    <span class="pick-title">${escapeHtml(student.name)}<small>${escapeHtml(student.class_name)}${
                      student.group ? ` · hozir: ${escapeHtml(student.group)}` : ""
                    }</small></span>
                    <input type="checkbox" value="${student.id}" />
                  </label>`
              )
              .join("")
          : `<p class="subtitle" style="padding:10px">Qo'shiladigan o'quvchi yo'q — maktabdagi hamma o'quvchi shu guruhda.</p>`
      }
    </div>
    <button class="btn" id="group-add-save" style="margin-top:12px">✅ Qo'shish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  const saveButton = sheet.querySelector("#group-add-save");
  sheet.querySelector("#group-add-search").addEventListener("input", (event) => {
    const query = event.target.value.trim().toLowerCase();
    sheet.querySelectorAll("#group-add-list [data-name]").forEach((item) => {
      item.hidden = Boolean(query) && !item.dataset.name.includes(query);
    });
  });
  sheet.querySelectorAll("#group-add-list input[type=checkbox]").forEach((box) =>
    box.addEventListener("change", () => {
      box.checked ? picked.add(Number(box.value)) : picked.delete(Number(box.value));
      saveButton.textContent = picked.size ? `✅ Qo'shish (${picked.size})` : "✅ Qo'shish";
    })
  );
  saveButton.addEventListener(
    "click",
    guarded(async () => {
      if (!picked.size) throw new Error("Kamida bitta o'quvchini tanlang");
      const result = await api(`/api/classes/${group.id}/members`, { method: "POST", body: { student_ids: [...picked] } });
      close();
      myClassesCache = null;
      classDetailCache.set(result.class.id, result.class);
      showToast(`✅ ${result.added} ta o'quvchi qo'shildi${result.moved ? ` (${result.moved} tasi boshqa guruhdan o'tdi)` : ""}`);
      openClassTab(result.class, "students");
    })
  );
}

function renderCreateClass() {
  showPage(`
    ${schoolPageHeader("Sinf yaratish", "back-profile")}
    <p class="subtitle">Sinf yaratgach, sozlamalardan (⚙️) unga kurator tayinlaysiz.</p>
    <label class="field-label" for="class-name-input">Sinf / guruh nomi</label>
    <input class="input" id="class-name-input" maxlength="100" placeholder="Masalan: 10/2, Iqtisod guruhi, Filologiya guruhi" />
    <button class="btn" id="create-class-button" style="margin-top:14px">+ Yaratish</button>
  `);

  document.querySelector('[data-action="back-profile"]').addEventListener("click", () => renderSchoolClasses(currentSchool, "all"));
  document.getElementById("create-class-button").addEventListener(
    "click",
    guarded(async () => {
      const name = document.getElementById("class-name-input").value.trim();
      if (!name) throw new Error("Sinf nomini kiriting");
      const created = await api("/api/classes", { method: "POST", body: { name } });
      myClassesCache = null;
      showToast(`✅ «${created.name}» yaratildi — endi kurator tayinlang`);
      openClassTab(created, "students");
      openClassSettings(created, "students");
    })
  );
}

/* ---------- Sinf markazi: o'z pastki menyusi bilan ---------- */

/*
  Sinf ichida: 👨‍🎓 O'quvchilar · 📋 Davomat · 📊 Natijalar.
  O'quvchi sinfga BIR MARTA qo'shiladi — u davomatda ham, o'quvchi
  profilida ham (keyinchalik natijalarda ham) avtomatik bo'ladi.
*/
const CLASS_TABS = [
  { id: "students", icon: svgIcon("users"), label: "O'quvchilar" },
  { id: "attendance", icon: svgIcon("clipboard"), label: "Davomat" },
  { id: "results", icon: svgIcon("chart"), label: "Sinov" },
];

let currentClass = null;

function showClassNav(activeTab) {
  let host = document.getElementById("class-nav-host");
  if (!host) {
    host = document.createElement("div");
    host.id = "class-nav-host";
    host.className = "bottom-nav";
    host.innerHTML = CLASS_TABS.map(
      (tab) => `
        <button class="nav-item" type="button" data-class-nav="${tab.id}">
          <span class="nav-icon">${tab.icon}</span>
          <span>${tab.label}</span>
        </button>`
    ).join("");
    document.body.appendChild(host);

    host.addEventListener("click", (event) => {
      const button = event.target.closest("[data-class-nav]");
      if (!button || button.classList.contains("active") || !currentClass) return;
      const tab = button.dataset.classNav;
      openClassTab(currentClass, tab);
      refreshClassInBackground(tab);
    });
  }
  host.hidden = false;
  host.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.classNav === activeTab);
  });
}

/*
  Tab darhol eslangan ma'lumot bilan ochiladi, sinf esa fonda qayta so'raladi:
  boshqa o'qituvchi hozirgina davomat olgan yoki kurator o'quvchi qo'shgan
  bo'lishi mumkin. O'zgargan bo'lsa va hali shu tabda bo'lsak — yangilanadi.
*/
async function refreshClassInBackground(tab) {
  const before = currentClass;
  if (!before) return;
  try {
    const fresh = await api(`/api/classes/${before.id}`);
    const stillHere = document.querySelector(`[data-class-tab="${tab}"]`) && currentClass?.id === fresh.id;
    classDetailCache.set(fresh.id, fresh);
    if (stillHere && JSON.stringify(fresh) !== JSON.stringify(currentClass)) openClassTab(fresh, tab);
    else if (currentClass?.id === fresh.id) currentClass = fresh;
  } catch (_) {
    /* fonda — xato bo'lsa eslangan ma'lumot qoladi */
  }
}

/*
  Sinf ma'lumoti eslab qolinadi: qayta kirganda sinf DARHOL ochiladi (serverni
  kutmasdan), yangisi esa fonda so'raladi. Har qanday o'zgartirishdan keyin
  (POST/PUT/DELETE) eslab qolingani tozalanadi.
*/
function openClassTab(schoolClass, tab) {
  currentClass = schoolClass;
  classDetailCache.set(schoolClass.id, schoolClass);
  if (tab === "students") renderClassStudentsTab(schoolClass);
  else if (tab === "results") renderClassResultsTab(schoolClass);
  else renderClassAttendanceTab(schoolClass);
}

// Sinfni (yangi ma'lumot bilan) ochadi. Eski chaqiruvlar ham shu orqali ishlaydi.
async function renderClass(classOrId, tab = "attendance") {
  const id = typeof classOrId === "object" ? classOrId.id : classOrId;
  const cached = classDetailCache.get(id);
  if (cached) {
    openClassTab(cached, tab);
    refreshClassInBackground(tab);
    return;
  }
  const fresh = await api(`/api/classes/${id}`);
  openClassTab(fresh, tab);
}

// Ro'yxatdagi sinflar fonda oldindan yuklanadi — bosilganda darhol ochiladi
// Birma-bir (bir vaqtda bittadan): 12 tasi birdan so'ralsa, kuchsiz serverda bosilgan sinf ularning navbatida qolardi
async function prefetchClassDetails(classes) {
  const queue = classes.filter((item) => !classDetailCache.has(item.id)).slice(0, 12);
  for (const item of queue) {
    if (classDetailCache.has(item.id)) continue;
    try {
      const detail = await api(`/api/classes/${item.id}`);
      classDetailCache.set(detail.id, detail);
    } catch (_) {
      return;
    }
  }
}

function classHeader(schoolClass, action = "") {
  return `
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-classes" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">${escapeHtml(schoolClass.name)}</h2>
      ${action}
      ${schoolClass.is_director ? `<button type="button" class="icon-button" id="class-settings-button" aria-label="Sinf sozlamalari">⚙️</button>` : ""}
    </div>
    <p class="subtitle class-curator-line">${curatorLine(schoolClass)}</p>`;
}

function wireClassTab(schoolClass, tab) {
  showClassNav(tab);
  maybeGuide("class");
  document.querySelector('[data-action="back-classes"]').addEventListener("click", () =>
    renderSchoolClasses(currentSchool, lastClassesScope)
  );
  document.getElementById("class-settings-button")?.addEventListener("click", () => openClassSettings(schoolClass, tab));
}

/* --- Pastdan ochiladigan oyna (bottom sheet) --- */

// Botda "Varaqni skanerlash" bosilganda: skaner faqat ilovada — yuklab olish taklifi
function showScannerAppOffer() {
  // iPhone'da Play Market yo'q — sayt Safari orqali bosh ekranga ilova bo'lib o'rnatiladi
  const { sheet, close } = openSheet(
    IS_IOS
      ? `
    <h3 style="margin:0 0 10px">📷 Skaner — Chittak ilovasida</h3>
    <p class="subtitle" style="margin:0 0 12px">iPhone'da skanerlash uchun Chittak'ni bosh ekranga o'rnating —
      testlar, o'quvchilar va natijalar bot bilan bir xil.</p>
    <div class="card" style="cursor:default;display:block;margin:0 0 12px">
      <p style="margin:0"><b>1.</b> <b>Safari</b>'da <b>www.chittak.uz</b> ni oching.</p>
      <p style="margin:8px 0 0"><b>2.</b> Pastdagi <b>Ulashish</b> tugmasini bosing (strelkali kvadrat).</p>
      <p style="margin:8px 0 0"><b>3.</b> <b>«Bosh ekranga qo'shish»</b> → <b>Qo'shish</b>.</p>
      <p style="margin:8px 0 0"><b>4.</b> Bosh ekrandagi Chittak'ni ochib, Telegram orqali kiring.</p>
    </div>
    <button class="btn" id="app-download-button">🌐 www.chittak.uz ni ochish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Yopish</button>`
      : `
    <h3 style="margin:0 0 10px">📷 Skaner — Chittak ilovasida</h3>
    <p class="subtitle" style="margin:0 0 12px">Varaqlarni skanerlash uchun Chittak ilovasini (Android) yuklab oling.
      Ilova orqali skaner qila olasiz — testlar, o'quvchilar va natijalar bot bilan bir xil.</p>
    <button class="btn" id="app-download-button">⬇️ Play Market'dan yuklab olish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Yopish</button>`
  );
  sheet.querySelector("#app-download-button").addEventListener("click", () => {
    openExternalLink(IS_IOS ? "https://www.chittak.uz/" : APP_DOWNLOAD_URL);
    close();
  });
}

function openSheet(innerHtml, { onClose = null } = {}) {
  document.querySelector(".sheet-backdrop")?.remove();
  const backdrop = document.createElement("div");
  backdrop.className = "sheet-backdrop";
  backdrop.innerHTML = `<div class="sheet" role="dialog"><div class="sheet-handle"></div>${innerHtml}</div>`;
  document.body.appendChild(backdrop);
  requestAnimationFrame(() => backdrop.classList.add("open"));

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.classList.remove("open");
    setTimeout(() => backdrop.remove(), 200);
    onClose?.();
  };
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });
  backdrop.querySelectorAll("[data-sheet-close]").forEach((button) => button.addEventListener("click", close));
  return { sheet: backdrop.querySelector(".sheet"), close };
}

function openClassSettings(schoolClass, tab) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 10px">⚙️ ${schoolClass.is_group ? "Guruh" : "Sinf"} sozlamalari</h3>
    <label class="field-label" for="sheet-class-name">${schoolClass.is_group ? "Guruh nomi" : "Sinf / guruh nomi"}</label>
    <input class="input" id="sheet-class-name" maxlength="100" value="${escapeHtml(schoolClass.name)}" />

    <label class="field-label" for="sheet-curator" style="margin-top:16px">${
      schoolClass.is_group ? "👩‍🏫 Asosiy o'qituvchi" : "🎓 Kurator (sinf rahbari)"
    }</label>
    <select id="sheet-curator">
      <option value="">— ${schoolClass.is_group ? "O'qituvchi" : "Kurator"} tayinlanmagan —</option>
      ${(() => {
        // Maktab admini ham kurator bo'la oladi (server ruxsat beradi). Avval admin ro'yxatdan
        // chiqarib tashlanardi — admin kurator bo'lgan sinfda "tayinlanmagan" ko'rinib,
        // "Saqlash" bosilganda kurator jimgina olib tashlanardi.
        const members = currentSchool?.members || [];
        const curatorId = schoolClass.curator?.user_id ?? null;
        const options = members.map(
          (member) =>
            `<option value="${member.user_id}" ${Number(curatorId) === Number(member.user_id) ? "selected" : ""}>${escapeHtml(member.name)} — ${subjectsText(member.subjects)}</option>`
        );
        // Joriy kurator ro'yxatda topilmasa ham tanlangan holda ko'rsatiladi — saqlashda yo'qolmasin
        if (curatorId !== null && !members.some((member) => Number(member.user_id) === Number(curatorId))) {
          options.unshift(`<option value="${curatorId}" selected>${escapeHtml(schoolClass.curator?.name || "Joriy kurator")}</option>`);
        }
        return options.join("");
      })()}
    </select>
    <p class="subtitle" style="margin:4px 0 0">${
      schoolClass.is_group
        ? "Guruh o'qituvchilari o'quvchilarni maktab ro'yxatidan qo'shadi, guruhdan chiqaradi va davomat oladi."
        : "Kurator o'quvchilarni qo'shadi va sinfni boshqaradi."
    }</p>
    ${
      schoolClass.is_group
        ? `<label class="field-label" for="sheet-assistant" style="margin-top:16px">🤝 Yordamchi o'qituvchi</label>
           <select id="sheet-assistant">
             <option value="">— Yo'q —</option>
             ${(currentSchool?.members || [])
               .map(
                 (member) =>
                   `<option value="${member.user_id}" ${schoolClass.assistant?.user_id === member.user_id ? "selected" : ""}>${escapeHtml(member.name)} — ${subjectsText(member.subjects)}</option>`
               )
               .join("")}
           </select>`
        : ""
    }

    ${
      schoolClass.is_director && !schoolClass.is_group
        ? `<label class="field-label" for="sheet-class-fee" style="margin-top:16px">💰 Sinfning oylik narxi (so'm)</label>
           <input class="input" id="sheet-class-fee" type="number" inputmode="numeric" min="0" step="10000"
             value="${schoolClass.monthly_fee ?? ""}" placeholder="${
               currentSchool?.monthly_fee ? `Umumiy summa: ${money(currentSchool.monthly_fee)}` : "Masalan: 350000"
             }" />
           <p class="subtitle" style="margin:4px 0 0">Bo'sh qoldirilsa — umumiy oylik summa olinadi. Har sinfning narxi har xil bo'lsa, shu yerda belgilang.</p>
           ${feeMonthFieldHtml("sheet-fee-from-month")}
           <div id="sheet-fee-history"></div>`
        : ""
    }

    <button class="btn" id="sheet-save-all" style="margin-top:18px">💾 Saqlash</button>

    ${schoolClass.can_delete ? `<button class="btn btn-ghost" id="sheet-delete-class" style="margin-top:16px">🗑 ${schoolClass.is_group ? "Guruhni" : "Sinfni"} o'chirish</button>` : ""}
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Yopish</button>
  `);

  const feeHistoryHolder = sheet.querySelector("#sheet-fee-history");
  if (feeHistoryHolder) loadFeeHistoryInto(feeHistoryHolder, schoolClass.id);

  // Bitta "Saqlash": faqat o'zgargan maydonlar yuboriladi (nomi, kurator/asosiy o'qituvchi, yordamchi, narx)
  sheet.querySelector("#sheet-save-all").addEventListener(
    "click",
    guarded(async () => {
      const name = sheet.querySelector("#sheet-class-name").value.trim();
      if (!name) throw new Error(`${schoolClass.is_group ? "Guruh" : "Sinf"} nomini kiriting`);
      const curatorValue = sheet.querySelector("#sheet-curator").value;
      const curatorId = curatorValue ? Number(curatorValue) : null;
      const assistantBox = sheet.querySelector("#sheet-assistant");
      const initialAssistant = schoolClass.assistant?.user_id ?? null;
      let assistantId = assistantBox?.value ? Number(assistantBox.value) : null;
      if (assistantBox && curatorId && curatorId === assistantId) {
        // Yordamchi asosiy o'qituvchi qilindi va yordamchi tanlovi o'zgarmagan — yordamchi bo'shaydi
        if (assistantId !== initialAssistant) throw new Error("Asosiy va yordamchi o'qituvchi bir kishi bo'lmasin");
        assistantId = null;
      }
      const feeBox = sheet.querySelector("#sheet-class-fee");
      let feeValue = null;
      if (feeBox) {
        const raw = feeBox.value.trim();
        feeValue = raw === "" ? null : Math.round(Number(raw));
        if (feeValue !== null && (!Number.isFinite(feeValue) || feeValue < 0)) throw new Error("Narxni to'g'ri kiriting");
      }

      let updated = null;
      const saved = [];
      if (name !== schoolClass.name) {
        updated = await api(`/api/classes/${schoolClass.id}`, { method: "PUT", body: { name } });
        saved.push("nomi");
      }
      if (curatorId !== (schoolClass.curator?.user_id ?? null)) {
        updated = await api(`/api/classes/${schoolClass.id}/curator`, { method: "PUT", body: { user_id: curatorId } });
        saved.push(schoolClass.is_group ? "asosiy o'qituvchi" : "kurator");
      }
      // Server asosiy o'qituvchini yordamchilikdan o'zi olishi mumkin — oxirgi holat bilan solishtiriladi
      if (assistantBox && assistantId !== ((updated || schoolClass).assistant?.user_id ?? null)) {
        updated = await api(`/api/classes/${schoolClass.id}/assistant`, { method: "PUT", body: { user_id: assistantId } });
        saved.push("yordamchi o'qituvchi");
      }
      if (feeBox && feeValue !== (schoolClass.monthly_fee ?? null)) {
        const fromMonth = sheet.querySelector("#sheet-fee-from-month").value;
        const fee = await api(`/api/classes/${schoolClass.id}/fee`, {
          method: "PUT",
          body: { monthly_fee: feeValue, from_month: fromMonth },
        });
        schoolClass.monthly_fee = fee.monthly_fee;
        if (updated) updated.monthly_fee = fee.monthly_fee;
        schoolOverviewCache = null;
        saved.push("oylik narx");
      }

      close();
      if (!saved.length) {
        showToast("O'zgarish yo'q");
        return;
      }
      myClassesCache = null;
      showToast(`✅ Saqlandi: ${saved.join(", ")}`);
      if (updated) openClassTab(updated, tab);
    })
  );

  sheet.querySelector("#sheet-delete-class")?.addEventListener("click", () => {
    close();
    renderDeleteClass(schoolClass, tab);
  });
}

/*
  Sinfni o'chirish — tasodifan bo'lmasligi uchun 3 bosqich:
    1) ⚙️ → "Sinfni o'chirish";
    2) ogohlantirishni o'qib, pastdagi "Roziman" belgisini qo'yish
       (belgisiz "O'chirish" tugmasi ishlamaydi);
    3) yana bir bor "Aniq o'chirasizmi?" — faqat "Ha" bilan o'chadi.
*/
function renderDeleteClass(schoolClass, fromTab = "attendance") {
  const studentCount = schoolClass.students.length;
  const attendanceCount = schoolClass.attendances.length;

  showPage(`
    ${schoolPageHeader("Sinfni o'chirish", "back-class-tab")}
    <div class="danger-panel">
      <div style="font-size:40px;text-align:center">⚠️</div>
      <h3 style="text-align:center;margin:6px 0 12px">Diqqat! «${escapeHtml(schoolClass.name)}» sinfi o'chiriladi</h3>
      <p>O'chirilgandan keyin:</p>
      <ul>
        <li>sinf «Sinflarim» ro'yxatidan butunlay yo'qoladi;</li>
        <li><b>${studentCount} ta o'quvchi</b> ro'yxati va ularning profillari ko'rinmaydi;</li>
        <li><b>${attendanceCount} ta davomat</b> yozuvi va butun davomat tarixi ko'rinmaydi;</li>
        <li>bu sinf uchun yangi davomat olib bo'lmaydi.</li>
      </ul>
      <p><b>Bu amalni o'zingiz qaytara olmaysiz.</b> Xavfsizlik uchun ma'lumotlar serverda arxivda saqlanadi,
        ularni faqat platforma admini tiklay oladi.</p>
      <p>Faqat nomini o'zgartirmoqchi bo'lsangiz — o'chirmang, ⚙️ sozlamalardan nomini o'zgartiring.</p>
    </div>

    <label class="consent-row">
      <input type="checkbox" id="delete-consent" />
      <span>Ogohlantirishni o'qidim va «${escapeHtml(schoolClass.name)}» sinfini o'chirishga roziman</span>
    </label>
    <button class="btn btn-danger" id="confirm-delete-class" disabled style="margin-top:12px">🗑 Sinfni o'chirish</button>
    <button class="btn btn-ghost" id="cancel-delete-class" style="margin-top:8px">Bekor qilish</button>
  `);

  const back = () => openClassTab(schoolClass, fromTab);
  document.querySelector('[data-action="back-class-tab"]').addEventListener("click", back);
  document.getElementById("cancel-delete-class").addEventListener("click", back);

  const consent = document.getElementById("delete-consent");
  const deleteButton = document.getElementById("confirm-delete-class");
  consent.addEventListener("change", () => {
    deleteButton.disabled = !consent.checked;
  });

  deleteButton.addEventListener(
    "click",
    guarded(async () => {
      if (!consent.checked) return;
      const sure = await askConfirm(`Aniq o'chirasizmi? «${schoolClass.name}» sinfi ro'yxatingizdan butunlay olinadi.`);
      if (!sure) return;
      await api(`/api/classes/${schoolClass.id}`, { method: "DELETE" });
      myClassesCache = null;
      showToast(`🗑 «${schoolClass.name}» o'chirildi`);
      renderMySchool(currentSchool);
    })
  );
}

/* --- 📋 Davomat tabi: olish + tarix (kunlar bo'yicha) --- */

function dayLabel(isoString) {
  const date = parseUtc(isoString);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(date, today)) return "Bugun";
  if (same(date, yesterday)) return "Kecha";
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

function dateLabel(isoString) {
  const date = parseUtc(isoString);
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

// Davomat qachon: "09.10.2026 · 11:00–11:45" — sana, keyin dars vaqti.
// Vaqt kiritilmagan eski davomatlarda — olingan vaqt.
function attendanceWhen(item) {
  const time = item.lesson_start && item.lesson_end ? `${item.lesson_start}–${item.lesson_end}` : timeLabel(item.taken_at);
  return `${dateLabel(item.taken_at)} · ${time}`;
}

function timeLabel(isoString) {
  const date = parseUtc(isoString);
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Davomat tarixi — fan bo'yicha filtr (sinf id → tanlangan fan)
const attendanceSubjectFilter = new Map();

function renderClassAttendanceTab(schoolClass) {
  currentClass = schoolClass;
  // Bir nechta fan bo'lsa (kurator/rahbariyat ko'radi) — fan bo'yicha ajratib ko'rish
  const subjects = [...new Set(schoolClass.attendances.map((item) => item.subject || ""))];
  let chosen = attendanceSubjectFilter.get(schoolClass.id) ?? null;
  if (chosen !== null && !subjects.includes(chosen)) chosen = null;
  const visible = chosen === null ? schoolClass.attendances : schoolClass.attendances.filter((item) => (item.subject || "") === chosen);
  const filterHtml =
    subjects.length > 1
      ? `<div class="subject-filter">
           <button type="button" class="filter-chip${chosen === null ? " active" : ""}" data-subject-filter="__all">Hammasi</button>
           ${subjects
             .map(
               (subject) =>
                 `<button type="button" class="filter-chip${chosen === subject ? " active" : ""}" data-subject-filter="${escapeHtml(subject)}">${escapeHtml(subject || "Fansiz")}</button>`
             )
             .join("")}
         </div>`
      : "";

  const groups = [];
  visible.forEach((item) => {
    const label = dayLabel(item.taken_at);
    if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, items: [] });
    groups[groups.length - 1].items.push(item);
  });

  const historyHtml = groups.length
    ? groups
        .map(
          (group) => `
            <p class="section-label" style="margin-top:16px">${group.label.toUpperCase()}</p>
            <div class="panel pick-list">
              ${group.items
                .map(
                  (item) => `
                    <button type="button" class="pick-item" data-attendance-id="${item.id}">
                      <span class="pick-title">🕘 ${attendanceWhen(item)} · ${escapeHtml(lessonName(item.subject))}</span>
                      <span>›</span>
                    </button>`
                )
                .join("")}
            </div>`
        )
        .join("")
    : `<p class="subtitle" style="margin-top:14px">Hali davomat olinmagan. Birinchi davomatni oling!</p>`;

  showPage(`
    <div data-class-tab="attendance">
      ${classHeader(schoolClass)}
      <button class="btn att-take-button" id="take-attendance-button">📋 ${
        schoolClass.is_group
          ? `${escapeHtml(lessonName(schoolClass.subject))} davomati`
          : (currentSchool?.my_subjects || []).length === 1 ? `${escapeHtml(lessonName(currentSchool.my_subjects[0]))} davomati` : "Davomat olish"
      }</button>
      <p class="subtitle" style="margin:6px 0 0;text-align:center">👨‍🎓 ${schoolClass.students.length} ta o'quvchi · hamma oldindan "Bor"</p>
      ${filterHtml}
      ${historyHtml}
    </div>
  `);

  wireClassTab(schoolClass, "attendance");
  document.getElementById("take-attendance-button").addEventListener("click", () => {
    if (!schoolClass.students.length) {
      if (schoolClass.can_manage) {
        showToast("Avval sinfga o'quvchilarni qo'shing");
        openClassTab(schoolClass, "students");
        openAddStudentSheet(schoolClass);
      } else {
        showToast("Sinfda hali o'quvchi yo'q — ularni kurator qo'shadi");
      }
      return;
    }
    renderAttendanceForm(schoolClass);
  });
  document.querySelectorAll("[data-attendance-id]").forEach((item) => {
    item.addEventListener("click", guarded(() => renderAttendanceDetail(Number(item.dataset.attendanceId), schoolClass)));
  });
  document.querySelectorAll("[data-subject-filter]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const value = chip.dataset.subjectFilter;
      attendanceSubjectFilter.set(schoolClass.id, value === "__all" ? null : value);
      renderClassAttendanceTab(schoolClass);
    });
  });
}

/* --- 👨‍🎓 O'quvchilar tabi --- */

// O'quvchini tahrirlash oynasi — ro'yxatdan ham, profildan ham ochiladi
// O'quvchi profiliga sertifikat: fan, turi (Milliy sertifikat — ball / chet tili — daraja), amal qilish muddati
function rateBadge(stats) {
  // Davomat hali olinmagan — belgi ko'rsatilmaydi (batafsili o'quvchi profilida)
  if (!stats || stats.rate === null || stats.rate === undefined) return "";
  const level = stats.rate >= 90 ? "good" : stats.rate >= 70 ? "mid" : "low";
  return `<span class="rate-badge ${level}">${stats.rate}%</span>`;
}

function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  return escapeHtml(((parts[0] || "?").charAt(0) + (parts[1] || "").charAt(0)).toUpperCase());
}

// Admin: sinf o'quvchilari uchun ID oralig'ini belgilash (masalan 1001–1038)
function openCodeRangeSheet(schoolClass) {
  const count = schoolClass.students.length;
  const start = schoolClass.code_start || "";
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">🆔 O'quvchilar ID oralig'i</h3>
    <p class="subtitle" style="margin:0 0 10px">${escapeHtml(schoolClass.name)} — ${count} ta o'quvchi. O'quvchilar ro'yxatdagi
      tartibda shu oraliqdan ID oladi; keyin qo'shilganlar keyingi bo'sh raqamni oladi.</p>
    <div class="row-between" style="gap:10px">
      <div style="flex:1">
        <label class="field-label" for="code-start">Boshlanishi</label>
        <input class="input" id="code-start" type="number" inputmode="numeric" min="1000" max="9999" placeholder="1001" value="${start}" />
      </div>
      <div style="flex:1">
        <label class="field-label" for="code-end">Oxiri</label>
        <input class="input" id="code-end" type="number" inputmode="numeric" min="1000" max="9999"
          placeholder="${count ? 1000 + count : 1038}" value="${schoolClass.code_end || ""}" />
      </div>
    </div>
    <p class="subtitle" id="code-hint" style="margin:6px 0 0"></p>
    <button class="btn" id="code-save" style="margin-top:12px">💾 Saqlash</button>
    ${
      schoolClass.code_start
        ? `<button class="btn btn-ghost danger-text" id="code-clear" style="margin-top:8px">🗑 ID'larni olib tashlash</button>`
        : ""
    }
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  sheet.querySelector("#code-clear")?.addEventListener(
    "click",
    guarded(async () => {
      const sure = await askConfirm(
        `«${schoolClass.name}» sinfining ID oralig'i (${schoolClass.code_start}–${schoolClass.code_end}) va o'quvchilarning ID'lari olib tashlansinmi? ` +
          "Natija va davomatlar saqlanib qoladi. Hali skanerlanmagan titullardagi ID'lar ham bekor bo'ladi."
      );
      if (!sure) return;
      const updated = await api(`/api/classes/${schoolClass.id}/student-codes`, { method: "DELETE" });
      myClassesCache = null;
      showToast("🗑 ID'lar olib tashlandi");
      close();
      openClassTab(updated, "students");
    })
  );
  const startInput = sheet.querySelector("#code-start");
  const endInput = sheet.querySelector("#code-end");
  const hint = sheet.querySelector("#code-hint");
  const update = () => {
    const from = Number(startInput.value);
    if (from >= 1000 && !endInput.dataset.touched) endInput.value = Math.min(9999, from + Math.max(count, 1) - 1);
    const to = Number(endInput.value);
    hint.textContent = from && to >= from ? `${to - from + 1} ta raqam · ${count} ta o'quvchi` : "";
  };
  startInput.addEventListener("input", update);
  endInput.addEventListener("input", () => {
    endInput.dataset.touched = "1";
    update();
  });
  update();
  sheet.querySelector("#code-save").addEventListener(
    "click",
    guarded(async () => {
      const updated = await api(`/api/classes/${schoolClass.id}/student-codes`, {
        method: "PUT",
        body: { start: Number(startInput.value), end: Number(endInput.value) },
      });
      showToast(`✅ ID'lar berildi: ${updated.code_start}–${updated.code_end}`);
      close();
      openClassTab(updated, "students");
    })
  );
}

// Sinf reytingi belgisi: 1–3 — medal, qolgani — o'rin (faqat reyting ko'rinishida).
// Testda qatnashmagan — belgisiz
function ratingBadge(rating, { medalsOnly = false } = {}) {
  if (!rating) return "";
  const medal = ["🥇", "🥈", "🥉"][rating.rank - 1];
  if (!medal && medalsOnly) return "";
  return `<span class="rank-badge ${medal ? `top-${rating.rank}` : ""}"
                title="O'rtacha ${rating.avg}% · ${rating.tests} ta test">${medal ? `${medal} ${rating.rank}` : `${rating.rank}-o'rin`}</span>`;
}

// O'quvchilar tartibi: "code" — ID/ro'yxat bo'yicha, "rating" — reyting bo'yicha (telefonda eslab qolinadi)
function classStudentsOrder() {
  try {
    return localStorage.getItem("class-students-order") === "rating" ? "rating" : "code";
  } catch (_) {
    return "code";
  }
}

function renderClassStudentsTab(schoolClass) {
  currentClass = schoolClass;
  const hasRating = schoolClass.rating_tests > 0;
  const byRating = hasRating && classStudentsOrder() === "rating";
  // Reyting bo'yicha: o'rni bor o'quvchilar yuqorida, testda qatnashmaganlar — oxirida (ro'yxat tartibida)
  const students = byRating
    ? [...schoolClass.students].sort((a, b) => (a.rating?.rank ?? Infinity) - (b.rating?.rank ?? Infinity))
    : schoolClass.students;
  const rows = students.length
    ? students
        .map(
          (student) => `
            <div class="student-card" data-student-id="${student.id}" role="button" tabindex="0">
              <span class="student-avatar">${initials(student.full_name)}</span>
              <span class="student-info">
                <b>${student.code ? `<span class="student-number">${student.code}</span> ` : ""}${escapeHtml(student.full_name)}</b>
                ${student.from_class ? `<small class="subtitle">${escapeHtml(student.from_class)}</small>` : ""}
                ${
                  student.away
                    ? `<span class="status-chip is-${student.away}" style="margin-top:4px">${
                        STUDENT_STATUS_OPTIONS.find((item) => item.id === student.away).icon
                      } ${STUDENT_STATUS_OPTIONS.find((item) => item.id === student.away).label}</span>`
                    : ""
                }
              </span>
              ${ratingBadge(student.rating, { medalsOnly: !byRating })}
            </div>`
        )
        .join("")
    : `<div class="empty-state">
         <div style="font-size:42px">👨‍🎓</div>
         <p>${schoolClass.is_group ? "Guruhda" : "Sinfda"} hali o'quvchi yo'q.</p>
         <p class="subtitle">${
           schoolClass.is_group
             ? "Tepadagi \"+ Qo'shish\" bilan o'quvchilarni maktab ro'yxatidan tanlang — ular o'z sinfida ham qoladi."
             : schoolClass.can_manage
             ? "Tepadagi \"+ Qo'shish\" bilan o'quvchilarni qo'shing — bittalab yoki Excel'dan bir yo'la. Ular davomatda va boshqa bo'limlarda o'zi chiqadi."
             : "Tepadagi \"+ Qo'shish\" bilan o'quvchilarni bittalab qo'shing."
         }</p>
       </div>`;

  showPage(`
    <div data-class-tab="students">
      ${classHeader(
        schoolClass,
        !schoolClass.is_group || schoolClass.can_manage ? `<button type="button" class="share-pill" id="add-student-pill">+ Qo'shish</button>` : ""
      )}
      ${schoolClass.is_group ? `<p class="subtitle" style="margin:0 0 4px">📚 Fan guruhi — ${escapeHtml(schoolClass.subject)}</p>` : ""}
      <p class="subtitle" style="margin:0 0 10px">${schoolClass.students.length} ta o'quvchi${
        schoolClass.code_start ? ` · ID: ${schoolClass.code_start}–${schoolClass.code_end}` : ""
      }${
        hasRating
          ? ` · 🏆 reyting — ${schoolClass.rating_tests} ta test va sinov natijasi bo'yicha (o'rtacha foiz)`
          : " · reyting sinf testlari va sinov natijalaridan chiqadi"
      }</p>
      ${(() => {
        // Ikki tugma bir qatorda, teng yarimdan: 1) ID oralig'i (admin), 2) login va parollar (kurator va rahbariyat)
        const buttons = [
          schoolClass.is_director && !schoolClass.is_group
            ? `<button type="button" class="btn btn-ghost" id="code-range-button" style="margin:0;padding:12px 8px;font-size:14px;line-height:1.25">🆔 ${
                schoolClass.code_start ? "ID oralig'i" : "ID kiritish"
              }</button>`
            : "",
          schoolClass.can_manage && !schoolClass.is_group && schoolClass.students.length
            ? `<button type="button" class="btn btn-ghost" id="pupil-logins-button" style="margin:0;padding:12px 8px;font-size:14px;line-height:1.25">🔑 Login va parollar</button>`
            : "",
        ].filter(Boolean);
        return buttons.length
          ? `<div style="display:grid;grid-template-columns:repeat(${buttons.length},minmax(0,1fr));gap:10px;margin:0 0 12px">${buttons.join("")}</div>`
          : "";
      })()}
      ${
        // O'quvchilarning umumiy ma'lumotlari (tug'ilgan kun, manzil, sinf, telefon) — Excel ro'yxat
        schoolClass.can_manage && schoolClass.students.length
          ? `<button type="button" class="btn btn-ghost" id="students-excel-button" style="margin:0 0 12px;padding:12px 8px;font-size:14px">📥 O'quvchilar ma'lumotlari (Excel)</button>`
          : ""
      }
      ${
        hasRating
          ? `<div class="choice-toggle" id="students-order" style="margin:0 0 12px">
               <button type="button" class="${byRating ? "" : "active"}" data-order="code">📋 Ro'yxat</button>
               <button type="button" class="${byRating ? "active" : ""}" data-order="rating">🏆 Reyting</button>
             </div>`
          : ""
      }
      <div class="student-list">${rows}</div>
    </div>
  `);

  wireClassTab(schoolClass, "students");
  document.querySelectorAll("#students-order [data-order]").forEach((button) =>
    button.addEventListener("click", () => {
      try {
        localStorage.setItem("class-students-order", button.dataset.order);
      } catch (_) {
        // xotira yopiq — tartib faqat shu safar o'zgaradi
      }
      telegram?.HapticFeedback?.selectionChanged?.();
      if (button.dataset.order === "rating" && !byRating) renderClassStudentsTab(schoolClass);
      if (button.dataset.order === "code" && byRating) renderClassStudentsTab(schoolClass);
    })
  );
  document.getElementById("add-student-pill")?.addEventListener("click", () =>
    schoolClass.is_group ? openGroupAddSheet(schoolClass) : openAddStudentSheet(schoolClass)
  );
  document.getElementById("code-range-button")?.addEventListener("click", () => openCodeRangeSheet(schoolClass));
  document.getElementById("pupil-logins-button")?.addEventListener("click", guarded(() => renderPupilLogins(schoolClass)));
  document.getElementById("students-excel-button")?.addEventListener(
    "click",
    guarded(() =>
      deliverPdf(
        `/api/classes/${schoolClass.id}/students/file`,
        `${schoolClass.name} (umumiy ma'lumotlar).xlsx`,
        "📥 O'quvchilar ma'lumotlari (Excel) Telegramga yuborildi"
      )
    )
  );
  document.querySelectorAll("[data-student-id]").forEach((card) => {
    card.addEventListener(
      "click",
      // Tahrirlash — o'quvchi profilining ichida
      guarded(async () => {
        await renderStudentProfile(schoolClass, Number(card.dataset.studentId));
      })
    );
  });
}

// O'quvchi qo'shish: sinfda shu ism bo'lsa — so'raladi, tasdiqlansa baribir qo'shiladi (bekor qilinsa — null)
async function postNewStudent(url, fullName) {
  try {
    return await api(url, { method: "POST", body: { full_name: fullName } });
  } catch (error) {
    if (error.status !== 409) throw error;
    if (!(await askConfirm(`«${fullName}» bu sinfda allaqachon bor. Baribir qo'shilsinmi?`))) return null;
    return api(url, { method: "POST", body: { full_name: fullName, force: true } });
  }
}

function openAddStudentSheet(schoolClass) {
  let addedCount = 0;
  // Excel'dan yuklash va ro'yxatni joylash — rahbariyat va kurator; boshqalar bittalab qo'shadi
  const canImport = Boolean(schoolClass.can_manage);
  // Oyna yopilganda (Tayyor yoki orqa fonga bosilsa) ro'yxat yangilanadi
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 8px">+ O'quvchi qo'shish</h3>
    ${
      canImport
        ? `<div class="import-actions">
             <label class="btn btn-ghost import-file-label">
               📄 Excel'dan
               <input type="file" id="import-file" accept=".xlsx,.csv,.txt" hidden />
             </label>
             <button type="button" class="btn btn-ghost" id="open-paste">📋 Ro'yxatni joylash</button>
           </div>
           <p class="subtitle" style="margin:8px 0 8px">yoki bittalab yozing — har biridan keyin maydon tozalanadi:</p>`
        : `<p class="subtitle" style="margin:0 0 8px">«${escapeHtml(schoolClass.name)}» sinfiga bittalab qo'shiladi.
             ${schoolClass.curator ? "Kuratorga xabar boradi." : ""}</p>`
    }
    <label class="field-label" for="sheet-student-name">Ism-familiya</label>
    <input class="input" id="sheet-student-name" maxlength="200" placeholder="Masalan: Islom Karimov" enterkeyhint="next" />
    <button class="btn" id="sheet-add-student" style="margin-top:10px">+ Qo'shish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Tayyor</button>
    <p class="subtitle" id="sheet-added" style="margin:8px 0 0"></p>
  `, {
    onClose: () => {
      if (addedCount) openClassTab(currentClass, "students");
    },
  });

  const nameInput = sheet.querySelector("#sheet-student-name");
  setTimeout(() => nameInput.focus(), 250);

  const add = guarded(async () => {
    const fullName = nameInput.value.trim();
    if (fullName.length < 2) throw new Error("O'quvchining ism-familiyasini kiriting");
    const updated = await postNewStudent(`/api/classes/${schoolClass.id}/students`, fullName);
    if (!updated) return;
    myClassesCache = null;
    addedCount += 1;
    currentClass = updated;
    sheet.querySelector("#sheet-added").textContent = `✅ ${fullName} qo'shildi (jami: ${addedCount})`;
    nameInput.value = "";
    nameInput.focus();
  });

  sheet.querySelector("#sheet-add-student").addEventListener("click", add);

  // Tayyor ro'yxat: Excel/CSV fayl yoki nusxalab joylash
  sheet.querySelector("#import-file")?.addEventListener(
    "change",
    guarded(async (event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      close();
      await importStudentsFromFile(schoolClass, file);
    })
  );
  sheet.querySelector("#open-paste")?.addEventListener("click", () => {
    close();
    openPasteSheet(schoolClass);
  });
  nameInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") add(event);
  });
  return close;
}

/* --- O'quvchilarni Excel yoki ro'yxatdan import qilish --- */

const IMPORT_MAX_FILE_BYTES = 3 * 1024 * 1024;

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",").pop());
    reader.onerror = () => reject(new Error("Faylni o'qib bo'lmadi"));
    reader.readAsDataURL(file);
  });
}

async function importStudentsFromFile(schoolClass, file) {
  if (!file) return;
  if (file.size > IMPORT_MAX_FILE_BYTES) throw new Error("Fayl juda katta (3 MB dan oshmasin)");
  const fileBase64 = await readFileAsBase64(file);
  const preview = await api(`/api/classes/${schoolClass.id}/students/import/preview`, {
    method: "POST",
    body: { file_base64: fileBase64, file_name: file.name },
  });
  showImportPreview(schoolClass, preview, `📄 ${file.name}`);
}

function openPasteSheet(schoolClass) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">📋 Ro'yxatni joylash</h3>
    <p class="subtitle" style="margin:0 0 8px">
      Excel, Word yoki Telegram'dagi ro'yxatni nusxalab shu yerga joylang — har qatorda bitta o'quvchi.
      Raqamlar ("1.", "2)") va sarlavha o'zi olib tashlanadi.
    </p>
    <textarea id="paste-students" rows="9" placeholder="1. Karimov Islom&#10;2. Aliyeva Dilnoza&#10;3. Raximov Sardor"></textarea>
    <button class="btn" id="paste-preview" style="margin-top:10px">🔍 Ko'rib chiqish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  const textarea = sheet.querySelector("#paste-students");
  setTimeout(() => textarea.focus(), 250);

  sheet.querySelector("#paste-preview").addEventListener(
    "click",
    guarded(async () => {
      const text = textarea.value.trim();
      if (!text) throw new Error("Ro'yxatni joylang");
      const preview = await api(`/api/classes/${schoolClass.id}/students/import/preview`, {
        method: "POST",
        body: { text },
      });
      close();
      showImportPreview(schoolClass, preview, "📋 Joylangan ro'yxat");
    })
  );
}

// Ko'rib chiqish: nima qo'shilishini ko'rsatadi — tasdiqlangandagina saqlanadi
function showImportPreview(schoolClass, preview, sourceLabel) {
  const names = preview.names;
  const skipped = preview.already_in_class;

  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">${names.length ? `✅ ${names.length} ta o'quvchi topildi` : "Yangi o'quvchi topilmadi"}</h3>
    <p class="subtitle" style="margin:0 0 8px">${escapeHtml(sourceLabel)}</p>
    ${
      skipped.length
        ? `<p class="subtitle" style="margin:0 0 8px">ℹ️ ${skipped.length} tasi sinfda allaqachon bor — qayta qo'shilmaydi.</p>`
        : ""
    }
    <ol class="import-list">${names.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ol>
    ${
      names.length
        ? `<button class="btn" id="import-confirm" style="margin-top:12px">+ ${names.length} ta o'quvchini qo'shish</button>`
        : ""
    }
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);

  sheet.querySelector("#import-confirm")?.addEventListener(
    "click",
    guarded(async () => {
      const result = await api(`/api/classes/${schoolClass.id}/students/bulk`, {
        method: "POST",
        body: { names },
      });
      myClassesCache = null;
      close();
      showToast(`✅ ${result.added} ta o'quvchi qo'shildi`);
      openClassTab(result.class, "students");
    })
  );
}

/*
  O'quvchi markazi: holati (maktabda / uyda / ruxsat / kasal), sinfi va kuratori,
  yotoqxonasi, natijalari, to'lovi, davomati — bir sahifada; har bo'limdan
  to'liq sahifaga o'tiladi. Holatni rahbariyat, kurator yoki tarbiyachi o'zgartiradi.
*/
const STUDENT_STATUS_OPTIONS = [
  { id: "at_school", label: "Maktabda", icon: "🏫" },
  { id: "home", label: "Uyda", icon: "🏠" },
  { id: "leave", label: "Ruxsat berilgan", icon: "📝" },
  { id: "sick", label: "Kasal", icon: "🤒" },
];

// "2026-10-25" → "25.10.2026" (sana — vaqtsiz, mahalliy)
function plainDate(value) {
  if (!value) return "";
  const [year, month, day] = String(value).slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

function studentStatusChip(status) {
  if (!status) return "";
  const until = status.until ? ` · ${plainDate(status.until)} gacha` : "";
  return `<span class="status-chip is-${status.status}">${status.icon} ${escapeHtml(status.label)}${until}</span>`;
}

function openStudentStatusSheet(schoolClass, student, onSaved) {
  let picked = student.status.status;
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 10px">🔄 ${escapeHtml(student.full_name)} — holati</h3>
    <div class="status-picker">
      ${STUDENT_STATUS_OPTIONS.map(
        (item) => `<button type="button" class="status-option is-${item.id}${item.id === picked ? " active" : ""}" data-status-pick="${item.id}">
                     <span>${item.icon}</span>${item.label}</button>`
      ).join("")}
    </div>
    <div id="status-extra">
      <label class="field-label" for="status-until">Qachongacha (ixtiyoriy)</label>
      <input class="input" id="status-until" type="date" value="${student.status.until || ""}" />
      <label class="field-label" for="status-note">Izoh (ixtiyoriy)</label>
      <input class="input" id="status-note" maxlength="300" placeholder="Masalan: shamollagan, ota-onasi olib ketdi"
             value="${escapeHtml(student.status.note || "")}" />
    </div>
    <button class="btn" id="status-save" style="margin-top:14px">💾 Saqlash</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  const sync = () => {
    sheet.querySelectorAll("[data-status-pick]").forEach((item) => item.classList.toggle("active", item.dataset.statusPick === picked));
    sheet.querySelector("#status-extra").hidden = picked === "at_school";
  };
  sync();
  sheet.querySelectorAll("[data-status-pick]").forEach((item) =>
    item.addEventListener("click", () => {
      picked = item.dataset.statusPick;
      sync();
    })
  );
  sheet.querySelector("#status-save").addEventListener(
    "click",
    guarded(async () => {
      const away = picked !== "at_school";
      await api(`/api/classes/${schoolClass.id}/students/${student.id}/status`, {
        method: "PUT",
        body: {
          status: picked,
          note: away ? sheet.querySelector("#status-note").value.trim() : "",
          until: away ? sheet.querySelector("#status-until").value || null : null,
        },
      });
      close();
      myClassesCache = null;
      showToast("✅ Holat saqlandi");
      await onSaved();
    })
  );
}

async function renderStudentProfile(schoolClass, studentId) {
  const student = await api(`/api/classes/${schoolClass.id}/students/${studentId}`);
  const stats = student.stats;

  const historyHtml = student.history.length
    ? student.history
        .map(
          (item) => `
            <div class="att-row" style="cursor:default">
              <span class="att-name">${dayLabel(item.taken_at)} · ${timeLabel(item.taken_at)}
                <small class="subtitle" style="display:block;margin:0">${escapeHtml(lessonName(item.subject))}</small>
              </span>
              <span class="att-status ${item.status}">${ATTENDANCE_STATE_BY_ID[item.status].icon} ${ATTENDANCE_STATE_BY_ID[item.status].label}</span>
            </div>`
        )
        .join("")
    : `<p class="subtitle" style="padding:12px 14px;margin:0">Hali davomat olinmagan.</p>`;

  const dorm = student.dorm;
  const dormBody = dorm
    ? `<b>${dorm.building ? `${escapeHtml(dorm.building)} · ` : ""}${escapeHtml(dorm.room)}-xona</b>
       <small>${dorm.floor !== null && dorm.floor !== undefined ? `${dorm.floor}-qavat · ` : ""}${
         dorm.warden ? `Tarbiyachi: ${escapeHtml(dorm.warden)}` : "Tarbiyachi tayinlanmagan"
       }</small>
       ${dorm.last_check ? `<small>Oxirgi yo'qlama (${plainDate(dorm.last_check.date)}): <b>${escapeHtml(dorm.last_check.label)}</b></small>` : ""}`
    : `<b>Yotoqxonada emas</b><small>Xonaga joylashtirilmagan</small>`;

  const pay = student.payments;
  const payTone = pay && pay.total_debt > 0 ? "is-debt" : "is-ok";
  const payBody = pay
    ? pay.monthly_fee
      ? `<b class="${payTone}">${pay.total_debt > 0 ? `Qarz: ${money(pay.total_debt)}` : "Qarzi yo'q ✅"}</b>
         <small>${pay.current ? `${escapeHtml(pay.current.label)}: ${
           pay.current.status === "paid" ? "to'langan" : pay.current.status === "partial" ? `qisman, qoldi ${money(pay.current.remaining)}` : `to'lanmagan (${money(pay.current.due)})`
         }` : ""}${pay.discount ? ` · chegirma ${pay.discount}%` : ""}</small>`
      : `<b>Oylik to'lov belgilanmagan</b><small>Admin yoki direktor belgilaydi</small>`
    : "";

  const resultsHtml = student.results.length
    ? student.results
        .map(
          (item) => `
            <div class="att-row" style="cursor:default">
              <span class="att-name">${escapeHtml(item.title)}
                <small class="subtitle" style="display:block;margin:0">${plainDate(item.date)}${item.subject ? ` · ${escapeHtml(item.subject)}` : ""}${
                  item.source === "center" ? " · Imtihon" : ""
                }</small>
              </span>
              <span class="result-score"><b>${formatNumber(item.score)}/${formatNumber(item.max_score)}</b>${
                item.percent !== null ? `<small>${item.percent}%</small>` : ""
              }</span>
            </div>`
        )
        .join("")
    : `<p class="subtitle" style="padding:12px 14px;margin:0">Hali natija yo'q.</p>`;

  const statusHistoryHtml = student.status_history.length
    ? student.status_history
        .map(
          (item) => `
            <div class="att-row" style="cursor:default">
              <span class="att-name">${item.icon} ${escapeHtml(item.label)}${item.until ? ` · ${plainDate(item.until)} gacha` : ""}
                <small class="subtitle" style="display:block;margin:0">${dayLabel(item.set_at)} · ${timeLabel(item.set_at)}${
                  item.set_by ? ` · ${escapeHtml(item.set_by)}` : ""
                }${item.note ? ` — ${escapeHtml(item.note)}` : ""}</small>
              </span>
            </div>`
        )
        .join("")
    : "";

  if (studentProfileTab.id !== student.id) studentProfileTab = { id: student.id, tab: "info" };

  // Manzil: tepada viloyat va tuman (kattadan kichikka), ostida MFY va ko'cha/uy. Eski (erkin matnli) manzil — o'zicha
  const placeParts = [student.region, student.district].filter(Boolean);
  const placeMain = placeParts.length ? placeParts.join(", ") : student.mahalla || student.address || "";
  const placeExtra = placeParts.length ? [student.mahalla, student.address].filter(Boolean).join(", ") : student.mahalla ? student.address || "" : "";
  const canEditInfo = student.can_edit_contact || (student.can_edit_name && !schoolClass.is_group);
  const contactValue = (value, empty) => (value ? `<b>${value}</b>` : `<b class="subtitle" style="margin:0;font-weight:600">${empty}</b>`);
  const infoHtml = `
    <div class="student-hub" style="margin-top:0">
      <div class="hub-card" style="cursor:default">
        <span class="hub-icon">📍</span>
        <span class="hub-text"><small class="hub-kicker">YASHASH MANZILI</small>${
          placeMain ? `<b>${escapeHtml(placeMain)}</b>${placeExtra ? `<small>${escapeHtml(placeExtra)}</small>` : ""}` : contactValue("", "Kiritilmagan")
        }</span>
      </div>
      ${
        student.phone
          ? `<a class="hub-card" href="tel:${escapeHtml(student.phone)}" style="text-decoration:none">
               <span class="hub-icon">📞</span>
               <span class="hub-text"><small class="hub-kicker">TELEFON RAQAMI</small><b>${escapeHtml(formatPhone(student.phone))}</b>
                 <small>Qo'ng'iroq qilish uchun bosing</small></span>
               <span class="hub-go">›</span>
             </a>`
          : `<div class="hub-card" style="cursor:default">
               <span class="hub-icon">📞</span>
               <span class="hub-text"><small class="hub-kicker">TELEFON RAQAMI</small>${contactValue("", "Kiritilmagan")}</span>
             </div>`
      }
      ${
        student.birth_date
          ? `<div class="hub-card" style="cursor:default">
               <span class="hub-icon">🎂</span>
               <span class="hub-text"><small class="hub-kicker">TUG'ILGAN SANA</small><b>${plainDate(student.birth_date)}</b></span>
             </div>`
          : ""
      }
      ${
        student.grade
          ? `<div class="hub-card" style="cursor:default">
               <span class="hub-icon">🎓</span>
               <span class="hub-text"><small class="hub-kicker">O'QIYDIGAN SINFI</small><b>${student.grade}-sinf</b></span>
             </div>`
          : ""
      }
    </div>
    ${canEditInfo ? `<button class="btn btn-ghost" id="edit-info-button" style="margin-top:10px">✏️ Ma'lumotlarni tahrirlash</button>` : ""}

    <div class="student-hub" id="student-hub-links">
      <button type="button" class="hub-card" data-hub="class">
        <span class="hub-icon">📚</span>
        <span class="hub-text"><small class="hub-kicker">SINF</small><b>${escapeHtml(student.class_name)}</b>
          <small>${student.curator ? `Kurator: ${escapeHtml(student.curator)}` : "Kurator tayinlanmagan"}</small></span>
        <span class="hub-go">›</span>
      </button>
      <button type="button" class="hub-card" data-hub="dorm" ${dorm ? "" : "disabled"}>
        <span class="hub-icon">🛏</span>
        <span class="hub-text"><small class="hub-kicker">YOTOQXONA</small>${dormBody}</span>
        ${dorm ? `<span class="hub-go">›</span>` : ""}
      </button>
      ${
        pay
          ? `<button type="button" class="hub-card" data-hub="payments">
               <span class="hub-icon">💳</span>
               <span class="hub-text"><small class="hub-kicker">TO'LOV</small>${payBody}</span>
               <span class="hub-go">›</span>
             </button>`
          : ""
      }
    </div>

    ${student.added_by ? `<p class="subtitle" style="margin:12px 2px 0">➕ Qo'shgan: <b>${escapeHtml(student.added_by)}</b> · ${formatDate(student.created_at)}</p>` : ""}

    ${statusHistoryHtml ? `<p class="section-label" style="margin-top:18px">HOLAT TARIXI</p><div class="panel" style="padding:4px 0">${statusHistoryHtml}</div>` : ""}

    ${
      student.can_manage
        ? `<button class="btn btn-ghost" id="remove-student-button" style="margin-top:16px">🚪 ${schoolClass.is_group ? "Guruhdan" : "Sinfdan"} chiqarish</button>`
        : ""
    }`;

  const resultsPanelHtml = `
    <p class="section-label" style="margin-top:0">NATIJALAR (${student.results.length})</p>
    <div class="panel" style="padding:4px 0">${resultsHtml}</div>`;

  const attendancePanelHtml = `
    <div class="stats-grid">
      <div class="stat-tile"><span class="stat-value" style="color:#1e9e4a">${stats.present}</span>Bor</div>
      <div class="stat-tile"><span class="stat-value" style="color:#d93636">${stats.absent}</span>Yo'q</div>
      <div class="stat-tile"><span class="stat-value" style="color:#e0a800">${stats.excused}</span>Sababli</div>
      <div class="stat-tile"><span class="stat-value" style="color:#2e75b6">${stats.late}</span>Kechikdi</div>
    </div>
    <p class="section-label" style="margin-top:14px">DARSLAR TARIXI (${stats.total})</p>
    <div class="panel" style="padding:4px 0">${historyHtml}</div>`;

  const activeTab = studentProfileTab.tab;
  showPage(`
    ${schoolPageHeader(student.full_name, "back-students")}
    <div class="card student-hero" style="cursor:default">
      <span class="student-avatar" style="width:56px;height:56px;font-size:20px">${initials(student.full_name)}</span>
      <div class="card-body" style="width:100%">
        <h3 style="margin:0">${escapeHtml(student.full_name)}</h3>
        <p style="margin:4px 0 0">📚 ${escapeHtml(student.class_name)}${student.code ? ` · 🆔 ID: <b>${student.code}</b>` : ""}</p>
        <div style="margin-top:6px">${studentStatusChip(student.status)}</div>
        ${student.status.note ? `<p class="subtitle" style="margin:4px 0 0">💬 ${escapeHtml(student.status.note)}</p>` : ""}
      </div>
      ${rateBadge(stats)}
    </div>
    ${student.can_set_status ? `<button class="btn" id="student-status-button" style="margin-top:10px">🔄 Holatni o'zgartirish</button>` : ""}

    <div class="tabs student-tabs" style="margin-top:14px">
      <button class="tab ${activeTab === "info" ? "active" : ""}" data-student-tab="info">Ma'lumotlar</button>
      <button class="tab ${activeTab === "results" ? "active" : ""}" data-student-tab="results">Natijalar</button>
      <button class="tab ${activeTab === "attendance" ? "active" : ""}" data-student-tab="attendance">Davomat</button>
    </div>
    <div data-student-panel="info" ${activeTab === "info" ? "" : "hidden"}>${infoHtml}</div>
    <div data-student-panel="results" ${activeTab === "results" ? "" : "hidden"}>${resultsPanelHtml}</div>
    <div data-student-panel="attendance" ${activeTab === "attendance" ? "" : "hidden"}>${attendancePanelHtml}</div>
  `);

  // Tab almashganda faqat panel ko'rinishi o'zgaradi — ma'lumotlar allaqachon yuklangan
  document.querySelectorAll("[data-student-tab]").forEach((tab) =>
    tab.addEventListener("click", () => {
      const picked = tab.dataset.studentTab;
      if (studentProfileTab.tab === picked) return;
      studentProfileTab.tab = picked;
      document.querySelectorAll("[data-student-tab]").forEach((item) => item.classList.toggle("active", item === tab));
      document.querySelectorAll("[data-student-panel]").forEach((panel) => (panel.hidden = panel.dataset.studentPanel !== picked));
    })
  );

  const reload = () => renderStudentProfile(schoolClass, student.id);
  document.querySelector('[data-action="back-students"]').addEventListener("click", guarded(() => renderClass(schoolClass.id, "students")));
  document.getElementById("student-status-button")?.addEventListener("click", () => openStudentStatusSheet(schoolClass, student, reload));
  document.getElementById("edit-info-button")?.addEventListener("click", guarded(() => openStudentInfoSheet(schoolClass, student, reload)));

  document.getElementById("student-hub-links").addEventListener(
    "click",
    guarded(async (event) => {
      const card = event.target.closest("[data-hub]");
      if (!card || card.disabled) return;
      if (card.dataset.hub === "class") await renderClass(schoolClass.id, "students");
      else if (card.dataset.hub === "dorm") await renderDormRoom(dorm.room_id);
      else if (card.dataset.hub === "payments") await renderStudentPayments(schoolClass.id, student.id);
    })
  );

  document.getElementById("remove-student-button")?.addEventListener(
    "click",
    guarded(async () => {
      if (!schoolClass.is_group) {
        openRemoveStudentSheet(schoolClass, student);
        return;
      }
      if (!(await askConfirm(`${student.full_name} guruhdan chiqarilsinmi? Eski davomatlarda u saqlanib qoladi. U o'z sinfida qoladi.`))) return;
      await api(`/api/classes/${schoolClass.id}/students/${student.id}`, { method: "DELETE" });
      myClassesCache = null;
      showToast("O'quvchi guruhdan chiqarildi");
      await renderClass(schoolClass.id, "students");
    })
  );
}

/*
  O'quvchi ma'lumotlarini tahrirlash — bitta oynada: ism-familiya (maktabning istalgan o'qituvchisi)
  hamda yashash joyi va telefon (rahbariyat yoki sinf kuratori). Viloyat va tuman — maktab yaratishdagi
  kabi ro'yxatdan tanlanadi, MFY va ko'cha/uy — yoziladi. Kim nimani o'zgartira olsa, faqat o'sha ko'rinadi.
*/
async function openStudentInfoSheet(schoolClass, student, onSaved) {
  const canName = student.can_edit_name && !schoolClass.is_group;
  const canContact = student.can_edit_contact;
  const regions = canContact ? await loadRegions() : [];
  // Eski erkin matnli manzil (viloyat tanlanmagan) — «Ko'cha, uy» maydonida qoladi, yo'qolib ketmaydi
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 10px">✏️ Ma'lumotlarni tahrirlash</h3>
    ${
      canName
        ? `<label class="field-label" for="info-name">Ism-familiya</label>
           <input class="input" id="info-name" maxlength="200" value="${escapeHtml(student.full_name)}" />`
        : ""
    }
    ${
      canContact
        ? `<label class="field-label" for="info-birth">Tug'ilgan sana</label>
           <input class="input" id="info-birth" type="date" min="1930-01-01" max="${new Date().toISOString().slice(0, 10)}"
                  value="${escapeHtml(student.birth_date ? String(student.birth_date).slice(0, 10) : "")}" />
           <label class="field-label" for="info-grade">Nechanchi sinfda o'qiydi</label>
           <select id="info-grade"><option value="">— Ko'rsatilmagan —</option>${Array.from({ length: 11 }, (_, i) => i + 1)
             .map((grade) => `<option value="${grade}" ${student.grade === grade ? "selected" : ""}>${grade}-sinf</option>`)
             .join("")}</select>
           <p class="section-label" style="margin:14px 0 4px">YASHASH MANZILI</p>
           <label class="field-label" for="info-region">Viloyat</label>
           <select id="info-region"><option value="">Viloyatni tanlang</option>${regions
             .map((region) => `<option value="${escapeHtml(region.name)}">${escapeHtml(region.name)}</option>`)
             .join("")}</select>
           <label class="field-label" for="info-district">Tuman / shahar</label>
           <select id="info-district" disabled><option value="">Avval viloyatni tanlang</option></select>
           <label class="field-label" for="info-mahalla">MFY (mahalla)</label>
           <input class="input" id="info-mahalla" maxlength="150" placeholder="Masalan: Yakkatut MFY"
                  value="${escapeHtml(student.mahalla || "")}" />
           <label class="field-label" for="info-address">Ko'cha, uy (ixtiyoriy)</label>
           <input class="input" id="info-address" maxlength="300" placeholder="Masalan: O'zbekiston ko'chasi, 12-uy"
                  value="${escapeHtml(student.address || "")}" />
           <p class="section-label" style="margin:14px 0 4px">ALOQA</p>
           <label class="field-label" for="info-phone">Telefon raqami</label>
           <input class="input" id="info-phone" type="tel" inputmode="tel" maxlength="30" placeholder="+998 90 123 45 67"
                  value="${escapeHtml(student.phone ? formatPhone(student.phone) : "")}" />`
        : ""
    }
    <button class="btn" id="info-save" style="margin-top:14px">💾 Saqlash</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);

  const regionSelect = sheet.querySelector("#info-region");
  const districtSelect = sheet.querySelector("#info-district");
  if (regionSelect) {
    const fillDistricts = (keep = "") => {
      const region = regions.find((item) => item.name === regionSelect.value);
      districtSelect.innerHTML =
        `<option value="">${region ? "Tuman / shaharni tanlang" : "Avval viloyatni tanlang"}</option>` +
        (region ? region.districts.map((d) => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join("") : "");
      districtSelect.disabled = !region;
      if (keep && region?.districts.includes(keep)) districtSelect.value = keep;
    };
    if (student.region && regions.some((region) => region.name === student.region)) regionSelect.value = student.region;
    fillDistricts(student.district || "");
    regionSelect.addEventListener("change", () => fillDistricts());
  }

  const value = (id) => sheet.querySelector(id)?.value.trim() || "";
  sheet.querySelector("#info-save").addEventListener(
    "click",
    guarded(async () => {
      const fullName = value("#info-name");
      if (canName && fullName.length < 2) throw new Error("Ism-familiyani kiriting");
      if (canContact && value("#info-region") && !value("#info-district")) throw new Error("Tuman / shaharni tanlang");
      if (canContact && value("#info-phone")) {
        const digits = value("#info-phone").replace(/\D/g, "");
        if (!(digits.length === 9 || (digits.length === 12 && digits.startsWith("998"))))
          throw new Error("Telefon raqam noto'g'ri. Masalan: +998 90 123 45 67");
      }
      // Avval manzil va telefon (telefon xato bo'lsa — hech narsa saqlanmaydi), keyin ism
      if (canContact) {
        await api(`/api/classes/${schoolClass.id}/students/${student.id}/contact`, {
          method: "PUT",
          body: {
            region: value("#info-region") || null,
            district: value("#info-district") || null,
            mahalla: value("#info-mahalla") || null,
            address: value("#info-address") || null,
            phone: value("#info-phone") || null,
            grade: value("#info-grade") ? Number(value("#info-grade")) : null,
          },
        });
      }
      // Tug'ilgan sana faqat rahbariyat/kurator ko'radigan maydonda — boshqalarda avvalgisi saqlanib qoladi
      const oldBirth = student.birth_date ? String(student.birth_date).slice(0, 10) : null;
      const birthDate = canContact ? value("#info-birth") || null : oldBirth;
      const newName = canName ? fullName : student.full_name;
      if (newName !== student.full_name || birthDate !== oldBirth) {
        await api(`/api/classes/${schoolClass.id}/students/${student.id}`, {
          method: "PUT",
          body: { full_name: newName, birth_date: birthDate },
        });
        myClassesCache = null;
      }
      close();
      showToast("✅ Saqlandi");
      await onSaved();
    })
  );
}

// Sinfdan chiqarish: sabab majburiy — o'quvchi "Biriktirilmaganlar"ga tushadi (rahbariyat qayta biriktiradi yoki o'chiradi)
function openRemoveStudentSheet(schoolClass, student) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">🚪 ${escapeHtml(student.full_name)} sinfdan chiqarilsinmi?</h3>
    <p class="subtitle" style="margin:0 0 12px">O'quvchi «Biriktirilmaganlar» ro'yxatiga tushadi — rahbariyat uni boshqa sinfga biriktiradi yoki o'chiradi. Eski davomat va natijalari saqlanadi.</p>
    <label class="field-label" for="remove-reason">Nima sababdan chiqarilyapti? <span class="required-mark">*</span></label>
    <textarea class="input" id="remove-reason" rows="3" maxlength="500" placeholder="Masalan: boshqa maktabga o'tdi, oilaviy sabab, to'lov qilmadi"></textarea>
    <button class="btn" id="remove-confirm" style="margin-top:12px;background:#d93636;color:#fff">🚪 Chiqarish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  const reasonBox = sheet.querySelector("#remove-reason");
  sheet.querySelector("#remove-confirm").addEventListener(
    "click",
    guarded(async () => {
      const reason = reasonBox.value.trim();
      if (reason.length < 3) {
        reasonBox.focus();
        throw new Error("Chiqarish sababini yozing");
      }
      await api(`/api/classes/${schoolClass.id}/students/${student.id}`, { method: "DELETE", body: { reason } });
      close();
      myClassesCache = null;
      schoolOverviewCache = null;
      showToast("🚪 O'quvchi chiqarildi — «Biriktirilmaganlar»da turibdi");
      await renderClass(schoolClass.id, "students");
    })
  );
}

function schoolUnassignedTileHtml(overview) {
  if (overview?.unassigned === null || overview?.unassigned === undefined) return "";
  const count = overview.unassigned;
  return schoolMenuItem("unassigned", svgIcon("user"), "Biriktirilmaganlar", count ? `${count} ta o'quvchi` : "Bo'sh", "wide");
}

/*
  Biriktirilmaganlar: sinfdan sabab bilan chiqarilgan o'quvchilar. Rahbariyat har birini qaytadan sinfga
  biriktiradi (eski sinfiga — tarixi bilan tiklanadi) yoki o'chiradi (tarixi bazada qoladi).
*/
async function renderUnassigned(school) {
  currentSchool = school;
  const data = await api("/api/schools/unassigned");
  showPage(`
    <div data-school-tab="unassigned">
      ${schoolSubHeader("Biriktirilmaganlar")}
      <p class="subtitle" style="margin:0 0 12px">Sinfdan chiqarilgan o'quvchilar. Ularni qaytadan sinfga biriktiring yoki ro'yxatdan o'chiring.</p>
      ${
        data.students.length
          ? data.students
              .map(
                (item) => `
                  <div class="card" style="display:block;cursor:default;margin-bottom:10px" data-unassigned="${item.id}">
                    <h3 style="margin:0">${escapeHtml(item.full_name)}</h3>
                    <p class="subtitle" style="margin:4px 0 0">🏫 ${escapeHtml(item.class_name)}${item.class_deleted ? " (sinf o'chirilgan)" : ""} · ${formatDateTime(item.removed_at)}${
                      item.removed_by ? ` · ${escapeHtml(item.removed_by)}` : ""
                    }</p>
                    <p style="margin:8px 0 0">📝 ${escapeHtml(item.reason)}</p>
                    <div class="row-between" style="gap:8px;margin-top:12px;align-items:stretch">
                      <button type="button" class="btn" data-assign="${item.id}" style="margin:0;flex:1">🏫 Sinfga biriktirish</button>
                      <button type="button" class="btn btn-ghost" data-purge="${item.id}" style="margin:0;flex:1">🗑 O'chirish</button>
                    </div>
                  </div>`
              )
              .join("")
          : `<div class="empty-state"><div style="font-size:42px">✅</div><p>Biriktirilmagan o'quvchi yo'q.</p>
               <p class="subtitle">Sinfdan chiqarilgan o'quvchi shu yerga tushadi.</p></div>`
      }
    </div>
  `);
  wireSchoolSubPage();
  const byId = new Map(data.students.map((item) => [item.id, item]));
  const done = async (message) => {
    schoolOverviewCache = null;
    myClassesCache = null;
    showToast(message);
    await renderUnassigned(school);
  };
  document.querySelectorAll("[data-assign]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        const item = byId.get(Number(button.dataset.assign));
        const choices = data.classes.map((cls) => ({ id: cls.id, name: cls.name, note: cls.id === item.class_id ? "eski sinfi — tarixi bilan tiklanadi" : "" }));
        await pickClassThen(`${item.full_name} — qaysi sinfga?`, Promise.resolve(choices), async (classId) => {
          const result = await api(`/api/schools/unassigned/${item.id}/assign`, { method: "POST", body: { class_id: classId } });
          await done(`✅ ${item.full_name} — «${result.class_name}»${result.restored ? " (tarixi bilan tiklandi)" : ""}`);
        });
      })
    )
  );
  document.querySelectorAll("[data-purge]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        const item = byId.get(Number(button.dataset.purge));
        if (!(await askConfirm(`${item.full_name} ro'yxatdan o'chirilsinmi? Eski davomat va natijalari tarixda qoladi.`))) return;
        await api(`/api/schools/unassigned/${item.id}/delete`, { method: "POST", body: {} });
        await done(`🗑 ${item.full_name} o'chirildi`);
      })
    )
  );
}

/* --- 📊 Natijalar tabi --- */

/*
  📊 Natijalar: o'qituvchi sinfda o'tkazgan test natijalarini kiritadi.
  Ko'radi — kiritgan o'qituvchi va rahbariyat (admin, direktor, zam direktor).
*/
// Sinov tabidagi panel: "scanned" (titul bilan skanerlangan) yoki "manual" (qo'lda kiritilgan)
let classResultsPanel = "scanned";

async function renderClassResultsTab(schoolClass) {
  currentClass = schoolClass;
  const active = classResultsPanel;
  showPage(`
    <div data-class-tab="results">
      ${classHeader(schoolClass)}
      <p class="section-label">IMTIHONLAR</p>
      <!-- Ikki panel yonma-yon: avval skanerlangan, yonida qo'lda kiritilgan -->
      <div class="tabs" style="margin-top:4px">
        <button class="tab ${active === "scanned" ? "active" : ""}" data-results-tab="scanned">📷 Skanerlangan <span id="scanned-count"></span></button>
        <button class="tab ${active === "manual" ? "active" : ""}" data-results-tab="manual">✍️ Qo'lda kiritilgan <span id="manual-count"></span></button>
      </div>
      <!-- Avval natijalar ro'yxati, tugmalar esa ro'yxat ostida -->
      <div data-results-panel="scanned" ${active === "scanned" ? "" : "hidden"}>
        <div id="class-center-tests"><p class="subtitle">⏳ Yuklanmoqda...</p></div>
        <div class="row-between" style="gap:8px;margin-top:12px">
          <button class="btn" id="class-new-exam-button" style="margin:0">📝 Yangi imtihon</button>
          <button class="btn btn-ghost" id="class-attach-exam-button" style="margin:0">🔗 Testni biriktirish</button>
        </div>
        <p class="subtitle" style="margin:6px 0 0">Titul bilan o'tkaziladigan imtihon shu sinfga biriktiriladi: o'quvchilar ID raqami bilan ro'yxatga qo'shiladi, skanerlangan natijalar shu yerga yoziladi.</p>
      </div>
      <div data-results-panel="manual" ${active === "manual" ? "" : "hidden"}>
        <div id="class-tests"><p class="subtitle">⏳ Yuklanmoqda...</p></div>
        <button class="btn btn-ghost" id="add-class-test-button" style="margin-top:12px">+ Natijani qo'lda kiritish</button>
      </div>
    </div>
  `);
  wireClassTab(schoolClass, "results");
  document.querySelectorAll("[data-results-tab]").forEach((tab) =>
    tab.addEventListener("click", () => {
      const picked = tab.dataset.resultsTab;
      if (classResultsPanel === picked && tab.classList.contains("active")) return;
      classResultsPanel = picked;
      document.querySelectorAll("[data-results-tab]").forEach((item) => item.classList.toggle("active", item === tab));
      document.querySelectorAll("[data-results-panel]").forEach((panel) => (panel.hidden = panel.dataset.resultsPanel !== picked));
    })
  );
  document.getElementById("class-new-exam-button").addEventListener("click", guarded(() => startClassExam(schoolClass)));
  document.getElementById("class-attach-exam-button").addEventListener(
    "click",
    guarded(() => openAttachExistingTest(schoolClass, () => loadClassCenterTests(schoolClass)))
  );
  loadClassCenterTests(schoolClass);
  document.getElementById("add-class-test-button").addEventListener("click", () => {
    if (!schoolClass.students.length) {
      showToast("Avval sinfga o'quvchilarni qo'shing");
      return;
    }
    renderClassTestForm(schoolClass);
  });

  const holder = document.getElementById("class-tests");
  try {
    // Faqat qo'lda kiritilganlar — skanerlangan imtihon natijasi imtihon kartochkasida (ikki marta chiqmasin)
    const tests = await api(`/api/classes/${schoolClass.id}/tests?manual=true`);
    if (!holder.isConnected) return;
    const manualCount = document.getElementById("manual-count");
    if (manualCount) manualCount.textContent = tests.length ? `(${tests.length})` : "";
    holder.innerHTML = tests.length
      ? `<div class="panel pick-list">
           ${tests
             .map(
               (test) => `
                 <button type="button" class="pick-item" data-class-test="${test.id}">
                   <span class="pick-title">📝 ${escapeHtml(test.title)}
                     <small>${formatDate(test.taken_on)}${test.subject ? ` · ${escapeHtml(test.subject)}` : ""} · ${test.participants} ta o'quvchi · o'rtacha ${test.average_percent ?? 0}%</small>
                   </span>
                   <span>›</span>
                 </button>`
             )
             .join("")}
         </div>`
      : `<p class="subtitle" style="margin:0">Hali qo'lda kiritilgan natija yo'q.</p>`;
    holder.querySelectorAll("[data-class-test]").forEach((item) => {
      item.addEventListener("click", guarded(() => renderClassTestDetail(Number(item.dataset.classTest), schoolClass)));
    });
  } catch (error) {
    if (holder.isConnected) holder.innerHTML = `<p class="subtitle">${escapeHtml(error.message)}</p>`;
  }
}

/*
  Sinf ↔ Test markazi. Sinf ichidan imtihon yaratiladi yoki mavjud oflayn
  (titulli) test biriktiriladi; biriktirilgan imtihonlar skanerlash holati
  bilan shu yerda ko'rinadi. Skanerlangan natija "Sinov natijalari"ga tushadi.
*/
let testForClass = null; // yaratilayotgan test qaysi sinfga biriktiriladi ({ id, name })

async function ensureTeacher() {
  if (homeSnapshot?.is_teacher || isTeacher) return true;
  const me = await api("/api/me");
  isTeacher = Boolean(me.is_teacher);
  if (!isTeacher) {
    showToast("Avval «O'qituvchi» bo'limida ro'yxatdan o'ting");
    renderTeacherRegister();
  }
  return isTeacher;
}

async function startClassExam(schoolClass) {
  if (!schoolClass.students?.length) throw new Error("Avval sinfga o'quvchilarni qo'shing");
  if (!(await ensureTeacher())) return;
  testForClass = { id: schoolClass.id, name: schoolClass.name };
  renderNewTestForm("rash", { paid: false, enrollment: "closed" });
}

async function openAttachExistingTest(schoolClass, onDone) {
  if (!(await ensureTeacher())) return;
  const tests = (await api("/api/teacher/tests")).filter((test) => test.enrollment_type === "closed" && test.status !== "closed");
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">🔗 Testni «${escapeHtml(schoolClass.name)}» sinfiga biriktirish</h3>
    <p class="subtitle" style="margin:0 0 12px">Faqat titul bilan o'tkaziladigan (oflayn) faol testlaringiz.</p>
    ${
      tests.length
        ? `<div class="panel pick-list">${tests
            .map(
              (test) => `
                <button type="button" class="pick-item" data-attach-test="${test.id}">
                  <span class="pick-title">📝 ${escapeHtml(test.title)}
                    <small>${escapeHtml(test.subject || "")} · ${test.count} ta savol · kod ${escapeHtml(test.code)}</small>
                  </span>
                  <span>＋</span>
                </button>`
            )
            .join("")}</div>`
        : `<p class="subtitle">Faol oflayn testingiz yo'q. «📝 Yangi imtihon» bilan yarating.</p>`
    }
    <button class="btn btn-ghost" data-sheet-close style="margin-top:12px">Yopish</button>
  `);
  sheet.querySelectorAll("[data-attach-test]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        const { added } = await api(`/api/teacher/tests/${button.dataset.attachTest}/classes`, {
          method: "POST",
          body: { class_ids: [schoolClass.id] },
        });
        showToast(added ? `✅ ${added} ta o'quvchi imtihonga qo'shildi` : "Bu test sinfga allaqachon biriktirilgan");
        close();
        onDone?.();
      })
    )
  );
}

async function loadClassCenterTests(schoolClass) {
  const holder = document.getElementById("class-center-tests");
  if (!holder) return;
  try {
    const tests = await api(`/api/classes/${schoolClass.id}/center-tests`);
    if (!holder.isConnected) return;
    const scannedCount = document.getElementById("scanned-count");
    if (scannedCount) scannedCount.textContent = tests.length ? `(${tests.length})` : "";
    // Test markazidagi testlar ro'yxati kartasi bilan bir xil: nomi, holati, fani, kodi, qizil 🗑 va ›
    holder.innerHTML = tests.length
      ? tests
          .map(
            (test) => `
              <div class="card card-entrance" data-center-test="${test.id}">
                <div class="card-body" style="width:100%">
                  <div class="row-between" style="align-items:flex-start">
                    <div style="min-width:0">
                      <h3 style="margin-bottom:6px">${escapeHtml(test.title)} ${testBadges({ ...test, enrollment_type: "closed" })}</h3>
                      <p><b>${escapeHtml(test.subject || "")}</b></p>
                      <p class="subtitle" style="margin:0">Test kodi: ${copyCodeChip(test.code)}</p>
                      <p class="subtitle" style="margin:0">Skanerlangan: <b>${test.done} / ${test.total}</b>${
                        test.is_mine ? "" : ` · ${escapeHtml(test.teacher)}`
                      }</p>
                      ${
                        // Skanerlangan natijalar shu kartochkada (alohida qator bo'lib takrorlanmaydi)
                        test.results_visible && test.participants
                          ? `<p class="subtitle" style="margin:6px 0 0;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                               O'rtacha: <b>${test.average_percent ?? 0}%</b>
                               <button type="button" class="share-pill" data-center-results="${test.class_test_id}">📊 Natijalar</button>
                             </p>`
                          : ""
                      }
                    </div>
                    <div style="display:flex;align-items:center;gap:10px;flex-shrink:0">
                      ${test.can_remove ? deleteButton("data-remove-center-test", test.id) : ""}
                      <span style="color:var(--color-text-muted);font-size:22px">›</span>
                    </div>
                  </div>
                </div>
              </div>`
          )
          .join("")
      : `<p class="subtitle" style="margin:0">Hali imtihon biriktirilmagan.</p>`;
    holder.querySelectorAll("[data-remove-center-test]").forEach((button) => {
      const test = tests.find((item) => item.id === Number(button.dataset.removeCenterTest));
      button.addEventListener(
        "click",
        guarded(async () => {
          const scanned = test.done ? ` ${test.done} ta skanerlangan natija ham sinf natijalaridan o'chadi.` : "";
          const sure = await askConfirm(
            `«${test.title}» imtihonini «${schoolClass.name}» sinfidan olib tashlaysizmi?${scanned} ` +
              (test.is_mine
                ? "Imtihonning o'zi o'chmaydi — «O'qituvchi» bo'limidagi testlaringiz orasida qoladi."
                : "Imtihonning o'zi o'chmaydi — uni yaratgan o'qituvchida qoladi.")
          );
          if (!sure) return;
          await api(`/api/classes/${schoolClass.id}/center-tests/${test.id}`, { method: "DELETE" });
          showToast("🗑 Imtihon sinfdan olib tashlandi");
          await renderClassResultsTab(schoolClass);
        })
      );
    });
    holder.querySelectorAll("[data-center-test]").forEach((card) => {
      const test = tests.find((item) => item.id === Number(card.dataset.centerTest));
      card.addEventListener(
        "click",
        guarded(async (event) => {
          // 🗑 va kodni nusxalash — o'z ishini qiladi, kartani ochmaydi
          if (event.target.closest("[data-remove-center-test], [data-copy]")) return;
          // 📊 Natijalar — sinf ko'rinishidagi natijalar (ball/maks, foiz, rasm, PDF)
          if (event.target.closest("[data-center-results]")) {
            await renderClassTestDetail(test.class_test_id, schoolClass);
            return;
          }
          if (test.is_mine) await renderTestDetail(test.id); // skanerlash, kalit, titul — Test markazida
          else if (test.class_test_id) await renderClassTestDetail(test.class_test_id, schoolClass);
          else showToast(`Bu imtihon ${test.teacher}niki — natijalar skanerlangach shu yerda chiqadi`);
        })
      );
    });
  } catch (error) {
    if (holder.isConnected) holder.innerHTML = `<p class="subtitle">${escapeHtml(error.message)}</p>`;
  }
}

// Natija chizig'i (diagramma): 71%+ — yashil, 56–70% — sariq, qolgani — qizil
function scoreBar(row) {
  if (row.score === null) return `<span class="score-bar"></span>`;
  const percent = Math.max(0, Math.min(100, Number(row.percent) || 0));
  return `<span class="score-bar"><i class="is-${row.level}" style="width:${Math.max(6, percent)}%"></i></span>`;
}

async function sendClassTest(test, format) {
  if (sendsViaBot()) {
    await api(`/api/class-tests/${test.id}/send?format=${format}`, { method: "POST", body: {} });
    showToast(`✅ ${format === "image" ? "Rasm" : "PDF"} bot chatiga yuborildi`);
  } else if (format === "image") {
    // Rasm — PDF ko'rinishining o'zi (har sahifa alohida)
    await downloadPageImages(`/api/class-tests/${test.id}/file?format=image`, "natija");
  } else {
    await downloadFile(`/api/class-tests/${test.id}/file?format=${format}`, "natija.pdf");
  }
}

// Test natijalari: o'rin, ism, ball, foiz, baho — eng ko'p yechganlar tepada
async function renderClassTestDetail(testId, schoolClass, onBack = null) {
  const test = await api(`/api/class-tests/${testId}`);
  const medal = { 1: "🥇", 2: "🥈", 3: "🥉" };

  showPage(`
    ${schoolPageHeader(test.title, "back-results")}
    <div class="card" style="cursor:default;display:block">
      <div class="row-between" style="align-items:flex-start">
        <div>
          <b>📝 ${escapeHtml(test.title)}</b>
          <p class="subtitle" style="margin:4px 0 0">📅 ${formatDate(test.taken_on)}${test.subject ? ` · ${escapeHtml(test.subject)}` : ""} · maks. ${test.max_score} ball</p>
          <p class="subtitle" style="margin:2px 0 0">👤 Kiritgan: <b>${escapeHtml(test.teacher_name)}</b></p>
          <p class="subtitle" style="margin:2px 0 0">👥 Qatnashdi: ${test.participants} / ${test.total}</p>
        </div>
        <div class="rate-badge-lg ${(test.average_percent ?? 0) >= 86 ? "good" : (test.average_percent ?? 0) >= 56 ? "mid" : "low"}">${test.average_percent ?? 0}%<small>o'rtacha</small></div>
      </div>
    </div>

    <div class="panel score-table">
      <div class="score-row score-head"><span>#</span><span>O'quvchi</span><span>Natija</span><span>%</span><span>Diagramma</span></div>
      ${test.scores
        .map(
          (row) => `
            <div class="score-row${row.score === null ? " is-absent" : ""}">
              <span>${row.rank ? medal[row.rank] || row.rank : "—"}</span>
              <span class="score-name">${escapeHtml(row.name)}</span>
              <span class="score-value">${row.score === null ? "—" : `${formatNumber(row.score)}/${formatNumber(test.max_score)}`}</span>
              <span>${row.score === null ? `<small>kelmadi</small>` : `${row.percent}%`}</span>
              ${scoreBar(row)}
            </div>`
        )
        .join("")}
    </div>

    <p class="section-label" style="margin-top:18px">YUBORISH VA CHOP ETISH</p>
    <div class="contact-actions">
      <button class="btn btn-ghost" id="class-test-image">🖼 Rasm</button>
      <button class="btn btn-ghost" id="class-test-pdf">📄 PDF</button>
    </div>
    <p class="subtitle" style="margin:6px 4px 0">Bot sizning chatingizga yuboradi — u yerdan guruhga uzatasiz yoki chop etasiz.</p>

    ${test.can_edit ? `<button class="btn" id="edit-class-test" style="margin-top:16px">✏️ Tahrirlash</button>` : ""}
    ${test.can_edit ? `<button class="btn btn-ghost danger-text" id="delete-class-test">🗑 Natijalarni o'chirish</button>` : ""}
  `);

  const back = onBack || (() => renderClass(schoolClass.id, "results"));
  document.querySelector('[data-action="back-results"]').addEventListener("click", guarded(back));
  document.getElementById("class-test-image").addEventListener("click", guarded(() => sendClassTest(test, "image")));
  document.getElementById("class-test-pdf").addEventListener("click", guarded(() => sendClassTest(test, "pdf")));
  document.getElementById("edit-class-test")?.addEventListener("click", () => renderClassTestForm(schoolClass, test));
  document.getElementById("delete-class-test")?.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm(`«${test.title}» natijalari o'chirilsinmi?`))) return;
      await api(`/api/class-tests/${test.id}`, { method: "DELETE" });
      showToast("🗑 Natijalar o'chirildi");
      await back();
    })
  );
}

/*
  Rahbariyat uchun: barcha sinflarning test natijalari. Sinf tanlanadi —
  o'sha sinfda qaysi o'qituvchi test natijasi kiritgan bo'lsa, hammasi ko'rinadi.
*/
async function renderSchoolResults() {
  const classes = await api("/api/schools/test-results");
  showPage(`
    ${schoolSubHeader("Test natijalari")}
    <p class="subtitle" style="margin:0 0 12px">Sinfni tanlang — undagi barcha o'qituvchilarning test natijalari chiqadi.</p>
    ${
      classes.length
        ? `<div class="class-list">
             ${classes
               .map(
                 (item) => `
                   <button type="button" class="class-row" data-results-class="${item.id}">
                     <span class="class-count"><b>${item.tests}</b><small>test</small></span>
                     <span class="class-info">
                       <b>${escapeHtml(item.name)}</b>
                       <small>${item.tests ? `O'rtacha ${item.average_percent ?? 0}% · oxirgisi ${formatDate(item.last_date)}` : "Hali natija kiritilmagan"}</small>
                     </span>
                     <span class="class-arrow">›</span>
                   </button>`
               )
               .join("")}
           </div>`
        : `<p class="subtitle">Maktabda hali sinf yo'q.</p>`
    }
  `);
  wireSchoolSubPage();
  document.querySelectorAll("[data-results-class]").forEach((item) => {
    item.addEventListener("click", guarded(() => renderSchoolClassTests(Number(item.dataset.resultsClass))));
  });
}

async function renderSchoolClassTests(classId) {
  const [schoolClass, tests] = await Promise.all([api(`/api/classes/${classId}`), api(`/api/classes/${classId}/tests`)]);
  showPage(`
    ${schoolPageHeader(`${schoolClass.name} — natijalar`, "back-school-results")}
    ${
      tests.length
        ? `<div class="panel pick-list">
             ${tests
               .map(
                 (test) => `
                   <button type="button" class="pick-item" data-class-test="${test.id}">
                     <span class="pick-title">📝 ${escapeHtml(test.title)}
                       <small>${formatDate(test.taken_on)}${test.subject ? ` · ${escapeHtml(test.subject)}` : ""} · 👤 ${escapeHtml(test.teacher_name)} · o'rtacha ${test.average_percent ?? 0}%</small>
                     </span>
                     <span>›</span>
                   </button>`
               )
               .join("")}
           </div>`
        : `<p class="subtitle">Bu sinfda hali test natijasi kiritilmagan.</p>`
    }
  `);
  document.querySelector('[data-action="back-school-results"]').addEventListener("click", guarded(renderSchoolResults));
  document.querySelectorAll("[data-class-test]").forEach((item) => {
    item.addEventListener(
      "click",
      guarded(() => renderClassTestDetail(Number(item.dataset.classTest), schoolClass, () => renderSchoolClassTests(classId)))
    );
  });
}

// Natija kiritish: test nomi, fan, sana, maksimal ball va har o'quvchining bali
function renderClassTestForm(schoolClass, existing = null) {
  const subjects = currentSchool?.my_subjects || [];
  const scoreOf = Object.fromEntries((existing?.scores || []).map((row) => [row.student_id, row.score]));
  const today = new Date().toISOString().slice(0, 10);

  showPage(`
    ${schoolPageHeader(existing ? "Natijalarni tahrirlash" : `Test natijasi — ${schoolClass.name}`, "back-results")}
    <label class="field-label" for="ct-title">Test nomi <span class="required-mark">*</span></label>
    <input class="input" id="ct-title" maxlength="200" placeholder="Masalan: 1-chorak nazorat ishi" value="${escapeHtml(existing?.title || "")}" />

    <div class="two-fields">
      <div>
        <label class="field-label" for="ct-subject">Fan</label>
        <input class="input" id="ct-subject" maxlength="100" list="ct-subjects" value="${escapeHtml(existing?.subject ?? subjects[0] ?? "")}" />
        <datalist id="ct-subjects">${schoolSubjectOptions().map((item) => `<option value="${escapeHtml(item)}"></option>`).join("")}</datalist>
      </div>
      <div>
        <label class="field-label" for="ct-date">Sana</label>
        <input class="input" id="ct-date" type="date" max="${today}" value="${existing ? String(existing.taken_on).slice(0, 10) : today}" />
      </div>
    </div>

    <label class="field-label" for="ct-max">Maksimal ball <span class="required-mark">*</span></label>
    <input class="input" id="ct-max" type="number" inputmode="decimal" min="1" max="1000" placeholder="Masalan: 30" value="${existing?.max_score ?? ""}" />

    <p class="section-label" style="margin:18px 0 6px">O'QUVCHILAR BALLI</p>
    <p class="subtitle" style="margin:0 0 8px">Testda qatnashmagan o'quvchining balini bo'sh qoldiring.</p>
    <div class="panel" style="padding:4px 0">
      ${schoolClass.students
        .map(
          (student, index) => `
            <div class="att-row score-input-row" style="cursor:default">
              <span class="att-number">${index + 1}</span>
              <span class="att-name">${escapeHtml(student.full_name)}</span>
              <input class="input score-input" type="number" inputmode="decimal" min="0" step="any" max="${existing?.max_score ?? ""}"
                     data-student="${student.id}" value="${scoreOf[student.id] ?? ""}" placeholder="—" />
            </div>`
        )
        .join("")}
    </div>
    <div class="att-save-bar">
      <button class="btn" id="save-class-test" style="margin:0">💾 Saqlash</button>
    </div>
  `);

  markUnsaved();
  document.querySelector('[data-action="back-results"]').addEventListener(
    "click",
    guarded(async () => {
      if (!(await confirmLeave())) return;
      if (existing) await renderClassTestDetail(existing.id, schoolClass);
      else await renderClass(schoolClass.id, "results");
    })
  );

  // Ball maksimaldan oshib ketmasin: yozayotgandayoq to'xtatiladi
  const maxInput = document.getElementById("ct-max");
  const limitScore = (input) => {
    const max = Number(maxInput.value);
    const value = Number(input.value.replace(",", "."));
    if (max > 0 && input.value !== "" && value > max) {
      input.value = String(max);
      input.classList.add("is-over");
      setTimeout(() => input.classList.remove("is-over"), 900);
      showToast(`Ball ${max} dan oshmaydi`);
    }
    if (input.value !== "" && value < 0) input.value = "0";
  };
  document.querySelectorAll(".score-input").forEach((input) => {
    input.addEventListener("input", () => limitScore(input));
  });
  maxInput.addEventListener("input", () => {
    document.querySelectorAll(".score-input").forEach((input) => {
      input.max = maxInput.value || "";
      limitScore(input);
    });
  });

  document.getElementById("save-class-test").addEventListener(
    "click",
    guarded(async () => {
      const title = document.getElementById("ct-title").value.trim();
      if (title.length < 2) throw new Error("Test nomini kiriting");
      const maxScore = Number(document.getElementById("ct-max").value);
      if (!maxScore || maxScore <= 0) throw new Error("Maksimal ballni kiriting");

      const scores = {};
      for (const input of document.querySelectorAll(".score-input")) {
        const raw = input.value.trim().replace(",", ".");
        if (raw === "") continue;
        const value = Number(raw);
        if (Number.isNaN(value) || value < 0 || value > maxScore) {
          input.focus();
          throw new Error(`Ball 0 dan ${maxScore} gacha bo'lishi kerak`);
        }
        scores[input.dataset.student] = value;
      }
      if (!Object.keys(scores).length) throw new Error("Kamida bitta o'quvchining balini kiriting");

      const body = {
        title,
        subject: document.getElementById("ct-subject").value.trim(),
        taken_on: document.getElementById("ct-date").value || today,
        max_score: maxScore,
        scores,
      };
      const saved = existing
        ? await api(`/api/class-tests/${existing.id}`, { method: "PUT", body })
        : await api(`/api/classes/${schoolClass.id}/tests`, { method: "POST", body });

      unsavedChanges = false;
      setExitProtection(false);
      showToast("✅ Natijalar saqlandi");
      await renderClassTestDetail(saved.id, schoolClass);
    })
  );
}

function lessonName(subject) {
  return subject ? `${subject} darsi` : "Dars";
}

/*
  Davomat o'qituvchi profilidagi fan bo'yicha olinadi — har safar tanlash
  shart emas. Bitta fan bo'lsa, u avtomatik ("Matematika darsi"); bir nechta
  bo'lsa — "Qaysi dars?" deb tanlanadi (birinchisi oldindan tanlangan).
*/
function attendanceSubjectFieldHtml(current = "") {
  const subjects = currentSchool?.my_subjects || [];
  const chosen = current || subjects[0] || "";

  if (subjects.length <= 1 && (!current || subjects.includes(current))) {
    return `
      <input type="hidden" id="attendance-subject" value="${escapeHtml(chosen)}" />
      <div class="lesson-chip">📚 ${escapeHtml(lessonName(chosen))}</div>`;
  }

  const options = subjects.includes(chosen) ? subjects : [chosen, ...subjects];
  return `
    <label class="field-label" for="attendance-subject">Qaysi dars?</label>
    <select id="attendance-subject">
      ${options.map((subject) => `<option value="${escapeHtml(subject)}" ${subject === chosen ? "selected" : ""}>${escapeHtml(lessonName(subject))}</option>`).join("")}
    </select>`;
}

// Yangi davomat uchun dars vaqti taklifi: hozirgi vaqt (5 daqiqaga
// yaxlitlab) va 45 daqiqalik dars. O'qituvchi o'zgartira oladi.
function defaultLessonTime() {
  const pad = (value) => String(value).padStart(2, "0");
  const now = new Date();
  const startMinutes = now.getHours() * 60 + Math.floor(now.getMinutes() / 5) * 5;
  const endMinutes = Math.min(startMinutes + 45, 23 * 60 + 59);
  const clock = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  return { start: clock(startMinutes), end: clock(endMinutes) };
}

/*
  Davomat oynasi. Yangi davomatda hamma oldindan "Bor"; tahrirda saqlangan
  holatlar. O'quvchi qatori bosilganda holat almashadi:
  Bor → Yo'q → Sababli → Kechikdi → Bor.
*/
function renderAttendanceForm(schoolClass, existing = null) {
  const rows = existing
    ? existing.marks.map((mark) => ({ id: mark.student_id, name: mark.name, status: mark.status }))
    : schoolClass.students.map((student) => ({
        id: student.id,
        name: student.full_name,
        // Uyda, ruxsatda yoki kasal (o'quvchi holati) — oldindan "Sababli"
        status: student.away ? "excused" : "present",
      }));

  const counts = () =>
    rows.reduce((result, row) => ({ ...result, [row.status]: (result[row.status] || 0) + 1 }), {});
  const rowsHtml = () =>
    rows
      .map(
        (row, index) => `
          <div class="att-row" data-row="${index}">
            <span class="att-avatar">${initials(row.name)}</span>
            <span class="att-name">${escapeHtml(row.name)}</span>
            <span class="att-pick" role="radiogroup" aria-label="${escapeHtml(row.name)}">${ATTENDANCE_STATES.map(
              (state) => `<button type="button" class="att-pick-btn ${state.id}${row.status === state.id ? " on" : ""}" data-status="${state.id}"
                 role="radio" aria-checked="${row.status === state.id}" aria-label="${state.label}" title="${state.label}">${ATTENDANCE_PICK_MARKS[state.id]}</button>`
            ).join("")}</span>
          </div>`
      )
      .join("");

  const timesHtml = existing
    ? `<p class="subtitle" style="margin:0">📅 ${dateLabel(existing.taken_at)}${
        existing.updated_at ? ` · ✏️ Tahrirlangan: ${formatDateTime(existing.updated_at)}` : ""
      }</p>`
    : `<p class="subtitle" style="margin:0">📅 ${dateLabel(new Date().toISOString().slice(0, 19))}</p>`;
  const lesson = existing?.lesson_start ? { start: existing.lesson_start, end: existing.lesson_end } : defaultLessonTime();

  showPage(`
    ${schoolPageHeader(existing ? "Davomatni tahrirlash" : `Davomat — ${schoolClass.name}`, "back-class")}
    ${timesHtml}
    ${attendanceSubjectFieldHtml(existing ? existing.subject : schoolClass.subject || "")}
    <div class="lesson-time">
      <label>Dars boshlandi<input type="text" class="input time-input" inputmode="numeric" maxlength="5" placeholder="08:00" autocomplete="off" id="lesson-start" value="${lesson.start}" required /></label>
      <span class="slot-times-dash">—</span>
      <label>Dars tugadi<input type="text" class="input time-input" inputmode="numeric" maxlength="5" placeholder="08:00" autocomplete="off" id="lesson-end" value="${lesson.end}" required /></label>
    </div>
    <div id="att-counts-host">${attendanceCountsHtml(counts())}</div>
    <div class="panel att-list" id="att-rows">${rowsHtml()}</div>
    ${schoolClass.is_group ? "" : `<button type="button" class="btn btn-ghost" id="att-add-student" style="margin-top:10px">➕ Ro'yxatda yo'q o'quvchini qo'shish</button>`}
    <div class="att-save-bar">
      <button class="btn" id="save-attendance-button" style="margin:0">💾 Saqlash</button>
    </div>
  `);

  markUnsaved(); // davomat saqlanmaguncha tasodifan chiqib ketishdan himoya
  document.querySelector('[data-action="back-class"]').addEventListener(
    "click",
    guarded(async () => {
      if (!(await confirmLeave())) return;
      if (existing) await renderAttendanceDetail(existing.id, schoolClass);
      else await renderClass(schoolClass.id);
    })
  );

  // Har qatorda to'rt tugma: bosilgani tanlanadi (ism bosilsa — keyingi holatga o'tadi)
  document.getElementById("att-rows").addEventListener("click", (event) => {
    const line = event.target.closest(".att-row");
    if (!line) return;
    const row = rows[Number(line.dataset.row)];
    const picked = event.target.closest("[data-status]");
    row.status = picked ? picked.dataset.status : nextAttendanceState(row.status);
    line.querySelectorAll("[data-status]").forEach((button) => {
      const on = button.dataset.status === row.status;
      button.classList.toggle("on", on);
      button.setAttribute("aria-checked", String(on));
    });
    document.getElementById("att-counts-host").innerHTML = attendanceCountsHtml(counts());
    telegram?.HapticFeedback?.selectionChanged?.();
  });

  // Ro'yxatda yo'q o'quvchi — shu yerning o'zida sinfga qo'shiladi (har qanday o'qituvchi), belgilar saqlanib qoladi
  document.getElementById("att-add-student")?.addEventListener("click", () => {
    const { sheet, close } = openSheet(`
      <h3 style="margin:0 0 6px">➕ O'quvchi qo'shish</h3>
      <p class="subtitle" style="margin:0 0 10px">«${escapeHtml(schoolClass.name)}» sinfiga qo'shiladi va davomatda «Bor» bo'lib turadi.</p>
      <input class="input" id="att-new-name" maxlength="200" placeholder="Familiya Ism" autocomplete="off" />
      <button class="btn" id="att-new-save" style="margin-top:12px">💾 Qo'shish</button>
      <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
    `);
    const input = sheet.querySelector("#att-new-name");
    setTimeout(() => input.focus(), 50);
    const save = guarded(async () => {
      const name = input.value.trim();
      if (name.length < 2) throw new Error("O'quvchining ism-familiyasini kiriting");
      const student = await postNewStudent(`/api/classes/${schoolClass.id}/students/quick`, name);
      if (!student) return;
      rows.push({ id: student.id, name: student.full_name, status: "present" });
      schoolClass.students?.push({ id: student.id, full_name: student.full_name });
      myClassesCache = null;
      document.getElementById("att-rows").innerHTML = rowsHtml();
      document.getElementById("att-counts-host").innerHTML = attendanceCountsHtml(counts());
      close();
      showToast(`✅ ${student.full_name} qo'shildi`);
    });
    sheet.querySelector("#att-new-save").addEventListener("click", save);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") save();
    });
  });

  document.getElementById("save-attendance-button").addEventListener(
    "click",
    guarded(async () => {
      const subject = document.getElementById("attendance-subject").value.trim();
      const lessonStart = document.getElementById("lesson-start").value;
      const lessonEnd = document.getElementById("lesson-end").value;
      if (!lessonStart || !lessonEnd) throw new Error("Dars qachon boshlanib, qachon tugaganini kiriting");
      if (lessonEnd <= lessonStart) throw new Error("Dars tugash vaqti boshlanish vaqtidan keyin bo'lishi kerak");

      const marks = Object.fromEntries(rows.map((row) => [row.id, row.status]));
      const body = { subject, marks, lesson_start: lessonStart, lesson_end: lessonEnd };
      const saved = existing
        ? await api(`/api/attendance/${existing.id}`, { method: "PUT", body })
        : await api(`/api/classes/${schoolClass.id}/attendance`, { method: "POST", body });

      unsavedChanges = false;
      setExitProtection(false);
      renderAttendanceShare(saved, schoolClass, { justSaved: true });
    })
  );
}

async function downloadFile(path, fileName) {
  const response = await fetch(path, { headers: authHeaders() });
  if (!response.ok) throw new Error("Faylni yuklab bo'lmadi");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = fileName;
  link.click();
}

async function sendAttendance(attendance, format) {
  if (format === "text") {
    // Matn — Telegram ichida ulashish oynasi (kanal/guruhni tanlab uzatish)
    if (telegram?.initData && telegram?.openTelegramLink) {
      const { text } = await api(`/api/attendance/${attendance.id}/text`);
      openExternalLink(`https://t.me/share/url?url=${encodeURIComponent(" ")}&text=${encodeURIComponent(text)}`);
      return;
    }
    // Ilovada nusxalash webview'da ishlamaydi — bot o'qituvchining chatiga yuboradi
    if (sendsViaBot()) {
      await api(`/api/attendance/${attendance.id}/send?format=text`, { method: "POST", body: {} });
      showToast("✅ Davomat matni bot chatiga yuborildi");
      return;
    }
    const { text } = await api(`/api/attendance/${attendance.id}/text`);
    await copyToClipboard(text, "📋 Davomat matni nusxalandi");
    return;
  }

  // Rasm va PDF — bot sizning chatingizga yuboradi, u yerdan guruhga "Uzatish" qilasiz
  if (sendsViaBot()) {
    await api(`/api/attendance/${attendance.id}/send?format=${format}`, { method: "POST", body: {} });
    showToast(`✅ ${format === "image" ? "Rasm" : "PDF"} bot chatiga yuborildi`);
  } else if (format === "image") {
    // Rasm — PDF ko'rinishining o'zi (har sahifa alohida)
    await downloadPageImages(`/api/attendance/${attendance.id}/file?format=image`, "davomat");
  } else {
    await downloadFile(`/api/attendance/${attendance.id}/file?format=${format}`, "davomat.pdf");
  }
}

function renderAttendanceShare(attendance, schoolClass, { justSaved = false } = {}) {
  showPage(`
    ${schoolPageHeader(justSaved ? "Davomat saqlandi" : "Davomatni yuborish", "back-class")}
    ${justSaved ? `<div class="result-number pop">✅</div>` : ""}
    <div class="card" style="cursor:default;display:block">
      <b>${escapeHtml(schoolClass.name)} · ${escapeHtml(lessonName(attendance.subject))}</b>
      <p class="subtitle" style="margin:4px 0 0">🕘 ${attendanceWhen(attendance)}${
        attendance.updated_at ? ` · ✏️ ${formatDateTime(attendance.updated_at)}` : ""
      }</p>
      ${attendanceCountsHtml(attendance.counts)}
    </div>
    <p class="section-label" style="margin-top:18px">QANDAY YUBORASIZ?</p>
    ${roleCard("send-image", "🖼", "RASM", "Barcha o'quvchilar — jadval ko'rinishida")}
    ${roleCard("send-text", "📝", "MATN", "Faqat yo'q, sababli va kechikkanlar")}
    ${roleCard("send-pdf", "📄", "PDF", "Barcha o'quvchilar — printerga ham qulay")}
    <button class="btn btn-ghost" id="share-later" style="margin-top:12px">Keyinroq</button>
  `);

  const back = () => renderClass(schoolClass.id);
  document.querySelector('[data-action="back-class"]').addEventListener("click", guarded(back));
  document.getElementById("share-later").addEventListener("click", guarded(back));
  [["send-image", "image"], ["send-text", "text"], ["send-pdf", "pdf"]].forEach(([action, format]) => {
    document.querySelector(`[data-action="${action}"]`).addEventListener("click", guarded(() => sendAttendance(attendance, format)));
  });
}

async function renderAttendanceDetail(attendanceId, schoolClass) {
  const attendance = await api(`/api/attendance/${attendanceId}`);
  const total = attendance.marks.length;
  // Kechikkan ham darsda bo'lgan hisoblanadi
  const attended = attendance.counts.present + attendance.counts.late;
  const rate = total ? Math.round((attended / total) * 100) : 0;

  const group = (status, title) => {
    const names = attendance.marks.filter((mark) => mark.status === status);
    if (!names.length) return "";
    const state = ATTENDANCE_STATE_BY_ID[status];
    return `
      <p class="section-label" style="margin:16px 0 6px">${state.icon} ${title} — ${names.length}</p>
      <div class="panel" style="padding:4px 0">
        ${names
          .map(
            (mark, index) => `
              <div class="att-row" style="cursor:default">
                <span class="att-number">${index + 1}</span>
                <span class="att-name">${escapeHtml(mark.name)}</span>
              </div>`
          )
          .join("")}
      </div>`;
  };

  showPage(`
    ${schoolPageHeader(`Davomat — ${schoolClass.name}`, "back-history")}
    <div class="card" style="cursor:default;display:block">
      <div class="row-between" style="align-items:flex-start">
        <div>
          <b>📚 ${escapeHtml(lessonName(attendance.subject))}</b>
          <p class="subtitle" style="margin:4px 0 0">🕘 ${attendanceWhen(attendance)}</p>
          ${attendance.teacher_name ? `<p class="subtitle" style="margin:2px 0 0">👤 O'qituvchi: <b>${escapeHtml(attendance.teacher_name)}</b></p>` : ""}
          ${attendance.updated_at ? `<p class="subtitle" style="margin:2px 0 0">✏️ Tahrirlangan: ${formatDateTime(attendance.updated_at)}</p>` : ""}
        </div>
        <div class="rate-badge-lg ${rate >= 90 ? "good" : rate >= 70 ? "mid" : "low"}">${rate}%<small>qatnashdi</small></div>
      </div>
      ${attendanceCountsHtml(attendance.counts)}
    </div>
    ${group("absent", "YO'Q")}
    ${group("excused", "SABABLI")}
    ${group("late", "KECHIKDI")}
    ${group("present", "BOR")}
    ${attendance.can_edit ? `<button class="btn" id="edit-attendance-button" style="margin-top:16px">✏️ Tahrirlash</button>` : ""}
    <button class="btn btn-ghost" id="share-attendance-button" style="margin-top:10px">📤 Yuborish</button>
    ${attendance.can_edit ? `<button class="btn btn-ghost danger-text" id="delete-attendance-button">🗑 Davomatni o'chirish</button>` : ""}
  `);

  document.querySelector('[data-action="back-history"]').addEventListener(
    "click",
    guarded(() => renderClass(schoolClass.id, "attendance"))
  );
  document.getElementById("edit-attendance-button")?.addEventListener("click", () => renderAttendanceForm(schoolClass, attendance));
  document.getElementById("share-attendance-button").addEventListener("click", () => renderAttendanceShare(attendance, schoolClass));
  document.getElementById("delete-attendance-button")?.addEventListener(
    "click",
    guarded(async () => {
      const sure = await askConfirm(
        `${attendanceWhen(attendance)} dagi davomat o'chirilsinmi? O'quvchilarning qatnashish foizidan ham olib tashlanadi.`
      );
      if (!sure) return;
      await api(`/api/attendance/${attendance.id}`, { method: "DELETE" });
      myClassesCache = null;
      showToast("🗑 Davomat o'chirildi");
      await renderClass(schoolClass.id, "attendance");
    })
  );
}

/* ---------- Xususiy maktab ---------- */

// Maktab profilida tanlanadigan fanlar (test fanlari ro'yxatidan, "Boshqa fan"siz)
function schoolSubjectOptions() {
  return SUBJECTS.filter((subject) => subject !== "Boshqa fan");
}

let cachedRegions = null;

async function loadRegions() {
  if (!cachedRegions) cachedRegions = await api("/api/regions");
  return cachedRegions;
}

function schoolPageHeader(title, action) {
  return `
    <div class="page-header">
      <button class="back-button" type="button" data-action="${action}" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">${escapeHtml(title)}</h2>
    </div>`;
}

/*
  "Xususiy maktab"ga kirish darhol bo'lsin (orqaga chiqish kabi tez).

  Ilgari har bosishda server "maktabim bormi?" deb so'ralardi va sahifa 1–2
  soniya kechikardi. Endi bu ma'lumot ilova ochilishi bilan fonda oldindan
  yuklanadi va eslab qolinadi: bosilganda sahifa shu zahoti chiziladi,
  tekshiruv esa fonda — holat o'zgargan bo'lsa (masalan, boshqa qurilmada
  qo'shilgan), sahifa jimgina yangilanadi.
*/
let schoolMembershipKnown = false;

async function prefetchSchoolData() {
  try {
    const { school } = await api("/api/schools/me");
    currentSchool = school;
    schoolMembershipKnown = true;
  } catch (_) {
    /* fonda — bo'lmasa, kirishda odatdagidek so'raladi */
  }
  loadRegions().catch(() => {}); // viloyatlar ro'yxati ham tayyor tursin
}

async function enterInstitution(kind) {
  setInstKind(kind);
  if (schoolMembershipKnown) {
    // Darhol — eslangan holat bo'yicha
    if (currentSchool) renderMySchool(currentSchool);
    else {
      renderPrivateSchoolStart();
      // Fonda tekshiramiz: boshqa joyda maktabga qo'shilgan bo'lishi mumkin
      api("/api/schools/me")
        .then(({ school }) => {
          if (school && document.querySelector('[data-action="school-register"]')) renderMySchool(school, { refresh: false });
        })
        .catch(() => {});
    }
    return;
  }

  // Birinchi marta (oldindan yuklash ulgurmagan bo'lsa)
  const { school } = await api("/api/schools/me");
  currentSchool = school;
  schoolMembershipKnown = true;
  if (school) renderMySchool(school, { refresh: false });
  else renderPrivateSchoolStart();
}

/*
  Xususiy maktab — ikki yo'l:
    🔑 Maktabga kirish — maktab allaqachon ochilgan: viloyat → maktab → kod
       (kodni admindan so'raladi, bot ikkala tomonga tushuntiradi);
    📝 Maktabni ro'yxatdan o'tkazish — viloyat → (shu viloyatdagi maktablar
       ko'rinib turadi, o'ziniki bo'lsa qo'shiladi) → tuman → maktab ochish.
*/
function renderPrivateSchoolStart() {
  showPage(`
    ${schoolPageHeader("Xususiy maktab", "back-folder")}
    <div id="own-school-return"></div>
    ${roleCard("school-register", "📝", "MAKTABNI RO'YXATDAN O'TKAZISH", "Maktabingizni platformada birinchi bo'lib oching")}
    <div class="card" style="cursor:default;margin-top:12px">
      <div class="card-icon">✉️</div>
      <div class="card-body">
        <h3 style="margin:0">O'qituvchimisiz?</h3>
        <p style="margin:4px 0 0">Maktabga faqat admin qo'shadi: u sizga taklif havolasini yuboradi — havolani bosib, kodsiz qo'shilasiz.</p>
      </div>
    </div>
  `);

  // O'zi ochgan maktabdan chiqib ketgan admin — bir bosishda qaytadi
  api("/api/schools/me")
    .then(({ owned_school: owned }) => {
      const holder = document.getElementById("own-school-return");
      if (!owned || !holder) return;
      holder.innerHTML = roleCard("own-school", "🏫", "MAKTABIMGA QAYTISH", `«${escapeHtml(owned.name)}» — siz ochgan maktab`);
      holder.querySelector('[data-action="own-school"]').addEventListener(
        "click",
        guarded(() => renderOwnSchoolReturn(owned, renderPrivateSchoolStart))
      );
    })
    .catch(() => {});

  document.querySelector('[data-action="back-folder"]').addEventListener("click", renderSchoolFolder);
  document.querySelector('[data-action="school-register"]').addEventListener("click", guarded(() => renderCreateSchool()));
}

/*
  Viloyat va tuman — ikkita ochiluvchi ro'yxat (select). Tuman ro'yxati faqat
  viloyat tanlangach ochiladi va faqat o'sha viloyatning tumanlarini ko'rsatadi.
  Oxirgi tanlov eslab qolinadi: orqaga qaytilganda qayta tanlash shart emas.
*/
let lastSchoolPlace = { region: "", district: "" };

function locationSelectsHtml({ allDistricts = false } = {}) {
  return `
    <label class="field-label" for="place-region">Viloyat</label>
    <select id="place-region"><option value="">Viloyatni tanlang</option></select>
    <label class="field-label" for="place-district">Tuman / shahar</label>
    <select id="place-district" disabled>
      <option value="">${allDistricts ? "Barcha tumanlar" : "Avval viloyatni tanlang"}</option>
    </select>`;
}

async function wireLocationSelects({ allDistricts = false, onChange }) {
  const regions = await loadRegions();
  const regionSelect = document.getElementById("place-region");
  const districtSelect = document.getElementById("place-district");

  regionSelect.insertAdjacentHTML(
    "beforeend",
    regions.map((region) => `<option value="${escapeHtml(region.name)}">${escapeHtml(region.name)}</option>`).join("")
  );

  const fillDistricts = (keepDistrict = "") => {
    const region = regions.find((item) => item.name === regionSelect.value);
    const placeholder = region ? (allDistricts ? "Barcha tumanlar" : "Tumanni tanlang") : "Avval viloyatni tanlang";
    districtSelect.innerHTML =
      `<option value="">${placeholder}</option>` +
      (region ? region.districts.map((d) => `<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`).join("") : "");
    districtSelect.disabled = !region;
    if (keepDistrict && region?.districts.includes(keepDistrict)) districtSelect.value = keepDistrict;
  };

  const notify = () => {
    lastSchoolPlace = { region: regionSelect.value, district: districtSelect.value };
    onChange?.(lastSchoolPlace);
  };

  regionSelect.addEventListener("change", () => {
    fillDistricts();
    notify();
  });
  districtSelect.addEventListener("change", notify);

  // Oldingi tanlovni tiklash
  if (lastSchoolPlace.region && regions.some((region) => region.name === lastSchoolPlace.region)) {
    regionSelect.value = lastSchoolPlace.region;
    fillDistricts(lastSchoolPlace.district);
  }
  notify();
}

// Admin tasdiqlagan (haqiqiy) muassasa belgisi — Telegram'dagidek ko'k to'lqinsimon nishon va oq galochka.
// Animatsiya (style.css → .verified-badge): paydo bo'lganda "sakrab" chiqadi va galochka chiziladi,
// so'ng nishon sekin aylanib turadi (galochka tik qoladi). "Kamroq harakat" sozlamasida — animatsiyasiz.
const VERIFIED_SEAL_PATH = "M12.00 0.93 L12.57 1.06 L13.11 1.42 L13.60 1.93 L14.03 2.45 L14.45 2.87 L14.88 3.12 L15.39 3.18 L15.97 3.08 L16.63 2.91 L17.32 2.79 L17.96 2.82 L18.51 3.05 L18.89 3.49 L19.12 4.10 L19.21 4.79 L19.26 5.46 L19.34 6.05 L19.55 6.51 L19.92 6.85 L20.46 7.12 L21.09 7.37 L21.71 7.67 L22.22 8.08 L22.53 8.58 L22.58 9.17 L22.40 9.79 L22.07 10.40 L21.71 10.98 L21.44 11.51 L21.33 12.00 L21.44 12.49 L21.71 13.02 L22.07 13.60 L22.40 14.21 L22.58 14.83 L22.53 15.42 L22.22 15.92 L21.71 16.33 L21.09 16.63 L20.46 16.88 L19.92 17.15 L19.55 17.49 L19.34 17.95 L19.26 18.54 L19.21 19.21 L19.12 19.90 L18.89 20.51 L18.51 20.95 L17.96 21.18 L17.32 21.21 L16.63 21.09 L15.97 20.92 L15.39 20.82 L14.88 20.88 L14.45 21.13 L14.03 21.55 L13.60 22.07 L13.11 22.58 L12.57 22.94 L12.00 23.07 L11.43 22.94 L10.89 22.58 L10.40 22.07 L9.97 21.55 L9.55 21.13 L9.12 20.88 L8.61 20.82 L8.03 20.92 L7.37 21.09 L6.68 21.21 L6.04 21.18 L5.49 20.95 L5.11 20.51 L4.88 19.90 L4.79 19.21 L4.74 18.54 L4.66 17.95 L4.45 17.49 L4.08 17.15 L3.54 16.88 L2.91 16.63 L2.29 16.33 L1.78 15.92 L1.47 15.42 L1.42 14.83 L1.60 14.21 L1.93 13.60 L2.29 13.02 L2.56 12.49 L2.67 12.00 L2.56 11.51 L2.29 10.98 L1.93 10.40 L1.60 9.79 L1.42 9.17 L1.47 8.58 L1.78 8.08 L2.29 7.67 L2.91 7.37 L3.54 7.12 L4.08 6.85 L4.45 6.51 L4.66 6.05 L4.74 5.46 L4.79 4.79 L4.88 4.10 L5.11 3.49 L5.49 3.05 L6.04 2.82 L6.68 2.79 L7.37 2.91 L8.03 3.08 L8.61 3.18 L9.12 3.12 L9.55 2.87 L9.97 2.45 L10.40 1.93 L10.89 1.42 L11.43 1.06Z";
const VERIFIED_BADGE = `<span class="verified-badge" role="img" aria-label="Tasdiqlangan muassasa" title="Tasdiqlangan muassasa"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="verified-badge-seal" d="${VERIFIED_SEAL_PATH}"/><path class="verified-badge-check" d="M7.6 12.3l3 3 5.9-6.2"/></svg></span>`;

/*
  Tasdiqlanmagan muassasa rahbariyatiga — bo'yalmagan, uzuq chiziqli "bo'sh" belgi va uni bosayotgan
  kursor animatsiyasi (sotib olishga undaydi). Bosilsa — sotib olish oynasi (Payme). Narx admin panelda.
*/
function verifyPromoBadgeHtml() {
  return `<button type="button" class="verify-promo" data-verify-buy aria-label="Tasdiq belgisini olish"
      title="✓ Tasdiq belgisini olish"><svg viewBox="0 0 24 24" aria-hidden="true">
      <path class="verify-promo-seal" d="${VERIFIED_SEAL_PATH}"/><path class="verify-promo-check" d="M7.6 12.3l3 3 5.9-6.2"/></svg>
      <span class="verify-promo-cursor" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 3.5a1.5 1.5 0 0 1 3 0V11l.6-.1a1.5 1.5 0 0 1 2.4.9l.1.3.5-.1a1.5 1.5 0 0 1 2 1l.5-.1a1.5 1.5 0 0 1 1.9 1.4V17a6 6 0 0 1-6 6h-1.3a6 6 0 0 1-4.6-2.2L4.4 16.3a1.6 1.6 0 0 1 2.3-2.2L9 16V3.5Z"/></svg></span>
    </button>`;
}

// Muassasa nomi yonidagi belgi: tasdiqlangan — ko'k ✓; sotib olsa bo'ladigan rahbariyatga — bo'sh belgi
function schoolNameBadgeHtml(school) {
  if (school?.verified) return VERIFIED_BADGE;
  return school?.verify_price > 0 ? verifyPromoBadgeHtml() : "";
}

function wireVerifyPromo(school, onDone) {
  document.querySelectorAll("[data-verify-buy]").forEach((button) =>
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      openVerifyPurchaseSheet(school, onDone);
    })
  );
}

function openVerifyPurchaseSheet(school, onDone) {
  const { sheet, close } = openSheet(`
    <div style="text-align:center">
      <div style="font-size:52px;line-height:1;margin:4px 0 10px">${VERIFIED_BADGE}</div>
      <h3 style="margin:0 0 6px">Tasdiq belgisini oling</h3>
      <p class="subtitle" style="margin:0 0 12px">«${escapeHtml(school.name)}» nomi yonida ko'k ✓ belgisi chiqadi.</p>
    </div>
    <div class="panel" style="padding:10px 14px">
      <p style="margin:4px 0">✅ Ota-onalar va o'qituvchilar haqiqiy muassasa ekanini darhol ko'radi</p>
      <p style="margin:4px 0">🔝 Qidiruvda muassasangiz eng tepada turadi — o'qituvchilar oson topadi</p>
      <p style="margin:4px 0">🛡 Nomi o'xshash soxta muassasalardan ajralib turasiz</p>
    </div>
    <div class="row-between" style="margin:14px 2px 0">
      <span>Narxi (bir martalik)</span>
      <b style="font-size:20px;color:var(--color-primary)">${formatNumber(school.verify_price)} so'm</b>
    </div>
    <button class="btn" id="verify-pay" style="margin-top:12px">💳 Payme orqali to'lash</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Keyinroq</button>
  `);
  sheet.querySelector("#verify-pay").addEventListener(
    "click",
    guarded(async () => {
      const order = await api(`/api/schools/${school.id}/verify-purchase`, { method: "POST", body: {} });
      openExternalLink(order.checkout_url);
      close();
      showToast("💳 Payme sahifasi ochildi — to'lov o'tishi bilan ✓ belgisi o'zi qo'yiladi");
      onDone?.();
    })
  );
}

function schoolListHtml(schools, emptyText) {
  if (!schools.length) return `<p class="subtitle" style="margin:8px 0 0">${emptyText}</p>`;
  const badge = (school) => (school.verified ? VERIFIED_BADGE : "");
  const hint = schools.some((school) => school.verified)
    ? `<p class="subtitle" style="margin:6px 0 0;font-size:12px">${VERIFIED_BADGE} — haqiqiyligi tasdiqlangan muassasa</p>`
    : "";
  // Faqat nomi va tumani — o'qituvchi/o'quvchi soni ko'rsatilmaydi, begona maktabga kirib bo'lmaydi
  return `
    <div class="panel pick-list">
      ${schools
        .map((school, index) =>
          school.is_mine
            ? `<button type="button" class="pick-item" data-school-index="${index}">
                 <span class="pick-title">🏫 ${escapeHtml(school.name)}${badge(school)}
                   <small>📍 ${escapeHtml(school.district)} · 👑 sizning maktabingiz</small>
                 </span>
                 <span>›</span>
               </button>`
            : `<div class="pick-item" style="cursor:default">
                 <span class="pick-title">🏫 ${escapeHtml(school.name)}${badge(school)}
                   <small>📍 ${escapeHtml(school.district)}</small>
                 </span>
               </div>`
        )
        .join("")}
    </div>${hint}`;
}

async function fetchSchools(regionName, district = "") {
  const query = `region=${encodeURIComponent(regionName)}${district ? `&district=${encodeURIComponent(district)}` : ""}`;
  return api(`/api/schools?${query}`);
}

/*
  Tanlangan joydagi maktablar ro'yxatini yangilaydi. Tez-tez almashtirilsa,
  faqat oxirgi so'rov natijasi ko'rsatiladi (eski javob ustiga yozib qo'ymasin).
*/
let schoolListRequest = 0;

async function showSchoolsFor(place, container, { emptyText, onPick }) {
  const requestId = ++schoolListRequest;
  if (!place.region) {
    container.innerHTML = "";
    return;
  }

  container.innerHTML = `<p class="subtitle" style="margin:8px 0 0">⏳ Yuklanmoqda...</p>`;
  let schools;
  try {
    schools = await fetchSchools(place.region, place.district);
  } catch (error) {
    if (requestId === schoolListRequest) container.innerHTML = `<p class="subtitle">${escapeHtml(error.message)}</p>`;
    return;
  }
  if (requestId !== schoolListRequest || !container.isConnected) return;

  container.innerHTML = schoolListHtml(schools, emptyText);
  container.querySelectorAll("[data-school-index]").forEach((item) => {
    item.addEventListener("click", guarded(() => onPick(schools[Number(item.dataset.schoolIndex)])));
  });
}

/*
  O'qituvchi fanlari — ixcham ochiluvchi ro'yxat(lar).

  Fan majburiy — har bir o'qituvchi kamida bitta fanni tanlaydi. Bir nechta fandan dars beradigan
  "＋ Yana fan qo'shish" bilan yana bitta ro'yxat qo'shadi. Ro'yxatda yo'q fan
  uchun "Boshqa fan..." tanlansa, nomini yozadigan maydon chiqadi.
*/
const NOT_SUBJECT_TEACHER = "__not_teacher__";
const OTHER_SUBJECT = "__other__";

function subjectSelectRowHtml(value = "", isFirst = false) {
  const known = schoolSubjectOptions();
  const isCustom = value && value !== NOT_SUBJECT_TEACHER && !known.includes(value);

  return `
    <div class="subject-row">
      <div class="subject-row-main">
        <select class="subject-select">
          <option value="">Fanni tanlang</option>
          ${known.map((subject) => `<option value="${escapeHtml(subject)}" ${subject === value ? "selected" : ""}>${escapeHtml(subject)}</option>`).join("")}
          <option value="${OTHER_SUBJECT}" ${isCustom ? "selected" : ""}>Boshqa fan...</option>
        </select>
        ${isFirst ? "" : `<button type="button" class="subject-remove" aria-label="Olib tashlash">✕</button>`}
      </div>
      <input class="input subject-custom" placeholder="Fan nomini yozing" value="${isCustom ? escapeHtml(value) : ""}"
             ${isCustom ? "" : "hidden"} />
    </div>`;
}

// `selected` — profildagi fanlar; bo'sh ro'yxat va `notTeacher` — "fan o'qituvchisi emas"
function subjectChipsHtml(selected = []) {
  // Fan majburiy: har bir o'qituvchi kamida bitta fanni tanlaydi
  const values = selected.length ? selected : [""];
  const notTeacher = false;
  return `
    <div id="subject-selects">
      ${values.map((value, index) => subjectSelectRowHtml(value, index === 0)).join("")}
    </div>
    <button type="button" class="btn btn-ghost" id="add-subject-button" style="margin:6px 0 0"
            ${notTeacher ? "hidden" : ""}>＋ Yana fan qo'shish</button>`;
}

function wireSubjectChips() {
  const container = document.getElementById("subject-selects");
  const addButton = document.getElementById("add-subject-button");

  const refresh = () => {
    const rows = [...container.querySelectorAll(".subject-row")];
    const notTeacher = rows[0]?.querySelector(".subject-select").value === NOT_SUBJECT_TEACHER;
    // "Fan o'qituvchisi emasman" tanlansa — boshqa fanlar kerak emas
    rows.slice(1).forEach((row) => (row.hidden = notTeacher));
    addButton.hidden = notTeacher;
    rows.forEach((row) => {
      const custom = row.querySelector(".subject-custom");
      custom.hidden = row.querySelector(".subject-select").value !== OTHER_SUBJECT;
    });
  };

  container.addEventListener("change", (event) => {
    if (event.target.classList.contains("subject-select")) {
      refresh();
      if (event.target.value === OTHER_SUBJECT) event.target.closest(".subject-row").querySelector(".subject-custom").focus();
    }
  });
  container.addEventListener("click", (event) => {
    const remove = event.target.closest(".subject-remove");
    if (remove) {
      remove.closest(".subject-row").remove();
      markUnsaved();
    }
  });
  addButton.addEventListener("click", () => {
    container.insertAdjacentHTML("beforeend", subjectSelectRowHtml());
    markUnsaved();
  });

  refresh();
}

function isNotSubjectTeacher() {
  return document.querySelector("#subject-selects .subject-select")?.value === NOT_SUBJECT_TEACHER;
}

function readSelectedSubjects() {
  if (isNotSubjectTeacher()) return [];

  const subjects = [];
  document.querySelectorAll("#subject-selects .subject-row").forEach((row) => {
    const choice = row.querySelector(".subject-select").value;
    const value = choice === OTHER_SUBJECT ? row.querySelector(".subject-custom").value.trim().replace(/\s+/g, " ") : choice;
    if (value && !subjects.some((item) => item.toLowerCase() === value.toLowerCase())) subjects.push(value);
  });
  return subjects;
}

// Saqlashdan oldin: kamida bitta fan tanlangan bo'lsin (majburiy)
function readSubjectsOrThrow() {
  const subjects = readSelectedSubjects();
  if (!subjects.length) {
    throw new Error("Qaysi fandan dars berishingizni tanlang — bu majburiy");
  }
  return subjects;
}

async function profileNameFieldsHtml() {
  const me = await api("/api/me");
  const [first = "", ...rest] = String(me.full_name || "").split(" ");
  return `
    <label class="field-label" for="profile-first-name">Ismingiz</label>
    <input class="input" id="profile-first-name" placeholder="Ism" value="${escapeHtml(first)}" />
    <label class="field-label" for="profile-last-name">Familiyangiz</label>
    <input class="input" id="profile-last-name" placeholder="Familiya" value="${escapeHtml(rest.join(" "))}" />`;
}

/*
  Telefon raqam — har bir xodim uchun majburiy (rahbariyat ko'radi).
  Telegram'dan bitta bosishda olish ham mumkin.
*/
function phoneFieldHtml(value = "", { birthDate = "" } = {}) {
  return `
    <label class="field-label" for="profile-phone">Telefon raqamingiz <span class="required-mark">*</span></label>
    <div class="phone-field">
      <input class="input" id="profile-phone" type="tel" inputmode="tel" placeholder="+998 90 123 45 67"
             value="${escapeHtml(value ? formatPhone(value) : "+998 ")}" />
      ${telegram?.initData && telegram?.requestContact ? `<button type="button" class="share-pill" id="phone-from-telegram">📱 Telegram'dan</button>` : ""}
    </div>

    <label class="field-label" for="profile-birth-date">Tug'ilgan sanangiz <span class="required-mark">*</span></label>
    <input class="input" id="profile-birth-date" type="date" min="1930-01-01" max="${new Date().toISOString().slice(0, 10)}"
           value="${escapeHtml(birthDate || "")}" />
    <p class="subtitle" style="margin:4px 0 0">🔒 Telefon va tug'ilgan sanani faqat maktab rahbariyati ko'radi.</p>`;
}

// Telefon va tug'ilgan sana — formadan o'qib, tekshiradi
function readStaffFieldsOrThrow() {
  const phone = readPhoneOrThrow();
  const birthDate = document.getElementById("profile-birth-date")?.value || "";
  if (!birthDate) throw new Error("Tug'ilgan sanangizni kiriting");
  return { phone, birth_date: birthDate };
}

// "+998 " o'chirib yuborilsa — qaytadan qo'yiladi
// Kursor oxirga qo'yiladi — raqam "+998" dan keyin yoziladi
document.addEventListener("focusin", (event) => {
  const input = event.target;
  if (input.id !== "profile-phone") return;
  if (!input.value.trim()) input.value = "+998 ";
  setTimeout(() => input.setSelectionRange(input.value.length, input.value.length), 0);
});

function formatPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length !== 12) return phone || "";
  return `+${digits.slice(0, 3)} ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8, 10)} ${digits.slice(10)}`;
}

function readPhoneOrThrow() {
  let digits = (document.getElementById("profile-phone")?.value || "").replace(/\D/g, "");
  if (digits.length === 9) digits = `998${digits}`;
  if (digits.length !== 12 || !digits.startsWith("998")) {
    throw new Error("Telefon raqamingizni to'g'ri kiriting (masalan +998 90 123 45 67)");
  }
  return `+${digits}`;
}

// "📱 Telegram'dan" — foydalanuvchi ruxsat bersa, raqam o'zi yoziladi
document.addEventListener("click", (event) => {
  if (!event.target.closest("#phone-from-telegram")) return;
  telegram.requestContact((shared, response) => {
    const phone = response?.responseUnsafe?.contact?.phone_number;
    const input = document.getElementById("profile-phone");
    if (shared && phone && input) {
      input.value = formatPhone(phone.startsWith("+") ? phone : `+${phone}`);
      markUnsaved();
    } else if (!shared) {
      showToast("Raqamni qo'lda yozing");
    }
  });
});

async function saveProfileName() {
  const firstName = document.getElementById("profile-first-name").value.trim();
  const lastName = document.getElementById("profile-last-name").value.trim();
  if (firstName.length < 2 || lastName.length < 2) throw new Error("Ism va familiyangizni to'liq kiriting");
  const result = await api("/api/me/name", { method: "POST", body: { first_name: firstName, last_name: lastName } });
  if (homeSnapshot) homeSnapshot.full_name = result.full_name;
}

function protectSchoolForm() {
  const page = appElement.querySelector(".page");
  page.addEventListener("input", markUnsaved);
  page.addEventListener("change", markUnsaved);
}

// 📝 Maktabni ro'yxatdan o'tkazish — hammasi bitta formada
async function renderCreateSchool() {
  const nameFields = await profileNameFieldsHtml();

  showPage(`
    ${schoolPageHeader("Maktabni ro'yxatdan o'tkazish", "back-start")}
    ${locationSelectsHtml()}
    <div id="existing-schools"></div>

    <label class="field-label" for="school-name-input">Maktab nomi</label>
    <input class="input" id="school-name-input" placeholder="${
      { school: "Masalan: Kelajak xususiy maktabi", course: "Masalan: Kelajak o'quv markazi", club: "Masalan: Yosh iste'dodlar to'garagi" }[instKind]
    }" data-raw />

    <p class="section-label" style="margin-top:18px">MAKTAB ADMINI</p>
    <p class="subtitle" style="margin:0 0 6px">
      Maktabni ochgan kishi — maktab admini. Admin sinflar yaratadi, ularga kurator tayinlaydi
      va o'qituvchilarni boshqaradi.
    </p>
    ${nameFields}
    ${phoneFieldHtml()}

    <button class="btn" id="create-school-button" style="margin-top:18px">🏫 Maktabni ochish</button>
  `);

  protectSchoolForm();
  document.querySelector('[data-action="back-start"]').addEventListener(
    "click",
    guarded(async () => {
      if (await confirmLeave()) renderPrivateSchoolStart();
    })
  );

  // Viloyat tanlanishi bilan shu yerda ochilgan maktablar ko'rinadi (faqat nomi) —
  // maktab bor bo'lsa, yangisi ochilmaydi; o'qituvchi faqat taklif havolasi bilan qo'shiladi.
  const existing = document.getElementById("existing-schools");
  await wireLocationSelects({
    onChange: async (place) => {
      if (!place.region) {
        existing.innerHTML = "";
        return;
      }
      existing.innerHTML = `
        <p class="section-label" style="margin-top:16px">${place.district ? "BU TUMANDA" : "BU VILOYATDA"} OCHILGAN MAKTABLAR</p>
        <div id="existing-list"></div>
        <p class="subtitle" style="margin:6px 0 0">Maktabingiz ro'yxatda bo'lsa — yangisini ochmang: maktab adminidan taklif havolasini so'rang.</p>`;
      await showSchoolsFor(place, document.getElementById("existing-list"), {
        emptyText: "Hali maktab ochilmagan — birinchi bo'lib oching!",
        // Bosiladigani faqat o'z maktabi — unga qaytish
        onPick: async (school) => {
          if (school.is_mine && (await confirmLeave())) renderOwnSchoolReturn(school, renderCreateSchool);
        },
      });
    },
  });

  document.getElementById("create-school-button").addEventListener(
    "click",
    guarded(async () => {
      const region = document.getElementById("place-region").value;
      const district = document.getElementById("place-district").value;
      if (!region) throw new Error("Viloyatni tanlang");
      if (!district) throw new Error("Tumanni tanlang");
      const name = document.getElementById("school-name-input").value.trim();
      if (name.length < 2) throw new Error("Maktab nomini kiriting");
      const staff = readStaffFieldsOrThrow();
      await saveProfileName();
      const { school } = await api("/api/schools", {
        method: "POST",
        body: { region, district, name, subjects: [], ...staff },
      });

      showToast(`✅ Maktab ochildi! Kodi: ${school.code}`);
      renderMySchool(school);
    })
  );
}

// O'z maktabi (admin) — kod kerak emas, bir bosishda kiradi
function renderOwnSchoolReturn(school, onBack) {
  showPage(`
    ${schoolPageHeader("Maktabimga kirish", "back-join")}
    <div class="card" style="cursor:default">
      <div class="card-icon">🏫</div>
      <div class="card-body">
        <h3 style="margin:0">${escapeHtml(school.name)}</h3>
        <p class="subtitle" style="margin:4px 0 0">📍 ${escapeHtml(school.region)}, ${escapeHtml(school.district)}</p>
        <p style="margin:8px 0 0">👑 Bu sizning maktabingiz — siz uning adminisiz. Kod kerak emas.</p>
      </div>
    </div>
    <button class="btn" id="return-own-school" style="margin-top:16px">🏫 Maktabimga kirish</button>
  `);

  document.querySelector('[data-action="back-join"]').addEventListener("click", guarded(onBack));
  document.getElementById("return-own-school").addEventListener(
    "click",
    guarded(async () => {
      const { school: joined } = await api(`/api/schools/${school.id}/return`, { method: "POST", body: {} });
      showToast(`✅ «${joined.name}» — xush kelibsiz!`);
      renderMySchool(joined);
    })
  );
}

/*
  Maktabga qo'shilish — FAQAT taklif havolasi orqali (t.me/bot?start=school_KOD).
  Kod havoladan keladi va qo'lda yozilmaydi; ro'yxatdan maktab tanlab kirib bo'lmaydi.
*/
async function renderJoinSchool({ onBack = renderPrivateSchoolStart, prefillCode = "" } = {}) {
  const inviteCode = String(prefillCode || "").trim().toUpperCase();
  if (!inviteCode) {
    showToast("Maktabga faqat admin yuborgan taklif havolasi orqali qo'shilasiz");
    await renderPrivateSchoolStart();
    return;
  }
  const found = await api("/api/schools/lookup", { method: "POST", body: { code: inviteCode } }).catch(() => null);
  if (!found?.school) {
    showToast("Taklif havolasi eskirgan yoki noto'g'ri — admindan yangisini so'rang");
    await renderPrivateSchoolStart();
    return;
  }
  const target = found.school;
  const nameFields = await profileNameFieldsHtml();

  showPage(`
    ${schoolPageHeader("Maktabga qo'shilish", "back-join")}
    <div class="card" style="cursor:default">
      <div class="card-body" style="width:100%">
        <h3 style="margin:0">🏫 ${escapeHtml(target.name)}</h3>
        ${target.region ? `<p class="subtitle" style="margin:4px 0 0">📍 ${escapeHtml(target.region)}${target.district ? `, ${escapeHtml(target.district)}` : ""}</p>` : ""}
        <p class="subtitle" style="margin:8px 0 0">Siz shu maktabga taklif havolasi orqali qo'shilyapsiz.</p>
      </div>
    </div>
    <input type="hidden" id="school-code-input" value="${escapeHtml(inviteCode)}" />

    <p class="section-label" style="margin-top:18px">SIZNING PROFILINGIZ</p>
    ${nameFields}
    ${phoneFieldHtml()}

    <label class="field-label">Siz sinf kuratorimisiz (sinf rahbari)?</label>
    <div class="choice-toggle" id="curator-toggle">
      <button type="button" data-curator="no" class="active">Yo'q</button>
      <button type="button" data-curator="yes">Ha, kuratorman</button>
    </div>
    <div id="curator-class-box" hidden>
      <label class="field-label" for="curator-class-select">Qaysi sinfning kuratorisiz? <span class="required-mark">*</span></label>
      <div id="curator-class-holder"><p class="subtitle" style="margin:4px 0 0">Avval maktab kodini kiriting.</p></div>
    </div>

    <label class="field-label" id="subject-label">Qaysi fanlardan dars berasiz? <span class="required-mark">*</span></label>
    ${subjectChipsHtml()}

    <button class="btn" id="join-school-button" style="margin-top:18px">🔑 Maktabga qo'shilish</button>
  `);

  protectSchoolForm();
  wireSubjectChips();

  // "Kuratormisiz?" — Ha: o'z sinfini tanlaydi (fan ixtiyoriy); Yo'q: fan majburiy
  let isCurator = false;
  let loadedFor = "";
  const codeInput = document.getElementById("school-code-input");
  const classBox = document.getElementById("curator-class-box");
  const classHolder = document.getElementById("curator-class-holder");
  const subjectLabel = document.getElementById("subject-label");

  const loadOpenClasses = async () => {
    const code = codeInput.value.trim().toUpperCase();
    if (code.length < 6) {
      classHolder.innerHTML = `<p class="subtitle" style="margin:4px 0 0">Avval maktab kodini kiriting.</p>`;
      loadedFor = "";
      return;
    }
    if (code === loadedFor) return;
    loadedFor = code;
    classHolder.innerHTML = `<p class="subtitle" style="margin:4px 0 0">⏳ Sinflar yuklanmoqda...</p>`;
    try {
      const result = await api("/api/schools/lookup", {
        method: "POST",
        body: { code, school_id: target.id },
      });
      classHolder.innerHTML = result.open_classes.length
        ? `<select id="curator-class-select">
             <option value="">Sinfni tanlang</option>
             ${result.open_classes.map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join("")}
           </select>`
        : `<p class="subtitle" style="margin:4px 0 0">«${escapeHtml(result.school.name)}» maktabida kuratorsiz sinf yo'q — admin sinfingizni yaratgach, sizni kurator qilib tayinlaydi.</p>`;
    } catch (error) {
      loadedFor = "";
      classHolder.innerHTML = `<p class="subtitle" style="margin:4px 0 0;color:#d93636">${escapeHtml(error.message)}</p>`;
    }
  };

  document.getElementById("curator-toggle").addEventListener("click", (event) => {
    const button = event.target.closest("[data-curator]");
    if (!button) return;
    isCurator = button.dataset.curator === "yes";
    document.querySelectorAll("#curator-toggle [data-curator]").forEach((item) => item.classList.toggle("active", item === button));
    classBox.hidden = !isCurator;
    subjectLabel.innerHTML = isCurator
      ? "Qaysi fanlardan dars berasiz? (ixtiyoriy)"
      : 'Qaysi fanlardan dars berasiz? <span class="required-mark">*</span>';
    if (isCurator) loadOpenClasses();
  });
  document.querySelector('[data-action="back-join"]').addEventListener(
    "click",
    guarded(async () => {
      if (await confirmLeave()) await onBack();
    })
  );

  document.getElementById("join-school-button").addEventListener(
    "click",
    guarded(async () => {
      const code = document.getElementById("school-code-input").value.trim().toUpperCase();
      if (code.length < 4) throw new Error("Maktab kodini kiriting");
      const subjects = isCurator ? readSelectedSubjects() : readSubjectsOrThrow();
      const classSelect = document.getElementById("curator-class-select");
      const curatorClassId = isCurator && classSelect ? Number(classSelect.value) || null : null;
      if (isCurator && classSelect && !curatorClassId) throw new Error("Qaysi sinfning kuratori ekaningizni tanlang");
      const staff = readStaffFieldsOrThrow();

      const confirmed = await askConfirm(
        "Maktabga qo'shilasizmi? Siz shu maktabda qolasiz — chiqish uchun ham maktab kodi kerak bo'ladi."
      );
      if (!confirmed) return;

      await saveProfileName();
      const { school } = await api("/api/schools/join", {
        method: "POST",
        body: { code, subjects, ...staff, school_id: target.id, is_curator: isCurator, curator_class_id: curatorClassId },
      });
      showToast(`✅ "${school.name}" maktabiga qo'shildingiz`);
      renderMySchool(school);
    })
  );
}

function subjectsText(subjects) {
  return subjects.length ? subjects.map(escapeHtml).join(", ") : "⚠️ Fan kiritilmagan";
}

const POSITION_BADGES = {
  director: `<span class="badge badge-blue">🎓 Direktor</span>`,
  deputy: `<span class="badge badge-blue">🎖 Zam direktor</span>`,
  accountant: `<span class="badge badge-blue">💰 Moliyachi</span>`,
  commandant: `<span class="badge badge-blue">🏠 Komendant</span>`,
};

function roleBadge(role, position = null) {
  if (role === "owner") return `<span class="badge badge-purple">👑 Admin</span>`;
  return POSITION_BADGES[position] || "";
}

// Maktabni ochgan admin — lavozim tayinlaydi, fani so'ralmaydi
function isOwner(school) {
  return school?.my_role === "owner";
}

// Rahbariyat (admin, direktor, zam direktor) — sinf yaratadi, o'qituvchi qo'shadi
function isLeader(school) {
  return Boolean(school?.is_leader);
}

function avatarLetter(name) {
  return escapeHtml((name || "?").trim().charAt(0).toUpperCase());
}

// Xodim rasmi (Telegram profil rasmi) yoki bosh harfi
function memberAvatarHtml(member, size = 38) {
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px`;
  if (member?.photo_url) {
    return `<div class="member-avatar" style="${style}"><img src="${escapeHtml(member.photo_url)}" alt="" loading="lazy"
              onerror="this.replaceWith(document.createTextNode('${avatarLetter(member.name)}'))" /></div>`;
  }
  return `<div class="member-avatar" style="${style}">${avatarLetter(member?.name)}</div>`;
}

/* ---------- Maktab bo'limi: pastki menyu (Maktab · Profil) ---------- */

/*
  O'qituvchilar va sinflar — Maktab ekranidagi bo'limlar orqali, oddiy
  (menyusiz) ekranlarda ochiladi.
*/
const SCHOOL_TABS = [
  { id: "school", icon: svgIcon("school"), label: "Maktab" },
  { id: "profile", icon: svgIcon("user"), label: "Profil" },
];

// Oxirgi yuklangan maktab — tablar orasida darhol almashish uchun
let currentSchool = null;

function showSchoolNav(activeTab) {
  // O'qituvchi bo'limidagi menyu kabi: sahifadan tashqarida turadi va qayta chizilmaydi
  let host = document.getElementById("school-nav-host");

  if (!host) {
    host = document.createElement("div");
    host.id = "school-nav-host";
    host.className = "bottom-nav";
    host.innerHTML = SCHOOL_TABS.map(
      (tab) => `
        <button class="nav-item" type="button" data-school-nav="${tab.id}">
          <span class="nav-icon">${tab.icon}</span>
          <span>${tab.label}</span>
        </button>`
    ).join("");
    document.body.appendChild(host);

    host.addEventListener("click", (event) => {
      const button = event.target.closest("[data-school-nav]");
      if (!button || button.classList.contains("active") || !currentSchool) return;
      openSchoolTab(button.dataset.schoolNav);
    });
  }

  host.hidden = false;
  host.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.schoolNav === activeTab);
  });
}

function openSchoolTab(tab) {
  if (tab === "teachers") renderSchoolTeachers(currentSchool);
  else if (tab === "classes-mine") renderSchoolClasses(currentSchool, "mine");
  else if (tab === "classes-all") renderSchoolClasses(currentSchool, "all");
  else if (tab === "groups") renderSchoolGroups(currentSchool);
  else if (tab === "unassigned") renderUnassigned(currentSchool);
  else if (tab === "profile") renderSchoolProfile(currentSchool);
  else renderMySchool(currentSchool);
}

/*
  Tab darhol eslangan ma'lumot bilan chiziladi, keyin maktab fonda qayta
  so'raladi (yangi o'qituvchi qo'shilgan bo'lishi mumkin). O'zgargan bo'lsa
  va foydalanuvchi hali shu tabda bo'lsa — jimgina yangilanadi.
*/
async function refreshSchoolInBackground(tab) {
  try {
    const { school } = await api("/api/schools/me");
    if (!school) return;
    const changed = JSON.stringify(school) !== JSON.stringify(currentSchool);
    currentSchool = school;
    const stillHere = document.querySelector(`[data-school-tab="${tab}"]`);
    if (changed && stillHere) openSchoolTab(tab);
  } catch (_) {
    /* fonda — xato bo'lsa eslangan ma'lumot qoladi */
  }
}

// Maktab bo'limi sarlavhasi: chapda "orqaga", o'ngda Chittak belgisi (logo doim ko'rinib turadi)
function schoolTabHeader(title = "") {
  return `
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-folder" style="margin:0">←</button>
      ${title ? `<h2 style="margin:0;flex:1">${escapeHtml(title)}</h2>` : `<span style="flex:1"></span>`}
      <span class="page-brand">Chittak<img src="/img/chittak-icon.png" alt=""></span>
    </div>`;
}

function wireSchoolTab(tab) {
  showSchoolNav(tab);
  document.querySelector('[data-action="back-folder"]').addEventListener("click", renderSchoolFolder);
}

// 🏫 Maktab tabi: maktab haqida ma'lumot
function renderMySchool(school, { refresh = true } = {}) {
  // Kod boshqa turdagi muassasaniki bo'lishi mumkin — bo'lim muassasaning o'z turiga o'tadi
  setInstKind(school.kind);
  currentSchool = school;
  schoolMembershipKnown = true;

  showPage(`
    <div data-school-tab="school">
      <div class="page-header">
        <button class="back-button" type="button" data-action="back-folder" style="margin:0">←</button>
        <div class="page-title-stack">
          <small>${schoolRoleLabel(school)} · ${escapeHtml(school.district)}</small>
          <h2>${escapeHtml(school.name)}${schoolNameBadgeHtml(school)}</h2>
        </div>
        <span class="page-brand is-compact"><img src="/img/chittak-icon.png" alt=""></span>
      </div>
      <section class="hero-card school-hero">
        <div id="school-stats">${schoolStatsHtml(schoolOverviewCache)}</div>
      </section>

      ${
        school.delete_at
          ? `<div class="notice" style="margin:12px 0 0">🗑 Maktab admini maktabni o'chirishga qo'ygan —
               u <b>${formatDateTime(school.delete_at)}</b> da o'chiriladi.</div>`
          : ""
      }
      <div class="student-search">
        <input class="input is-search" id="student-search-input" type="search" autocomplete="off" enterkeyhint="search"
               placeholder="O'quvchini qidirish — ism yoki ID" />
        <div id="student-search-results"></div>
      </div>
      ${
        school.my_subjects.length || isOwner(school)
          ? ""
          : `<div class="card warning-card" data-action="fill-subjects">
               <div class="card-icon">⚠️</div>
               <div class="card-body">
                 <h3 style="margin:0">Fanni kiriting</h3>
                 <p style="margin:4px 0 0">Profilingizda qaysi fandan dars berishingiz ko'rsatilmagan — bu majburiy.</p>
               </div>
             </div>`
      }

      ${
        school.my_phone
          ? ""
          : `<div class="card warning-card" data-action="fill-phone">
               <div class="card-icon">📱</div>
               <div class="card-body">
                 <h3 style="margin:0">Telefon raqamingizni kiriting</h3>
                 <p style="margin:4px 0 0">Bu majburiy — rahbariyat siz bilan bog'lana olishi uchun.</p>
               </div>
             </div>`
      }

      <p class="section-label" style="margin-top:22px">TEZKOR AMALLAR</p>
      <div class="quick-actions" id="school-quick-actions">${schoolQuickActionsHtml(school, schoolOverviewCache)}</div>

      <div id="school-attention">${schoolAttentionHtml(school, schoolOverviewCache)}</div>

      <p class="section-label" style="margin-top:22px">BO'LIMLAR</p>
      <div class="school-tiles">
        ${schoolMenuItem("classes-mine", svgIcon("star"), "Mening sinflarim", '<i class="menu-count" data-count="mine">…</i>')}
        ${schoolMenuItem("classes-all", svgIcon("layers"), "Barcha sinflar", '<i class="menu-count" data-count="all">…</i>')}
        ${schoolMenuItem("groups", svgIcon("users"), "Fan guruhlari", '<i class="menu-count" data-count="groups">…</i>')}
        <span id="school-schedule-tile" style="display:contents">${schoolScheduleTileHtml(schoolOverviewCache)}</span>
        ${schoolMenuItem("announcements", svgIcon("megaphone"), "E'lonlar", "Maktab va sinflar")}
        <span id="school-payments-tile" style="display:contents">${schoolPaymentsTileHtml(schoolOverviewCache)}</span>
        ${isLeader(school) ? schoolMenuItem("results", svgIcon("chart"), "Test natijalari", "Sinflar bo'yicha", "wide") : ""}
        <span id="school-unassigned-tile" style="display:contents">${schoolUnassignedTileHtml(schoolOverviewCache)}</span>
        ${school.dorm ? schoolMenuItem("dorm", svgIcon("house"), "Yotoqxona", "Xonalar va kechki yo'qlama", "wide") : ""}
        ${schoolMenuItem("teachers", svgIcon("users"), "Xodimlar", `${school.members.length} ta xodim`, "wide")}
      </div>
      <div id="school-announcements">${schoolAnnouncementsHtml(schoolOverviewCache)}</div>
      <div id="school-chart">${schoolChartHtml(schoolOverviewCache)}</div>


    </div>
  `);

  wireSchoolTab("school");
  wireVerifyPromo(school);
  maybeGuide("school-home");
  document.querySelector('[data-action="fill-subjects"]')?.addEventListener("click", guarded(() => renderSchoolProfileEdit(school)));
  document.querySelector('[data-action="fill-phone"]')?.addEventListener("click", guarded(() => renderSchoolProfileEdit(school)));
  // Bo'limlar, tezkor amallar va "diqqat" qatorlari — bitta umumiy tinglovchi (keyin qayta chizilsa ham ishlaydi)
  document.querySelector('[data-school-tab="school"]').addEventListener(
    "click",
    guarded(async (event) => {
      const item = event.target.closest("[data-school-menu]");
      if (!item) return;
      await openSchoolMenu(item.dataset.schoolMenu, item.dataset.classId);
    })
  );
  wireStudentSearch();
  fillClassCounts();
  loadSchoolOverview();
  if (refresh) refreshSchoolInBackground("school");
}

/*
  🔍 O'quvchini qidirish (maktab sahifasining tepasida): butun muassasa bo'yicha
  ism-familiya bo'lagi yoki ID. Har so'z alohida ("ali val" → "Valiyev Ali").
  Natija bosilsa — o'quvchi profili (davomat, tahrirlash) ochiladi.
*/
function wireStudentSearch() {
  const input = document.getElementById("student-search-input");
  const box = document.getElementById("student-search-results");
  if (!input || !box) return;
  let timer = null;
  let lastQuery = "";

  const run = async () => {
    const query = input.value.trim();
    if (query === lastQuery) return;
    lastQuery = query;
    if (query.length < 2 && !/^\d+$/.test(query)) {
      box.innerHTML = "";
      return;
    }
    const { students } = await api(`/api/schools/students/search?q=${encodeURIComponent(query)}`);
    if (input.value.trim() !== query) return; // shu orada boshqa narsa yozildi
    box.innerHTML = students.length
      ? `<div class="panel student-search-list">${students
          .map(
            (student) => `
              <button type="button" class="student-search-row" data-search-student="${student.id}" data-search-class="${student.class_id}">
                <span class="student-avatar">${initials(student.full_name)}</span>
                <span class="student-search-name">${escapeHtml(student.full_name)}
                  <small>📚 ${escapeHtml(student.class_name)}${student.code ? ` · 🆔 ${student.code}` : ""}</small>
                </span>
                <span class="student-search-go">›</span>
              </button>`
          )
          .join("")}</div>`
      : `<p class="subtitle student-search-empty">Hech kim topilmadi</p>`;
  };

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => run().catch(() => {}), 250);
  });
  box.addEventListener(
    "click",
    guarded(async (event) => {
      const row = event.target.closest("[data-search-student]");
      if (!row) return;
      const schoolClass = await api(`/api/classes/${row.dataset.searchClass}`);
      await renderStudentProfile(schoolClass, Number(row.dataset.searchStudent));
    })
  );
}

/* ---------- Maktab bosh sahifasi: holat, tezkor amallar, diqqat, grafik ---------- */

// Oxirgi olingan holat — sahifaga qaytilganda darhol chiziladi, yangisi fonda so'raladi
let schoolOverviewCache = null;

async function openSchoolMenu(target, classId = null) {
  if (target === "create-class") renderCreateClass();
  else if (target === "results") await renderSchoolResults();
  else if (target === "invite-teacher") await inviteTeacher();
  else if (target === "payments") await openPaymentsEntry();
  else if (target === "set-fee") openFeeSheet();
  else if (target === "take-attendance") await pickClassThen("Davomat — sinfni tanlang", attendanceClassChoices(), startAttendanceFor);
  else if (target === "add-results") await pickClassThen("Test natijasi — sinfni tanlang", attendanceClassChoices(), startClassTestFor);
  else if (target === "accept-payment") await pickClassThen("To'lov — sinfni tanlang", paymentClassChoices(), (id) => renderClassPayments(id));
  else if (target === "open-class") await renderClass(Number(classId));
  else if (target === "class-payments") await renderClassPayments(Number(classId));
  else if (target === "schedule") await renderSchedule("today");
  else if (target === "announcements") await renderAnnouncements();
  else if (target === "dorm") await renderDorm();
  else if (target === "new-announcement") await openAnnouncementSheet(null, loadSchoolOverview);
  else openSchoolTab(target);
}

/* ---------- Maktab o'quvchisining kabineti ----------
   O'quvchi (yoki ota-onasi) maktabini topadi va maktab bergan login-parol bilan kiradi — Telegram shart emas.
   Birinchi kirishda o'z parolini o'rnatadi. Kabinetda faqat O'Z ma'lumotlari: davomat, natijalar, sinfdagi
   o'rni va dars jadvali. Seans X-Pupil-Session sarlavhasida yuboriladi (Telegram seansidan alohida).
   Login va parollarni kurator/rahbariyat sinf sahifasidagi "🔑 Ilovaga kirish" bo'limidan oladi. */

const PUPIL_SESSION_KEY = "pupil-session";
const PUPIL_SCHOOL_KEY = "pupil-school";
let pupilSession = "";
try {
  pupilSession = localStorage.getItem(PUPIL_SESSION_KEY) || "";
} catch (_) {
  /* xotira yopiq — shu seansda ishlaydi */
}

function setPupilSession(value) {
  pupilSession = value || "";
  try {
    if (pupilSession) localStorage.setItem(PUPIL_SESSION_KEY, pupilSession);
    else localStorage.removeItem(PUPIL_SESSION_KEY);
  } catch (_) {
    /* xotira yopiq */
  }
}

async function pupilApi(path, { method = "GET", body } = {}) {
  const headers = { "X-Pupil-Session": pupilSession };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch (_) {
    throw new TypeError("📶 Internet aloqasi uzildi — qayta urinib ko'ring");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(typeof data?.detail === "string" ? data.detail : "Xatolik yuz berdi");
    error.status = response.status;
    // Seans tugagan (parol yangilangan, sinfdan chiqarilgan) — qaytadan kirish
    if (response.status === 401 && path !== "/api/pupil/login") {
      setPupilSession("");
      renderPupilLogin(error.message);
      error.handled = true;
    }
    throw error;
  }
  return data;
}

// O'quvchi kabinetidan chiqqanda: Telegram akkaunti bilan kirgan bo'lsa — "O'quvchi" sahifasiga, bo'lmasa — kirish oynasiga
const pupilIsRoot = () => NEEDS_LOGIN && !appSession;
const pupilBack = () => (pupilIsRoot() ? renderAppLogin() : renderStudentHome());

function renderPupilEntry() {
  return pupilSession ? renderPupilHome() : renderPupilLogin();
}

function savedPupilSchool() {
  try {
    return JSON.parse(localStorage.getItem(PUPIL_SCHOOL_KEY) || "null");
  } catch (_) {
    return null;
  }
}

function renderPupilLogin(errorText = "") {
  let school = savedPupilSchool();
  const draw = () => {
    showPage(`
      <div class="page-header">
        <button class="back-button" type="button" data-action="pupil-back" style="margin:0">←</button>
        <h2 style="margin:0;flex:1">🎒 Maktab o'quvchisi</h2>
      </div>
      <p class="subtitle" style="margin-top:0">Maktabingizni toping va maktab bergan <b>login</b> hamda <b>parol</b> bilan kiring.
        Ularni sinf rahbaringiz (kurator) beradi.</p>
      ${
        school
          ? `<div class="card pupil-school-card" style="cursor:default">
               <div class="card-icon">🏫</div>
               <div class="card-body">
                 <h3 style="margin:0">${escapeHtml(school.name)}${school.verified ? VERIFIED_BADGE : ""}</h3>
                 <p style="margin:2px 0 0">${escapeHtml(school.district)}, ${escapeHtml(school.region)}</p>
               </div>
               <button type="button" class="link-button" id="pupil-change-school">O'zgartirish</button>
             </div>
             <form id="pupil-login-form" style="display:grid;gap:10px;margin-top:12px">
               <input class="input" id="pupil-login" inputmode="numeric" autocomplete="username" placeholder="Login (masalan: 1034)" required />
               ${passwordField('id="pupil-password" autocomplete="current-password" placeholder="Parol" required')}
               <button class="btn" type="submit" style="margin:0">Kirish</button>
             </form>`
          : `<input class="input is-search" id="pupil-school-search" type="search" autocomplete="off" enterkeyhint="search"
                    placeholder="Maktab nomi yoki tumani" />
             <div id="pupil-school-results" class="pupil-school-results"></div>`
      }
      <p class="subtitle" id="pupil-login-status" style="text-align:center;margin-top:12px;color:#dc2626">${escapeHtml(errorText)}</p>
      <p class="subtitle" style="text-align:center;margin-top:8px;font-size:13px">Parolni unutdingizmi? Kuratoringiz yangisini beradi.</p>
    `, { exitRoot: pupilIsRoot() });

    document.querySelector('[data-action="pupil-back"]').addEventListener("click", guarded(pupilBack));
    bindPasswordToggles();
    document.getElementById("pupil-change-school")?.addEventListener("click", () => {
      school = null;
      errorText = "";
      draw();
    });

    const search = document.getElementById("pupil-school-search");
    if (search) {
      let timer = null;
      search.focus();
      search.addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const results = document.getElementById("pupil-school-results");
          const query = search.value.trim();
          if (query.length < 2) {
            results.innerHTML = "";
            return;
          }
          let schools = [];
          try {
            schools = await (await fetch(`/api/pupil/schools?q=${encodeURIComponent(query)}`)).json();
          } catch (_) {
            results.innerHTML = `<p class="subtitle">📶 Internet aloqasi uzildi</p>`;
            return;
          }
          if (search.value.trim() !== query) return; // shu orada yana yozildi
          results.innerHTML = schools.length
            ? schools
                .map(
                  (item, index) => `
                    <button type="button" class="pupil-school-option" data-school-index="${index}">
                      <b>${escapeHtml(item.name)}${item.verified ? VERIFIED_BADGE : ""}</b>
                      <small>${escapeHtml(item.district)}, ${escapeHtml(item.region)}</small>
                    </button>`
                )
                .join("")
            : `<p class="subtitle">Maktab topilmadi — nomini boshqacha yozib ko'ring</p>`;
          results.querySelectorAll("[data-school-index]").forEach((button) =>
            button.addEventListener("click", () => {
              school = schools[Number(button.dataset.schoolIndex)];
              try {
                localStorage.setItem(PUPIL_SCHOOL_KEY, JSON.stringify(school));
              } catch (_) {
                /* xotira yopiq */
              }
              errorText = "";
              draw();
            })
          );
        }, 350);
      });
    }

    document.getElementById("pupil-login-form")?.addEventListener(
      "submit",
      guarded(async (event) => {
        event.preventDefault();
        const password = document.getElementById("pupil-password").value;
        const status = document.getElementById("pupil-login-status");
        status.textContent = "";
        try {
          const result = await pupilApi("/api/pupil/login", {
            method: "POST",
            body: { school_id: school.id, login: document.getElementById("pupil-login").value.trim(), password },
          });
          setPupilSession(result.token);
          await renderPupilHome();
        } catch (error) {
          status.textContent = error.message;
        }
      })
    );
  };
  draw();
}

// Parol maydoni + "ko'rsatish" tugmasi (attrs — input atributlari, id va placeholder bilan)
function passwordField(attrs) {
  return `<div class="password-field">
      <input class="input" type="password" ${attrs} />
      <button type="button" class="password-toggle" data-password-toggle aria-label="Parolni ko'rsatish" title="Parolni ko'rsatish">👁</button>
    </div>`;
}

// Sahifadagi barcha parol maydonlarining "ko'rsatish" tugmalari
function bindPasswordToggles(root = document) {
  root.querySelectorAll("[data-password-toggle]").forEach((button) =>
    button.addEventListener("click", () => {
      const input = button.previousElementSibling;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.textContent = show ? "🙈" : "👁";
      button.setAttribute("aria-label", show ? "Parolni yashirish" : "Parolni ko'rsatish");
      button.title = button.getAttribute("aria-label");
    })
  );
}

// ⚙️ O'quvchi kabinetining sozlamalari: login va parolni almashtirish (majburiy emas)
function renderPupilSettings(login = "") {
  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="pupil-settings-back" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">⚙️ Sozlamalar</h2>
    </div>
    ${login ? `<p class="subtitle" style="margin-top:0">Login: <b>${escapeHtml(login)}</b></p>` : ""}
    <p class="section-label" style="margin:12px 0 6px">🔑 Parolni o'zgartirish</p>
    <p class="subtitle" style="margin-top:0">Yangi parol kamida 6 belgidan iborat bo'lsin. Uni sinf rahbaringiz (kurator) ham ko'radi —
      unutsangiz, undan so'rang.</p>
    <form id="pupil-password-form" style="display:grid;gap:10px">
      ${passwordField('id="pupil-old-password" autocomplete="current-password" placeholder="Hozirgi parol" required')}
      ${passwordField('id="pupil-new-password" autocomplete="new-password" minlength="6" placeholder="Yangi parol" required')}
      ${passwordField('id="pupil-new-password2" autocomplete="new-password" minlength="6" placeholder="Yangi parolni takrorlang" required')}
      <button class="btn" type="submit" style="margin:0">💾 Saqlash</button>
    </form>
  `);

  bindPasswordToggles();
  document.querySelector('[data-action="pupil-settings-back"]').addEventListener("click", guarded(renderPupilHome));
  document.getElementById("pupil-password-form").addEventListener(
    "submit",
    guarded(async (event) => {
      event.preventDefault();
      const next = document.getElementById("pupil-new-password").value;
      if (next.length < 6) throw new Error("Parol kamida 6 belgidan iborat bo'lsin");
      if (next !== document.getElementById("pupil-new-password2").value) throw new Error("Parollar bir xil emas");
      await pupilApi("/api/pupil/password", {
        method: "POST",
        body: { old_password: document.getElementById("pupil-old-password").value, new_password: next },
      });
      showToast("✅ Parol saqlandi — endi shu parol bilan kirasiz");
      await renderPupilHome();
    })
  );
}

let pupilProfileTab = "info"; // o'quvchi kabinetida ochiq tab (qaytib kelganda o'sha tab turadi)

async function renderPupilHome() {
  let me;
  try {
    me = await pupilApi("/api/pupil/me");
  } catch (error) {
    if (error.handled) return; // seans tugagan — kirish oynasi ochildi
    throw error;
  }
  const stats = me.attendance.stats;
  const rating = me.rating;
  const historyHtml = me.attendance.history.length
    ? me.attendance.history
        .slice(0, 20)
        .map(
          (item) => `
            <div class="att-row" style="cursor:default">
              <span class="att-name">${dayLabel(item.taken_at)} · ${timeLabel(item.taken_at)}
                <small class="subtitle" style="display:block;margin:0">${escapeHtml(lessonName(item.subject))}</small>
              </span>
              <span class="att-status ${item.status}">${ATTENDANCE_STATE_BY_ID[item.status].icon} ${ATTENDANCE_STATE_BY_ID[item.status].label}</span>
            </div>`
        )
        .join("")
    : `<p class="subtitle" style="padding:10px 14px;margin:0">Hali davomat olinmagan.</p>`;
  const resultsHtml = me.results.length
    ? me.results
        .map(
          (item) => `
            <div class="att-row" style="cursor:default">
              <span class="att-name">${escapeHtml(item.title)}
                <small class="subtitle" style="display:block;margin:0">${plainDate(item.date)}${item.subject ? ` · ${escapeHtml(item.subject)}` : ""}</small>
              </span>
              <span class="result-score"><b>${formatNumber(item.score)}/${formatNumber(item.max_score)}</b>${
                item.percent !== null ? `<small>${item.percent}%</small>` : ""
              }</span>
            </div>`
        )
        .join("")
    : `<p class="subtitle" style="padding:10px 14px;margin:0">Hali natija yo'q.</p>`;
  const days = [...new Set(me.schedule.map((slot) => slot.weekday))];
  const scheduleHtml = days.length
    ? days
        .map((day) => {
          const slots = me.schedule.filter((slot) => slot.weekday === day);
          return `
            <p class="section-label" style="margin:12px 0 6px">${escapeHtml(slots[0].weekday_label)}</p>
            <div class="panel" style="padding:4px 0">
              ${slots
                .map(
                  (slot) => `
                    <div class="att-row" style="cursor:default">
                      <span class="att-name">${escapeHtml(slot.subject || "Dars")}
                        <small class="subtitle" style="display:block;margin:0">${escapeHtml(slot.teacher_name || "")}</small>
                      </span>
                      <span class="subtitle" style="margin:0;white-space:nowrap">${escapeHtml(slot.start_time)}–${escapeHtml(slot.end_time)}</span>
                    </div>`
                )
                .join("")}
            </div>`;
        })
        .join("")
    : `<p class="subtitle">Dars jadvali hali tuzilmagan.</p>`;

  // Ma'lumotlar — xodimlar ko'radigan o'quvchi sahifasidagidek (renderStudentProfile), faqat o'qish uchun
  const placeParts = [me.region, me.district].filter(Boolean);
  const placeMain = placeParts.length ? placeParts.join(", ") : me.mahalla || me.address || "";
  const placeExtra = placeParts.length ? [me.mahalla, me.address].filter(Boolean).join(", ") : me.mahalla ? me.address || "" : "";
  const missing = `<b class="subtitle" style="margin:0;font-weight:600">Kiritilmagan</b>`;
  const dorm = me.dorm;
  const dormBody = dorm
    ? `<b>${dorm.building ? `${escapeHtml(dorm.building)} · ` : ""}${escapeHtml(dorm.room)}-xona</b>
       <small>${dorm.floor !== null && dorm.floor !== undefined ? `${dorm.floor}-qavat · ` : ""}${
         dorm.warden ? `Tarbiyachi: ${escapeHtml(dorm.warden)}` : "Tarbiyachi tayinlanmagan"
       }</small>`
    : `<b>Yotoqxonada emas</b><small>Xonaga joylashtirilmagan</small>`;
  const pay = me.payments;
  const payBody = pay
    ? pay.monthly_fee
      ? `<b class="${pay.total_debt > 0 ? "is-debt" : "is-ok"}">${pay.total_debt > 0 ? `Qarz: ${money(pay.total_debt)}` : "Qarzi yo'q ✅"}</b>
         <small>${pay.current ? `${escapeHtml(pay.current.label)}: ${
           pay.current.status === "paid" ? "to'langan" : pay.current.status === "partial" ? `qisman, qoldi ${money(pay.current.remaining)}` : `to'lanmagan (${money(pay.current.due)})`
         }` : ""}${pay.discount ? ` · chegirma ${pay.discount}%` : ""}</small>`
      : `<b>Oylik to'lov belgilanmagan</b>`
    : "";
  const card = (icon, kicker, body) => `
    <div class="hub-card" style="cursor:default">
      <span class="hub-icon">${icon}</span>
      <span class="hub-text"><small class="hub-kicker">${kicker}</small>${body}</span>
    </div>`;
  const infoHtml = `
    <div class="student-hub" style="margin-top:0">
      ${card("📍", "YASHASH MANZILI", placeMain ? `<b>${escapeHtml(placeMain)}</b>${placeExtra ? `<small>${escapeHtml(placeExtra)}</small>` : ""}` : missing)}
      ${card("📞", "TELEFON RAQAMI", me.phone ? `<b>${escapeHtml(formatPhone(me.phone))}</b>` : missing)}
      ${me.birth_date ? card("🎂", "TUG'ILGAN SANA", `<b>${plainDate(me.birth_date)}</b>`) : ""}
      ${me.grade ? card("🎓", "O'QIYDIGAN SINFI", `<b>${me.grade}-sinf</b>`) : ""}
    </div>
    <p class="subtitle" style="margin:8px 2px 0">Ma'lumot xato bo'lsa — sinf kuratoriga ayting.</p>
    <div class="student-hub">
      ${card("📚", "SINF", `<b>${escapeHtml(me.class_name)}</b><small>${me.curator ? `Kurator: ${escapeHtml(me.curator)}` : "Kurator tayinlanmagan"}</small>`)}
      ${card("🛏", "YOTOQXONA", dormBody)}
      ${pay ? card("💳", "TO'LOV", payBody) : ""}
    </div>
    <p class="section-label" style="margin-top:18px">DARS JADVALI</p>
    ${scheduleHtml}`;

  const resultsPanelHtml = `
    <div class="stats-grid">
      <div class="stat-tile"><span class="stat-value">${rating.rank ? `${rating.rank}-o'rin` : "—"}</span>Sinfda${rating.rank ? ` (${rating.class_size} ta)` : ""}</div>
      <div class="stat-tile"><span class="stat-value">${rating.avg === null ? "—" : `${rating.avg}%`}</span>O'rtacha natija</div>
    </div>
    ${
      rating.rank
        ? `<p class="subtitle" style="margin:8px 0 0">🏆 Reyting sinfning ${rating.test_count} ta test va sinov natijasi bo'yicha
             (o'rtacha foiz). Sinf o'rtachasi: <b>${rating.class_avg}%</b></p>`
        : ""
    }
    <p class="section-label" style="margin-top:14px">NATIJALAR (${me.results.length})</p>
    <div class="panel" style="padding:4px 0">${resultsHtml}</div>`;

  const attendancePanelHtml = `
    ${attendanceCountsHtml(stats)}
    <p class="section-label" style="margin-top:14px">DARSLAR TARIXI (${stats.total})</p>
    <div class="panel" style="padding:4px 0">${historyHtml}</div>`;

  const tab = pupilProfileTab;
  showPage(`
    ${
      pupilIsRoot()
        ? `<div class="page-header"><h2 style="margin:0;flex:1">${escapeHtml(me.name)}</h2></div>`
        : `<div class="page-header">
             <button class="back-button" type="button" data-action="pupil-back" style="margin:0">←</button>
             <h2 style="margin:0;flex:1">${escapeHtml(me.name)}</h2>
           </div>`
    }
    <div class="card student-hero" style="cursor:default">
      <span class="student-avatar" style="width:56px;height:56px;font-size:20px">${initials(me.name)}</span>
      <div class="card-body" style="width:100%">
        <h3 style="margin:0">${escapeHtml(me.name)}</h3>
        <p style="margin:4px 0 0">📚 ${escapeHtml(me.class_name)}${me.code ? ` · 🆔 ID: <b>${me.code}</b>` : ""}</p>
        ${me.status ? `<div style="margin-top:6px">${studentStatusChip(me.status)}</div>` : ""}
        ${me.status?.note ? `<p class="subtitle" style="margin:4px 0 0">💬 ${escapeHtml(me.status.note)}</p>` : ""}
      </div>
      ${rateBadge(stats)}
    </div>

    <div class="tabs student-tabs" style="margin-top:14px">
      <button class="tab ${tab === "info" ? "active" : ""}" data-pupil-tab="info">Ma'lumotlar</button>
      <button class="tab ${tab === "results" ? "active" : ""}" data-pupil-tab="results">Natijalar</button>
      <button class="tab ${tab === "attendance" ? "active" : ""}" data-pupil-tab="attendance">Davomat</button>
    </div>
    <div data-pupil-panel="info" ${tab === "info" ? "" : "hidden"}>${infoHtml}</div>
    <div data-pupil-panel="results" ${tab === "results" ? "" : "hidden"}>${resultsPanelHtml}</div>
    <div data-pupil-panel="attendance" ${tab === "attendance" ? "" : "hidden"}>${attendancePanelHtml}</div>

    <div class="row-between" style="gap:8px;margin-top:20px">
      <button class="btn btn-ghost" id="pupil-settings" style="margin:0">⚙️ Sozlamalar</button>
      <button class="btn btn-ghost" id="pupil-logout" style="margin:0">🚪 Chiqish</button>
    </div>
    <p class="subtitle" style="text-align:center;margin-top:10px;font-size:13px">Login: ${escapeHtml(me.login)}</p>
  `, { exitRoot: pupilIsRoot() });

  // Tab almashganda faqat panel ko'rinishi o'zgaradi — ma'lumotlar allaqachon yuklangan
  document.querySelectorAll("[data-pupil-tab]").forEach((button) =>
    button.addEventListener("click", () => {
      pupilProfileTab = button.dataset.pupilTab;
      document.querySelectorAll("[data-pupil-tab]").forEach((item) => item.classList.toggle("active", item === button));
      document.querySelectorAll("[data-pupil-panel]").forEach((panel) => (panel.hidden = panel.dataset.pupilPanel !== pupilProfileTab));
    })
  );
  document.querySelector('[data-action="pupil-back"]')?.addEventListener("click", guarded(pupilBack));
  maybeGuide("pupil-home");
  document.getElementById("pupil-settings").addEventListener("click", () => renderPupilSettings(me.login));
  document.getElementById("pupil-logout").addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm("Kabinetdan chiqasizmi?"))) return;
      await pupilApi("/api/pupil/logout", { method: "POST", body: {} }).catch(() => {});
      setPupilSession("");
      await pupilBack();
    })
  );
}

// 🏫 Sinf → "🔑 Ilovaga kirish": o'quvchilarning login va parollari (kurator va rahbariyat)
async function renderPupilLogins(schoolClass) {
  const data = await api(`/api/classes/${schoolClass.id}/pupil-logins`);
  const rows = data.students
    .map(
      (item) => `
        <div class="att-row" style="cursor:default">
          <span class="att-name">${escapeHtml(item.name)}
            <small class="subtitle" style="display:block;margin:0">${
              item.last_login_at ? `Oxirgi kirish: ${formatDateTime(item.last_login_at)}` : "Hali kirmagan"
            }</small>
          </span>
          <span class="pupil-credentials">
            <span>Login: <b>${escapeHtml(item.login)}</b></span>
            <span>${item.password ? `Parol: <b>${escapeHtml(item.password)}</b>${item.changed ? " <small>(o'zi qo'ygan)</small>" : ""}` : "✅ o'z paroli"}</span>
          </span>
          <button type="button" class="icon-button" data-pupil-reset="${item.id}" title="Yangi parol" aria-label="Yangi parol">🔄</button>
        </div>`
    )
    .join("");

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-pupil-logins" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">🔑 ${escapeHtml(data.class_name)}: login va parollar</h2>
    </div>
    <p class="subtitle" style="margin-top:0">O'quvchi (yoki ota-onasi) ilovada «🎒 Maktab o'quvchisi» → maktabni topadi →
      shu login va parol bilan kiradi va o'z davomati, natijalari va sinfdagi o'rnini ko'radi. O'quvchi parolini kabinet
      sozlamalarida almashtirsa, yangisi shu yerda ko'rinadi. 🔄 — maktab nomidan yangi parol berish.</p>
    <div class="notice is-info" style="margin:0 0 12px">Har o'quvchiga faqat o'zining login-parolini bering — ro'yxatni umumiy guruhga tashlamang.</div>
    <button class="btn" id="pupil-logins-pdf">📄 Chop etish uchun ro'yxat (PDF)</button>
    <div class="panel" style="padding:4px 0;margin-top:12px">${rows || `<p class="subtitle" style="padding:10px 14px;margin:0">Sinfda o'quvchi yo'q.</p>`}</div>
  `);

  document.querySelector('[data-action="back-pupil-logins"]').addEventListener("click", guarded(() => renderClass(schoolClass.id, "students")));
  document.getElementById("pupil-logins-pdf").addEventListener(
    "click",
    guarded(() =>
      deliverPdf(
        `/api/classes/${schoolClass.id}/pupil-logins/file`,
        `kirish_${data.class_name}.pdf`,
        "📄 Login va parollar ro'yxati Telegramga yuborildi"
      )
    )
  );
  document.querySelectorAll("[data-pupil-reset]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        const student = data.students.find((item) => String(item.id) === button.dataset.pupilReset);
        if (!(await askConfirm(`${student.name}ga yangi parol berilsinmi? Eski parol va ochiq seanslar ishlamay qoladi.`))) return;
        const fresh = await api(`/api/classes/${schoolClass.id}/students/${student.id}/pupil-password`, { method: "POST", body: {} });
        showToast(`🔑 ${student.name}: login ${fresh.login}, yangi parol ${fresh.password}`);
        await renderPupilLogins(schoolClass);
      })
    )
  );
}

/* ---------- Yotoqxona: xonalar, joylashtirish, kechki yo'qlama ----------
   Rahbariyat (admin, direktor) — hamma xona: ochadi, o'quvchilarni joylashtiradi, tarbiyachi tayinlaydi.
   Tarbiyachi — faqat o'z xonalari: o'quvchilarni ko'radi va kechki yo'qlama oladi. */

const DORM_STATES = [
  { id: "present", label: "Bor", icon: "✅" },
  { id: "absent", label: "Yo'q", icon: "❌" },
  { id: "sick", label: "Kasal", icon: "🤒" },
  { id: "excused", label: "Ruxsat bilan", icon: "🟡" },
];
const DORM_STATE_BY_ID = Object.fromEntries(DORM_STATES.map((state) => [state.id, state]));

// "201" → "201-xona"; "Qizlar 12" o'zgarmaydi
function dormRoomTitle(room) {
  return /^\d+[a-zA-Z]?$/.test(room.name) ? `${room.name}-xona` : room.name;
}

function dormTodayChip(room) {
  if (!room.occupied) return `<span class="badge badge-gray">Bo'sh xona</span>`;
  if (!room.today) return `<span class="badge badge-gray">⏳ Yo'qlama olinmagan</span>`;
  if (room.today.absent) {
    return `<span class="badge" style="background:#fde8e7;color:#b42318">❌ ${room.today.absent} ta yo'q</span>`;
  }
  return `<span class="badge badge-green">✅ Hammasi joyida${room.today.sick ? ` · 🤒 ${room.today.sick}` : ""}${
    room.today.excused ? ` · 🟡 ${room.today.excused}` : ""
  }</span>`;
}

function dormCountsHtml(counts) {
  return `
    <div class="att-counts">
      ${DORM_STATES.map(
        (state) => `<span class="att-count ${state.id}">${state.icon} ${state.label}: <b>${counts[state.id] || 0}</b></span>`
      ).join("")}
    </div>`;
}

let dormBuildingsCache = []; // xona sozlamalarida "Bino" tanlovi uchun

function dormStatsHtml(totals) {
  return `
    <div class="stats-grid">
      <div class="stat-tile"><span class="stat-value">${totals.rooms}</span>Xonalar</div>
      <div class="stat-tile"><span class="stat-value">${totals.occupied} / ${totals.capacity}</span>Band o'rinlar</div>
      <div class="stat-tile"><span class="stat-value">${totals.free}</span>Bo'sh o'rinlar</div>
      <div class="stat-tile"><span class="stat-value">${totals.checked_rooms} / ${totals.rooms_with_residents}</span>Bugun yo'qlama</div>
    </div>
    ${totals.checked_rooms ? dormCountsHtml(totals) : ""}`;
}

// Yotoqxona: binolar (A bino, B bino ...) — "+" bilan bino qo'shiladi; bino ichida — xonalar
async function renderDorm() {
  const dorm = await api("/api/dorm");
  dormBuildingsCache = dorm.buildings.filter((building) => building.id !== null);
  const totals = dorm.totals;
  const buildingCard = (building) => `
    <div class="card card-entrance" data-dorm-building="${building.id ?? "none"}">
      <div class="card-body" style="width:100%">
        <div class="row-between" style="align-items:flex-start">
          <div style="min-width:0">
            <h3 style="margin-bottom:6px">🏢 ${escapeHtml(building.name)}</h3>
            <p style="margin:0">${building.rooms} ta xona · 🛏 <b>${building.occupied} / ${building.capacity}</b> o'rin${
              building.free ? ` · ${building.free} ta bo'sh` : ""
            }</p>
            <p class="subtitle" style="margin:0">${
              building.rooms_with_residents
                ? `Bugun yo'qlama: ${building.checked_rooms} / ${building.rooms_with_residents} xona${
                    building.absent ? ` · ❌ ${building.absent} yo'q` : ""
                  }${building.sick ? ` · 🤒 ${building.sick}` : ""}`
                : building.rooms
                ? "Xonalarda hali o'quvchi yo'q"
                : "Hali xona qo'shilmagan"
            }</p>
          </div>
          <span style="color:var(--color-text-muted);font-size:22px">›</span>
        </div>
      </div>
    </div>`;

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-school-home" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Yotoqxona</h2>
    </div>
    ${dormStatsHtml(totals)}
    ${dorm.rooms.length ? `<button class="btn btn-ghost" id="dorm-share" style="margin-top:12px">📤 Hisobotni yuborish (rasm, matn, PDF)</button>` : ""}
    <p class="section-label" style="margin-top:18px">BINOLAR</p>
    ${
      dorm.buildings.length
        ? dorm.buildings.map(buildingCard).join("")
        : `<div class="empty-state"><div style="font-size:42px">🏢</div><p>Hali bino yo'q.${
            dorm.can_manage ? " Pastdagi «+ Bino qo'shish» bilan birinchi binoni qo'shing (masalan: A bino)." : ""
          }</p></div>`
    }
    ${dorm.can_manage ? `<button class="btn" id="dorm-add-building" style="margin-top:12px">+ Bino qo'shish</button>` : ""}
  `);
  wireSchoolSubPage();
  document.getElementById("dorm-share")?.addEventListener("click", () => openDormShareSheet(totals));
  document.getElementById("dorm-add-building")?.addEventListener("click", () =>
    openDormBuildingSheet(null, (building) => renderDormBuilding(building.id))
  );
  document.querySelectorAll("[data-dorm-building]").forEach((card) =>
    card.addEventListener(
      "click",
      guarded(() => renderDormBuilding(card.dataset.dormBuilding === "none" ? null : Number(card.dataset.dormBuilding)))
    )
  );
}

// Bino: xonalari qavatlar bo'yicha; "+ Xona qo'shish", ⚙️ — nomini o'zgartirish yoki (bo'sh binoni) o'chirish
async function renderDormBuilding(buildingId) {
  const dorm = await api("/api/dorm");
  dormBuildingsCache = dorm.buildings.filter((item) => item.id !== null);
  const building = dorm.buildings.find((item) => item.id === buildingId);
  if (!building) {
    showToast("Bino topilmadi");
    return renderDorm();
  }
  const rooms = dorm.rooms.filter((room) => room.building_id === buildingId);
  const floors = new Map();
  rooms.forEach((room) => {
    const key = room.floor ?? "none";
    if (!floors.has(key)) floors.set(key, []);
    floors.get(key).push(room);
  });
  const manage = dorm.can_manage && buildingId !== null;

  const roomCard = (room) => `
    <div class="card card-entrance" data-dorm-room="${room.id}">
      <div class="card-body" style="width:100%">
        <div class="row-between" style="align-items:flex-start">
          <div style="min-width:0">
            <h3 style="margin-bottom:6px">${escapeHtml(dormRoomTitle(room))} ${dormTodayChip(room)}</h3>
            <p style="margin:0">🛏 <b>${room.occupied} / ${room.capacity}</b> o'rin${room.free ? ` · ${room.free} ta bo'sh` : " · to'lgan"}</p>
            <p class="subtitle" style="margin:0">${
              room.warden ? `👤 Tarbiyachi: ${escapeHtml(room.warden.name)}` : "⚠️ Tarbiyachi tayinlanmagan"
            }</p>
          </div>
          <span style="color:var(--color-text-muted);font-size:22px">›</span>
        </div>
      </div>
    </div>`;

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-dorm" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">${escapeHtml(building.name)}</h2>
      ${manage ? `<button type="button" class="icon-button" id="dorm-building-settings" aria-label="Bino sozlamalari">⚙️</button>` : ""}
    </div>
    ${dormStatsHtml(building)}
    ${manage ? `<button class="btn" id="dorm-add-room" style="margin-top:12px">+ Xona qo'shish</button>` : ""}
    ${
      buildingId === null
        ? `<p class="subtitle" style="margin:10px 0 0">Bu xonalar binolar qo'shilishidan oldin ochilgan. Xona sozlamalarida (⚙️) ularni binoga o'tkazing.</p>`
        : ""
    }
    ${
      rooms.length
        ? [...floors.entries()]
            .sort(([a], [b]) => (a === "none" ? 1 : b === "none" ? -1 : a - b))
            .map(
              ([floor, list]) => `
                <p class="section-label" style="margin-top:18px">${floor === "none" ? "QAVAT KO'RSATILMAGAN" : `${floor}-QAVAT`}</p>
                ${list.map(roomCard).join("")}`
            )
            .join("")
        : `<div class="empty-state"><div style="font-size:42px">🚪</div><p>Bu binoda hali xona yo'q.${
            manage ? " «+ Xona qo'shish» bilan birinchi xonani oching." : ""
          }</p></div>`
    }
  `);
  document.querySelector('[data-action="back-dorm"]').addEventListener("click", guarded(renderDorm));
  document.getElementById("dorm-building-settings")?.addEventListener("click", () =>
    openDormBuildingSheet(building, (saved) => (saved ? renderDormBuilding(building.id) : renderDorm()))
  );
  document.getElementById("dorm-add-room")?.addEventListener("click", () =>
    // Bitta xona — o'sha xona ochiladi; bir nechta — bino ro'yxatiga qaytiladi
    openDormRoomSheet(null, (id) => (id ? renderDormRoom(id) : renderDormBuilding(buildingId)), buildingId)
  );
  document.querySelectorAll("[data-dorm-room]").forEach((card) =>
    card.addEventListener("click", guarded(() => renderDormRoom(Number(card.dataset.dormRoom))))
  );
}

// Bino qo'shish / nomini o'zgartirish (nomi — xohlagancha: "A bino", "Qizlar binosi"); bo'sh binoni o'chirish
function openDormBuildingSheet(building, onSaved) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 10px">${building ? "⚙️ Bino sozlamalari" : "🏢 Yangi bino"}</h3>
    <label class="field-label" for="dorm-building-name">Bino nomi</label>
    <input class="input" id="dorm-building-name" maxlength="60" value="${escapeHtml(building?.name || "")}" placeholder="Masalan: A bino" />
    <button class="btn" id="dorm-building-save" style="margin-top:14px">💾 Saqlash</button>
    ${building && !building.rooms ? `<button class="btn btn-ghost" id="dorm-building-delete" style="margin-top:8px">🗑 Binoni o'chirish</button>` : ""}
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  sheet.querySelector("#dorm-building-name").focus();
  sheet.querySelector("#dorm-building-save").addEventListener(
    "click",
    guarded(async () => {
      const name = sheet.querySelector("#dorm-building-name").value.trim();
      if (!name) throw new Error("Bino nomini kiriting");
      const saved = building
        ? await api(`/api/dorm/buildings/${building.id}`, { method: "PUT", body: { name } })
        : await api("/api/dorm/buildings", { method: "POST", body: { name } });
      close();
      showToast(
        building
          ? "✅ Bino nomi saqlandi"
          : `✅ «${saved.name}» qo'shildi${saved.moved_rooms ? ` — ${saved.moved_rooms} ta xona shu binoga o'tkazildi` : ""}`
      );
      await onSaved(saved);
    })
  );
  sheet.querySelector("#dorm-building-delete")?.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm(`«${building.name}» o'chirilsinmi?`))) return;
      await api(`/api/dorm/buildings/${building.id}`, { method: "DELETE" });
      close();
      showToast("🗑 Bino o'chirildi");
      await onSaved(null);
    })
  );
}

async function renderDormRoom(roomId) {
  const room = await api(`/api/dorm/rooms/${roomId}`);
  const manage = room.can_manage;
  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-dorm" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">${escapeHtml(dormRoomTitle(room))}</h2>
      ${manage ? `<button type="button" class="icon-button" id="dorm-room-settings" aria-label="Xona sozlamalari">⚙️</button>` : ""}
    </div>
    <p class="subtitle" style="margin:0 0 12px">🏢 ${escapeHtml(room.building_name)} · ${room.floor != null ? `${room.floor}-qavat · ` : ""}🛏 ${room.occupied} / ${room.capacity} o'rin · ${
      room.warden ? `👤 ${escapeHtml(room.warden.name)}` : "tarbiyachi tayinlanmagan"
    }</p>
    ${
      room.occupied
        ? `<button class="btn" id="dorm-check-button">🌙 Kechki yo'qlama${room.today ? " — olingan (tahrirlash)" : ""}</button>
           ${room.today ? dormCountsHtml(room.today) : ""}`
        : ""
    }
    <p class="section-label" style="margin-top:16px">O'QUVCHILAR</p>
    ${
      room.residents.length
        ? `<div class="panel pick-list">${room.residents
            .map(
              (student) => `
                <div class="pick-item" style="cursor:default">
                  <span class="pick-title">${escapeHtml(student.name)}<small>${escapeHtml(student.class_name)}</small></span>
                  ${manage ? deleteButton("data-remove-resident", student.id) : ""}
                </div>`
            )
            .join("")}</div>`
        : `<p class="subtitle" style="margin:0">Xonada hali o'quvchi yo'q.</p>`
    }
    ${
      manage && room.free
        ? `<button class="btn btn-ghost" id="dorm-place-button" style="margin-top:10px">+ O'quvchi joylashtirish (${room.free} ta bo'sh o'rin)</button>`
        : ""
    }
    ${
      room.checks.length
        ? `<p class="section-label" style="margin-top:18px">OXIRGI YO'QLAMALAR</p>
           <div class="panel pick-list">${room.checks
             .map(
               (check) => `
                 <button type="button" class="pick-item" data-dorm-check="${check.date}">
                   <span class="pick-title">📅 ${formatDate(check.date)}
                     <small>✅ ${check.counts.present} · ❌ ${check.counts.absent} · 🤒 ${check.counts.sick || 0} · 🟡 ${check.counts.excused}${
                       check.absent.length ? ` — yo'q: ${escapeHtml(check.absent.join(", "))}` : ""
                     }${check.taken_by ? ` · ${escapeHtml(check.taken_by)}` : ""}</small>
                   </span>
                   <span>›</span>
                 </button>`
             )
             .join("")}</div>`
        : ""
    }
  `);

  document.querySelector('[data-action="back-dorm"]').addEventListener("click", guarded(() => renderDormBuilding(room.building_id)));
  document.getElementById("dorm-room-settings")?.addEventListener("click", () =>
    openDormRoomSheet(room, (id) => (id ? renderDormRoom(id) : renderDormBuilding(room.building_id)))
  );
  document.getElementById("dorm-check-button")?.addEventListener("click", guarded(() => renderDormCheckForm(room)));
  document.getElementById("dorm-place-button")?.addEventListener("click", guarded(() => openDormPlaceSheet(room)));
  document.querySelectorAll("[data-dorm-check]").forEach((button) =>
    button.addEventListener("click", guarded(() => renderDormCheckForm(room, button.dataset.dormCheck)))
  );
  document.querySelectorAll("[data-remove-resident]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        const student = room.residents.find((item) => item.id === Number(button.dataset.removeResident));
        if (!(await askConfirm(`${student.name} ${dormRoomTitle(room)}dan chiqarilsinmi?`))) return;
        await api(`/api/dorm/rooms/${room.id}/residents/${student.id}`, { method: "DELETE" });
        showToast("✅ O'quvchi xonadan chiqarildi");
        await renderDormRoom(room.id);
      })
    )
  );
}

/*
  Yotoqxona hisoboti (bugungi): rasm va PDF — barcha xonalar jadvali va yotoqxonada bo'lmaganlar;
  matn — faqat yo'q, kasal va ruxsat bilan ketganlar (Telegram'da to'g'ridan-to'g'ri guruhga ulashiladi).
  Rasm va PDF bot chatingizga keladi (u yerdan rahbariyat guruhiga uzatiladi), brauzerda — yuklab olinadi.
*/
async function sendDormReport(format) {
  if (format === "text") {
    const { text } = await api("/api/dorm/report/text");
    if (telegram?.openTelegramLink) {
      openExternalLink(`https://t.me/share/url?url=${encodeURIComponent(" ")}&text=${encodeURIComponent(text)}`);
    } else {
      await copyToClipboard(text, "📋 Yotoqxona hisoboti nusxalandi");
    }
    return;
  }
  if (sendsViaBot()) {
    await api(`/api/dorm/report/send?format=${format}`, { method: "POST", body: {} });
    showToast(`✅ ${format === "image" ? "Rasm" : "PDF"} bot chatiga yuborildi`);
  } else {
    await downloadFile(`/api/dorm/report/file?format=${format}`, format === "image" ? "yotoqxona.png" : "yotoqxona.pdf");
  }
}

function openDormShareSheet(totals) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">📤 Yotoqxona hisoboti — bugun</h3>
    <p class="subtitle" style="margin:0 0 12px">Yo'qlama: ${totals.checked_rooms} / ${totals.rooms_with_residents} xona${
      totals.checked_rooms < totals.rooms_with_residents ? " — olinmaganlari hisobotda ko'rsatiladi" : ""
    }</p>
    ${roleCard("dorm-send-image", "🖼", "RASM", "Barcha xonalar jadvali va yotoqxonada bo'lmaganlar")}
    ${roleCard("dorm-send-text", "📝", "MATN", "Faqat yo'q, kasal va ruxsat bilan ketganlar")}
    ${roleCard("dorm-send-pdf", "📄", "PDF", "Xonalar (tarbiyachi bilan) va ro'yxat — printerga ham qulay")}
    <button class="btn btn-ghost" data-sheet-close style="margin-top:12px">Yopish</button>
  `);
  [["dorm-send-image", "image"], ["dorm-send-text", "text"], ["dorm-send-pdf", "pdf"]].forEach(([action, format]) => {
    sheet.querySelector(`[data-action="${action}"]`).addEventListener(
      "click",
      guarded(async () => {
        await sendDormReport(format);
        close();
      })
    );
  });
}

// Xona qo'shish / sozlash: nomi, qavati, o'rinlar soni, tarbiyachisi; bo'sh xonani o'chirish
async function openDormRoomSheet(room, onSaved, buildingId = room ? room.building_id : null) {
  const members = currentSchool?.members || [];
  if (!dormBuildingsCache.length) {
    dormBuildingsCache = (await api("/api/dorm").catch(() => ({ buildings: [] }))).buildings.filter((item) => item.id !== null);
  }
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 10px" id="dorm-room-title">${room ? "⚙️ Xona sozlamalari" : "🏠 Yangi xona"}</h3>
    ${
      room
        ? ""
        : `<div class="tabs" style="margin-bottom:6px">
            <button type="button" class="tab active" data-room-mode="one">Bitta xona</button>
            <button type="button" class="tab" data-room-mode="many">Bir nechta xona</button>
          </div>`
    }
    <div data-room-one>
      <label class="field-label" for="dorm-room-name">Xona raqami yoki nomi</label>
      <input class="input" id="dorm-room-name" maxlength="40" value="${escapeHtml(room?.name || "")}" placeholder="Masalan: 201" />
    </div>
    <div data-room-many hidden>
      <label class="field-label">Xona raqamlari</label>
      <div class="row-between" style="gap:8px;align-items:center">
        <input class="input" id="dorm-room-from" type="number" inputmode="numeric" min="1" placeholder="101" style="flex:1" />
        <span class="muted">dan</span>
        <input class="input" id="dorm-room-to" type="number" inputmode="numeric" min="1" placeholder="110" style="flex:1" />
        <span class="muted">gacha</span>
      </div>
      <p class="muted" id="dorm-room-range-hint" style="margin:2px 0 4px;font-size:13px">Binoda bor raqamlar o'tkazib yuboriladi</p>
    </div>
    <div class="row-between" style="gap:8px">
      <div style="flex:1">
        <label class="field-label" for="dorm-room-floor">Qavat</label>
        <input class="input" id="dorm-room-floor" type="number" inputmode="numeric" value="${room?.floor ?? ""}" placeholder="2" />
      </div>
      <div style="flex:1">
        <label class="field-label" for="dorm-room-capacity">O'rinlar soni</label>
        <input class="input" id="dorm-room-capacity" type="number" inputmode="numeric" min="1" max="50" value="${room?.capacity ?? 4}" />
      </div>
    </div>
    <label class="field-label" for="dorm-room-building">🏢 Bino</label>
    <select id="dorm-room-building">
      ${buildingId === null ? `<option value="">— Binoga biriktirilmagan —</option>` : ""}
      ${dormBuildingsCache
        .map((item) => `<option value="${item.id}" ${item.id === buildingId ? "selected" : ""}>${escapeHtml(item.name)}</option>`)
        .join("")}
    </select>
    <label class="field-label" for="dorm-room-warden">👤 Tarbiyachi (kechki yo'qlamani oladi)</label>
    <select id="dorm-room-warden">
      <option value="">— Tayinlanmagan —</option>
      ${members
        .map(
          (member) =>
            `<option value="${member.user_id}" ${room?.warden?.user_id === member.user_id ? "selected" : ""}>${escapeHtml(member.name)}</option>`
        )
        .join("")}
    </select>
    <button class="btn" id="dorm-room-save" style="margin-top:14px">💾 Saqlash</button>
    ${room && !room.occupied ? `<button class="btn btn-ghost" id="dorm-room-delete" style="margin-top:8px">🗑 Xonani o'chirish</button>` : ""}
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  // "Bir nechta xona": oraliq (101–110) bitta so'rov bilan ochiladi
  let manyMode = false;
  const rangeCount = () => {
    const from = Number(sheet.querySelector("#dorm-room-from").value);
    const to = Number(sheet.querySelector("#dorm-room-to").value);
    return from >= 1 && to >= from ? to - from + 1 : 0;
  };
  const refreshMany = () => {
    if (!manyMode) return;
    const count = rangeCount();
    sheet.querySelector("#dorm-room-save").textContent = count ? `💾 ${count} ta xona qo'shish` : "💾 Xonalarni qo'shish";
  };
  sheet.querySelectorAll("[data-room-mode]").forEach((tab) =>
    tab.addEventListener("click", () => {
      manyMode = tab.dataset.roomMode === "many";
      sheet.querySelectorAll("[data-room-mode]").forEach((item) => item.classList.toggle("active", item === tab));
      sheet.querySelector("[data-room-one]").hidden = manyMode;
      sheet.querySelector("[data-room-many]").hidden = !manyMode;
      sheet.querySelector("#dorm-room-title").textContent = manyMode ? "🏠 Yangi xonalar" : "🏠 Yangi xona";
      const floor = sheet.querySelector("#dorm-room-floor");
      floor.placeholder = manyMode ? "avtomatik" : "2";
      sheet.querySelector("#dorm-room-save").textContent = "💾 Saqlash";
      refreshMany();
      sheet.querySelector(manyMode ? "#dorm-room-from" : "#dorm-room-name").focus();
    })
  );
  ["#dorm-room-from", "#dorm-room-to"].forEach((id) => sheet.querySelector(id).addEventListener("input", refreshMany));

  sheet.querySelector("#dorm-room-save").addEventListener(
    "click",
    guarded(async () => {
      if (manyMode) {
        const floorText = sheet.querySelector("#dorm-room-floor").value.trim();
        const wardenId = sheet.querySelector("#dorm-room-warden").value;
        const buildingValue = sheet.querySelector("#dorm-room-building").value;
        const start = Number(sheet.querySelector("#dorm-room-from").value);
        const end = Number(sheet.querySelector("#dorm-room-to").value);
        if (!start || !end) throw new Error("Birinchi va oxirgi xona raqamini kiriting");
        if (end < start) throw new Error("Oxirgi raqam birinchisidan kichik bo'lmasin");
        if (end - start + 1 > 100) throw new Error("Bir martada ko'pi bilan 100 ta xona qo'shiladi");
        const capacity = Number(sheet.querySelector("#dorm-room-capacity").value) || 0;
        if (capacity < 1) throw new Error("O'rinlar sonini kiriting");
        const result = await api("/api/dorm/rooms/bulk", {
          method: "POST",
          body: {
            start,
            end,
            floor: floorText === "" ? null : Number(floorText),
            capacity,
            building_id: buildingValue ? Number(buildingValue) : null,
            warden_user_id: wardenId ? Number(wardenId) : null,
          },
        });
        close();
        const skippedNote = result.skipped.length ? ` (${result.skipped.length} tasi oldin bor edi)` : "";
        showToast(result.created.length ? `✅ ${result.created.length} ta xona ochildi${skippedNote}` : "Bu raqamli xonalar binoda allaqachon bor");
        await onSaved(null);
        return;
      }
      const floorRaw = sheet.querySelector("#dorm-room-floor").value.trim();
      const warden = sheet.querySelector("#dorm-room-warden").value;
      const building = sheet.querySelector("#dorm-room-building").value;
      const body = {
        building_id: building ? Number(building) : null,
        name: sheet.querySelector("#dorm-room-name").value.trim(),
        floor: floorRaw === "" ? null : Number(floorRaw),
        capacity: Number(sheet.querySelector("#dorm-room-capacity").value) || 0,
        warden_user_id: warden ? Number(warden) : null,
      };
      if (!body.name) throw new Error("Xona raqamini kiriting");
      if (body.capacity < 1) throw new Error("O'rinlar sonini kiriting");
      const saved = room
        ? await api(`/api/dorm/rooms/${room.id}`, { method: "PUT", body })
        : await api("/api/dorm/rooms", { method: "POST", body });
      close();
      showToast(room ? "✅ Xona saqlandi" : "✅ Xona ochildi");
      await onSaved(room ? room.id : saved.id);
    })
  );
  sheet.querySelector("#dorm-room-delete")?.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm(`${dormRoomTitle(room)} o'chirilsinmi?`))) return;
      await api(`/api/dorm/rooms/${room.id}`, { method: "DELETE" });
      close();
      showToast("🗑 Xona o'chirildi");
      await onSaved(null);
    })
  );
}

// O'quvchi joylashtirish: hali yotoqxonada joyi yo'qlar (sinfi bilan), qidiruv; bo'sh o'rindan ko'p tanlanmaydi
async function openDormPlaceSheet(room) {
  const candidates = await api("/api/dorm/candidates");
  const picked = new Set();
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">+ ${escapeHtml(dormRoomTitle(room))}ga joylashtirish</h3>
    <p class="subtitle" style="margin:0 0 10px">Bo'sh o'rin: <b id="dorm-free-left">${room.free}</b> ta. Boshqa xonadagi o'quvchi bu ro'yxatda yo'q — avval o'sha xonadan chiqaring.</p>
    <input class="input is-search" id="dorm-place-search" placeholder="Ism yoki sinf bo'yicha qidirish" />
    <div class="panel pick-list" id="dorm-place-list" style="max-height:50vh;overflow:auto">
      ${
        candidates.length
          ? candidates
              .map(
                (student) => `
                  <label class="pick-item" data-name="${escapeHtml(`${student.name} ${student.class_name}`.toLowerCase())}">
                    <span class="pick-title">${escapeHtml(student.name)}<small>${escapeHtml(student.class_name)}</small></span>
                    <input type="checkbox" value="${student.id}" />
                  </label>`
              )
              .join("")
          : `<p class="subtitle" style="padding:10px">Joylashtirilmagan o'quvchi yo'q.</p>`
      }
    </div>
    <button class="btn" id="dorm-place-save" style="margin-top:12px">✅ Joylashtirish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  sheet.querySelector("#dorm-place-search").addEventListener("input", (event) => {
    const query = event.target.value.trim().toLowerCase();
    sheet.querySelectorAll("#dorm-place-list [data-name]").forEach((item) => {
      item.hidden = Boolean(query) && !item.dataset.name.includes(query);
    });
  });
  sheet.querySelectorAll("#dorm-place-list input[type=checkbox]").forEach((box) =>
    box.addEventListener("change", () => {
      if (box.checked && picked.size >= room.free) {
        box.checked = false;
        showToast(`Xonada ${room.free} ta bo'sh o'rin bor`);
        return;
      }
      box.checked ? picked.add(Number(box.value)) : picked.delete(Number(box.value));
      sheet.querySelector("#dorm-free-left").textContent = room.free - picked.size;
    })
  );
  sheet.querySelector("#dorm-place-save").addEventListener(
    "click",
    guarded(async () => {
      if (!picked.size) throw new Error("Kamida bitta o'quvchini tanlang");
      const { placed } = await api(`/api/dorm/rooms/${room.id}/residents`, {
        method: "POST",
        body: { student_ids: [...picked] },
      });
      close();
      showToast(`✅ ${placed} ta o'quvchi joylashtirildi`);
      await renderDormRoom(room.id);
    })
  );
}

// Kechki yo'qlama: o'quvchini bosing — Bor → Yo'q → Kasal → Ruxsat bilan; bir kun — bitta yo'qlama (qayta saqlansa yangilanadi)
async function renderDormCheckForm(room, date = null) {
  const data = await api(`/api/dorm/rooms/${room.id}/check${date ? `?check_date=${date}` : ""}`);
  const rows = data.rows.map((row) => ({ ...row }));
  const counts = () => rows.reduce((result, row) => ({ ...result, [row.status]: (result[row.status] || 0) + 1 }), {});

  showPage(`
    ${schoolPageHeader(`Yo'qlama — ${dormRoomTitle(room)}`, "back-dorm-room")}
    <p class="subtitle" style="margin:0">📅 ${formatDate(data.date)}${data.taken ? " · olingan, tahrirlash" : ""}</p>
    <div id="dorm-counts-host">${dormCountsHtml(counts())}</div>
    <p class="subtitle" style="margin:4px 0 8px">O'quvchini bosing: Bor → Yo'q → Kasal → Ruxsat bilan</p>
    <div class="panel" style="padding:4px 0">
      ${rows
        .map(
          (row, index) => `
            <button type="button" class="att-row" data-row="${index}">
              <span class="att-number">${index + 1}</span>
              <span class="att-name">${escapeHtml(row.name)}${row.class_name ? ` <small class="subtitle">${escapeHtml(row.class_name)}</small>` : ""}</span>
              <span class="att-status ${row.status}">${DORM_STATE_BY_ID[row.status].icon} ${DORM_STATE_BY_ID[row.status].label}</span>
            </button>`
        )
        .join("")}
    </div>
    <div class="att-save-bar">
      <button class="btn" id="save-dorm-check" style="margin:0">💾 Saqlash</button>
    </div>
  `);

  markUnsaved();
  document.querySelector('[data-action="back-dorm-room"]').addEventListener(
    "click",
    guarded(async () => {
      if (!(await confirmLeave())) return;
      await renderDormRoom(room.id);
    })
  );
  document.querySelectorAll(".att-row").forEach((button) =>
    button.addEventListener("click", () => {
      const row = rows[Number(button.dataset.row)];
      const order = DORM_STATES.map((state) => state.id);
      row.status = order[(order.indexOf(row.status) + 1) % order.length];
      const state = DORM_STATE_BY_ID[row.status];
      const pill = button.querySelector(".att-status");
      pill.className = `att-status ${row.status}`;
      pill.textContent = `${state.icon} ${state.label}`;
      document.getElementById("dorm-counts-host").innerHTML = dormCountsHtml(counts());
      telegram?.HapticFeedback?.selectionChanged?.();
    })
  );
  document.getElementById("save-dorm-check").addEventListener(
    "click",
    guarded(async () => {
      const marks = Object.fromEntries(rows.map((row) => [row.id, row.status]));
      const saved = await api(`/api/dorm/rooms/${room.id}/check`, {
        method: "PUT",
        body: { marks, check_date: data.date },
      });
      unsavedChanges = false;
      setExitProtection(false);
      showToast(
        `✅ Yo'qlama saqlandi: ✅ ${saved.counts.present} · ❌ ${saved.counts.absent} · 🤒 ${saved.counts.sick} · 🟡 ${saved.counts.excused}`
      );
      await renderDormRoom(room.id);
    })
  );
}

async function loadSchoolOverview() {
  try {
    const overview = await api("/api/schools/overview");
    schoolOverviewCache = overview;
    const page = document.querySelector('[data-school-tab="school"]');
    if (!page || !currentSchool) return;
    const fill = (id, html) => {
      const node = document.getElementById(id);
      if (node) node.innerHTML = html;
    };
    fill("school-stats", schoolStatsHtml(overview));
    fill("school-quick-actions", schoolQuickActionsHtml(currentSchool, overview));
    fill("school-attention", schoolAttentionHtml(currentSchool, overview));
    fill("school-announcements", schoolAnnouncementsHtml(overview));
    fill("school-chart", schoolChartHtml(overview));
    fill("school-payments-tile", schoolPaymentsTileHtml(overview));
    fill("school-unassigned-tile", schoolUnassignedTileHtml(overview));
    fill("school-schedule-tile", schoolScheduleTileHtml(overview));
  } catch (_) {
    /* holat ko'rinmasa ham bo'limlar ishlaydi */
  }
}

function schoolRoleLabel(school) {
  if (school.my_role === "owner") return "Admin";
  return POSITION_TITLES[school.my_position] || "O'qituvchi";
}

// Maktab bosh kartasi: katta raqam — bugungi davomat, ostida o'quvchi, sinf va qarzdor/dars soni
function schoolStatsHtml(overview) {
  const stats = overview?.stats;
  const value = (number) => (stats ? number : "…");
  const attendance = stats?.attendance_percent;
  // To'lovni ko'radiganlarga — qarzdorlar, qolganlarga — bugungi darslar soni
  const last =
    stats && stats.debtors !== null && stats.debtors !== undefined
      ? `<div class="hero-stat${stats.debtors ? " is-warn" : ""}"><b>${stats.debtors}</b><small>qarzdor</small></div>`
      : `<div class="hero-stat"><b>${value(stats?.lessons_today ?? 0)}</b><small>dars bugun</small></div>`;
  return `
    <div class="school-hero-label">Bugungi davomat</div>
    <div class="school-hero-value">${stats ? (attendance === null || attendance === undefined ? "—" : attendance) : "…"}${
      stats && attendance !== null && attendance !== undefined ? "<small>%</small>" : ""
    }</div>
    <div class="hero-stats school-hero-stats">
      <div class="hero-stat"><b>${value(stats?.students)}</b><small>o'quvchi</small></div>
      <div class="hero-stat"><b>${value(stats?.classes)}</b><small>sinf</small></div>
      ${last}
    </div>`;
}

function schoolQuickActionsHtml(school, overview) {
  const can = overview?.can || { payments: false, create_class: Boolean(school.can_create_classes), invite: isOwner(school) };
  const actions = [
    { target: "take-attendance", icon: svgIcon("clipboard"), label: "Davomat" },
    can.payments ? { target: "accept-payment", icon: svgIcon("cash"), label: "To'lov" } : null,
    { target: "add-results", icon: svgIcon("file"), label: "Natija" },
    can.create_class
      ? { target: "create-class", icon: svgIcon("plus"), label: "Sinf" }
      : can.invite
        ? { target: "invite-teacher", icon: svgIcon("userPlus"), label: "Taklif" }
        : { target: "classes-all", icon: svgIcon("layers"), label: "Sinflar" },
  ].filter(Boolean);
  return actions
    .map(
      (action) => `
        <button type="button" class="quick-action" data-school-menu="${action.target}">
          <span class="quick-action-icon">${action.icon}</span>
          <span>${action.label}</span>
        </button>`
    )
    .join("");
}

function schoolAttentionHtml(school, overview) {
  if (!overview) return "";
  const items = [];
  if (overview.needs_fee) {
    items.push({ target: "set-fee", icon: svgIcon("wallet"), tone: "warn", title: "Oylik to'lov summasi belgilanmagan", note: "Belgilang — keyin to'lovlar va qarzdorlar hisoblanadi" });
  }
  const missing = overview.missing_attendance || [];
  if (missing.length === 1) {
    items.push({ target: "open-class", classId: missing[0].id, icon: svgIcon("clipboard"), tone: "warn", title: `Bugun ${escapeHtml(missing[0].name)} sinfida davomat olinmagan`, note: "Bosing — sinf ochiladi" });
  } else if (missing.length > 1) {
    const names = missing.slice(0, 4).map((item) => escapeHtml(item.name)).join(", ") + (missing.length > 4 ? "…" : "");
    items.push({ target: "take-attendance", icon: svgIcon("clipboard"), tone: "warn", title: `Bugun ${missing.length} ta sinfda davomat olinmagan`, note: names });
  }
  const stats = overview.stats || {};
  if (stats.debtors) {
    items.push({
      target: "payments",
      icon: svgIcon("cash"),
      tone: "danger",
      title: `${stats.debtors} ta o'quvchi ${overview.month_label.split(" ")[0].toLowerCase()} uchun to'liq to'lamagan`,
      note: `Jami qarz: ${formatNumber(stats.debt_sum)} so'm`,
    });
  }
  if (overview.classes_without_curator) {
    items.push({ target: "classes-all", icon: svgIcon("cap"), tone: "info", title: `${overview.classes_without_curator} ta sinfga kurator tayinlanmagan`, note: "Sinf sozlamalaridan kurator tanlang" });
  }
  const birthdays = overview.birthdays || [];
  if (birthdays.length) {
    const names = birthdays.slice(0, 3).map((item) => escapeHtml(item.name) + (item.class_name ? ` (${escapeHtml(item.class_name)})` : "")).join(", ");
    items.push({
      target: birthdays.length === 1 && birthdays[0].kind === "staff" ? "teachers" : "classes-all",
      icon: svgIcon("cake"),
      tone: "party",
      title: birthdays.length === 1 ? "Bugun tug'ilgan kun!" : `Bugun ${birthdays.length} kishining tug'ilgan kuni`,
      note: names + (birthdays.length > 3 ? "…" : "") + " — tabriklashni unutmang",
    });
  }
  if (!items.length) {
    return `
      <div class="attention-ok">
        <span>✅</span>
        <span><b>Hammasi joyida</b><small>Bugun e'tibor talab qiladigan narsa yo'q</small></span>
      </div>`;
  }
  return `
    <p class="section-label" style="margin-top:22px">DIQQAT TALAB QILADI</p>
    <div class="attention-list">
      ${items
        .map(
          (item) => `
            <button type="button" class="attention-item is-${item.tone || "info"}" data-school-menu="${item.target}"${
              item.classId ? ` data-class-id="${item.classId}"` : ""
            }>
              <span class="attention-icon">${item.icon}</span>
              <span class="attention-text"><b>${item.title}</b><small>${item.note}</small></span>
              <span class="attention-arrow">›</span>
            </button>`
        )
        .join("")}
    </div>`;
}

// Oylar bo'yicha o'rtacha test natijasi — oddiy ustunli grafik (kutubxonasiz)
function schoolChartHtml(overview) {
  const rows = overview?.chart || [];
  if (!rows.some((row) => row.average !== null)) return "";
  const known = rows.filter((row) => row.average !== null);
  const last = known[known.length - 1];
  const previous = known[known.length - 2];
  const trend = previous ? Math.round((last.average - previous.average) * 10) / 10 : null;
  const trendHtml =
    trend === null
      ? ""
      : `<span class="chart-trend ${trend >= 0 ? "is-up" : "is-down"}">${trend >= 0 ? "▲" : "▼"} ${Math.abs(trend)}%</span>`;
  const bars = rows
    .map((row) => {
      const height = row.average === null ? 0 : Math.max(4, Math.round(row.average * 0.78)); // yozuvlarga joy qoladi
      const isLast = row === last;
      return `
        <div class="chart-col${isLast ? " is-current" : ""}" title="${row.tests} ta test">
          <span class="chart-value">${row.average === null ? "" : Math.round(row.average)}</span>
          <span class="chart-bar" style="height:${height}%"></span>
          <span class="chart-label">${row.label}</span>
        </div>`;
    })
    .join("");
  return `
    <p class="section-label" style="margin-top:22px">TEST NATIJALARI</p>
    <div class="panel school-chart">
      <div class="school-chart-head">
        <div><b>${Math.round(last.average)}%</b><small>o'rtacha natija · ${escapeHtml(last.label)}</small></div>
        ${trendHtml}
      </div>
      <div class="chart-bars">${bars}</div>
      <p class="subtitle" style="margin:8px 0 0;font-size:12px">${
        overview.can?.results ? "Barcha sinflarning test natijalari, oylar bo'yicha" : "Siz kiritgan test natijalari, oylar bo'yicha"
      }</p>
    </div>`;
}

function schoolPaymentsTileHtml(overview) {
  if (!overview?.can?.payments) return "";
  const stats = overview.stats || {};
  const note = overview.needs_fee
    ? "Summa belgilanmagan"
    : stats.debtors
      ? `${stats.debtors} qarzdor · ${formatNumber(stats.debt_sum)} so'm`
      : "Qarzdor yo'q";
  return schoolMenuItem("payments", svgIcon("wallet"), "O'quvchi to'lovlari", note, "wide");
}

// Sinf tanlash oynasi — bitta sinf bo'lsa darhol o'tadi
async function pickClassThen(title, choicesPromise, onPick) {
  const choices = await choicesPromise;
  if (!choices.length) {
    showToast("Sizda hali sinf yo'q");
    return;
  }
  if (choices.length === 1) {
    await onPick(choices[0].id);
    return;
  }
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 12px">${escapeHtml(title)}</h3>
    <div class="panel pick-list" style="max-height:55vh;overflow:auto">
      ${choices
        .map(
          (item) => `
            <button type="button" class="pick-item" data-pick-class="${item.id}">
              <span class="pick-title">${item.star ? "⭐ " : ""}${escapeHtml(item.name)}${item.note ? `<small>${escapeHtml(item.note)}</small>` : ""}</span>
              <span>›</span>
            </button>`
        )
        .join("")}
    </div>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:12px">Yopish</button>
  `);
  sheet.querySelectorAll("[data-pick-class]").forEach((button) => {
    button.addEventListener(
      "click",
      guarded(async () => {
        close();
        await onPick(Number(button.dataset.pickClass));
      })
    );
  });
}

// Davomat va natija uchun: maktabdagi barcha sinflar (o'zinikilar tepada)
async function attendanceClassChoices() {
  if (!myClassesCache) myClassesCache = await api("/api/classes");
  return myClassesCache.map((item) => ({
    id: item.id,
    name: item.name,
    star: item.is_curator,
    note: item.students_count ? `${item.students_count} ta o'quvchi` : "O'quvchi yo'q",
  }));
}

// To'lov uchun: faqat ruxsat bor sinflar (rahbariyat — hammasi, kurator — o'ziniki)
async function paymentClassChoices() {
  if (!schoolOverviewCache) schoolOverviewCache = await api("/api/schools/overview");
  return schoolOverviewCache.payment_classes || [];
}

async function startAttendanceFor(classId) {
  const schoolClass = await api(`/api/classes/${classId}`);
  currentClass = schoolClass;
  classDetailCache.set(schoolClass.id, schoolClass);
  if (!schoolClass.students.length) {
    showToast("Sinfda hali o'quvchi yo'q");
    openClassTab(schoolClass, "students");
    return;
  }
  renderAttendanceForm(schoolClass);
}

async function startClassTestFor(classId) {
  const schoolClass = await api(`/api/classes/${classId}`);
  currentClass = schoolClass;
  classDetailCache.set(schoolClass.id, schoolClass);
  if (!schoolClass.students.length) {
    showToast("Sinfda hali o'quvchi yo'q");
    openClassTab(schoolClass, "students");
    return;
  }
  renderClassTestForm(schoolClass);
}

/* ---------- 💰 O'quvchi to'lovlari ---------- */

const PAYMENT_STATUS = {
  paid: { label: "To'lagan", tone: "good" },
  partial: { label: "Qisman", tone: "mid" },
  unpaid: { label: "To'lamagan", tone: "low" },
  free: { label: "Bepul", tone: "none" },
};
const PAYMENT_METHOD_LABELS = { cash: "Naqd", card: "Karta", transfer: "O'tkazma" };

function money(value) {
  return `${formatNumber(value || 0)} so'm`;
}

function shiftMonth(month, delta) {
  const [year, number] = month.split("-").map(Number);
  const index = year * 12 + number - 1 + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/*
  Narx qaysi oydan amal qiladi. Har oyning qarzi o'sha oydagi narx bilan
  hisoblanadi: narx oshsa, to'langan eski oylar qarzga aylanmaydi.
  "Avvaldan" — barcha oylar uchun (masalan, eski narxni tiklash).
*/
const FEE_MONTH_NAMES = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];
const FEE_HISTORY_START = "0000-00";

function feeMonthName(month) {
  const [year, number] = month.split("-").map(Number);
  return `${FEE_MONTH_NAMES[number - 1]} ${year}`;
}

function feeMonthFieldHtml(id) {
  const now = new Date();
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const months = [];
  for (let delta = 3; delta >= -12; delta -= 1) months.push(shiftMonth(current, delta));
  return `
    <label class="field-label" for="${id}">Qaysi oydan</label>
    <select id="${id}">
      ${months
        .map((month) => `<option value="${month}" ${month === current ? "selected" : ""}>${feeMonthName(month)} dan${month === current ? " (shu oy)" : ""}</option>`)
        .join("")}
      <option value="${FEE_HISTORY_START}">Avvaldan (barcha oylar)</option>
    </select>
    <p class="subtitle" style="margin:4px 0 0">O'tgan oylar o'sha paytdagi narx bilan hisoblanadi — narx oshsa, to'langan oylar qarzga aylanmaydi.</p>`;
}

function feeHistoryHtml(history, fallbackLabel = "umumiy summa") {
  if (!history?.length) return "";
  return `
    <p class="section-label" style="margin-top:14px">NARXLAR TARIXI</p>
    <div class="fee-history">
      ${history
        .map(
          (row) =>
            `<div class="row" style="display:flex;justify-content:space-between;gap:12px;padding:4px 0"><span>${escapeHtml(row.label)}</span><b>${
              row.monthly_fee === null ? fallbackLabel : money(row.monthly_fee)
            }</b></div>`
        )
        .join("")}
    </div>`;
}

function loadFeeHistoryInto(holder, classId = null) {
  api(`/api/schools/fee-history${classId ? `?class_id=${classId}` : ""}`)
    .then(({ history }) => {
      if (holder.isConnected) holder.innerHTML = feeHistoryHtml(history);
    })
    .catch(() => {});
}

// "💰 To'lovlar" bo'limi: rahbariyat — umumiy hisobot, kurator — o'z sinfi
async function openPaymentsEntry() {
  if (currentSchool?.can_see_all_payments) {
    await renderPaymentsSummary();
    return;
  }
  await pickClassThen("To'lovlar — sinfni tanlang", paymentClassChoices(), (id) => renderClassPayments(id));
}

function openFeeSheet(onSaved = null) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">💰 Oylik to'lov summasi</h3>
    <p class="subtitle" style="margin:0 0 12px">Barcha o'quvchilar uchun bitta summa. Chegirmani har bir o'quvchiga alohida berasiz.</p>
    <label class="field-label" for="fee-input">Oyiga (so'm)</label>
    <input class="input" id="fee-input" type="number" inputmode="numeric" min="0" step="10000" value="${currentSchool?.monthly_fee || ""}" placeholder="Masalan: 450000" />
    ${feeMonthFieldHtml("fee-from-month")}
    <button class="btn" id="fee-save-button" style="margin-top:12px">💾 Saqlash</button>
    <div id="fee-history"></div>
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);
  loadFeeHistoryInto(sheet.querySelector("#fee-history"));
  sheet.querySelector("#fee-save-button").addEventListener(
    "click",
    guarded(async () => {
      const value = Number(sheet.querySelector("#fee-input").value);
      if (!Number.isFinite(value) || value < 0) throw new Error("Summani to'g'ri kiriting");
      const fromMonth = sheet.querySelector("#fee-from-month").value;
      const { school } = await api("/api/schools/fee", {
        method: "PUT",
        body: { monthly_fee: Math.round(value), from_month: fromMonth },
      });
      currentSchool = school;
      schoolOverviewCache = null;
      close();
      showToast(`✅ ${money(Math.round(value))} — ${fromMonth === FEE_HISTORY_START ? "barcha oylar uchun" : `${feeMonthName(fromMonth)} dan`}`);
      if (onSaved) await onSaved();
      else renderMySchool(school, { refresh: false });
    })
  );
}

// Katta summa ixcham: 12 000 000 → ["12", "mln so'm"], 48 600 000 → ["48,6", "mln so'm"]
function compactMoney(value) {
  const number = Number(value) || 0;
  const short = (amount) => String(Math.round(amount * 10) / 10).replace(".", ",");
  if (number >= 1_000_000) return [short(number / 1_000_000), "mln so'm"];
  if (number >= 10_000) return [short(number / 1_000), "ming so'm"];
  return [formatNumber(number), "so'm"];
}

// To'lovlar bosh kartasi: tushgan summa katta, ostida reja bo'yicha chiziq va qisqa izoh
function paymentTotalsHtml(totals, extra = "") {
  const collected = totals.due ? Math.round((totals.paid / totals.due) * 100) : 0;
  const [paidValue, paidUnit] = compactMoney(totals.paid);
  const [dueValue, dueUnit] = compactMoney(totals.due);
  const [debtValue, debtUnit] = compactMoney(totals.remaining);
  return `
    <section class="hero-card payments-hero">
      <div class="payments-hero-top">
        <div><small>Tushgan</small><b>${paidValue}<em>${paidUnit}</em></b></div>
        <span class="hero-chip is-sun">${collected}%</span>
      </div>
      <div class="payments-progress"><span style="width:${Math.min(collected, 100)}%"></span></div>
      <p class="payments-hero-sub">Reja ${dueValue} ${dueUnit} · qarz ${debtValue} ${debtUnit} · ${totals.debtors} ta qarzdor</p>
      ${extra}
    </section>`;
}

function monthSwitchHtml(month, label) {
  return `
    <div class="month-switch">
      <button type="button" class="icon-button" data-month="${shiftMonth(month, -1)}" aria-label="Oldingi oy">‹</button>
      <b>${escapeHtml(label)}</b>
      <button type="button" class="icon-button" data-month="${shiftMonth(month, 1)}" aria-label="Keyingi oy">›</button>
    </div>`;
}

// Rahbariyat uchun: maktab bo'yicha oylik hisobot
async function renderPaymentsSummary(month = null) {
  const summary = await api(`/api/schools/payments/summary${month ? `?month=${month}` : ""}`);
  const canSetFee = Boolean(currentSchool?.can_set_fee);
  const rows = summary.classes.length
    ? summary.classes
        .map(
          (row) => `
            <button type="button" class="student-card" data-class-payments="${row.id}">
              <span class="student-avatar is-class">${escapeHtml(row.name.slice(0, 4))}</span>
              <span class="student-info">
                <b>${escapeHtml(row.name)}</b>
                <small>${row.students} o'quvchi · ${compactMoney(row.paid).join(" ")} / ${compactMoney(row.due).join(" ")}${
                  row.own_fee ? ` · narxi ${formatNumber(row.monthly_fee)}` : ""
                }</small>
              </span>
              ${
                row.debtors
                  ? `<span class="rate-badge low">${row.debtors} qarzdor</span>`
                  : `<span class="rate-badge good">✓</span>`
              }
            </button>`
        )
        .join("")
    : `<div class="empty-state"><div style="font-size:42px">📚</div><p>Maktabda hali sinf yo'q.</p></div>`;

  showPage(`
    <div data-school-tab="payments">
      ${schoolSubHeader("O'quvchi to'lovlari")}
      ${monthSwitchHtml(summary.month, summary.month_label)}
      ${
        summary.monthly_fee || summary.classes.some((row) => row.monthly_fee)
          ? paymentTotalsHtml(summary.totals)
          : `<div class="card warning-card" ${canSetFee ? 'data-action="set-fee"' : ""}><div class="card-icon">💰</div><div class="card-body">
               <h3 style="margin:0">Oylik to'lov summasi belgilanmagan</h3>
               <p style="margin:4px 0 0">${
                 canSetFee ? "Avval summani belgilang — keyin qarzdorlar hisoblanadi." : "Summani admin yoki direktor belgilaydi."
               }</p></div></div>`
      }
      ${
        canSetFee
          ? `<button type="button" class="btn btn-ghost" data-action="set-fee" style="margin:0 0 4px">⚙️ Umumiy oylik summa: ${
              summary.monthly_fee ? money(summary.monthly_fee) : "belgilanmagan"
            }</button>
            <p class="subtitle" style="margin:0 0 14px">Sinfning o'z narxi bo'lsa — sinf sozlamalarida (⚙️) belgilanadi.</p>`
          : `<p class="subtitle" style="margin:0 0 14px">Umumiy oylik summa: <b>${
              summary.monthly_fee ? money(summary.monthly_fee) : "belgilanmagan"
            }</b></p>`
      }
      <p class="section-label">SINFLAR BO'YICHA</p>
      <div class="student-list">${rows}</div>
    </div>
  `);

  wireSchoolSubPage();
  document.querySelectorAll('[data-action="set-fee"]').forEach((button) =>
    button.addEventListener("click", () => openFeeSheet(() => renderPaymentsSummary(summary.month)))
  );
  document.querySelectorAll("[data-month]").forEach((button) =>
    button.addEventListener("click", guarded(() => renderPaymentsSummary(button.dataset.month)))
  );
  document.querySelectorAll("[data-class-payments]").forEach((button) =>
    button.addEventListener("click", guarded(() => renderClassPayments(Number(button.dataset.classPayments), summary.month)))
  );
}

// Sinf to'lovlari: oy bo'yicha holat, qarzdorlar tepada
async function renderClassPayments(classId, month = null) {
  const info = await api(`/api/classes/${classId}/payments${month ? `?month=${month}` : ""}`);
  const rows = info.students.length
    ? info.students
        .map((row) => {
          const status = PAYMENT_STATUS[row.status] || PAYMENT_STATUS.unpaid;
          const note =
            row.status === "paid"
              ? `${money(row.paid)} to'langan`
              : row.status === "free"
                ? "To'lovdan ozod"
                : `Qoldi: ${money(row.remaining)}${row.paid ? ` · to'langan ${formatNumber(row.paid)}` : ""}`;
          return `
            <button type="button" class="student-card" data-student-payments="${row.id}">
              <span class="student-avatar">${initials(row.name)}</span>
              <span class="student-info">
                <b>${escapeHtml(row.name)}</b>
                <small>${note}${row.discount ? ` · chegirma ${row.discount}%` : ""}</small>
              </span>
              <span class="pay-side"><b>${formatNumber(row.due || row.paid || 0)}</b><span class="rate-badge ${status.tone}">${status.label}</span></span>
            </button>`;
        })
        .join("")
    : `<div class="empty-state"><div style="font-size:42px">👨‍🎓</div><p>Sinfda hali o'quvchi yo'q.</p></div>`;

  showPage(`
    <div data-school-tab="class-payments">
      ${schoolPageHeader(`To'lovlar — ${info.class_name}`, "back-payments")}
      ${monthSwitchHtml(info.month, info.month_label)}
      ${
        info.monthly_fee
          ? paymentTotalsHtml(
              info.totals,
              info.totals.debtors ? `<button type="button" class="btn btn-sun" id="copy-debtors-button">📋 Qarzdorlar ro'yxatini yuborish</button>` : ""
            )
          : `<div class="notice">Maktabning oylik to'lov summasi hali belgilanmagan — uni admin yoki direktor belgilaydi.</div>`
      }
      ${
        info.students.length
          ? `<div class="tabs pay-filter" role="tablist">
               <button type="button" class="tab active" data-pay-filter="all">Hammasi</button>
               <button type="button" class="tab" data-pay-filter="debt">Qarzdor · ${info.totals.debtors}</button>
               <button type="button" class="tab" data-pay-filter="paid">To'lagan</button>
             </div>`
          : `<p class="section-label">O'QUVCHILAR</p>`
      }
      <div class="student-list">${rows}</div>
    </div>
  `);

  // Ro'yxat filtri: qarzdorlar (qisman yoki to'lamagan) yoki to'laganlar
  const statusOf = Object.fromEntries(info.students.map((row) => [String(row.id), row.status]));
  document.querySelectorAll("[data-pay-filter]").forEach((tab) =>
    tab.addEventListener("click", () => {
      document.querySelectorAll("[data-pay-filter]").forEach((item) => item.classList.toggle("active", item === tab));
      document.querySelectorAll("[data-student-payments]").forEach((card) => {
        const status = statusOf[card.dataset.studentPayments];
        const show =
          tab.dataset.payFilter === "all" ||
          (tab.dataset.payFilter === "debt" ? ["unpaid", "partial"].includes(status) : status === "paid");
        card.hidden = !show;
      });
    })
  );

  hideSchoolNavs();
  document.querySelector('[data-action="back-payments"]').addEventListener(
    "click",
    guarded(async () => {
      if (currentSchool?.can_see_all_payments) await renderPaymentsSummary(info.month);
      else renderMySchool(currentSchool);
    })
  );
  document.querySelectorAll("[data-month]").forEach((button) =>
    button.addEventListener("click", guarded(() => renderClassPayments(classId, button.dataset.month)))
  );
  document.getElementById("copy-debtors-button")?.addEventListener(
    "click",
    guarded(async () => {
      const { text } = await api(`/api/classes/${classId}/debtors?month=${info.month}`);
      shareText(text, "📋 Qarzdorlar ro'yxati nusxalandi");
    })
  );
  document.querySelectorAll("[data-student-payments]").forEach((button) =>
    button.addEventListener("click", guarded(() => renderStudentPayments(classId, Number(button.dataset.studentPayments), info.month)))
  );
}

// Matnni Telegram orqali ulashish (bo'lmasa — nusxalash)
function shareText(text, copiedMessage) {
  if (telegram?.openTelegramLink) {
    openExternalLink(`https://t.me/share/url?url=${encodeURIComponent(" ")}&text=${encodeURIComponent(text)}`);
  } else {
    copyToClipboard(text, copiedMessage);
  }
}

function hideSchoolNavs() {
  document.querySelectorAll("#school-nav-host, #class-nav-host").forEach((host) => (host.hidden = true));
}

// O'quvchi to'lovlari: oylar, umumiy qarz, to'lov qabul qilish, cheklar
async function renderStudentPayments(classId, studentId, backMonth = null) {
  const info = await api(`/api/classes/${classId}/students/${studentId}/payments`);
  const debtMonths = info.months.filter((row) => row.remaining > 0);

  const monthsHtml = info.months
    .map((row) => {
      const status = PAYMENT_STATUS[row.status] || PAYMENT_STATUS.unpaid;
      return `
        <div class="pay-month">
          <span><b>${escapeHtml(row.label)}</b><small>${
            row.status === "paid" ? money(row.paid) : row.status === "free" ? "—" : `qoldi ${money(row.remaining)}`
          }</small></span>
          <span class="rate-badge ${status.tone}">${status.label}</span>
        </div>`;
    })
    .join("");

  const historyHtml = info.payments.length
    ? info.payments
        .map(
          (payment) => `
            <div class="pay-history${payment.cancelled ? " is-cancelled" : ""}">
              <div class="pay-history-main">
                <b>№ ${payment.receipt_no} · ${money(payment.amount)}</b>
                <small>${escapeHtml(payment.month_label)} · ${escapeHtml(payment.method_label)} · ${escapeHtml(dateLabel(payment.paid_on))} · ${escapeHtml(payment.created_by)}</small>
                ${payment.cancelled ? `<small class="danger-text">Bekor qilingan: ${escapeHtml(payment.cancel_reason)}</small>` : ""}
              </div>
              <div class="pay-history-actions">
                <button type="button" class="share-pill" data-receipt="${payment.id}">🧾 Chek</button>
                ${payment.cancelled ? "" : `<button type="button" class="share-pill" data-cancel-payment="${payment.id}">✖</button>`}
              </div>
            </div>`
        )
        .join("")
    : `<p class="subtitle" style="margin:6px 0 0">Hali to'lov qilinmagan.</p>`;

  showPage(`
    <div data-school-tab="student-payments">
      ${schoolPageHeader(info.student.name, "back-class-payments")}
      <p class="subtitle" style="margin:-4px 0 12px">${escapeHtml(info.student.class_name)} sinfi · oyiga ${money(info.due)}${
        info.discount ? ` (chegirma ${info.discount}%)` : ""
      }</p>
      <section class="hero-card payments-hero">
        <div class="payments-hero-top">
          <div><small>Umumiy qarz</small><b>${money(info.total_debt)}</b></div>
          <span class="hero-chip ${info.total_debt ? "" : "is-sun"}">${info.total_debt ? `${debtMonths.length} oy` : "Qarz yo'q"}</span>
        </div>
        ${info.monthly_fee ? `<button type="button" class="btn btn-sun" id="accept-payment-button">💵 To'lov qabul qilish</button>` : ""}
      </section>
      <div class="two-buttons">
        <button type="button" class="btn btn-ghost" id="discount-button">🏷 Chegirma: ${info.discount}%</button>
        ${info.total_debt ? `<button type="button" class="btn btn-ghost" id="reminder-button">✉️ Eslatma</button>` : ""}
      </div>
      <p class="section-label" style="margin-top:18px">OYLAR</p>
      <div class="panel pay-months">${monthsHtml}</div>
      <p class="section-label" style="margin-top:18px">TO'LOVLAR TARIXI</p>
      <div class="pay-history-list">${historyHtml}</div>
    </div>
  `);

  hideSchoolNavs();
  const reload = () => renderStudentPayments(classId, studentId, backMonth);
  document.querySelector('[data-action="back-class-payments"]').addEventListener(
    "click",
    guarded(() => renderClassPayments(classId, backMonth))
  );
  document.getElementById("accept-payment-button")?.addEventListener("click", () => openPaymentSheet(classId, info, reload));
  document.getElementById("discount-button").addEventListener("click", () => openDiscountSheet(classId, info, reload));
  document.getElementById("reminder-button")?.addEventListener(
    "click",
    guarded(async () => {
      const { text } = await api(`/api/classes/${classId}/students/${studentId}/reminder`);
      shareText(text, "📋 Eslatma matni nusxalandi — ota-onaga yuboring");
    })
  );
  document.querySelectorAll("[data-receipt]").forEach((button) =>
    button.addEventListener("click", guarded(() => sendReceipt(Number(button.dataset.receipt))))
  );
  document.querySelectorAll("[data-cancel-payment]").forEach((button) =>
    button.addEventListener("click", () => openCancelPaymentSheet(Number(button.dataset.cancelPayment), reload))
  );
}

async function sendReceipt(paymentId) {
  if (sendsViaBot()) {
    await api(`/api/payments/${paymentId}/send`, { method: "POST", body: {} });
    showToast("✅ Chek bot chatiga yuborildi — u yerdan ota-onaga uzating");
  } else {
    await downloadFile(`/api/payments/${paymentId}/receipt`, `chek_${paymentId}.png`);
  }
}

function openPaymentSheet(classId, info, onDone) {
  // Eng eski qarzli oy tanlanadi; qarz bo'lmasa — keyingi oy uchun oldindan to'lov
  const debts = info.months.filter((row) => row.remaining > 0).reverse();
  const current = info.months[0]?.month || new Date().toISOString().slice(0, 7);
  const options = debts.length
    ? debts
    : [1, 2, 3].map((delta) => ({ month: shiftMonth(current, delta), label: shiftMonth(current, delta), remaining: info.due }));
  const today = new Date().toISOString().slice(0, 10);

  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 12px">💵 To'lov — ${escapeHtml(info.student.name)}</h3>
    <label class="field-label" for="pay-month">Qaysi oy uchun</label>
    <select id="pay-month">
      ${options.map((row) => `<option value="${row.month}" data-remaining="${row.remaining}">${escapeHtml(row.label)} — qoldi ${formatNumber(row.remaining)}</option>`).join("")}
    </select>
    <label class="field-label" for="pay-amount">Summa (so'm)</label>
    <input class="input" id="pay-amount" type="number" inputmode="numeric" min="1" value="${options[0]?.remaining || ""}" />
    <label class="field-label">To'lov usuli</label>
    <div class="choice-toggle" id="pay-method">
      ${Object.entries(PAYMENT_METHOD_LABELS)
        .map(([id, label], index) => `<button type="button" data-method="${id}"${index === 0 ? ' class="active"' : ""}>${label}</button>`)
        .join("")}
    </div>
    <label class="field-label" for="pay-date">Sana</label>
    <input class="input" id="pay-date" type="date" value="${today}" max="${today}" />
    <label class="field-label" for="pay-note">Izoh (ixtiyoriy)</label>
    <input class="input" id="pay-note" maxlength="300" placeholder="Masalan: onasi olib keldi" />
    <button class="btn" id="pay-save-button" style="margin-top:14px">✅ Qabul qilish</button>
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);

  let method = "cash";
  sheet.querySelector("#pay-month").addEventListener("change", (event) => {
    sheet.querySelector("#pay-amount").value = event.target.selectedOptions[0].dataset.remaining;
  });
  sheet.querySelector("#pay-method").addEventListener("click", (event) => {
    const button = event.target.closest("[data-method]");
    if (!button) return;
    method = button.dataset.method;
    sheet.querySelectorAll("#pay-method [data-method]").forEach((item) => item.classList.toggle("active", item === button));
  });
  sheet.querySelector("#pay-save-button").addEventListener(
    "click",
    guarded(async () => {
      const amount = Math.round(Number(sheet.querySelector("#pay-amount").value));
      if (!amount || amount <= 0) throw new Error("Summani kiriting");
      const result = await api(`/api/classes/${classId}/students/${info.student.id}/payments`, {
        method: "POST",
        body: {
          month: sheet.querySelector("#pay-month").value,
          amount,
          method,
          paid_on: sheet.querySelector("#pay-date").value || today,
          note: sheet.querySelector("#pay-note").value.trim(),
        },
      });
      schoolOverviewCache = null;
      close();
      await onDone();
      openPaymentDoneSheet(result.payment);
    })
  );
}

// To'lov qabul qilingandan keyin: chekni darhol ota-onaga yuborish taklifi
function openPaymentDoneSheet(payment) {
  const { sheet, close } = openSheet(`
    <div style="text-align:center;padding:4px 0 8px">
      <div style="font-size:46px">✅</div>
      <h3 style="margin:6px 0 4px">${money(payment.amount)} qabul qilindi</h3>
      <p class="subtitle" style="margin:0">Chek № ${payment.receipt_no} · ${escapeHtml(payment.month_label)} · ${escapeHtml(payment.method_label)}</p>
    </div>
    <button class="btn" id="done-receipt-button">🧾 Chekni ota-onaga yuborish</button>
    <button class="btn btn-ghost" data-sheet-close>Yopish</button>
  `);
  sheet.querySelector("#done-receipt-button").addEventListener(
    "click",
    guarded(async () => {
      await sendReceipt(payment.id);
      close();
    })
  );
}

function openDiscountSheet(classId, info, onDone) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">🏷 Chegirma — ${escapeHtml(info.student.name)}</h3>
    <p class="subtitle" style="margin:0 0 12px">Oylik summa: ${money(info.monthly_fee)}. 100% — to'lovdan to'liq ozod.</p>
    <div class="choice-toggle" id="discount-presets">
      ${[0, 10, 20, 30, 50, 100].map((value) => `<button type="button" data-percent="${value}"${value === info.discount ? ' class="active"' : ""}>${value}%</button>`).join("")}
    </div>
    <label class="field-label" for="discount-input">Yoki o'zingiz kiriting (%)</label>
    <input class="input" id="discount-input" type="number" min="0" max="100" value="${info.discount}" />
    <button class="btn" id="discount-save-button" style="margin-top:12px">💾 Saqlash</button>
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);
  sheet.querySelector("#discount-presets").addEventListener("click", (event) => {
    const button = event.target.closest("[data-percent]");
    if (!button) return;
    sheet.querySelector("#discount-input").value = button.dataset.percent;
    sheet.querySelectorAll("#discount-presets [data-percent]").forEach((item) => item.classList.toggle("active", item === button));
  });
  sheet.querySelector("#discount-save-button").addEventListener(
    "click",
    guarded(async () => {
      const percent = Math.round(Number(sheet.querySelector("#discount-input").value));
      if (!(percent >= 0 && percent <= 100)) throw new Error("Chegirma 0 dan 100 gacha bo'ladi");
      await api(`/api/classes/${classId}/students/${info.student.id}/discount`, { method: "PUT", body: { percent } });
      schoolOverviewCache = null;
      close();
      showToast(`✅ Chegirma: ${percent}%`);
      await onDone();
    })
  );
}

function openCancelPaymentSheet(paymentId, onDone) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">✖ To'lovni bekor qilish</h3>
    <p class="subtitle" style="margin:0 0 12px">To'lov o'chirilmaydi — sababi bilan tarixda qoladi.</p>
    <label class="field-label" for="cancel-reason">Sababi</label>
    <input class="input" id="cancel-reason" maxlength="300" placeholder="Masalan: summa xato kiritildi" />
    <button class="btn btn-danger" id="cancel-save-button" style="margin-top:12px">Bekor qilish</button>
    <button class="btn btn-ghost" data-sheet-close>Yopish</button>
  `);
  sheet.querySelector("#cancel-save-button").addEventListener(
    "click",
    guarded(async () => {
      const reason = sheet.querySelector("#cancel-reason").value.trim();
      if (reason.length < 3) throw new Error("Sababini yozing");
      await api(`/api/payments/${paymentId}/cancel`, { method: "POST", body: { reason } });
      schoolOverviewCache = null;
      close();
      showToast("To'lov bekor qilindi");
      await onDone();
    })
  );
}

/* ---------- 📅 Bugungi darslar va 📢 e'lonlar ---------- */

const LESSON_STATE = {
  now: { label: "Hozir", tone: "is-now" },
  next: { label: "Keyin", tone: "is-next" },
  done: { label: "Tugadi", tone: "is-done" },
};

function schoolScheduleTileHtml(overview) {
  const count = overview?.stats?.lessons_today;
  const note = overview ? (count ? `Bugun ${count} ta dars` : "Bugun dars yo'q") : "Bugun va haftalik";
  return schoolMenuItem("schedule", svgIcon("calendar"), "Dars jadvali", note);
}

function todayLessonsHtml(overview) {
  const lessons = overview.today_lessons || [];
  if (!lessons.length) {
    return `
      <div class="panel today-empty" style="margin-top:16px">
        <span>📅</span>
        <span><b>Bugun ${escapeHtml((overview.weekday_label || "").toLowerCase())} — darslar yo'q</b><small>${
          overview.can?.schedule ? "Jadval tuzilmagan bo'lsa, \"Sinflar\" bo'limida tuzing" : "Haftalik jadval — \"Mening\" bo'limida"
        }</small></span>
      </div>`;
  }
  const rows = lessons.map((lesson) => {
    const state = LESSON_STATE[lesson.state] || LESSON_STATE.next;
    // Dars boshlangan yoki tugagan, davomat olinmagan — shu yerdan olish mumkin
    const action = lesson.attendance_taken
      ? `<span class="lesson-done">✓ Davomat</span>`
      : lesson.state !== "next"
        ? `<button type="button" class="share-pill lesson-take" data-take-class="${lesson.class_id}">📋 Olish</button>`
        : `<span class="lesson-state ${state.tone}">${state.label}</span>`;
    return `
      <div class="lesson-row ${state.tone}${lesson.mine ? " is-mine" : ""}">
        <span class="lesson-time"><b>${lesson.start_time}</b><small>${lesson.end_time}</small></span>
        <div class="lesson-card">
          <span class="lesson-info">
            <b>${escapeHtml(lesson.subject || "Dars")} · ${escapeHtml(lesson.class_name)}</b>
            <small>${lesson.teacher_name ? escapeHtml(lesson.teacher_name) : "O'qituvchi belgilanmagan"}${lesson.state === "now" ? " · hozir" : ""}</small>
          </span>
          ${action}
        </div>
      </div>`;
  });
  return `
    <p class="section-label" style="margin-top:16px">${escapeHtml((overview.weekday_label || "").toUpperCase())} · ${lessons.length} TA DARS</p>
    <div class="lesson-timeline">${rows.join("")}</div>`;
}

function schoolAnnouncementsHtml(overview) {
  if (!overview) return "";
  const items = overview.announcements || [];
  if (!items.length && !overview.can?.announce) return "";
  const cards = items
    .map(
      (item) => `
        <button type="button" class="announce-card" data-school-menu="announcements">
          <span class="announce-tag">${item.class_name ? escapeHtml(item.class_name) : "Maktab"}</span>
          <b>${escapeHtml(item.title)}</b>
          ${item.body ? `<small>${escapeHtml(item.body.length > 90 ? `${item.body.slice(0, 90)}…` : item.body)}</small>` : ""}
          <em>${escapeHtml(item.author)} · ${escapeHtml(dayLabel(item.created_at))}</em>
        </button>`
    )
    .join("");
  return `
    <div class="section-row" style="margin:22px 0 10px">
      <p class="section-label" style="margin:0">E'LONLAR</p>
      ${overview.can?.announce ? `<button type="button" class="share-pill" data-school-menu="new-announcement">+ E'lon</button>` : ""}
    </div>
    ${cards || `<p class="subtitle" style="margin:0">Hali e'lon yo'q. Ota-onalar majlisi, tadbir yoki o'zgarish haqida yozing.</p>`}
    ${items.length ? `<button type="button" class="link-button" data-school-menu="announcements">Barcha e'lonlar ›</button>` : ""}`;
}

/* ---------- 📅 Sinf jadvali ---------- */

const WEEKDAY_NAMES = ["Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"];
const WEEKDAY_SHORT = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];

function weekScheduleHtml(slots, { showClass = false, editable = false, addable = editable } = {}) {
  const today = (new Date().getDay() + 6) % 7; // JS: 0 — yakshanba; bizda 0 — dushanba
  const days = WEEKDAY_NAMES.map((name, index) => ({ name, index, slots: slots.filter((slot) => slot.weekday === index) }));
  return days
    .filter((day) => day.slots.length || (addable && day.index < 6))
    .map(
      (day) => `
        <p class="section-label" style="margin-top:16px">${day.name.toUpperCase()}${day.index === today ? " · BUGUN" : ""}</p>
        <div class="panel lesson-list">
          ${
            day.slots.length
              ? day.slots
                  .map(
                    (slot) => `
                      <${editable ? `button type="button" data-edit-slot="${slot.id}"` : "div"} class="lesson-row">
                        <span class="lesson-time"><b>${slot.start_time}</b><small>${slot.end_time}</small></span>
                        <span class="lesson-info">
                          <b>${escapeHtml(slot.subject || "Dars")}${showClass ? ` · ${escapeHtml(slot.class_name)}` : ""}</b>
                          <small>${slot.teacher_name ? escapeHtml(slot.teacher_name) : "O'qituvchi belgilanmagan"}</small>
                        </span>
                        ${editable ? `<span class="attention-arrow">›</span>` : ""}
                      </${editable ? "button" : "div"}>`
                  )
                  .join("")
              : `<p class="subtitle" style="margin:10px 0">Dars yo'q</p>`
          }
          ${addable ? `<button type="button" class="lesson-add" data-add-slot="${day.index}">+ ${day.name}ga dars qo'shish</button>` : ""}
        </div>`
    )
    .join("");
}

function openSlotSheet(schoolClass, slot, allSlots, onSaved) {
  const editing = Boolean(slot?.id);
  // Yangi dars — shu kundagi oxirgi darsdan 10 daqiqa keyin, 45 daqiqalik
  const sameDay = allSlots.filter((item) => item.weekday === slot.weekday).sort((a, b) => a.end_time.localeCompare(b.end_time));
  const toMinutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
  const toText = (total) => `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  const start = slot.start_time || (sameDay.length ? toText(toMinutes(sameDay[sameDay.length - 1].end_time) + 10) : "08:30");
  const end = slot.end_time || toText(toMinutes(start) + 45);
  const teachers = currentSchool?.members || [];

  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 12px">${editing ? "✏️ Darsni tahrirlash" : "+ Yangi dars"} — ${escapeHtml(schoolClass.name)}</h3>
    <label class="field-label">Kun</label>
    <div class="choice-toggle weekday-toggle" id="slot-weekday">
      ${WEEKDAY_SHORT.map((name, index) => `<button type="button" data-weekday="${index}"${index === slot.weekday ? ' class="active"' : ""}>${name}</button>`).join("")}
    </div>
    <div class="slot-times">
      <label>Boshlanadi<input type="text" class="input time-input" inputmode="numeric" maxlength="5" placeholder="08:00" autocomplete="off" id="slot-start" value="${start}" /></label>
      <span class="slot-times-dash">—</span>
      <label>Tugaydi<input type="text" class="input time-input" inputmode="numeric" maxlength="5" placeholder="08:00" autocomplete="off" id="slot-end" value="${end}" /></label>
    </div>
    <label class="field-label" for="slot-subject">Fan</label>
    <input class="input" id="slot-subject" maxlength="100" list="slot-subjects" value="${escapeHtml(slot.subject || "")}" placeholder="Masalan: Matematika" />
    <datalist id="slot-subjects">${schoolSubjectOptions().map((item) => `<option value="${escapeHtml(item)}"></option>`).join("")}</datalist>
    <label class="field-label" for="slot-teacher">O'qituvchi</label>
    <select id="slot-teacher">
      <option value="">— Belgilanmagan —</option>
      ${teachers
        .map(
          (member) =>
            `<option value="${member.user_id}"${member.user_id === slot.teacher_user_id ? " selected" : ""}>${escapeHtml(member.name)}${
              member.subjects?.length ? ` (${escapeHtml(member.subjects.join(", "))})` : ""
            }</option>`
        )
        .join("")}
    </select>
    <button class="btn" id="slot-save-button" style="margin-top:14px">💾 Saqlash</button>
    ${editing ? `<button class="btn btn-ghost danger-text" id="slot-delete-button">🗑 Darsni o'chirish</button>` : ""}
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);

  let weekday = slot.weekday;
  sheet.querySelector("#slot-weekday").addEventListener("click", (event) => {
    const button = event.target.closest("[data-weekday]");
    if (!button) return;
    weekday = Number(button.dataset.weekday);
    sheet.querySelectorAll("#slot-weekday [data-weekday]").forEach((item) => item.classList.toggle("active", item === button));
  });
  // Fan tanlansa — shu fanni o'tadigan o'qituvchi avtomatik tanlanadi (bitta bo'lsa)
  sheet.querySelector("#slot-subject").addEventListener("change", (event) => {
    const select = sheet.querySelector("#slot-teacher");
    if (select.value) return;
    const matches = teachers.filter((member) => (member.subjects || []).includes(event.target.value.trim()));
    if (matches.length === 1) select.value = String(matches[0].user_id);
  });
  sheet.querySelector("#slot-save-button").addEventListener(
    "click",
    guarded(async () => {
      const body = {
        weekday,
        start_time: sheet.querySelector("#slot-start").value,
        end_time: sheet.querySelector("#slot-end").value,
        subject: sheet.querySelector("#slot-subject").value.trim(),
        teacher_user_id: Number(sheet.querySelector("#slot-teacher").value) || null,
      };
      if (!body.start_time || !body.end_time) throw new Error("Dars vaqtini kiriting");
      await api(editing ? `/api/schedule/${slot.id}` : `/api/classes/${schoolClass.id}/schedule`, {
        method: editing ? "PUT" : "POST",
        body,
      });
      schoolOverviewCache = null;
      close();
      showToast(editing ? "✅ Dars yangilandi" : "✅ Dars qo'shildi");
      await onSaved();
    })
  );
  sheet.querySelector("#slot-delete-button")?.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm("Bu darsni jadvaldan o'chirasizmi?"))) return;
      await api(`/api/schedule/${slot.id}`, { method: "DELETE" });
      schoolOverviewCache = null;
      close();
      showToast("Dars o'chirildi");
      await onSaved();
    })
  );
}

/* ---------- 📅 Dars jadvali — bitta bo'lim: bugun, mening haftam, sinflar ---------- */

const SCHEDULE_VIEWS = [
  { id: "today", label: "Bugun" },
  { id: "mine", label: "Mening" },
  { id: "classes", label: "Sinflar" },
];
let scheduleView = "today";
let scheduleClassId = null;

async function renderSchedule(view = scheduleView, classId = scheduleClassId) {
  scheduleView = view;
  let body = "";
  let wire = () => {};

  if (view === "plan") {
    const data = await api("/api/schools/timetable");
    body = timetablePlanHtml(data);
    wire = () => wireTimetablePlan(data);
  } else if (view === "today") {
    const overview = await api("/api/schools/overview");
    schoolOverviewCache = overview;
    body = todayLessonsHtml(overview);
  } else if (view === "mine") {
    const { slots } = await api("/api/schools/my-schedule");
    body = slots.length
      ? `<p class="subtitle" style="margin:16px 0 0">Haftasiga ${slots.length} ta dars o'tasiz.</p>${weekScheduleHtml(slots, { showClass: true })}`
      : `<div class="empty-state"><div style="font-size:42px">📅</div><p>Jadvalda sizga dars biriktirilmagan.</p>
           <p class="subtitle">Rahbariyat yoki kurator sinf jadvalini tuzganda sizni o'qituvchi sifatida tanlaydi.</p></div>`;
  } else {
    const classes = await attendanceClassChoices();
    if (!classes.length) {
      body = `<div class="empty-state"><div style="font-size:42px">🏫</div><p>Maktabda hali sinf yo'q.</p></div>`;
    } else {
      const current = classes.find((item) => item.id === classId) || classes.find((item) => item.star) || classes[0];
      scheduleClassId = current.id;
      const schedule = await api(`/api/classes/${current.id}/schedule`);
      const schoolClass = { id: current.id, name: current.name };
      const grid = schedule.shift ? classGridParts(schedule) : null;
      body = `
        <div class="class-chips">
          ${classes
            .map(
              (item) =>
                `<button type="button" class="class-chip${item.id === current.id ? " active" : ""}" data-schedule-class="${item.id}">${
                  item.star ? "⭐ " : ""
                }${escapeHtml(item.name)}</button>`
            )
            .join("")}
        </div>
        ${
          grid
            ? grid.html
            : !schedule.slots.length && !schedule.can_edit
            ? `<div class="empty-state"><div style="font-size:42px">📅</div><p>${escapeHtml(current.name)} jadvali hali tuzilmagan.</p>
                 <p class="subtitle">Uni rahbariyat yoki sinf kuratori tuzadi.</p></div>`
            : `<p class="subtitle" style="margin:12px 0 0">${
                schedule.can_edit
                  ? "Darsni bosing — tahrirlash yoki o'chirish. Bir vaqtda sinfda ikki dars, o'qituvchida ikki sinf bo'lmaydi."
                  : `${escapeHtml(current.name)} — haftalik jadval.`
              }</p>`
        }
        ${
          grid
            ? ""
            : `${
                isLeader(currentSchool)
                  ? `<div class="notice is-info" style="margin:12px 0 0">💡 Sinfga smena tanlansa, jadval qo'ng'iroq setkasi ko'rinishida tuziladi: «Reja» → «Setka».</div>`
                  : ""
              }${weekScheduleHtml(schedule.slots, { editable: schedule.can_edit })}`
        }`;
      wire = () => {
        const reload = () => renderSchedule("classes", current.id);
        if (grid) wireClassGrid(schoolClass, schedule, reload);
        document.querySelectorAll("[data-add-slot]").forEach((button) =>
          button.addEventListener("click", () => openSlotSheet(schoolClass, { weekday: Number(button.dataset.addSlot) }, schedule.slots, reload))
        );
        document.querySelectorAll("[data-edit-slot]").forEach((button) =>
          button.addEventListener("click", () => {
            const slot = schedule.slots.find((item) => item.id === Number(button.dataset.editSlot));
            openSlotSheet(schoolClass, slot, schedule.slots, reload);
          })
        );
      };
    }
  }

  showPage(`
    <div data-school-tab="schedule">
      ${schoolSubHeader("Dars jadvali")}
      <div class="tabs">
        ${[...SCHEDULE_VIEWS, ...(isLeader(currentSchool) ? [{ id: "plan", label: "Reja" }] : [])]
          .map((item) => `<button class="tab${item.id === view ? " active" : ""}" data-schedule-view="${item.id}">${item.label}</button>`)
          .join("")}
      </div>
      ${body}
    </div>
  `);
  wireSchoolSubPage();
  document.querySelector('[data-school-tab="schedule"]').addEventListener(
    "click",
    guarded(async (event) => {
      const tab = event.target.closest("[data-schedule-view]");
      if (tab && tab.dataset.scheduleView !== view) return renderSchedule(tab.dataset.scheduleView);
      const chip = event.target.closest("[data-schedule-class]");
      if (chip) return renderSchedule("classes", Number(chip.dataset.scheduleClass));
      const take = event.target.closest("[data-take-class]");
      if (take) return startAttendanceFor(Number(take.dataset.takeClass));
    })
  );
  wire();
}

/* ---------- 📅 Jadval setkasi: smenalar, o'quv reja, o'qituvchi yuklamasi ----------
   Rahbariyat «Reja» tabida smenalarni (1-dars 08:00–08:45, ...), sinflarning o'quv rejasini
   (fan — haftasiga necha soat — kim o'tadi) va o'qituvchilar yuklamasini kiritadi. Sinf jadvali
   setka ko'rinishida: katakni bosib rejadagi fan qo'yiladi, qolgan soatlar ko'rinib turadi. */

const timeToMinutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
const minutesToTime = (total) => `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;

// Setkadagi katak darsi: dars raqami bo'yicha (eski, raqamsiz darslar — boshlanish vaqti bo'yicha)
function gridSlotAt(slots, weekday, number, period) {
  return slots.find(
    (slot) => slot.weekday === weekday && (slot.period === number || (slot.period == null && slot.start_time === period.start))
  );
}

function classGridParts(schedule) {
  const { shift, slots } = schedule;
  const editable = schedule.can_edit;
  const today = (new Date().getDay() + 6) % 7;
  const placed = new Set();
  const rows = shift.periods
    .map((period, index) => {
      const number = index + 1;
      const gap = index ? timeToMinutes(period.start) - timeToMinutes(shift.periods[index - 1].end) : 0;
      const breakRow = gap > 0 ? `<tr class="tt-break"><td colspan="${shift.weekdays.length + 1}">Tanaffus · ${gap} daqiqa</td></tr>` : "";
      const cells = shift.weekdays
        .map((day) => {
          const slot = gridSlotAt(slots, day, number, period);
          if (slot) {
            placed.add(slot.id);
            const tag = editable ? `button type="button" data-tt-slot="${slot.id}"` : "div";
            return `<td><${tag} class="tt-cell is-filled"><b>${escapeHtml(slot.subject || "Dars")}</b><small>${escapeHtml(
              slot.teacher_name || "—"
            )}</small></${editable ? "button" : "div"}></td>`;
          }
          return `<td>${
            editable
              ? `<button type="button" class="tt-cell is-empty" data-tt-add="${day}:${number}" aria-label="${WEEKDAY_NAMES[day]}, ${number}-dars">+</button>`
              : `<div class="tt-cell"></div>`
          }</td>`;
        })
        .join("");
      return `${breakRow}<tr><th class="tt-period"><b>${number}</b><small>${period.start}<br>${period.end}</small></th>${cells}</tr>`;
    })
    .join("");
  const offGrid = slots.filter((slot) => !placed.has(slot.id));
  const html = `
    <p class="subtitle" style="margin:12px 0 0">${escapeHtml(shift.name)}${
      editable ? " · bo'sh katakni bosing — rejadagi fan qo'yiladi; darsni bosing — almashtirish yoki olib tashlash." : ""
    }</p>
    <div class="tt-scroll">
      <table class="tt-grid">
        <thead><tr><th></th>${shift.weekdays
          .map((day) => `<th${day === today ? ' class="is-today"' : ""}>${WEEKDAY_SHORT[day]}</th>`)
          .join("")}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    ${planProgressHtml(schedule.plan)}
    ${
      offGrid.length
        ? `<p class="section-label" style="margin-top:16px">SETKADAN TASHQARI DARSLAR</p>${weekScheduleHtml(offGrid, { editable, addable: false })}`
        : ""
    }`;
  return { html };
}

function planProgressHtml(plan) {
  if (!plan.length) return "";
  const total = plan.reduce((sum, row) => sum + row.hours, 0);
  const done = plan.reduce((sum, row) => sum + Math.min(row.placed, row.hours), 0);
  return `
    <p class="section-label" style="margin-top:16px">O'QUV REJA · ${done}/${total} SOAT JADVALDA</p>
    <div class="tt-plan">
      ${plan
        .map((row) => {
          const state = row.placed === row.hours ? " is-done" : row.placed > row.hours ? " is-over" : "";
          return `<span class="tt-plan-chip${state}"><b>${escapeHtml(row.subject)}</b> ${row.placed}/${row.hours}</span>`;
        })
        .join("")}
    </div>`;
}

function wireClassGrid(schoolClass, schedule, reload) {
  document.querySelectorAll("[data-tt-add]").forEach((button) =>
    button.addEventListener("click", () => {
      const [weekday, number] = button.dataset.ttAdd.split(":").map(Number);
      openGridSlotSheet(schoolClass, schedule, weekday, number, null, reload);
    })
  );
  document.querySelectorAll("[data-tt-slot]").forEach((button) =>
    button.addEventListener("click", () => {
      const slot = schedule.slots.find((item) => item.id === Number(button.dataset.ttSlot));
      const number = slot.period || schedule.shift.periods.findIndex((period) => period.start === slot.start_time) + 1;
      openGridSlotSheet(schoolClass, schedule, slot.weekday, number, slot, reload);
    })
  );
}

function teacherOptionsHtml(teachers, selectedId, subject = "") {
  // Shu fanni o'tadiganlar — ro'yxat boshida, ★ bilan
  const key = subject.trim().toLowerCase();
  const teaches = (member) => key && (member.subjects || []).some((item) => item.toLowerCase() === key);
  const sorted = [...teachers].sort((a, b) => Number(teaches(b)) - Number(teaches(a)));
  return `<option value="">— O'qituvchi belgilanmagan —</option>${sorted
    .map(
      (member) =>
        `<option value="${member.user_id}"${member.user_id === selectedId ? " selected" : ""}>${teaches(member) ? "★ " : ""}${escapeHtml(
          member.name
        )}${member.subjects?.length ? ` (${escapeHtml(member.subjects.join(", "))})` : ""}</option>`
    )
    .join("")}`;
}

function openGridSlotSheet(schoolClass, schedule, weekday, number, slot, onSaved) {
  const period = schedule.shift.periods[number - 1];
  const editing = Boolean(slot);
  const teachers = currentSchool?.members || [];
  const plan = schedule.plan;
  const current = (slot?.subject || "").toLowerCase();

  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">${WEEKDAY_NAMES[weekday]} · ${number}-dars</h3>
    <p class="subtitle" style="margin:0 0 12px">${escapeHtml(schoolClass.name)} · ${period.start}–${period.end}</p>
    ${
      plan.length
        ? `<label class="field-label">O'quv rejadan</label>
           <div class="tt-pick">
             ${plan
               .map((row, index) => {
                 const left = row.hours - row.placed;
                 const note = left > 0 ? `${left} soat qoldi` : left === 0 ? "✅ to'liq" : `${-left} soat ortiqcha`;
                 return `<button type="button" class="tt-pick-item${row.subject.toLowerCase() === current ? " active" : ""}${
                   left <= 0 ? " is-full" : ""
                 }" data-plan-index="${index}"><b>${escapeHtml(row.subject)}</b><small>${note}${
                   row.teacher_name ? ` · ${escapeHtml(row.teacher_name)}` : ""
                 }</small></button>`;
               })
               .join("")}
           </div>`
        : `<div class="notice" style="margin:0 0 10px">Sinfning o'quv rejasi hali kiritilmagan — fanni qo'lda yozing.</div>`
    }
    <label class="field-label" for="grid-subject">Fan</label>
    <input class="input" id="grid-subject" maxlength="100" list="grid-subjects" value="${escapeHtml(slot?.subject || "")}" placeholder="Masalan: Matematika" />
    <datalist id="grid-subjects">${schoolSubjectOptions().map((item) => `<option value="${escapeHtml(item)}"></option>`).join("")}</datalist>
    <label class="field-label" for="grid-teacher">O'qituvchi</label>
    <select id="grid-teacher" class="tt-select">${teacherOptionsHtml(teachers, slot?.teacher_user_id ?? null, slot?.subject || "")}</select>
    <button class="btn" id="grid-save-button" style="margin-top:14px">💾 Saqlash</button>
    ${editing ? `<button class="btn btn-ghost danger-text" id="grid-delete-button">🗑 Darsni olib tashlash</button>` : ""}
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);

  const subjectInput = sheet.querySelector("#grid-subject");
  const teacherSelect = sheet.querySelector("#grid-teacher");
  sheet.querySelector(".tt-pick")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-plan-index]");
    if (!button) return;
    const row = plan[Number(button.dataset.planIndex)];
    subjectInput.value = row.subject;
    teacherSelect.innerHTML = teacherOptionsHtml(teachers, row.teacher_user_id, row.subject);
    sheet.querySelectorAll("[data-plan-index]").forEach((item) => item.classList.toggle("active", item === button));
  });
  subjectInput.addEventListener("change", () => {
    const selected = Number(teacherSelect.value) || null;
    teacherSelect.innerHTML = teacherOptionsHtml(teachers, selected, subjectInput.value);
  });
  sheet.querySelector("#grid-save-button").addEventListener(
    "click",
    guarded(async () => {
      const subject = subjectInput.value.trim();
      if (!subject) throw new Error("Fanni tanlang yoki yozing");
      const body = {
        weekday,
        period: number,
        start_time: period.start,
        end_time: period.end,
        subject,
        teacher_user_id: Number(teacherSelect.value) || null,
      };
      await api(editing ? `/api/schedule/${slot.id}` : `/api/classes/${schoolClass.id}/schedule`, {
        method: editing ? "PUT" : "POST",
        body,
      });
      schoolOverviewCache = null;
      close();
      showToast(editing ? "✅ Dars yangilandi" : "✅ Dars qo'yildi");
      await onSaved();
    })
  );
  sheet.querySelector("#grid-delete-button")?.addEventListener(
    "click",
    guarded(async () => {
      // So'ramasdan o'chiradi: tugmaning o'zi aniq ("Darsni olib tashlash"), xato bo'lsa qayta qo'yish oson
      await api(`/api/schedule/${slot.id}`, { method: "DELETE" });
      schoolOverviewCache = null;
      close();
      showToast("Dars olib tashlandi");
      await onSaved();
    })
  );
}

/* --- «Reja» tabi (rahbariyat): Setka · O'quv reja · O'qituvchilar · Fanlar --- */

const TIMETABLE_SECTIONS = [
  { id: "grid", label: "Setka" },
  { id: "plan", label: "O'quv reja" },
  { id: "teachers", label: "O'qituvchilar" },
  { id: "subjects", label: "Fanlar" },
];
let timetableSection = "grid";

function weekdaysText(days) {
  return days.length ? days.map((day) => WEEKDAY_SHORT[day]).join(", ") : "har kuni";
}

function shiftPeriodsHtml(shift) {
  return shift.periods
    .map((period, index) => {
      const gap = index ? timeToMinutes(period.start) - timeToMinutes(shift.periods[index - 1].end) : 0;
      return `${gap > 0 ? `<span class="tt-break-chip">☕ ${gap} daq</span>` : ""}<span class="tt-period-chip"><b>${index + 1}</b> ${
        period.start
      }–${period.end}</span>`;
    })
    .join("");
}

function timetablePlanHtml(data) {
  const chips = `
    <div class="class-chips tt-sections">
      ${TIMETABLE_SECTIONS.map(
        (item) => `<button type="button" class="class-chip${item.id === timetableSection ? " active" : ""}" data-tt-section="${item.id}">${item.label}</button>`
      ).join("")}
    </div>`;
  let body = "";

  if (timetableSection === "grid") {
    body = `
      <p class="subtitle" style="margin:12px 0 0">Har smena — ish kunlari va darslar vaqti. Tanaffus darslar orasidagi bo'sh vaqtdan hisoblanadi.</p>
      ${data.shifts
        .map(
          (shift) => `
            <div class="panel tt-shift">
              <div class="tt-shift-head">
                <span><b>${escapeHtml(shift.name)}</b><small>${weekdaysText(shift.weekdays)} · ${shift.periods.length} ta dars</small></span>
                <button type="button" class="share-pill" data-edit-shift="${shift.id}">✏️ Tahrirlash</button>
              </div>
              <div class="tt-shift-periods">${shiftPeriodsHtml(shift)}</div>
            </div>`
        )
        .join("")}
      <button class="btn btn-ghost" id="add-shift-button" style="margin-top:12px">+ Smena qo'shish</button>
      ${
        data.shifts.length && data.classes.length
          ? `<p class="section-label" style="margin-top:18px">SINFLAR SMENASI</p>
             <div class="panel lesson-list">
               ${data.classes
                 .map(
                   (item) => `
                     <div class="lesson-row">
                       <span class="lesson-info"><b>${escapeHtml(item.name)}</b></span>
                       <select class="tt-select tt-select-small" data-class-shift="${item.id}">
                         <option value="">— Smenasiz —</option>
                         ${data.shifts
                           .map((shift) => `<option value="${shift.id}"${shift.id === item.shift_id ? " selected" : ""}>${escapeHtml(shift.name)}</option>`)
                           .join("")}
                       </select>
                     </div>`
                 )
                 .join("")}
             </div>`
          : ""
      }`;
  } else if (timetableSection === "plan") {
    body = data.classes.length
      ? `<p class="subtitle" style="margin:12px 0 0">Har sinf uchun: qaysi fan haftasiga necha soat va kim o'tadi. Sinfni bosing.</p>
         <div class="panel lesson-list" style="margin-top:10px">
           ${data.classes
             .map(
               (item) => `
                 <button type="button" class="lesson-row" data-edit-plan="${item.id}">
                   <span class="lesson-info"><b>${escapeHtml(item.name)}</b><small>${
                     item.plan.length ? escapeHtml(item.plan.map((row) => `${row.subject} ${row.hours}`).join(" · ")) : "Reja kiritilmagan"
                   }</small></span>
                   <span class="lesson-state${item.planned_hours && item.placed_hours >= item.planned_hours ? " is-ok" : ""}">${
                     item.planned_hours ? `jadvalda ${item.placed_hours}/${item.planned_hours}` : `jadvalda ${item.placed_hours} · reja yo'q`
                   }</span>
                   <span class="attention-arrow">›</span>
                 </button>`
             )
             .join("")}
         </div>`
      : `<div class="empty-state"><div style="font-size:42px">🏫</div><p>Maktabda hali sinf yo'q.</p></div>`;
  } else if (timetableSection === "teachers") {
    body = `
      <p class="subtitle" style="margin:12px 0 0">Har o'qituvchiga o'quv rejada biriktirilgan soat / haftalik me'yori (stavka). O'qituvchini bosing.</p>
      <div class="panel lesson-list" style="margin-top:10px">
        ${data.teachers
          .map((item) => {
            const over = item.weekly_hours != null && item.assigned_hours > item.weekly_hours;
            const perDay = Object.keys(item.day_hours || {}).length;
            const time = perDay ? " · har kuni o'z vaqti" : item.work_start ? ` · ${item.work_start}–${item.work_end}` : "";
            return `
              <button type="button" class="lesson-row" data-edit-workload="${item.user_id}">
                <span class="lesson-info"><b>${escapeHtml(item.name)}</b><small>${
                  item.subjects.length ? escapeHtml(item.subjects.join(", ")) : "Fan belgilanmagan"
                } · ${weekdaysText(item.work_days)}${time}</small></span>
                <span class="lesson-state${over ? " is-warn" : ""}">${
                  item.weekly_hours != null ? `${item.assigned_hours}/${item.weekly_hours} soat` : `${item.assigned_hours} soat · me'yor yo'q`
                }</span>
                <span class="attention-arrow">›</span>
              </button>`;
          })
          .join("")}
      </div>`;
  } else {
    const needed = data.subjects.reduce((sum, row) => sum + row.needed_hours, 0);
    body = data.subjects.length
      ? `<p class="subtitle" style="margin:12px 0 0">Jami ${data.subjects.length} ta fan, rejada haftasiga ${needed} soat.</p>
         <div class="panel lesson-list" style="margin-top:10px">
           ${data.subjects
             .map(
               (row) => `
                 <div class="lesson-row">
                   <span class="lesson-info"><b>${escapeHtml(row.subject)}</b><small>${
                     row.teachers.length ? `${row.teachers.length} ta o'qituvchi: ${escapeHtml(row.teachers.join(", "))}` : "⚠️ O'qituvchi yo'q"
                   }${row.unassigned_hours ? ` · ⚠️ ${row.unassigned_hours} soatga o'qituvchi biriktirilmagan` : ""}</small></span>
                   <span class="lesson-state">${row.needed_hours} soat</span>
                 </div>`
             )
             .join("")}
         </div>`
      : `<div class="empty-state"><div style="font-size:42px">📚</div><p>Hali fanlar yo'q.</p>
           <p class="subtitle">O'qituvchilar fanlari va sinflarning o'quv rejasi kiritilgach, shu yerda jamlanadi.</p></div>`;
  }
  const ready = data.classes.filter((item) => item.shift_id && item.plan.length).length;
  const auto = data.can_manage
    ? `
      <div class="panel tt-auto">
        <span class="tt-auto-icon">✨</span>
        <span class="tt-auto-text"><b>Jadvalni avtomatik tuzish</b><small>${
          ready
            ? `O'quv reja, setka va o'qituvchilar ish vaqtiga qarab ${ready} ta sinf jadvali o'zi tuziladi.`
            : "Avval sinflarga smena tanlang va o'quv rejani kiriting — keyin jadval o'zi tuziladi."
        }</small></span>
        <button type="button" class="btn tt-auto-button" id="auto-timetable-button"${ready ? "" : " disabled"}>Tuzish</button>
      </div>
      ${
        data.classes.some((item) => item.placed_hours)
          ? `<button type="button" class="btn btn-ghost tt-notify-button" id="notify-timetable-button">📨 Jadvalni o'qituvchilarga yuborish</button>`
          : ""
      }`
    : "";
  return auto + chips + body;
}

function wireTimetablePlan(data) {
  const reload = () => renderSchedule("plan");
  document.querySelectorAll("[data-tt-section]").forEach((button) =>
    button.addEventListener("click", () => {
      timetableSection = button.dataset.ttSection;
      reload();
    })
  );
  document.getElementById("add-shift-button")?.addEventListener("click", () => openShiftSheet(null, reload));
  document.getElementById("auto-timetable-button")?.addEventListener("click", () => openAutoTimetableSheet(data, reload));
  document.getElementById("notify-timetable-button")?.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm("Har bir o'qituvchiga bot orqali uning haftalik dars jadvali yuborilsinmi?"))) return;
      const result = await api("/api/schools/timetable/notify", { method: "POST" });
      showToast(result.sent ? `📨 ${result.sent} ta o'qituvchiga jadval yuborildi` : "Jadvalida darsi bor o'qituvchi topilmadi");
    })
  );
  document.querySelectorAll("[data-edit-shift]").forEach((button) =>
    button.addEventListener("click", () => openShiftSheet(data.shifts.find((item) => item.id === Number(button.dataset.editShift)), reload))
  );
  document.querySelectorAll("[data-class-shift]").forEach((select) =>
    select.addEventListener("change", async () => {
      try {
        await api(`/api/classes/${select.dataset.classShift}/shift`, {
          method: "PUT",
          body: { shift_id: Number(select.value) || null },
        });
        showToast("✅ Sinf smenasi saqlandi");
      } catch (error) {
        showToast(error.message);
      }
      await reload();
    })
  );
  document.querySelectorAll("[data-edit-plan]").forEach((button) =>
    button.addEventListener("click", () =>
      openClassPlanSheet(data, data.classes.find((item) => item.id === Number(button.dataset.editPlan)), reload)
    )
  );
  document.querySelectorAll("[data-edit-workload]").forEach((button) =>
    button.addEventListener("click", () =>
      openWorkloadSheet(data.teachers.find((item) => item.user_id === Number(button.dataset.editWorkload)), reload)
    )
  );
}

// ✨ Jadvalni avtomatik tuzish: rejim va sinflar → "Tuzib ko'rish" (bazaga yozilmaydi) → "Jadvalga qo'yish"
function openAutoTimetableSheet(data, onDone) {
  const ready = data.classes.filter((item) => item.shift_id && item.plan.length);
  const notReady = data.classes.filter((item) => !(item.shift_id && item.plan.length));
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">✨ Jadvalni avtomatik tuzish</h3>
    <p class="subtitle" style="margin:0 0 12px">Sinf va o'qituvchi to'qnashmaydi, o'qituvchi ish kuni va vaqti hisobga olinadi, bir fan bir kunga ikki marta tushmaydi, kunda bo'sh dars qolmaydi.</p>
    <label class="field-label">Qanday tuzilsin?</label>
    <div class="tt-mode" id="auto-mode">
      <button type="button" class="tt-mode-option active" data-mode="fill"><b>Bo'sh joylarni to'ldirish</b><small>Jadvaldagi darslar joyida qoladi, faqat rejadagi qolgan soatlar qo'yiladi</small></button>
      <button type="button" class="tt-mode-option" data-mode="replace"><b>Qaytadan tuzish</b><small>Tanlangan sinflar jadvali o'chirilib, yangidan tuziladi</small></button>
    </div>
    <label class="field-label" style="margin-top:14px">Sinflar</label>
    <div class="panel tt-auto-classes">
      ${ready
        .map(
          (item) => `<label class="check-row"><input type="checkbox" data-auto-class="${item.id}" checked />
            <span><b>${escapeHtml(item.name)}</b> <small>· rejada ${item.planned_hours} soat, jadvalda ${item.placed_hours}</small></span></label>`
        )
        .join("")}
      ${notReady
        .map(
          (item) => `<div class="check-row is-off"><input type="checkbox" disabled />
            <span><b>${escapeHtml(item.name)}</b> <small>· ${item.shift_id ? "o'quv reja kiritilmagan" : "smena tanlanmagan"}</small></span></div>`
        )
        .join("")}
    </div>
    <div id="auto-result"></div>
    <button class="btn" id="auto-preview-button" style="margin-top:14px">Tuzib ko'rish</button>
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);

  let mode = "fill";
  let preview = null;
  const result = sheet.querySelector("#auto-result");
  const actionButton = sheet.querySelector("#auto-preview-button");
  const chosen = () => [...sheet.querySelectorAll("[data-auto-class]:checked")].map((input) => Number(input.dataset.autoClass));
  const resetPreview = () => {
    preview = null;
    result.innerHTML = "";
    actionButton.textContent = "Tuzib ko'rish";
  };
  sheet.querySelector("#auto-mode").addEventListener("click", (event) => {
    const option = event.target.closest("[data-mode]");
    if (!option) return;
    mode = option.dataset.mode;
    sheet.querySelectorAll("[data-mode]").forEach((item) => item.classList.toggle("active", item === option));
    resetPreview();
  });
  sheet.querySelectorAll("[data-auto-class]").forEach((input) => input.addEventListener("change", resetPreview));

  actionButton.addEventListener(
    "click",
    guarded(async () => {
      const classIds = chosen();
      if (!classIds.length) throw new Error("Kamida bitta sinfni tanlang");
      if (!preview) {
        preview = await api("/api/schools/timetable/auto", { method: "POST", body: { mode, class_ids: classIds, apply: false } });
        result.innerHTML = autoTimetableResultHtml(preview);
        actionButton.textContent = preview.lessons.length ? `✅ Jadvalga qo'yish (${preview.lessons.length} ta dars)` : "Yopish";
        result.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
      if (!preview.lessons.length) {
        close();
        return;
      }
      const applied = await api("/api/schools/timetable/auto", { method: "POST", body: { mode, class_ids: classIds, apply: true } });
      schoolOverviewCache = null;
      close();
      showToast(`✅ Jadval tuzildi: ${applied.lessons.length} ta dars qo'yildi. Endi uni o'qituvchilarga yuborishingiz mumkin.`);
      await onDone();
    })
  );
}

function autoTimetableResultHtml(data) {
  const rows = data.classes
    .map((item) => {
      const total = item.kept + item.new;
      const ok = !item.missing;
      return `<div class="lesson-row">
        <span class="lesson-info"><b>${escapeHtml(item.class_name)}</b><small>${
          item.kept ? `${item.kept} ta dars qoladi · ` : ""
        }${item.new} ta yangi dars</small></span>
        <span class="lesson-state ${ok ? "is-ok" : "is-warn"}">${total}/${item.planned} soat</span>
      </div>`;
    })
    .join("");
  const unplaced = data.unplaced
    .map((item) => `<li><b>${escapeHtml(item.class_name)} · ${escapeHtml(item.subject)}</b> — ${item.hours} soat joylashmadi: ${escapeHtml(item.reason)}</li>`)
    .join("");
  const skipped = data.skipped
    .map((item) => `<li><b>${escapeHtml(item.class_name)}</b> — ${escapeHtml(item.reason)}</li>`)
    .join("");
  const placedAll = !data.unplaced.length;
  return `
    <p class="section-label" style="margin-top:16px">NATIJA</p>
    <div class="tt-auto-summary ${placedAll ? "is-ok" : "is-warn"}">
      ${
        placedAll
          ? `✅ Hamma soatlar joylashdi${data.gaps ? ` (kunlarda ${data.gaps} ta bo'sh dars bor)` : ", kunlarda bo'sh dars yo'q"}.`
          : `⚠️ ${data.unplaced.reduce((sum, item) => sum + item.hours, 0)} soat joylashmadi — sababi pastda. Qolganini jadvalga qo'yish mumkin.`
      }
      ${data.mode === "replace" && data.removed ? `<br><small>Tanlangan sinflardagi ${data.removed} ta mavjud dars o'chiriladi.</small>` : ""}
    </div>
    <div class="panel lesson-list" style="margin-top:10px">${rows}</div>
    ${unplaced ? `<ul class="tt-auto-notes">${unplaced}</ul>` : ""}
    ${skipped ? `<p class="subtitle" style="margin:10px 0 4px">Tuzilmaydigan sinflar:</p><ul class="tt-auto-notes">${skipped}</ul>` : ""}`;
}

// 24 soatlik vaqt maydoni (.time-input): "0830" yoki "8:30" → "08:30". Brauzerning AM/PM maydoni o'rniga.
function normalizeTime(text) {
  const digits = String(text || "").replace(/\D/g, "");
  if (!digits) return "";
  let hours, minutes;
  if (/^\d{1,2}:\d{1,2}$/.test(String(text).trim())) {
    [hours, minutes] = String(text).trim().split(":").map(Number);
  } else if (digits.length <= 2) {
    hours = Number(digits);
    minutes = 0;
  } else {
    hours = Number(digits.slice(0, digits.length - 2));
    minutes = Number(digits.slice(-2));
  }
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

document.addEventListener("focusin", (event) => {
  if (event.target.classList?.contains("time-input")) event.target.dataset.prev = event.target.value;
});

// Telefonda yozayotganda (klaviatura ochiq) pastki menyu maydonni yopib qo'ymasin
const TYPING_FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="file"]):not([type="range"]), textarea, [contenteditable="true"]';
const isTouchDevice = window.matchMedia?.("(pointer: coarse)").matches;
document.addEventListener("focusin", (event) => {
  if (isTouchDevice && event.target.matches?.(TYPING_FIELD)) document.body.classList.add("typing");
});
document.addEventListener("focusout", () => {
  setTimeout(() => {
    if (!document.activeElement?.matches?.(TYPING_FIELD)) document.body.classList.remove("typing");
  }, 50);
});
document.addEventListener("input", (event) => {
  const input = event.target;
  if (!input.classList?.contains("time-input")) return;
  // Yozish paytida: faqat raqam, 2 ta raqamdan keyin ":" o'zi qo'yiladi
  const digits = input.value.replace(/\D/g, "").slice(0, 4);
  const typedColon = input.value.includes(":") && digits.length <= 2;
  input.value = digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits + (typedColon ? ":" : "");
});
// "change" dan OLDIN (capture) — sahifa ishlov beruvchilari to'g'ri "08:30" qiymatini oladi
document.addEventListener(
  "change",
  (event) => {
    const input = event.target;
    if (!input.classList?.contains("time-input")) return;
    const value = normalizeTime(input.value);
    if (value === null) {
      showToast("Vaqt noto'g'ri: soat 00–23, daqiqa 00–59 (masalan 08:30)");
      input.value = input.dataset.prev || "";
      return;
    }
    input.value = value;
    input.dataset.prev = value;
  },
  true
);

function weekdayPickerHtml(id, selected) {
  return `<div class="choice-toggle weekday-toggle" id="${id}">
    ${WEEKDAY_SHORT.map((name, index) => `<button type="button" data-weekday="${index}"${selected.includes(index) ? ' class="active"' : ""}>${name}</button>`).join("")}
  </div>`;
}

// Bir nechta kun tanlanadi (har bosishda yoqiladi/o'chadi)
function wireWeekdayPicker(container, days) {
  container.addEventListener("click", (event) => {
    const button = event.target.closest("[data-weekday]");
    if (!button) return;
    const day = Number(button.dataset.weekday);
    const at = days.indexOf(day);
    if (at >= 0) days.splice(at, 1);
    else days.push(day);
    button.classList.toggle("active", at < 0);
  });
}

function openShiftSheet(shift, onSaved) {
  const periods = shift ? shift.periods.map((period) => ({ ...period })) : [{ start: "08:00", end: "08:45" }];
  const days = shift ? [...shift.weekdays] : [0, 1, 2, 3, 4, 5];
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 12px">${shift ? "✏️ Smenani tahrirlash" : "+ Yangi smena"}</h3>
    <label class="field-label" for="shift-name">Nomi</label>
    <input class="input" id="shift-name" maxlength="60" value="${escapeHtml(shift?.name || "")}" placeholder="Masalan: 1-smena" />
    <label class="field-label">Ish kunlari</label>
    ${weekdayPickerHtml("shift-days", days)}
    <label class="field-label" style="margin-top:12px">Darslar vaqti</label>
    <div id="shift-periods"></div>
    <button type="button" class="lesson-add" id="shift-add-period">+ Dars qo'shish</button>
    ${shift ? `<p class="subtitle" style="margin:6px 0 0;font-size:12.5px">Vaqt o'zgarsa — shu smenadagi sinflarning darslari yangi vaqtga o'zi ko'chadi.</p>` : ""}
    <button class="btn" id="shift-save-button" style="margin-top:14px">💾 Saqlash</button>
    ${shift ? `<button class="btn btn-ghost danger-text" id="shift-delete-button">🗑 Smenani o'chirish</button>` : ""}
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);
  wireWeekdayPicker(sheet.querySelector("#shift-days"), days);

  const list = sheet.querySelector("#shift-periods");
  const draw = () => {
    list.innerHTML = periods
      .map((period, index) => {
        const gap = index ? timeToMinutes(period.start) - timeToMinutes(periods[index - 1].end) : 0;
        return `${index ? `<p class="tt-gap${gap < 0 ? " is-bad" : ""}">${gap < 0 ? "⚠️ Oldingi darsga ustma-ust" : gap ? `☕ Tanaffus ${gap} daqiqa` : "Tanaffussiz"}</p>` : ""}
          <div class="tt-period-row">
            <b>${index + 1}</b>
            <input type="text" class="input time-input" inputmode="numeric" maxlength="5" placeholder="08:00" autocomplete="off" data-period="${index}" data-key="start" value="${period.start}" />
            <span>—</span>
            <input type="text" class="input time-input" inputmode="numeric" maxlength="5" placeholder="08:00" autocomplete="off" data-period="${index}" data-key="end" value="${period.end}" />
            <button type="button" class="tt-remove" data-remove-period="${index}" aria-label="${index + 1}-darsni olib tashlash"${
              periods.length === 1 ? " disabled" : ""
            }>✕</button>
          </div>`;
      })
      .join("");
  };
  draw();
  list.addEventListener("change", (event) => {
    const input = event.target.closest("[data-period]");
    if (!input || !input.value) return;
    periods[Number(input.dataset.period)][input.dataset.key] = input.value;
    draw();
  });
  list.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-period]");
    if (!button || periods.length === 1) return;
    periods.splice(Number(button.dataset.removePeriod), 1);
    draw();
  });
  sheet.querySelector("#shift-add-period").addEventListener("click", () => {
    if (periods.length >= 12) {
      showToast("Ko'pi bilan 12 ta dars");
      return;
    }
    // Keyingi dars — oldingisidan 10 daqiqa tanaffus bilan, xuddi shuncha davom etadi
    const last = periods[periods.length - 1];
    const length = timeToMinutes(last.end) - timeToMinutes(last.start);
    const start = timeToMinutes(last.end) + 10;
    periods.push({ start: minutesToTime(start), end: minutesToTime(start + length) });
    draw();
  });
  sheet.querySelector("#shift-save-button").addEventListener(
    "click",
    guarded(async () => {
      const name = sheet.querySelector("#shift-name").value.trim();
      if (!name) throw new Error("Smena nomini yozing");
      if (!days.length) throw new Error("Kamida bitta ish kunini tanlang");
      if (periods.some((period) => !period.start || !period.end)) throw new Error("Har bir dars vaqtini to'liq kiriting (masalan 08:00)");
      const body = { name, weekdays: days, periods };
      let result;
      try {
        result = await api(shift ? `/api/schools/shifts/${shift.id}` : "/api/schools/shifts", { method: shift ? "PUT" : "POST", body });
      } catch (error) {
        // Yangi setkada yo'q kun yoki darsga tushgan darslar bor — rozilik bilan olib tashlaymiz
        if (!shift || !/setkasida bu kun yoki dars yo'q/.test(error.message)) throw error;
        const agreed = await askConfirm(
          `${error.message.split(" — ")[0]} va boshqalar yangi setkaga sig'maydi.\n\nSetkada yo'q kun va darslardagi darslar jadvaldan olib tashlansinmi?`
        );
        if (!agreed) return;
        result = await api(`/api/schools/shifts/${shift.id}?drop_outside=true`, { method: "PUT", body });
      }
      schoolOverviewCache = null;
      close();
      showToast(
        shift
          ? `✅ Smena yangilandi${result?.removed_lessons ? ` · ${result.removed_lessons} ta dars jadvaldan olib tashlandi` : ""}`
          : "✅ Smena qo'shildi"
      );
      await onSaved();
    })
  );
  sheet.querySelector("#shift-delete-button")?.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm(`«${shift.name}» smenasini o'chirasizmi?`))) return;
      await api(`/api/schools/shifts/${shift.id}`, { method: "DELETE" });
      close();
      showToast("Smena o'chirildi");
      await onSaved();
    })
  );
}

function openClassPlanSheet(data, schoolClass, onSaved) {
  const rows = schoolClass.plan.map((row) => ({ subject: row.subject, hours: row.hours, teacher_user_id: row.teacher_user_id }));
  if (!rows.length) rows.push({ subject: "", hours: 1, teacher_user_id: null });
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">📚 ${escapeHtml(schoolClass.name)} — o'quv reja</h3>
    <p class="subtitle" style="margin:0 0 12px">Fan · haftasiga necha soat · kim o'tadi</p>
    <div id="plan-rows"></div>
    <datalist id="plan-subjects">${schoolSubjectOptions().map((item) => `<option value="${escapeHtml(item)}"></option>`).join("")}</datalist>
    <button type="button" class="lesson-add" id="plan-add-row">+ Fan qo'shish</button>
    <p class="subtitle" id="plan-total" style="margin:8px 0 0"></p>
    <button class="btn" id="plan-save-button" style="margin-top:14px">💾 Saqlash</button>
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);
  const list = sheet.querySelector("#plan-rows");
  const total = () => {
    sheet.querySelector("#plan-total").textContent = `Jami: haftasiga ${rows.reduce((sum, row) => sum + (Number(row.hours) || 0), 0)} soat`;
  };
  const draw = () => {
    list.innerHTML = rows
      .map(
        (row, index) => `
          <div class="tt-plan-row">
            <input class="input" data-row="${index}" data-key="subject" list="plan-subjects" maxlength="100" placeholder="Fan" value="${escapeHtml(row.subject)}" />
            <input class="input tt-hours" type="number" inputmode="numeric" min="1" max="20" data-row="${index}" data-key="hours" value="${row.hours}" aria-label="Haftalik soat" />
            <button type="button" class="tt-remove" data-remove-row="${index}" aria-label="Fanni olib tashlash">✕</button>
            <select class="tt-select" data-row="${index}" data-key="teacher_user_id">${teacherOptionsHtml(data.teachers, row.teacher_user_id, row.subject)}</select>
          </div>`
      )
      .join("");
    total();
  };
  draw();
  list.addEventListener("input", (event) => {
    const input = event.target.closest("[data-row]");
    if (!input) return;
    const row = rows[Number(input.dataset.row)];
    if (input.dataset.key === "hours") row.hours = Number(input.value) || 0;
    else if (input.dataset.key === "teacher_user_id") row.teacher_user_id = Number(input.value) || null;
    else row.subject = input.value;
    total();
  });
  list.addEventListener("change", (event) => {
    const input = event.target.closest('[data-key="subject"]');
    if (!input) return;
    const row = rows[Number(input.dataset.row)];
    // Fan yozilganda — o'sha fanni o'tadigan yagona o'qituvchi o'zi tanlanadi
    if (!row.teacher_user_id) {
      const key = row.subject.trim().toLowerCase();
      const matches = data.teachers.filter((member) => member.subjects.some((item) => item.toLowerCase() === key));
      if (matches.length === 1) row.teacher_user_id = matches[0].user_id;
    }
    draw();
  });
  list.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-row]");
    if (!button) return;
    rows.splice(Number(button.dataset.removeRow), 1);
    draw();
  });
  sheet.querySelector("#plan-add-row").addEventListener("click", () => {
    rows.push({ subject: "", hours: 1, teacher_user_id: null });
    draw();
    list.querySelector(`[data-row="${rows.length - 1}"][data-key="subject"]`)?.focus();
  });
  sheet.querySelector("#plan-save-button").addEventListener(
    "click",
    guarded(async () => {
      const items = rows
        .filter((row) => row.subject.trim())
        .map((row) => ({ subject: row.subject.trim(), hours: row.hours, teacher_user_id: row.teacher_user_id }));
      const bad = items.find((row) => !(row.hours >= 1 && row.hours <= 20));
      if (bad) throw new Error(`«${bad.subject}» uchun haftalik soat 1 dan 20 gacha bo'lsin`);
      await api(`/api/classes/${schoolClass.id}/plan`, { method: "PUT", body: { items } });
      close();
      showToast("✅ O'quv reja saqlandi");
      await onSaved();
    })
  );
}

function openWorkloadSheet(teacher, onSaved) {
  // Har kun: ishlaydimi va soat nechadan nechagacha. Eski (umumiy) vaqt har kunga ko'chiriladi.
  const dayHours = teacher.day_hours || {};
  const rows = WEEKDAY_NAMES.map((name, day) => {
    const own = dayHours[day];
    const on = teacher.work_days.length ? teacher.work_days.includes(day) : false;
    return {
      day,
      on,
      start: own?.start || (on ? teacher.work_start || "" : ""),
      end: own?.end || (on ? teacher.work_end || "" : ""),
    };
  });
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">👩‍🏫 ${escapeHtml(teacher.name)}</h3>
    <p class="subtitle" style="margin:0 0 12px">${teacher.subjects.length ? escapeHtml(teacher.subjects.join(", ")) : "Fan belgilanmagan"} ·
      rejada ${teacher.assigned_hours} soat, jadvalda ${teacher.placed_hours} soat</p>
    <label class="field-label" for="work-hours">Haftalik soat me'yori (stavka)</label>
    <input class="input" id="work-hours" type="number" inputmode="numeric" min="0" max="60" value="${teacher.weekly_hours ?? ""}" placeholder="Masalan: 18" />
    <label class="field-label">Ish kunlari va vaqti</label>
    <div class="panel wd-list" id="work-days"></div>
    <button type="button" class="lesson-add" id="work-copy">⇩ Birinchi kun vaqtini hamma kunlarga</button>
    <p class="subtitle" style="margin:8px 0 0;font-size:12.5px">Kunni bosib yoqing/o'chiring. Vaqt bo'sh qolsa — o'sha kun to'liq. Hech bir kun tanlanmasa — cheklanmagan (istalgan kun va vaqt).</p>
    <button class="btn" id="work-save-button" style="margin-top:14px">💾 Saqlash</button>
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);
  const list = sheet.querySelector("#work-days");
  const timeInput = (row, key) =>
    `<input type="text" class="input time-input" inputmode="numeric" maxlength="5" placeholder="${key === "start" ? "08:00" : "14:00"}" autocomplete="off" data-day="${row.day}" data-key="${key}" value="${row[key]}"${row.on ? "" : " disabled"} />`;
  const draw = () => {
    list.innerHTML = rows
      .map(
        (row) => `
          <div class="wd-row${row.on ? " is-on" : ""}">
            <button type="button" class="wd-day" data-toggle-day="${row.day}" aria-pressed="${row.on}">${WEEKDAY_SHORT[row.day]}</button>
            ${row.on ? `${timeInput(row, "start")}<span>—</span>${timeInput(row, "end")}` : `<span class="wd-off">dam olish kuni</span>`}
          </div>`
      )
      .join("");
  };
  draw();
  list.addEventListener("click", (event) => {
    const button = event.target.closest("[data-toggle-day]");
    if (!button) return;
    const row = rows[Number(button.dataset.toggleDay)];
    row.on = !row.on;
    draw();
  });
  list.addEventListener("change", (event) => {
    const input = event.target.closest("[data-day]");
    if (input) rows[Number(input.dataset.day)][input.dataset.key] = input.value;
  });
  sheet.querySelector("#work-copy").addEventListener("click", () => {
    const first = rows.find((row) => row.on && row.start && row.end);
    if (!first) {
      showToast("Avval bitta ish kuniga vaqt kiriting");
      return;
    }
    rows.filter((row) => row.on).forEach((row) => Object.assign(row, { start: first.start, end: first.end }));
    draw();
    showToast(`Hamma ish kunlariga ${first.start}–${first.end} qo'yildi`);
  });
  sheet.querySelector("#work-save-button").addEventListener(
    "click",
    guarded(async () => {
      const hours = sheet.querySelector("#work-hours").value.trim();
      const active = rows.filter((row) => row.on);
      const day_hours = {};
      for (const row of active) {
        if (Boolean(row.start) !== Boolean(row.end)) throw new Error(`${WEEKDAY_NAMES[row.day]}: boshlanish va tugash vaqtini birga kiriting`);
        if (row.start && row.end <= row.start) throw new Error(`${WEEKDAY_NAMES[row.day]}: ish tugash vaqti boshlanishidan keyin bo'lishi kerak`);
        if (row.start) day_hours[row.day] = { start: row.start, end: row.end };
      }
      await api(`/api/schools/members/${teacher.user_id}/workload`, {
        method: "PUT",
        body: {
          weekly_hours: hours === "" ? null : Number(hours),
          work_days: active.map((row) => row.day),
          work_start: null,
          work_end: null,
          day_hours,
        },
      });
      close();
      showToast("✅ Yuklama saqlandi");
      await onSaved();
    })
  );
}

/* ---------- 📢 E'lonlar ---------- */

async function renderAnnouncements() {
  const data = await api("/api/schools/announcements");
  const canPost = data.can_post_school || data.post_classes.length;
  const cards = data.items.length
    ? data.items
        .map(
          (item) => `
            <div class="announce-card is-full">
              <span class="announce-tag">${item.class_name ? `${escapeHtml(item.class_name)} sinfi` : "Butun maktab"}</span>
              <b>${escapeHtml(item.title)}</b>
              ${item.body ? `<p>${escapeHtml(item.body).replace(/\n/g, "<br>")}</p>` : ""}
              <em>${escapeHtml(item.author)} · ${escapeHtml(formatDateTime(item.created_at))}${
                item.staff_notified ? ` · 📨 ${item.staff_notified} xodimga yuborilgan` : ""
              }</em>
              <div class="announce-actions">
                <button type="button" class="share-pill" data-share-announcement="${item.id}">👪 Ota-onalarga</button>
                ${item.can_delete ? `<button type="button" class="share-pill" data-delete-announcement="${item.id}">🗑</button>` : ""}
              </div>
            </div>`
        )
        .join("")
    : `<div class="empty-state"><div style="font-size:42px">📢</div><p>Hali e'lon yo'q.</p>
         <p class="subtitle">${canPost ? "Ota-onalar majlisi, tadbir yoki jadval o'zgarishi haqida yozing." : "E'lonlarni rahbariyat va sinf kuratorlari beradi."}</p></div>`;

  showPage(`
    <div data-school-tab="announcements">
      ${schoolSubHeader("E'lonlar")}
      ${canPost ? `<button class="btn" id="new-announcement-button" style="margin:0 0 14px">+ Yangi e'lon</button>` : ""}
      <div class="announce-list">${cards}</div>
    </div>
  `);
  wireSchoolSubPage();
  document.getElementById("new-announcement-button")?.addEventListener("click", () => openAnnouncementSheet(data, renderAnnouncements));
  document.querySelectorAll("[data-share-announcement]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        const { text } = await api(`/api/announcements/${button.dataset.shareAnnouncement}/text`);
        shareText(text, "📋 E'lon matni nusxalandi — ota-onalar guruhiga yuboring");
      })
    )
  );
  document.querySelectorAll("[data-delete-announcement]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        if (!(await askConfirm("E'lonni o'chirasizmi?"))) return;
        await api(`/api/announcements/${button.dataset.deleteAnnouncement}`, { method: "DELETE" });
        schoolOverviewCache = null;
        showToast("E'lon o'chirildi");
        await renderAnnouncements();
      })
    )
  );
}

async function openAnnouncementSheet(data = null, onDone = null) {
  const info = data || (await api("/api/schools/announcements"));
  const targets = [
    ...(info.can_post_school ? [{ id: "", name: "🏫 Butun maktab" }] : []),
    ...info.post_classes.map((item) => ({ id: String(item.id), name: `${item.name} sinfi` })),
  ];
  if (!targets.length) {
    showToast("E'lonni rahbariyat va sinf kuratorlari beradi");
    return;
  }
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 12px">📢 Yangi e'lon</h3>
    <label class="field-label" for="ann-target">Kimga</label>
    <select id="ann-target">${targets.map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join("")}</select>
    <label class="field-label" for="ann-title">Sarlavha <span class="required-mark">*</span></label>
    <input class="input" id="ann-title" maxlength="200" placeholder="Masalan: Ota-onalar majlisi shanba kuni" />
    <label class="field-label" for="ann-body">Matn</label>
    <textarea class="input" id="ann-body" rows="4" maxlength="3000" placeholder="Qachon, qayerda, nima olib kelish kerak…"></textarea>
    <label class="check-row"><input type="checkbox" id="ann-staff" checked /> <span>Xodimlarga bot orqali yuborilsin</span></label>
    <p class="subtitle" style="margin:4px 0 0;font-size:12.5px">Ota-onalarga — saqlangandan keyin "👪 Ota-onalarga" tugmasi bilan sinf guruhiga yuborasiz.</p>
    <button class="btn" id="ann-save-button" style="margin-top:14px">📢 E'lon qilish</button>
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);
  sheet.querySelector("#ann-save-button").addEventListener(
    "click",
    guarded(async () => {
      const title = sheet.querySelector("#ann-title").value.trim();
      if (title.length < 2) throw new Error("E'lon sarlavhasini yozing");
      const target = sheet.querySelector("#ann-target").value;
      const item = await api("/api/schools/announcements", {
        method: "POST",
        body: {
          title,
          body: sheet.querySelector("#ann-body").value.trim(),
          class_id: target ? Number(target) : null,
          notify_staff: sheet.querySelector("#ann-staff").checked,
        },
      });
      schoolOverviewCache = null;
      close();
      showToast(item.staff_notified ? `✅ E'lon qilindi · ${item.staff_notified} xodimga yuborildi` : "✅ E'lon qilindi");
      if (onDone) await onDone();
      else await renderAnnouncements();
    })
  );
}

// Maktab ekranidagi alohida kartochka (yonma-yon turadi)
function schoolMenuItem(target, icon, title, note, size = "") {
  return `
    <button type="button" class="school-tile${size ? ` is-${size}` : ""}" data-school-menu="${target}">
      <span class="school-tile-icon">${icon}</span>
      <span class="school-tile-text"><b>${title}</b><small>${note}</small></span>
    </button>`;
}

// Maktab ekranidagi "Mening sinflarim" / "Barcha sinflar" soni
async function fillClassCounts() {
  const show = (all) => {
    const classes = all.filter((item) => !item.is_group);
    const groups = all.filter((item) => item.is_group);
    const mine = classes.filter((item) => item.is_curator).length;
    const mineNode = document.querySelector('[data-count="mine"]');
    const allNode = document.querySelector('[data-count="all"]');
    const groupsNode = document.querySelector('[data-count="groups"]');
    if (mineNode) mineNode.textContent = mine ? `${mine} ta sinf` : "Hali yo'q";
    if (allNode) allNode.textContent = `${classes.length} ta sinf`;
    if (groupsNode) groupsNode.textContent = groups.length ? `${groups.length} ta guruh` : "Hali yo'q";
  };
  if (myClassesCache) show(myClassesCache);
  try {
    myClassesCache = await api("/api/classes");
    show(myClassesCache);
  } catch (_) {
    /* soni ko'rinmasa ham bo'limlar ishlaydi */
  }
}

// Menyusiz ekranlar (o'qituvchilar, sinflar) sarlavhasi: ← Maktab ekraniga
function schoolSubHeader(title) {
  return `
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-school-home" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">${escapeHtml(title)}</h2>
    </div>`;
}

function wireSchoolSubPage() {
  document.querySelector('[data-action="back-school-home"]').addEventListener("click", () => renderMySchool(currentSchool));
}

// 👥 O'qituvchilar tabi — hammasi bitta ekranda
function renderSchoolTeachers(school) {
  currentSchool = school;

  const canAssign = isOwner(school);
  const canManage = canAssign || Boolean(school.can_remove_members);
  // Oddiy o'qituvchi boshqa xodimlarning ma'lumotlarini ko'rmaydi — faqat ism va lavozim
  const leader = Boolean(school.can_see_phones);
  const memberRows = school.members
    .map(
      (member) => `
        <div class="member-line${leader || member.is_me ? " is-tappable" : ""}" data-member-id="${member.user_id}">
          ${memberAvatarHtml(member)}
          <div class="member-info">
            <b>${escapeHtml(member.name)}${member.is_me ? " (siz)" : ""}</b>
            ${
              member.role === "owner"
                ? `<small>Maktab admini</small>`
                : leader || member.is_me
                  ? `<small>${subjectsText(member.subjects)}</small>`
                  : ""
            }
            ${
              school.can_see_phones
                ? member.phone
                  ? `<a class="member-phone" href="tel:${escapeHtml(member.phone)}">📞 ${escapeHtml(formatPhone(member.phone))}</a>`
                  : `<small class="member-phone missing">📵 Raqam kiritilmagan</small>`
                : ""
            }
          </div>
          ${roleBadge(member.role, member.position) || `<span class="badge badge-blue">O'qituvchi</span>`}
        </div>`
    )
    .join("");

  showPage(`
    <div data-school-tab="teachers">
      ${schoolSubHeader(`Xodimlar (${school.members.length})`)}
      <div class="member-cards">${memberRows}</div>
      ${
        canManage && school.members.length > 1
          ? `<p class="subtitle" style="margin:8px 4px 0">Xodimni bosing — ma'lumotlari va bog'lanish${
              canAssign ? ", lavozim berish" : ""
            }.</p>`
          : ""
      }
      ${
        isLeader(school)
          ? `<button type="button" class="fab" id="invite-teacher-button" aria-label="O'qituvchi qo'shish" title="O'qituvchi qo'shish">
               <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                 <circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 4 1.5"/><path d="M19 14v6M16 17h6"/>
               </svg>
             </button>`
          : ""
      }
    </div>
  `);

  wireSchoolSubPage();
  document.getElementById("invite-teacher-button")?.addEventListener("click", guarded(inviteTeacher));
  {
    document.querySelectorAll(".member-line.is-tappable").forEach((line) => {
      const member = school.members.find((item) => item.user_id === Number(line.dataset.memberId));
      line.addEventListener("click", (event) => {
        if (event.target.closest(".member-phone")) return; // raqam bosilsa — qo'ng'iroq
        renderStaffDetail(member);
      });
    });
  }
  refreshSchoolInBackground("teachers");
}

/*
  Xodim haqida to'liq ma'lumot: rasm, lavozim, fanlar, kurator sinfi va
  (rahbariyatga) telefon, tug'ilgan sana. Pastda — bog'lanish:
  qo'ng'iroq va Telegram. Admin/direktor shu yerdan lavozim beradi va chiqaradi.
*/
function renderStaffDetail(member) {
  const school = currentSchool;
  const canAssign = isOwner(school) && member.role !== "owner" && !member.is_me;
  const canRemove = (isOwner(school) || school.can_remove_members) && member.role !== "owner" && !member.is_me;
  const showPrivate = school.can_see_phones || member.is_me;
  const role = member.role === "owner" ? "Maktab admini" : POSITION_TITLES[member.position] || "O'qituvchi";
  const telegramLink = member.username ? `https://t.me/${member.username}` : member.phone ? `https://t.me/${member.phone}` : "";
  const row = (label, value) =>
    `<div class="row-between"><span class="subtitle" style="margin:0">${label}</span><b style="text-align:right">${value}</b></div>`;
  const missing = `<span class="muted-value">Kiritilmagan</span>`;

  showPage(`
    ${schoolPageHeader("Xodim", "back-staff")}
    <div class="staff-hero">
      ${memberAvatarHtml(member, 84)}
      <h2 style="margin:10px 0 4px">${escapeHtml(member.name)}${member.is_me ? " (siz)" : ""}</h2>
      ${roleBadge(member.role, member.position) || `<span class="badge badge-blue">O'qituvchi</span>`}
    </div>

    <div class="panel profile-facts">
      ${row("Lavozim", role)}
      ${member.role === "owner" ? "" : row("Fanlar", subjectsText(member.subjects))}
      ${member.curator_of?.length ? row("Kurator", member.curator_of.map(escapeHtml).join(", ")) : ""}
      ${
        showPrivate
          ? `${row("Telefon", member.phone ? escapeHtml(formatPhone(member.phone)) : missing)}
             ${row("Tug'ilgan sana", member.birth_date ? formatDate(member.birth_date) : missing)}`
          : ""
      }
      ${row("Qo'shilgan", formatDate(member.joined_at))}
    </div>
    ${showPrivate ? "" : `<p class="subtitle" style="margin:8px 4px 0">🔒 Shaxsiy ma'lumotlarni faqat maktab rahbariyati ko'radi.</p>`}

    ${
      member.is_me
        ? ""
        : `<p class="section-label" style="margin-top:18px">BOG'LANISH</p>
           <div class="contact-actions">
             ${showPrivate && member.phone ? `<a class="btn" href="tel:${escapeHtml(member.phone)}">📞 Qo'ng'iroq</a>` : ""}
             ${telegramLink ? `<button class="btn btn-ghost" id="staff-telegram">✈️ Telegram'da yozish</button>` : ""}
           </div>
           ${!telegramLink && !(showPrivate && member.phone) ? `<p class="subtitle" style="margin:0">Bog'lanish ma'lumoti yo'q.</p>` : ""}`
    }

    ${canAssign || canRemove ? `<button class="btn btn-ghost" id="staff-manage" style="margin-top:16px">⚙️ ${canAssign ? "Lavozim va boshqaruv" : "Boshqaruv"}</button>` : ""}
  `);

  document.querySelector('[data-action="back-staff"]').addEventListener("click", () => renderSchoolTeachers(currentSchool));
  document.getElementById("staff-telegram")?.addEventListener("click", () => openExternalLink(telegramLink));
  document.getElementById("staff-manage")?.addEventListener("click", () => openPositionSheet(member, { canAssign }));
}

function formatDate(isoDate) {
  if (!isoDate) return "";
  const [year, month, day] = String(isoDate).slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

// Lavozim nomlari: direktor va zam direktor — rahbariyat; moliyachi va komendant — o'z sohasi
const POSITION_TITLES = { director: "Direktor", deputy: "Zam direktor", accountant: "Moliyachi", commandant: "Komendant" };

/*
  Lavozim tayinlash (faqat admin): Direktor — bitta; Zam direktor, Moliyachi, Komendant — bir nechta.
  Sinf ochish, kurator tayinlash va sinfni o'chirish — faqat admin va direktor;
  zam direktor o'qituvchi qo'shadi va davomatlarni tahrirlaydi. O'quvchilarni
  admin, direktor va o'sha sinfning kuratori qo'shadi.
*/
function openPositionSheet(member, { canAssign = true } = {}) {
  const options = [
    { id: "", icon: "👤", title: "O'qituvchi", note: "Davomat oladi, kurator bo'lsa sinfini boshqaradi" },
    { id: "deputy", icon: "🎖", title: "Zam direktor", note: "O'qituvchi qo'shadi, davomatlarni tahrirlaydi" },
    { id: "director", icon: "🎓", title: "Direktor", note: "Admin ishlari: sinf ochadi, kurator tayinlaydi, sinfni o'chiradi" },
    { id: "accountant", icon: "💰", title: "Moliyachi", note: "Barcha sinflar to'lovi, qarzlar, narxlar va moliya hisoboti" },
    { id: "commandant", icon: "🏠", title: "Komendant", note: "Yotoqxona: xonalar, joylashtirish, tarbiyachilar, hisobot" },
  ];
  const current = member.position || "";
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">${escapeHtml(member.name)}</h3>
    ${
      canAssign
        ? `<p class="subtitle" style="margin:0 0 12px">Lavozimni tanlang</p>
           <div class="panel pick-list">
             ${options
               .map(
                 (option) => `
                   <button type="button" class="pick-item${option.id === current ? " is-selected" : ""}" data-position="${option.id}">
                     <span class="pick-title">${option.icon} ${option.title}<small>${option.note}</small></span>
                     <span>${option.id === current ? "✓" : ""}</span>
                   </button>`
               )
               .join("")}
           </div>`
        : ""
    }
    <button class="btn btn-ghost danger-text" id="sheet-remove-member" style="margin-top:14px">🚪 Maktabdan chiqarish</button>
    <button class="btn btn-ghost" data-sheet-close>Yopish</button>
  `);

  sheet.querySelector("#sheet-remove-member").addEventListener(
    "click",
    guarded(async () => {
      const sure = await askConfirm(
        `${member.name} maktabdan chiqarilsinmi? U endi maktab bo'limiga kira olmaydi. Olgan davomatlari tarixda saqlanib qoladi.`
      );
      if (!sure) return;
      const { school } = await api(`/api/schools/members/${member.user_id}`, { method: "DELETE" });
      currentSchool = school;
      myClassesCache = null;
      close();
      showToast(`🚪 ${member.name} maktabdan chiqarildi`);
      renderSchoolTeachers(school);
    })
  );

  sheet.querySelectorAll("[data-position]").forEach((button) => {
    button.addEventListener(
      "click",
      guarded(async () => {
        const position = button.dataset.position || null;
        if ((position || "") === current) return close();
        if (position === "director" && !(await askConfirm(`${member.name} direktor bo'ladimi? Avvalgi direktor (bo'lsa) oddiy o'qituvchiga qaytadi.`))) return;
        const { school } = await api(`/api/schools/members/${member.user_id}/position`, {
          method: "PUT",
          body: { position },
        });
        currentSchool = school;
        close();
        showToast(position ? `✅ ${member.name} — ${POSITION_TITLES[position]}` : `${member.name} — oddiy o'qituvchi`);
        renderSchoolTeachers(school);
      })
    );
  });
}

// 📚 Sinflarim tabi — o'qituvchi faqat o'zi dars beradigan sinf/guruhlari
// Sinfdan orqaga qaytilganda — qaysi ro'yxatdan kirilgan bo'lsa, o'shanga
let lastClassesScope = "mine";

function renderSchoolClasses(school, scope = "mine") {
  currentSchool = school;
  lastClassesScope = scope;
  const mine = scope === "mine";

  showPage(`
    <div data-school-tab="classes-${scope}">
      ${schoolSubHeader(mine ? "Mening sinflarim" : "Barcha sinflar")}
      ${
        !mine && school.can_create_classes
          ? `<button class="btn" id="create-class-button" style="margin:0 0 12px">+ Sinf yaratish</button>`
          : ""
      }
      <p class="subtitle" style="margin:0">${
        mine
          ? "Kuratori siz bo'lgan sinflar — o'quvchilarni qo'shasiz va sinfni boshqarasiz."
          : "Maktabdagi barcha sinflar. ⭐ — siz kurator bo'lgan sinf."
      }</p>
      <div id="my-classes" style="margin-top:14px"><p class="subtitle" style="margin:6px 0 0">⏳ Yuklanmoqda...</p></div>
    </div>
  `);

  wireSchoolSubPage();
  document.getElementById("create-class-button")?.addEventListener("click", renderCreateClass);
  loadMyClassesInto(document.getElementById("my-classes"), scope);
}

// 👤 Profil tabi: ma'lumotlar, tahrirlash va maktabdan chiqish
/* ---------- O'qituvchini shaxsiy havola bilan qo'shish ---------- */

/*
  Admin "+ O'qituvchi qo'shish"ni bosadi → Telegram'da chat (o'qituvchi)
  tanlanadi → unga bir martalik shaxsiy havola boradi. O'qituvchi havolani
  bosganda KODSIZ qo'shilish sahifasi ochiladi.
*/
async function inviteTeacher() {
  const invite = await api("/api/schools/invites", { method: "POST", body: {} });
  const text =
    `🏫 «${invite.school_name}» maktabiga o'qituvchi sifatida taklif qilaman.\n` +
    `Havolani bosing — kod kerak emas. Havola bir martalik, 24 soat amal qiladi.`;

  if (!invite.link) {
    await copyToClipboard(text, "📋 Taklif nusxalandi — o'qituvchiga yuboring");
    return;
  }
  openExternalLink(`https://t.me/share/url?url=${encodeURIComponent(invite.link)}&text=${encodeURIComponent(text)}`);
}

// Havoladan kelgan o'qituvchi — kodsiz qo'shilish sahifasi
async function renderInviteJoin(token, info = null) {
  info = info || (await api(`/api/schools/invites/${encodeURIComponent(token)}`));
  setInstKind(info.school.kind);
  const nameFields = await profileNameFieldsHtml();
  const hasOpenClasses = info.open_classes.length > 0;

  showPage(`
    ${schoolPageHeader("Maktabga qo'shilish", "back-start")}
    <div class="card" style="cursor:default">
      <div class="card-icon">🏫</div>
      <div class="card-body">
        <h3 style="margin:0">${escapeHtml(info.school.name)}</h3>
        <p class="subtitle" style="margin:4px 0 0">📍 ${escapeHtml(info.school.region)}, ${escapeHtml(info.school.district)}</p>
        <p style="margin:8px 0 0">👤 ${escapeHtml(info.invited_by)} sizni taklif qildi — kod kerak emas.</p>
      </div>
    </div>

    <p class="section-label" style="margin-top:18px">SIZNING PROFILINGIZ</p>
    ${nameFields}
    ${phoneFieldHtml()}

    <label class="field-label">Siz sinf kuratorimisiz (sinf rahbari)?</label>
    <div class="choice-toggle" id="curator-toggle">
      <button type="button" data-curator="no" class="active">Yo'q</button>
      <button type="button" data-curator="yes">Ha, kuratorman</button>
    </div>
    <div id="curator-class-box" hidden>
      <label class="field-label" for="curator-class-select">Qaysi sinfning kuratorisiz? <span class="required-mark">*</span></label>
      ${
        hasOpenClasses
          ? `<select id="curator-class-select">
               <option value="">Sinfni tanlang</option>
               ${info.open_classes.map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join("")}
             </select>`
          : `<p class="subtitle" style="margin:4px 0 0">Kuratorsiz sinf hozircha yo'q — admin sinfingizni yaratgach, sizni tayinlaydi.</p>`
      }
    </div>

    <label class="field-label" id="subject-label">Qaysi fanlardan dars berasiz? <span class="required-mark">*</span></label>
    ${subjectChipsHtml()}

    <button class="btn" id="accept-invite-button" style="margin-top:18px">🏫 Maktabga qo'shilish</button>
  `);

  protectSchoolForm();
  wireSubjectChips();
  document.querySelector('[data-action="back-start"]').addEventListener(
    "click",
    guarded(async () => {
      if (await confirmLeave()) renderPrivateSchoolStart();
    })
  );

  let isCurator = false;
  document.getElementById("curator-toggle").addEventListener("click", (event) => {
    const button = event.target.closest("[data-curator]");
    if (!button) return;
    isCurator = button.dataset.curator === "yes";
    document.querySelectorAll("#curator-toggle [data-curator]").forEach((item) => item.classList.toggle("active", item === button));
    document.getElementById("curator-class-box").hidden = !isCurator;
    document.getElementById("subject-label").innerHTML = isCurator
      ? "Qaysi fanlardan dars berasiz? (ixtiyoriy)"
      : 'Qaysi fanlardan dars berasiz? <span class="required-mark">*</span>';
  });

  document.getElementById("accept-invite-button").addEventListener(
    "click",
    guarded(async () => {
      const subjects = isCurator ? readSelectedSubjects() : readSubjectsOrThrow();
      const classSelect = document.getElementById("curator-class-select");
      const curatorClassId = isCurator && classSelect ? Number(classSelect.value) || null : null;
      if (isCurator && classSelect && !curatorClassId) throw new Error("Qaysi sinfning kuratori ekaningizni tanlang");
      const staff = readStaffFieldsOrThrow();

      await saveProfileName();
      const { school } = await api(`/api/schools/invites/${encodeURIComponent(token)}/accept`, {
        method: "POST",
        body: { subjects, ...staff, is_curator: isCurator, curator_class_id: curatorClassId },
      });
      showToast(`✅ «${school.name}» maktabiga qo'shildingiz`);
      renderMySchool(school);
    })
  );
}

function renderSchoolProfile(school) {
  currentSchool = school;
  const me = school.members.find((member) => member.is_me);

  showPage(`
    <div data-school-tab="profile">
      ${schoolTabHeader("Profilim")}
      <div class="card" style="cursor:default">
        ${memberAvatarHtml(me, 52)}
        <div class="card-body" style="width:100%">
          <h3 style="margin:0">${escapeHtml(me ? me.name : "")}</h3>
          <p style="margin:6px 0 0">${roleBadge(school.my_role, school.my_position) || `<span class="badge badge-blue">O'qituvchi</span>`}</p>
        </div>
      </div>

      <div class="panel profile-facts">
        <div class="row-between"><span class="subtitle" style="margin:0">Maktab</span><b>${escapeHtml(school.name)}</b></div>
        <div class="row-between"><span class="subtitle" style="margin:0">${isOwner(school) ? "Lavozim" : "Fanlar"}</span><b>${isOwner(school) ? "Maktab admini" : subjectsText(school.my_subjects)}</b></div>
        <div class="row-between"><span class="subtitle" style="margin:0">Telefon</span><b>${school.my_phone ? escapeHtml(formatPhone(school.my_phone)) : "⚠️ Kiritilmagan"}</b></div>
        <div class="row-between"><span class="subtitle" style="margin:0">Tug'ilgan sana</span><b>${school.my_birth_date ? formatDate(school.my_birth_date) : "⚠️ Kiritilmagan"}</b></div>
        <div class="row-between"><span class="subtitle" style="margin:0">Joylashuv</span><b>${escapeHtml(school.district)}</b></div>
      </div>

      ${
        school.code
          ? `<p class="section-label" style="margin-top:18px">MAKTAB KODI</p>
             <div class="card" style="cursor:default">
               <div class="card-body" style="width:100%">
                 ${copyCodeChip(school.code)}
                 <p class="subtitle" style="margin:8px 0 0">Kodni faqat siz ko'rasiz. Maktabdan chiqishda shu kod so'raladi. Bosing — nusxalanadi.</p>
               </div>
             </div>`
          : ""
      }

      <button class="btn" id="edit-school-profile" style="margin-top:20px">✏️ Profilni tahrirlash</button>
      <button class="btn btn-ghost" id="leave-school-button" style="margin-top:10px">🚪 Maktabdan chiqish</button>
      ${
        !isOwner(school)
          ? ""
          : school.delete_at
            ? `<div class="notice" style="margin-top:18px">🗑 Maktab <b>${formatDateTime(school.delete_at)}</b> da o'chiriladi.
                 Shu vaqtgacha fikringizni o'zgartirsangiz — bekor qiling.</div>
               <button class="btn" id="cancel-school-delete" style="margin-top:10px">↩️ O'chirishni bekor qilish</button>`
            : `<button class="btn btn-danger" id="delete-school-button" style="margin-top:18px">🗑 Maktabni o'chirish</button>`
      }
    </div>
  `);

  wireSchoolTab("profile");
  document.getElementById("edit-school-profile").addEventListener("click", guarded(() => renderSchoolProfileEdit(school)));
  document.getElementById("leave-school-button")?.addEventListener(
    "click",
    isOwner(school)
      ? () => renderLeaveSchool(school)
      : guarded(async () => {
          // Xodim maktab kodini ko'rmaydi — shuning uchun faqat tasdiqlash so'raladi
          if (!(await askConfirm(`"${school.name}" maktabidan chiqasizmi?`))) return;
          await api("/api/schools/me/leave", { method: "POST" });
          currentSchool = null;
          schoolMembershipKnown = true;
          showToast("Maktabdan chiqdingiz");
          renderPrivateSchoolStart();
        })
  );
  document.getElementById("delete-school-button")?.addEventListener(
    "click",
    guarded(async () => {
      const sure = await askConfirm(
        `«${school.name}» maktabini haqiqatan ham o'chirmoqchimisiz? Maktab 3 kundan keyin o'chadi: barcha xodimlar undan chiqariladi va unga kirib bo'lmaydi.`,
        { yes: "Ha, davom etish" }
      );
      if (sure) renderDeleteSchool(school);
    })
  );
  document.getElementById("cancel-school-delete")?.addEventListener(
    "click",
    guarded(async () => {
      const { school: updated } = await api("/api/schools/me/delete/cancel", { method: "POST", body: {} });
      showToast("✅ O'chirish bekor qilindi");
      renderSchoolProfile(updated);
    })
  );
}

// Maktabni o'chirish — 2-qadam: maktab kodi so'raladi. Maktab darhol emas, 3 kundan keyin o'chadi
function renderDeleteSchool(school) {
  showPage(`
    ${schoolPageHeader("Maktabni o'chirish", "back-school")}
    <div class="card" style="cursor:default">
      <div class="card-body">
        <p style="margin:0">«${escapeHtml(school.name)}» maktabini o'chirish uchun <b>maktab kodini</b> kiriting.</p>
        <p class="subtitle" style="margin:8px 0 0">Maktab <b>3 kundan keyin</b> o'chadi. Shu 3 kun ichida «Profilim» bo'limida
          o'chirishni bekor qilishingiz mumkin. Xodimlarga bot orqali xabar boradi.</p>
      </div>
    </div>
    <input class="input" id="delete-code-input" placeholder="Maktab kodi" maxlength="12" autocomplete="off"
           style="text-transform:uppercase;letter-spacing:3px;text-align:center;font-size:18px" />
    <button class="btn btn-danger" id="confirm-delete-school" style="margin-top:12px">🗑 Maktabni o'chirish</button>
  `);

  document.querySelector('[data-action="back-school"]').addEventListener("click", () => renderSchoolProfile(school));
  document.getElementById("confirm-delete-school").addEventListener(
    "click",
    guarded(async () => {
      const code = document.getElementById("delete-code-input").value.trim().toUpperCase();
      if (code.length < 4) throw new Error("Maktab kodini kiriting");
      const { school: updated } = await api("/api/schools/me/delete", { method: "POST", body: { code } });
      showToast(`🗑 Maktab ${formatDateTime(updated.delete_at)} da o'chiriladi`);
      renderSchoolProfile(updated);
    })
  );
}

async function renderSchoolProfileEdit(school) {
  const nameFields = await profileNameFieldsHtml();

  showPage(`
    ${schoolPageHeader("Profilim", "back-school")}
    ${nameFields}
    ${phoneFieldHtml(school.my_phone || "", { birthDate: school.my_birth_date })}
    ${
      isOwner(school)
        ? ""
        : `<label class="field-label">Qaysi fanlardan dars berasiz? <span class="required-mark">*</span></label>
           ${subjectChipsHtml(school.my_subjects)}`
    }
    <button class="btn" id="save-school-profile" style="margin-top:18px">💾 Saqlash</button>
  `);

  protectSchoolForm();
  if (!isOwner(school)) wireSubjectChips();
  document.querySelector('[data-action="back-school"]').addEventListener(
    "click",
    guarded(async () => {
      if (await confirmLeave()) renderSchoolProfile(school);
    })
  );

  document.getElementById("save-school-profile").addEventListener(
    "click",
    guarded(async () => {
      const subjects = isOwner(school) ? [] : readSubjectsOrThrow();
      const staff = readStaffFieldsOrThrow();

      await saveProfileName();
      const { school: updated } = await api("/api/schools/me/profile", { method: "PUT", body: { subjects, ...staff } });
      showToast("✅ Profil saqlandi");
      renderSchoolProfile(updated);
    })
  );
}

function renderLeaveSchool(school) {
  showPage(`
    ${schoolPageHeader("Maktabdan chiqish", "back-school")}
    <div class="card" style="cursor:default">
      <div class="card-body">
        <p style="margin:0">
          "${escapeHtml(school.name)}" maktabidan chiqish uchun <b>maktab kodini</b> kiriting.
        </p>
      </div>
    </div>
    ${
      isOwner(school) && school.members.some((member) => !member.is_me)
        ? `<label class="field-label" for="successor-select">Adminlikni kimga topshirasiz? <span class="required-mark">*</span></label>
           <select id="successor-select">
             <option value="">O'qituvchini tanlang</option>
             ${school.members
               .filter((member) => !member.is_me)
               .map((member) => `<option value="${member.user_id}">${escapeHtml(member.name)} — ${subjectsText(member.subjects)}</option>`)
               .join("")}
           </select>
           <p class="subtitle" style="margin:4px 0 8px">Maktab adminsiz qolmasligi uchun o'rningizga yangi adminni tanlang.</p>`
        : ""
    }
    <input class="input" id="leave-code-input" placeholder="Maktab kodi" maxlength="12"
           style="text-transform:uppercase;letter-spacing:3px;text-align:center;font-size:18px" />
    <button class="btn" id="confirm-leave-button" style="margin-top:12px">🚪 Chiqish</button>
  `);

  document.querySelector('[data-action="back-school"]').addEventListener("click", () => renderSchoolProfile(school));
  document.getElementById("confirm-leave-button").addEventListener(
    "click",
    guarded(async () => {
      const code = document.getElementById("leave-code-input").value.trim().toUpperCase();
      if (code.length < 4) throw new Error("Maktab kodini kiriting");
      const successorSelect = document.getElementById("successor-select");
      const successorId = successorSelect ? Number(successorSelect.value) || null : null;
      if (successorSelect && !successorId) throw new Error("Adminlikni topshiradigan o'qituvchini tanlang");
      const successorName = successorSelect ? successorSelect.selectedOptions[0].textContent.split(" — ")[0] : "";
      const question = successorId
        ? `Adminlik ${successorName}ga o'tadi va siz "${school.name}" maktabidan chiqasiz. Davom etasizmi?`
        : `"${school.name}" maktabidan chiqasizmi?`;
      if (!(await askConfirm(question))) return;

      await api("/api/schools/leave", { method: "POST", body: { code, successor_user_id: successorId } });
      currentSchool = null;
      schoolMembershipKnown = true;
      showToast("Maktabdan chiqdingiz");
      renderPrivateSchoolStart();
    })
  );
}

/*
  Bosh sahifa ma'lumoti (ism, admin/o'qituvchi belgisi) eslab qolinadi.

  Ilgari "←" bilan bosh sahifaga har qaytishda server so'ralardi va sahifa
  1–2 soniya kechikib ochilardi — papkaga kirish esa darhol edi. Endi qaytish
  ham darhol: eslangan ma'lumot bilan chiziladi, yangilanish esa fonda
  so'raladi va faqat nimadir o'zgargan bo'lsagina sahifa yangilanadi.
*/
let homeSnapshot = null;

function applyHomeData(me) {
  isAdmin = Boolean(me.is_admin);
  isTeacher = Boolean(me.is_teacher);
}

let openedFromLink = false; // ?open=... havolasi faqat birinchi ochilishda ishlaydi

/*
  Ilgari o'qituvchi ilovani ochganda to'g'ridan-to'g'ri "Testlar"ga tushardi (eslab qolingan bo'lim).
  Endi hamma bosh sahifadan boshlaydi — testlar, darslar shu yerda. Eski belgi tozalanadi.
*/
try {
  localStorage.removeItem("remembered-area");
} catch (_) {
  /* xotira yopiq */
}

// O'qituvchi ilovani ochganda: o'quvchilar to'lab, ruxsat kutayotgan bo'lsa — darhol oyna
function showPendingPaymentsPrompt(count) {
  const { sheet, close } = openSheet(`
    <div style="text-align:center;padding:6px 0 4px">
      <div style="font-size:44px">🧾</div>
      <h3 style="margin:6px 0 4px">${count} ta o'quvchi to'lov qildi</h3>
      <p class="subtitle" style="margin:0 0 14px">Ular sizning ruxsatingizni kutmoqda — ruxsat bermaguningizcha testga kira olmaydi.</p>
    </div>
    <button class="btn" id="pending-open-button">Cheklarni ko'rish</button>
    <button class="btn btn-ghost" data-sheet-close>Keyinroq</button>
  `);
  telegram?.HapticFeedback?.notificationOccurred?.("warning");
  sheet.querySelector("#pending-open-button").addEventListener(
    "click",
    guarded(async () => {
      close();
      isTeacher = true;
      await renderTestPaymentsPage();
    })
  );
}

async function loadHome() {
  setInstKind("school");
  if (homeSnapshot) {
    renderHome(homeSnapshot.full_name || null, true);
    refreshHomeInBackground();
    return;
  }

  renderSkeleton();
  try {
    const me = await api("/api/me");
    homeSnapshot = me;
    applyHomeData(me);
    // Bot eslatmasidagi "🧾 Cheklarni ko'rish" tugmasi — to'g'ridan-to'g'ri cheklar sahifasi (bir marta)
    if (new URLSearchParams(window.location.search).get("open") === "payments" && me.is_teacher && !openedFromLink) {
      openedFromLink = true;
      isTeacher = true;
      renderHome(me.full_name || null, true);
      await renderTestPaymentsPage();
      return;
    }
    // Hamma bosh sahifadan boshlaydi: o'qituvchining testlari, darslari ham shu yerda
    renderHome(me.full_name || null, true);
    if (me.is_teacher && me.pending_payments > 0) showPendingPaymentsPrompt(me.pending_payments);
  } catch (error) {
    isAdmin = false;
    isTeacher = false;
    // Ilovada seans tugagan bo'lsa — kirish sahifasi allaqachon chiqqan
    if (NEEDS_LOGIN && !appSession) return;
    // Telegram kirish ma'lumoti eskirgan — "Sessiya eskirdi" sahifasi allaqachon chiqqan
    if (initDataExpired) return;
    renderHome(null, false);
  }
}

async function refreshHomeInBackground() {
  try {
    const me = await api("/api/me");
    const changed =
      me.full_name !== homeSnapshot.full_name ||
      Boolean(me.is_admin) !== Boolean(homeSnapshot.is_admin) ||
      Boolean(me.is_teacher) !== Boolean(homeSnapshot.is_teacher);

    homeSnapshot = me;
    applyHomeData(me);

    // Foydalanuvchi hali ham bosh sahifada bo'lsa va nimadir o'zgargan bo'lsa
    if (changed && document.querySelector('[data-action="school-folder"]')) {
      renderHome(me.full_name || null, true);
    }
  } catch (_) {
    /* fonda — xato bo'lsa eslangan ma'lumot qoladi */
  }
}

/*
  👑 Admin panel — bo'limlarga ajratilgan:
    Umumiy      — kutilayotgan ishlar, davr bo'yicha o'sish, daromad, reytinglar
    To'lovlar   — karta to'lovlarini tasdiqlash, pul yechish, xaridlar tarixi
    Odamlar     — foydalanuvchini topish, token berish, xabar yozish
    Muassasalar — barcha maktab/kurs/to'garaklar
    Promo       — promo kodlar
    Tizim       — zaxira nusxa
*/
const ADMIN_TABS = [
  { id: "home", label: "📊 Umumiy" },
  { id: "payments", label: "💳 To'lovlar" },
  { id: "users", label: "👥 Odamlar" },
  { id: "schools", label: "🏫 Muassasalar" },
  { id: "broadcast", label: "📢 E'lon" },
  { id: "adprice", label: "💰 Narxlar" },
  { id: "promo", label: "🎁 Promo" },
  { id: "system", label: "⚙️ Tizim" },
];

const ADMIN_PERIODS = [
  { id: "today", label: "Bugun" },
  { id: "week", label: "7 kun" },
  { id: "month", label: "30 kun" },
];

const PURCHASE_STATUS = {
  paid: { label: "To'langan", badge: "badge-green" },
  pending: { label: "Kutilmoqda", badge: "badge-blue" },
  cancelled: { label: "Bekor qilingan", badge: "badge-gray" },
};

const PURCHASE_METHOD = { payme: "Payme", click: "Click", card: "Karta" };

const adminState = { tab: "home", period: "week", userQuery: "", userFilter: "all", schoolQuery: "", paymentStatus: "all", audience: "teachers" };

function adminHint(text) {
  return `<p class="subtitle admin-hint">${text}</p>`;
}

// Segmentli tanlov (davr, holat, filtr): kulrang "trek" ichida tanlangani oq bo'lib ko'tariladi
function adminChips(items, active, dataName) {
  return `<div class="admin-seg" role="group">${items
    .map(
      (item) =>
        `<button type="button" class="admin-seg-btn${item.id === active ? " active" : ""}" data-${dataName}="${item.id}">${item.label}</button>`
    )
    .join("")}</div>`;
}

// Ixcham ro'yxat: har yozuv alohida karta emas — bitta karta ichida chiziq bilan ajratilgan qatorlar
function adminList(rows, emptyText) {
  return rows.length ? `<div class="admin-list">${rows.join("")}</div>` : adminEmpty(emptyText);
}

// Ro'yxat qatori: chapda nom va izoh, o'ngda summa yoki holat. userId bo'lsa — bosiladi, kartochka ochiladi
function adminRow({ title, meta = "", side = "", userId = null, avatar = "" }) {
  const link = userId ? ` role="button" tabindex="0" data-admin-user="${userId}"` : "";
  return `
    <div class="admin-row${userId ? " is-link" : ""}"${link}>
      ${avatar ? `<span class="pay-avatar">${initials(avatar)}</span>` : ""}
      <div class="admin-row-main">
        <div class="admin-row-title">${title}</div>
        ${meta ? `<div class="admin-row-meta">${meta}</div>` : ""}
      </div>
      ${side ? `<div class="admin-row-side">${side}</div>` : ""}
    </div>`;
}

function adminEmpty(text) {
  return `<div class="admin-empty">${text}</div>`;
}

// Reytingdagi o'rin raqami (1, 2, 3...)
function adminRank(index) {
  return `<span class="admin-rank">${index + 1}</span>`;
}

async function renderAdminDashboard(tab = adminState.tab) {
  adminState.tab = tab;
  const stats = await api("/api/admin/stats");
  const pendingTotal = (stats.pending?.card_topups || 0) + (stats.pending?.withdrawals || 0);

  // Telefonda 4 ustunli setka (2 qator) — 8 bo'limning hammasi birdan ko'rinadi, faoli ekrandan chiqib ketmaydi
  const tabsHtml = `<nav class="admin-tabs" aria-label="Admin bo'limlari">${ADMIN_TABS.map(
    (item) =>
      `<button type="button" class="admin-tab${item.id === tab ? " active" : ""}" data-admin-tab="${item.id}"${
        item.id === tab ? ' aria-current="page"' : ""
      }>${item.label}${item.id === "payments" && pendingTotal ? `<span class="admin-count">${pendingTotal}</span>` : ""}</button>`
  ).join("")}</nav>`;

  const view = await ADMIN_VIEWS[tab](stats);

  showPage(`
    <div data-admin-page>
      ${pageHeader("👑 Admin panel")}
      ${tabsHtml}
      ${view.html}
    </div>
  `);

  document.querySelector('[data-action="back"]')?.addEventListener("click", loadHome);
  document.querySelectorAll("[data-admin-tab]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => renderAdminDashboard(button.dataset.adminTab))
    )
  );
  // Ism bosilsa — o'sha odamning kartochkasi ochiladi (istalgan bo'limda)
  const adminPage = document.querySelector("[data-admin-page]");
  adminPage.addEventListener("click", (event) => {
    const link = event.target.closest("[data-admin-user]");
    if (link) guarded(() => openAdminUserSheet(Number(link.dataset.adminUser)))();
  });
  // Klaviatura bilan ham: qatorda Enter yoki Probel — kartochka ochiladi
  adminPage.addEventListener("keydown", (event) => {
    const row = event.target.closest(".admin-row.is-link");
    if (row && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      row.click();
    }
  });
  view.wire?.();
}

/* ---------- 📊 Umumiy ---------- */

function adminPeriodTiles(stats) {
  const period = adminState.period;
  const p = stats.periods || {};
  const value = (key) => formatNumber(p[key]?.[period] ?? 0);
  const stat = (key, label) => `<div class="admin-stat"><b>${value(key)}</b><span>${label}</span></div>`;
  return `
    <div class="admin-stats">
      ${stat("new_users", "Yangi foydalanuvchi")}
      ${stat("attempts", "Yechilgan test")}
      ${stat("new_tests", "Yangi test")}
      ${stat("new_schools", "Yangi muassasa")}
      <div class="admin-stat is-wide"><b>${value("credits_revenue")} <small>so'm</small></b><span>Token va obuna sotuvidan tushum</span></div>
    </div>
    ${adminSignupFunnel(stats.signup_funnel?.[period])}`;
}

// 🪜 Ro'yxatdan o'tish voronkasi: har qadamda nechta odam qoldi (oldingi qadamga nisbatan %)
function adminSignupFunnel(funnel) {
  if (!funnel) return "";
  const share = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);
  // Qadam: nom, son va oldingi qadamdan necha foiz o'tgani — ingichka chiziq bilan ham ko'rinadi
  const row = (label, count, base) => {
    const pct = base === undefined ? null : share(count, base);
    return `
      <div class="admin-step">
        <div class="admin-fact">
          <span>${label}</span>
          <b>${formatNumber(count)}${base === undefined ? "" : ` <small>${pct === null ? "—" : `${pct}%`}</small>`}</b>
        </div>
        ${pct === null ? "" : `<i class="admin-step-bar" style="--pct:${Math.min(100, pct)}%"></i>`}
      </div>`;
  };
  return `
    <div class="card" style="cursor:default">
      <div class="card-body" style="width:100%">
        <h3>🪜 Ro'yxatdan o'tish voronkasi</h3>
        ${row("Yangi foydalanuvchi (bot, ilova, sayt)", funnel.new_users)}
        <p class="admin-subhead">Sayt va ilovaga bot orqali kirish</p>
        ${row("1. «Telegram orqali kirish» bosildi", funnel.login_started)}
        ${row("2. Botda «Tasdiqlash» bosildi", funnel.login_confirmed, funnel.login_started)}
        ${row("3. Kirish yakunlandi", funnel.login_finished, funnel.login_confirmed)}
        <p class="admin-subhead">Keyingi qadamlar</p>
        ${row("O'qituvchi bo'ldi", funnel.new_teachers)}
        ${row("Shulardan test yaratdi", funnel.teachers_with_test, funnel.new_teachers)}
        ${row("Yangi foydalanuvchidan test ishladi", funnel.users_with_attempt, funnel.new_users)}
      </div>
    </div>`;
}

// 🤖 AI holati: esseni Claude tekshiradi, titul yozma javoblarini Gemini o'qiydi; xato bormi
function adminAiCard(ai) {
  if (!ai) return "";
  const names = { gemini: "Google Gemini", anthropic: "Claude" };
  const keyLine = (name, on) => `<span class="admin-key${on ? " is-on" : ""}"><i></i>${name} kaliti</span>`;
  const line = (label, value) => `<div class="admin-fact"><span>${label}</span><b>${value}</b></div>`;
  const status = ai.enabled
    ? `<p style="margin:4px 0 0">🟢 Esse: <b>${names[ai.provider] || ai.provider}</b>
         <span class="subtitle">(${escapeHtml(ai.model || "")})</span></p>`
    : `<p style="margin:4px 0 0">⚪ Esse uchun AI o'chiq — esseni o'qituvchi o'zi baholaydi.</p>
       ${adminHint("Esseni faqat Claude tekshiradi: Render → Environment bo'limiga ANTHROPIC_API_KEY qo'shing.")}`;
  const titulHint = adminHint(
    "Titul yozma javoblarini (36–44) faqat Gemini o'qiydi — GEMINI_API_KEY " + (ai.keys?.gemini ? "ulangan." : "yo'q, o'qituvchi o'zi tekshiradi.")
  );
  const error = ai.last_error
    ? `<p class="subtitle" style="margin:10px 0 0;color:var(--color-danger, #d33)">
         ⚠️ Oxirgi xato: ${escapeHtml(ai.last_error.message || "")}
         ${ai.last_error.at ? `<br><span>${escapeHtml(new Date(ai.last_error.at).toLocaleString())}</span>` : ""}
       </p>`
    : "";
  const graded = ai.essays_graded || {};
  return `
    <div class="card" style="cursor:default">
      <div class="card-body" style="width:100%">
        <h3>🤖 AI holati</h3>
        ${status}
        <div class="admin-keys">
          ${keyLine("Gemini", ai.keys?.gemini)}${keyLine("Claude", ai.keys?.anthropic)}
        </div>
        ${titulHint}
        ${line("AI tekshiradigan esseli testlar", formatNumber(ai.essay_tests || 0))}
        ${line("AI baholagan esselar: bugun", formatNumber(graded.today || 0))}
        ${line("— oxirgi 7 kun", formatNumber(graded.week || 0))}
        ${line("— jami", formatNumber(ai.essays_graded_total || 0))}
        ${line("Baholanishini kutayotgan esselar", formatNumber(ai.essays_waiting || 0))}
        ${error}
      </div>
    </div>`;
}

async function adminHomeView(stats) {
  const [topStudents, teachers] = await Promise.all([api("/api/admin/top-students"), api("/api/admin/teachers")]);
  const cardCount = stats.pending?.card_topups || 0;
  const withdrawCount = stats.pending?.withdrawals || 0;

  // Kutayotgan ishlar — to'q kartaning pastki qismida, eng ko'zga tashlanadigan joyda
  const todoLines = [
    cardCount ? `<p><b>${cardCount}</b> ta karta to'lovi — pul tushganini tekshirib, token yozing</p>` : "",
    withdrawCount ? `<p><b>${withdrawCount}</b> ta pul yechish so'rovi — o'qituvchiga pul o'tkazing</p>` : "",
  ].join("");
  const todo = todoLines
    ? `<div class="admin-hero-todo">
         <div class="admin-hero-todo-head"><span class="admin-pulse" aria-hidden="true"></span>Sizni kutmoqda</div>
         ${todoLines}
         <button class="btn admin-todo-btn" data-goto-tab="payments">To'lovlarni ko'rib chiqish</button>
       </div>`
    : `<div class="admin-hero-ok"><span class="admin-dot" aria-hidden="true"></span>Kutayotgan to'lov va so'rov yo'q</div>`;

  // Bosh karta: jami daromad va butun davr ko'rsatkichlari bir qarashda
  const hero = `
    <section class="admin-hero">
      <div class="admin-hero-label">Jami daromad</div>
      <div class="admin-hero-value">${formatNumber(stats.revenue)} <small>so'm</small></div>
      <div class="admin-hero-stats">
        <div><b>${formatNumber(stats.users)}</b><span>foydalanuvchi</span></div>
        <div><b>${formatNumber(stats.teachers)}</b><span>o'qituvchi</span></div>
        <div><b>${formatNumber(stats.schools ?? 0)}</b><span>muassasa</span></div>
        <div><b>${formatNumber(stats.tests)}</b><span>test</span></div>
      </div>
      ${todo}
    </section>`;

  const topTeachers = teachers
    .filter((teacher) => teacher.paid_total > 0)
    .slice(0, 10)
    .map((teacher, index) =>
      adminRow({
        title: `${adminRank(index)}${escapeHtml(teacher.name)}`,
        side: `${formatNumber(teacher.paid_total)} so'm`,
        userId: teacher.user_id,
      })
    );

  const topRows = topStudents.slice(0, 10).map((row, index) =>
    adminRow({
      title: `${adminRank(index)}${escapeHtml(row.name)}`,
      meta: `${formatNumber(row.attempts)} ta test`,
      side: `${row.avg_percent}%`,
    })
  );

  return {
    html: `
      ${hero}

      <h3>📈 O'sish</h3>
      ${adminChips(ADMIN_PERIODS, adminState.period, "admin-period")}
      <div data-admin-period-body>${adminPeriodTiles(stats)}</div>

      <div class="admin-cols">
      <div class="card" style="cursor:default">
        <div class="card-body" style="width:100%">
          <h3>💰 Daromad qayerdan</h3>
          <div class="admin-fact">
            <span>Token va obuna sotuvi <small>(${formatNumber(stats.credits_sold)} token)</small></span>
            <b>${formatNumber(stats.credits_revenue)} so'm</b>
          </div>
          <div class="admin-fact">
            <span>Pullik testlardan ulush <small>(umumiy ${stats.commission_percent}%)</small></span>
            <b>${formatNumber(stats.tests_commission)} so'm</b>
          </div>
          <div class="admin-fact is-total">
            <span>Jami</span>
            <b>${formatNumber(stats.revenue)} so'm</b>
          </div>
          ${
            stats.teachers_owed
              ? `<p class="subtitle" style="margin:10px 0 0">
                   ⚠️ O'qituvchilar balansida ${formatNumber(stats.teachers_owed)} so'm turibdi —
                   bu ular yechib olishi mumkin bo'lgan pul, sizniki emas.
                 </p>`
              : ""
          }
        </div>
      </div>

      ${adminAiCard(stats.ai)}
      </div>

      <div class="admin-cols">
        ${
          topTeachers.length
            ? `<section>
                 <h3>🧑‍🏫 Eng ko'p to'lagan o'qituvchilar</h3>
                 ${adminList(topTeachers)}
               </section>`
            : ""
        }
        <section>
          <h3>🏆 Eng yaxshi o'quvchilar</h3>
          ${adminHint("Barcha testlar bo'yicha o'rtacha natija.")}
          ${adminList(topRows, "Hali hech kim test yechmagan.")}
        </section>
      </div>
    `,
    wire() {
      document.querySelector("[data-goto-tab]")?.addEventListener(
        "click",
        guarded(async (event) => renderAdminDashboard(event.currentTarget.dataset.gotoTab))
      );
      document.querySelectorAll("[data-admin-period]").forEach((chip) =>
        chip.addEventListener("click", () => {
          adminState.period = chip.dataset.adminPeriod;
          document.querySelectorAll("[data-admin-period]").forEach((other) => other.classList.toggle("active", other === chip));
          document.querySelector("[data-admin-period-body]").innerHTML = adminPeriodTiles(stats);
        })
      );
    },
  };
}

/* ---------- 💳 To'lovlar ---------- */

function adminPurchaseRow(purchase) {
  const status = PURCHASE_STATUS[purchase.status] || { label: purchase.status, badge: "badge-gray" };
  // To'lov tizimidagi buyurtma raqami (Payme'da order_id) — tekshiruv va murojaatlar uchun
  const order = purchase.method === "payme" || purchase.method === "click" ? ` • buyurtma c${purchase.id}` : "";
  return adminRow({
    title: escapeHtml(purchase.teacher),
    meta: `${purchaseLabel(purchase)} • ${PURCHASE_METHOD[purchase.method] || escapeHtml(purchase.method)}
      <br /><span class="nowrap">${formatDateTime(purchase.created_at)}</span>${order}`,
    side: `${formatNumber(purchase.amount)} so'm<span class="badge ${status.badge}">${status.label}</span>`,
    userId: purchase.user_id,
    avatar: purchase.teacher,
  });
}

async function adminPaymentsView() {
  const [cardTopUps, withdrawalRequests, history] = await Promise.all([
    api("/api/admin/card-topups"),
    api("/api/admin/withdrawal-requests"),
    api(`/api/admin/payments?status=${encodeURIComponent(adminState.paymentStatus)}`),
  ]);

  // Karta orqali token so'rovlari. Asosan admin ularni Telegram'dagi chek
  // ostidagi tugma bilan tasdiqlaydi — bu yerdagisi zaxira yo'l.
  const cardTopUpRows =
    cardTopUps
      .map(
        (topUp) => `
          <div class="card pay-card" style="cursor:default" data-topup-id="${topUp.id}">
            <div class="pay-card-head">
              <span class="pay-avatar">${initials(topUp.teacher)}</span>
              <span class="pay-card-who"><b>${escapeHtml(topUp.teacher)}</b><small>${purchaseLabel(topUp)} · ${formatDateTime(topUp.created_at)}</small></span>
              <b class="pay-card-sum">${formatNumber(topUp.amount)}</b>
            </div>
            ${topUp.has_receipt ? `<button class="pay-card-line" data-action="receipt">🧾 Chek rasmi<span>Ko'rish</span></button>` : ""}
            <img data-receipt-image alt="" hidden
                 style="max-width:100%;border-radius:10px;margin:8px 0;display:block" />
            <div class="pay-card-actions">
              <button class="btn btn-ghost" data-action="reject">❌ Rad etish</button>
              <button class="btn btn-ok" data-action="approve">✅ Pul tushdi</button>
            </div>
          </div>`
      )
      .join("") || adminEmpty("✅ Tekshirilishi kerak bo'lgan to'lov yo'q");

  const withdrawalRows =
    withdrawalRequests
      .map(
        (request) => `
          <div class="card pay-card" style="cursor:default" data-withdrawal-id="${request.id}">
            <div class="pay-card-head">
              <span class="pay-avatar">${initials(request.teacher)}</span>
              <span class="pay-card-who"><b>${escapeHtml(request.teacher)}</b><small>Pul yechish so'rovi</small></span>
              <b class="pay-card-sum">${formatNumber(request.amount)}</b>
            </div>
            <div class="admin-card-number">
              <span><small>Karta raqami</small><b>${escapeHtml(request.card_number)}</b></span>
              <button type="button" class="btn btn-ghost" data-action="copy-card"
                      data-card="${escapeHtml(request.card_number)}">📋 Nusxalash</button>
            </div>
            <div class="pay-card-actions">
              <button class="btn btn-ghost" data-action="reject">❌ Rad etish</button>
              <button class="btn btn-ok" data-action="approve">✅ To'landi</button>
            </div>
          </div>`
      )
      .join("") || adminEmpty("✅ Kutilayotgan so'rov yo'q");

  const statusChips = [
    { id: "all", label: "Hammasi" },
    { id: "paid", label: "To'langan" },
    { id: "pending", label: "Kutilmoqda" },
    { id: "cancelled", label: "Bekor qilingan" },
  ];

  return {
    html: `
      <h3>💳 Karta orqali to'lovlar</h3>
      ${adminHint("O'qituvchi token uchun kartangizga pul o'tkazib, chek yuborgan. Kartangizga pul kelganini tekshiring va «Pul tushdi» ni bosing — token darhol yoziladi.")}
      ${cardTopUpRows}

      <h3>💸 Pul yechish so'rovlari</h3>
      ${adminHint("O'qituvchi pullik testlardan yig'ilgan balansini kartasiga so'ramoqda. Avval pulni o'tkazing, keyin «To'landi» ni bosing.")}
      ${withdrawalRows}

      <h3>🧾 Xaridlar tarixi</h3>
      ${adminHint("Token, obuna va e'lon xaridlari — oxirgi 100 tasi.")}
      ${adminChips(statusChips, adminState.paymentStatus, "payment-status")}
      ${adminList(history.map(adminPurchaseRow), "Bu holatda xarid yo'q")}
    `,
    wire() {
      document.querySelectorAll("[data-payment-status]").forEach((chip) =>
        chip.addEventListener(
          "click",
          guarded(async () => {
            adminState.paymentStatus = chip.dataset.paymentStatus;
            await renderAdminDashboard("payments");
          })
        )
      );

      document.querySelectorAll("[data-withdrawal-id]").forEach((card) => {
        const requestId = card.dataset.withdrawalId;
        // Karta raqami bo'shliqsiz nusxalanadi — bank ilovasiga to'g'ridan-to'g'ri qo'yiladi
        const copyButton = card.querySelector('[data-action="copy-card"]');
        copyButton.addEventListener("click", () =>
          copyToClipboard(copyButton.dataset.card.replace(/\s+/g, ""), "📋 Karta raqami nusxalandi")
        );
        card.querySelector('[data-action="approve"]').addEventListener(
          "click",
          guarded(async () => {
            if (!(await askConfirm("Pulni o'qituvchining kartasiga o'tkazdingizmi? \"To'landi\" deb belgilanadi."))) return;
            await api(`/api/admin/withdrawal-requests/${requestId}/approve`, { method: "POST", body: {} });
            showToast("✅ To'landi deb belgilandi");
            await renderAdminDashboard("payments");
          })
        );
        card.querySelector('[data-action="reject"]').addEventListener(
          "click",
          guarded(async () => {
            if (!(await askConfirm("Pul yechish so'rovini rad etasizmi?"))) return;
            await api(`/api/admin/withdrawal-requests/${requestId}/reject`, { method: "POST", body: {} });
            showToast("❌ Rad etildi");
            await renderAdminDashboard("payments");
          })
        );
      });

      document.querySelectorAll("[data-topup-id]").forEach((card) => {
        const topUpId = card.dataset.topupId;

        card.querySelector('[data-action="receipt"]')?.addEventListener(
          "click",
          guarded(async () => {
            // Chek himoyalangan manzilda — oddiy <img src> header yubora olmaydi,
            // shuning uchun rasm so'rov bilan olinib, ekranga qo'yiladi.
            const button = card.querySelector('[data-action="receipt"]');
            const image = card.querySelector("[data-receipt-image]");
            button.disabled = true;
            image.src = await fetchProtectedImage(`/api/admin/card-topups/${topUpId}/receipt`);
            image.hidden = false;
            button.hidden = true;
          })
        );

        card.querySelector('[data-action="approve"]').addEventListener(
          "click",
          guarded(async () => {
            if (!(await askConfirm("Kartangizga pul tushganini tekshirdingizmi? Token darhol yoziladi."))) return;
            await api(`/api/admin/card-topups/${topUpId}/approve`, { method: "POST", body: {} });
            showToast("✅ Token yozildi, o'qituvchiga xabar ketdi");
            await renderAdminDashboard("payments");
          })
        );

        card.querySelector('[data-action="reject"]').addEventListener(
          "click",
          guarded(async () => {
            if (!(await askConfirm("To'lovni rad etasizmi? O'qituvchiga xabar boradi."))) return;
            await api(`/api/admin/card-topups/${topUpId}/reject`, { method: "POST", body: {} });
            showToast("❌ Rad etildi");
            await renderAdminDashboard("payments");
          })
        );
      });
    },
  };
}

/* ---------- 👥 Odamlar ---------- */

function adminUserRow(user) {
  const extra = [
    user.username ? `@${escapeHtml(user.username)}` : "",
    `ID ${user.tg_id}`,
    `${formatDate(user.created_at)} dan beri`,
  ].filter(Boolean);
  return adminRow({
    title: `${escapeHtml(user.name)}${user.is_teacher ? ` <span class="badge badge-purple">O'qituvchi</span>` : ""}`,
    meta: `${extra.join(" • ")}${user.school ? `<br>🏫 ${escapeHtml(user.school)}` : ""}`,
    side: user.is_teacher ? `${formatNumber(user.credits)} token` : "",
    userId: user.id,
    avatar: user.name,
  });
}

async function adminUsersView() {
  const params = new URLSearchParams({ q: adminState.userQuery, only: adminState.userFilter });
  const users = await api(`/api/admin/users?${params}`);
  const filterChips = [
    { id: "all", label: "Hammasi" },
    { id: "teachers", label: "🧑‍🏫 O'qituvchilar" },
  ];

  return {
    html: `
      <form id="admin-user-search" class="admin-search">
        <input class="input is-search" id="admin-user-query" type="search" placeholder="Ism, @username yoki ID" value="${escapeHtml(adminState.userQuery)}" />
        <button class="btn" type="submit">Qidirish</button>
      </form>
      ${adminChips(filterChips, adminState.userFilter, "user-filter")}
      <p class="subtitle admin-hint">${
        adminState.userQuery ? `Topildi: ${users.length}${users.length === 50 ? "+ (aniqroq yozing)" : ""}` : "Eng yangi 50 ta foydalanuvchi"
      }. Odamni bossangiz — token berish va xabar yozish oynasi ochiladi.</p>
      ${adminList(users.map(adminUserRow), "Hech kim topilmadi. Ismni boshqacha yozib yoki Telegram ID bilan qidirib ko'ring.")}
    `,
    wire() {
      document.getElementById("admin-user-search").addEventListener(
        "submit",
        guarded(async (event) => {
          event.preventDefault();
          adminState.userQuery = document.getElementById("admin-user-query").value.trim();
          await renderAdminDashboard("users");
        })
      );
      document.querySelectorAll("[data-user-filter]").forEach((chip) =>
        chip.addEventListener(
          "click",
          guarded(async () => {
            adminState.userFilter = chip.dataset.userFilter;
            await renderAdminDashboard("users");
          })
        )
      );
    },
  };
}

const ADMIN_ROLE_LABELS = { owner: "Asoschi", ...POSITION_TITLES, teacher: "O'qituvchi" };

async function openAdminUserSheet(userId) {
  const user = await api(`/api/admin/users/${userId}`);

  const facts = [
    ["Telegram ID", user.tg_id],
    ["Ro'yxatdan o'tgan", formatDate(user.created_at)],
    ["Yechgan testlari", `${user.attempts} ta${user.avg_percent !== null ? ` • o'rtacha ${user.avg_percent}%` : ""}`],
  ];
  if (user.is_teacher) {
    facts.push(
      ["Token", `${formatNumber(user.credits)} dona`],
      ["Chittak Pro", parseUtc(user.subscription_until) > new Date() ? `${subscriptionUntilText(user.subscription_until)} gacha` : "yo'q"],
      ["Pul balansi", `${formatNumber(user.balance)} so'm`],
      ["Yaratgan testlari", `${user.tests} ta`],
      ["Jami to'lagan", `${formatNumber(user.paid_total)} so'm`]
    );
  }

  const schools = user.schools
    .map(
      (school) => `
        <p style="margin:4px 0">🏫 <b>${escapeHtml(school.name)}</b> — ${ADMIN_ROLE_LABELS[school.role] || school.role}
          <span class="subtitle">(${escapeHtml(school.region)}, ${escapeHtml(school.district)}${school.left_at ? ` • ${formatDate(school.left_at)} da chiqqan` : ""})</span>
        </p>`
    )
    .join("");

  const purchases = user.purchases
    .map((purchase) => {
      const status = PURCHASE_STATUS[purchase.status] || { label: purchase.status, badge: "badge-gray" };
      return `<p style="margin:4px 0">${formatDate(purchase.created_at)} — ${purchaseLabel(purchase)} / ${formatNumber(purchase.amount)} so'm
        <span class="badge ${status.badge}">${status.label}</span></p>`;
    })
    .join("");

  const { sheet, close } = openSheet(`
    <h3 style="margin:0">${escapeHtml(user.name)} ${user.is_teacher ? `<span class="badge badge-purple">O'qituvchi</span>` : ""}</h3>
    ${user.username ? `<p class="subtitle" style="margin:2px 0 8px">@${escapeHtml(user.username)}</p>` : ""}
    <div class="admin-facts">
      ${facts.map(([label, value]) => `<div class="admin-fact"><span>${label}</span><b>${value}</b></div>`).join("")}
    </div>
    ${schools ? `<h4 style="margin:14px 0 4px">Muassasalari</h4>${schools}` : ""}
    ${purchases ? `<h4 style="margin:14px 0 4px">Oxirgi xaridlari</h4>${purchases}` : ""}

    ${
      user.is_teacher
        ? `<h4 style="margin:16px 0 4px">🎁 Token berish yoki ayirish</h4>
           <p class="subtitle" style="margin:0 0 6px">Sovg'a, kompensatsiya yoki xatoni tuzatish uchun. Ayirish uchun minus bilan yozing (masalan −500). Daromad hisobiga kirmaydi.</p>
           <div class="two-fields">
             <input class="input" id="admin-credit-delta" type="number" placeholder="Masalan 1000" />
             <input class="input" id="admin-credit-reason" maxlength="300" placeholder="Sabab (ixtiyoriy)" />
           </div>
           <label class="admin-check"><input type="checkbox" id="admin-credit-notify" checked /> O'qituvchiga Telegramda xabar borsin</label>
           <button class="btn" id="admin-credit-save" style="margin-top:8px">Tokenni o'zgartirish</button>`
        : ""
    }

    <h4 style="margin:16px 0 4px">✉️ Xabar yuborish</h4>
    <p class="subtitle" style="margin:0 0 6px">Bot nomidan shu odamga boradi («Chittak ma'muriyatidan» sarlavhasi bilan).</p>
    <textarea class="input" id="admin-message-text" rows="3" maxlength="3500" placeholder="Xabar matni"></textarea>
    <button class="btn btn-ghost" id="admin-message-send" style="margin-top:8px">✉️ Yuborish</button>
    ${user.username ? `<button class="btn btn-ghost" id="admin-open-tg" style="margin-top:8px">💬 Telegramda yozish (@${escapeHtml(user.username)})</button>` : ""}

    <button class="btn btn-ghost" data-sheet-close style="margin-top:12px">Yopish</button>
  `);

  sheet.querySelector("#admin-open-tg")?.addEventListener("click", () => openExternalLink(`https://t.me/${user.username}`));

  sheet.querySelector("#admin-credit-save")?.addEventListener(
    "click",
    guarded(async () => {
      const delta = Math.trunc(Number(sheet.querySelector("#admin-credit-delta").value.replace("−", "-")));
      if (!delta) throw new Error("Token sonini yozing (masalan 1000 yoki -500)");
      const reason = sheet.querySelector("#admin-credit-reason").value.trim();
      const notify = sheet.querySelector("#admin-credit-notify").checked;
      const action = delta > 0 ? `${formatNumber(delta)} token QO'SHILADI` : `${formatNumber(-delta)} token AYIRILADI`;
      if (!(await askConfirm(`${user.name}: ${action}. Davom etasizmi?`))) return;
      const result = await api(`/api/admin/users/${user.id}/credits`, { method: "POST", body: { delta, reason, notify } });
      showToast(`✅ Endi ${formatNumber(result.credits)} token${notify && !result.notified ? " (xabar yetmadi)" : ""}`);
      close();
      if (adminState.tab === "users") await renderAdminDashboard("users");
    })
  );

  sheet.querySelector("#admin-message-send").addEventListener(
    "click",
    guarded(async () => {
      const text = sheet.querySelector("#admin-message-text").value.trim();
      if (!text) throw new Error("Xabar matnini yozing");
      await api(`/api/admin/users/${user.id}/message`, { method: "POST", body: { text } });
      showToast("✉️ Xabar yuborildi");
      sheet.querySelector("#admin-message-text").value = "";
    })
  );
}

/* ---------- 🏫 Muassasalar ---------- */

async function adminSchoolsView() {
  const schools = await api(`/api/admin/schools?q=${encodeURIComponent(adminState.schoolQuery)}`);
  const byKind = schools.reduce((acc, school) => ({ ...acc, [school.kind]: (acc[school.kind] || 0) + 1 }), {});
  const totals = schools.reduce(
    (acc, school) => ({ staff: acc.staff + school.staff, students: acc.students + school.students }),
    { staff: 0, students: 0 }
  );

  const rows = schools
    .map(
      (school) => `
        <div class="card" style="cursor:default">
          <div class="card-body" style="width:100%">
            <div class="row-between">
              <b>${escapeHtml(school.name)}${school.verified ? VERIFIED_BADGE : ""}</b>
              <span class="badge badge-blue">${instTerms(school.kind).title}</span>
            </div>
            <p class="subtitle" style="margin:4px 0 0">
              📍 ${escapeHtml(school.region)}, ${escapeHtml(school.district)} • ${formatDate(school.created_at)} dan beri<br>
              👤 Asoschi: <a href="#" data-admin-user="${school.owner_user_id}">${escapeHtml(school.owner || "—")}</a>
            </p>
            <div class="admin-mini-stats">
              <span>🧑‍🏫 <b>${school.staff}</b> xodim</span>
              <span>👥 <b>${school.classes}</b> ${instTerms(school.kind).group}</span>
              <span>🎒 <b>${formatNumber(school.students)}</b> o'quvchi</span>
            </div>
            <div class="row-between" style="gap:8px;margin-top:10px;justify-content:flex-start;flex-wrap:wrap">
              <button type="button" class="btn ${school.verified ? "btn-ghost" : ""}" data-verify-school="${school.id}"
                      style="width:auto;padding:6px 14px;margin:0">${school.verified ? "✖ Tasdiqni olib tashlash" : "✓ Tasdiqlash"}</button>
              <button type="button" class="btn btn-ghost danger-text" data-delete-school="${school.id}"
                      style="width:auto;padding:6px 14px;margin:0">🗑 O'chirish</button>
            </div>
          </div>
        </div>`
    )
    .join("");

  return {
    html: `
      ${adminHint("Platformadagi barcha xususiy maktab, o'quv markazi va to'garaklar. Asoschi ismini bossangiz — uning kartochkasi ochiladi.")}
      ${adminHint(`«✓ Tasdiqlash» — haqiqiy muassasaga ${VERIFIED_BADGE} belgisi: ro'yxatdan o'tish va qo'shilishdagi qidiruvda u tepada va belgi bilan turadi. Tasdiqlangan: <b>${schools.filter((s) => s.verified).length}</b> ta.`)}
      <div class="stats-grid">
        <div class="stat-tile">🏫<span class="stat-value">${byKind.school || 0}</span>Maktab</div>
        <div class="stat-tile">📘<span class="stat-value">${byKind.course || 0}</span>O'quv markazi</div>
        <div class="stat-tile">🎨<span class="stat-value">${byKind.club || 0}</span>To'garak</div>
        <div class="stat-tile">🎒<span class="stat-value">${formatNumber(totals.students)}</span>O'quvchi</div>
      </div>
      <form id="admin-school-search" class="admin-search">
        <input class="input is-search" id="admin-school-query" type="search" placeholder="Nomi, viloyat yoki tuman" value="${escapeHtml(adminState.schoolQuery)}" />
        <button class="btn" type="submit">Qidirish</button>
      </form>
      ${rows || "<p class='subtitle'>Muassasa topilmadi</p>"}
    `,
    wire() {
      document.getElementById("admin-school-search").addEventListener(
        "submit",
        guarded(async (event) => {
          event.preventDefault();
          adminState.schoolQuery = document.getElementById("admin-school-query").value.trim();
          await renderAdminDashboard("schools");
        })
      );
      document.querySelectorAll("a[data-admin-user]").forEach((link) => link.addEventListener("click", (event) => event.preventDefault()));
      document.querySelectorAll("[data-verify-school]").forEach((button) => {
        const school = schools.find((item) => item.id === Number(button.dataset.verifySchool));
        button.addEventListener(
          "click",
          guarded(async () => {
            await api(`/api/admin/schools/${school.id}/verify`, { method: "POST", body: { verified: !school.verified } });
            showToast(school.verified ? `«${school.name}» tasdig'i olib tashlandi` : `✓ «${school.name}» tasdiqlandi`);
            await renderAdminDashboard("schools");
          })
        );
      });
      document.querySelectorAll("[data-delete-school]").forEach((button) => {
        const school = schools.find((item) => item.id === Number(button.dataset.deleteSchool));
        button.addEventListener("click", () => openDeleteSchoolSheet(school));
      });
    },
  };
}

// Muassasani o'chirish (platforma admini): tasdiq uchun nomi aynan yoziladi
function openDeleteSchoolSheet(school) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">🗑 «${escapeHtml(school.name)}» o'chirilsinmi?</h3>
    <div class="notice" style="margin:0 0 10px">
      ${instTerms(school.kind).title}: ${school.staff} xodim, ${school.classes} ${instTerms(school.kind).group},
      ${formatNumber(school.students)} o'quvchi. O'chirilgach ro'yxatlarda ko'rinmaydi, kod va havola bilan
      qo'shilib bo'lmaydi, barcha xodimlar undan chiqariladi. Ma'lumotlar bazada saqlanib qoladi.
    </div>
    <label class="field-label" for="delete-school-confirm">Tasdiqlash uchun nomini yozing: <b>${escapeHtml(school.name)}</b></label>
    <input class="input" id="delete-school-confirm" autocomplete="off" placeholder="${escapeHtml(school.name)}" />
    <button class="btn" id="delete-school-button" style="margin-top:10px;background:#d93636;color:#fff" disabled>🗑 O'chirish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  const input = sheet.querySelector("#delete-school-confirm");
  const button = sheet.querySelector("#delete-school-button");
  const normalize = (value) => value.trim().replace(/\s+/g, " ").toLowerCase();
  input.addEventListener("input", () => {
    button.disabled = normalize(input.value) !== normalize(school.name);
  });
  button.addEventListener(
    "click",
    guarded(async () => {
      const result = await api(`/api/admin/schools/${school.id}/delete`, { method: "POST", body: { confirm: input.value } });
      close();
      showToast(`🗑 «${school.name}» o'chirildi (${result.members_removed} ta xodim chiqarildi)`);
      await renderAdminDashboard("schools");
    })
  );
}

/* ---------- 🎁 Promo ---------- */

async function adminPromoView() {
  const promoCodes = await api("/api/admin/promo-codes");
  const promoRows =
    promoCodes
      .map(
        (promo) => `
          <div class="card" style="cursor:default">
            <div class="card-body" style="width:100%">
              <div class="row-between">
                <b>🎁 ${escapeHtml(promo.hint)}</b>
                <b>+${formatNumber(promo.credits)} token</b>
              </div>
              <p class="subtitle" style="margin:4px 0 0">
                ${promo.used}${promo.max_uses ? ` / ${promo.max_uses}` : ""} marta ishlatildi • har kim ${promo.per_teacher_limit} martagacha
                ${promo.expires_on ? ` • ${formatDate(promo.expires_on)} gacha` : ""}
                • ${promo.active ? "✅ faol" : "⛔ to'xtatilgan"}
              </p>
              <button class="btn btn-ghost" data-promo-toggle="${promo.id}" style="padding:8px">${promo.active ? "⛔ To'xtatish" : "▶️ Qayta yoqish"}</button>
            </div>
          </div>`
      )
      .join("") || "<p class='subtitle'>Hali promo kod yo'q</p>";

  return {
    html: `
      ${adminHint("Promo kod — o'qituvchiga bepul token berish usuli. O'qituvchi kodni «Token sotib olish» oynasidagi son maydoniga yozadi va token oladi.")}
      <div class="card" style="cursor:default">
        <div class="card-body" style="width:100%">
          <h3 style="margin:0 0 8px">+ Yangi promo kod</h3>
          <label class="field-label" for="promo-new-code">Kod</label>
          <input class="input" id="promo-new-code" placeholder="Masalan BAHOR2026" maxlength="40" style="text-transform:uppercase" />
          <p class="subtitle" style="margin:4px 0 8px">Faqat raqamdan iborat kod kamida 7 xonali bo'lsin.</p>
          <div class="two-fields">
            <div>
              <label class="field-label" for="promo-new-credits">Necha token beradi</label>
              <input class="input" id="promo-new-credits" type="number" min="1" value="3000" />
            </div>
            <div>
              <label class="field-label" for="promo-new-per-teacher">Bir kishi necha marta</label>
              <input class="input" id="promo-new-per-teacher" type="number" min="1" max="100" value="3" />
            </div>
          </div>
          <label class="field-label" for="promo-new-limit">Jami necha marta ishlatiladi</label>
          <input class="input" id="promo-new-limit" type="number" min="1" placeholder="Bo'sh — cheksiz" />
          <label class="field-label" for="promo-new-expires">Amal qilish muddati (ixtiyoriy)</label>
          <input class="input" id="promo-new-expires" type="date" />
          <button class="btn" id="promo-create-button" style="margin-top:10px">+ Promo kod yaratish</button>
          <p class="subtitle" style="margin:8px 0 0">🔒 Kod bazada yashirin saqlanadi — uni o'zingiz eslab qoling.</p>
        </div>
      </div>
      <h3>Mavjud kodlar</h3>
      ${promoRows}
    `,
    wire() {
      document.getElementById("promo-create-button").addEventListener(
        "click",
        guarded(async () => {
          const code = document.getElementById("promo-new-code").value.trim();
          if (code.length < 4) throw new Error("Kod kamida 4 belgidan iborat bo'lsin");
          const credits = Number(document.getElementById("promo-new-credits").value) || 3000;
          const limit = Number(document.getElementById("promo-new-limit").value) || null;
          const perTeacher = Number(document.getElementById("promo-new-per-teacher").value) || 3;
          const expires = document.getElementById("promo-new-expires").value || null;
          await api("/api/admin/promo-codes", { method: "POST", body: { code, credits, max_uses: limit, per_teacher_limit: perTeacher, expires_on: expires } });
          showToast(`✅ Promo kod yaratildi: +${formatNumber(credits)} token`);
          await renderAdminDashboard("promo");
        })
      );
      document.querySelectorAll("[data-promo-toggle]").forEach((button) => {
        button.addEventListener(
          "click",
          guarded(async () => {
            await api(`/api/admin/promo-codes/${button.dataset.promoToggle}/toggle`, { method: "POST", body: {} });
            await renderAdminDashboard("promo");
          })
        );
      });
    },
  };
}

/* ---------- ⚙️ Tizim ---------- */

// To'lov tizimining holati: yoqilgan (yashil) yoki hali sozlanmagan
function paymentStateBadge(enabled) {
  return enabled
    ? `<span class="badge badge-green">Yoqilgan</span>`
    : `<span class="badge badge-gray">Sozlanmagan</span>`;
}

// Kalit qayerdan kelgani — admin paneli, server sozlamasi (.env) yoki hali yo'q
const PAYMENT_SOURCE_NOTE = { db: "admin panelidan", env: "server sozlamasidan", none: "—" };

async function adminSystemView() {
  const pay = await api("/api/admin/payment-settings");

  return {
    html: `
      <div class="card" style="cursor:default">
        <div class="card-body">
          <h3>💳 To'lov tizimlari</h3>
          <p>
            Kalit kiritilmaguncha o'quvchi va o'qituvchilar pulni qo'lda — kartaga o'tkazma va chek rasmi
            bilan to'laydi. Kalit qo'yilgach, to'lov avtomatik bo'ladi: pul tushishi bilan token yoziladi
            va testga ruxsat ochiladi.
          </p>

          <p class="section-label" style="margin-top:14px">PAYME ${paymentStateBadge(pay.payme.enabled)}</p>
          <p class="subtitle" style="margin:0 0 10px">
            Merchant ID: <b>${pay.payme.merchant_id ? escapeHtml(pay.payme.merchant_id) : "—"}</b>
            · Kalit: <b>${pay.payme.secret_set ? "qo'yilgan" : "yo'q"}</b>
            ${pay.payme.test_mode ? " · <b>sinov rejimi</b>" : ""}
            <br />Manba: ${PAYMENT_SOURCE_NOTE[pay.payme.merchant_source]}
          </p>

          <label class="field-label" for="pay-payme-merchant">Merchant ID (kassa ID'si)</label>
          <input class="input" id="pay-payme-merchant" autocomplete="off" placeholder="masalan: 65a1f2..."
                 value="${escapeHtml(pay.payme.merchant_id || "")}" />

          <label class="field-label" for="pay-payme-secret">Secret Key (maxfiy kalit)</label>
          <input class="input" id="pay-payme-secret" type="password" autocomplete="new-password"
                 placeholder="${pay.payme.secret_set ? "qo'yilgan — o'zgartirmasangiz bo'sh qoldiring" : "Payme kabinetidan oling"}" />

          <div class="setting-card" style="margin-top:10px">
            <label class="setting-row" for="pay-payme-test">
              <input type="checkbox" id="pay-payme-test" ${pay.payme.test_mode ? "checked" : ""} />
              <span>
                <b>Sinov rejimi</b>
                <small style="display:block;color:var(--color-text-muted)">
                  Haqiqiy pulsiz tekshirish (checkout.test.paycom.uz). Sinovdan keyin o'chiring.
                </small>
              </span>
            </label>
          </div>

          <p class="subtitle" style="margin:14px 0 0"><b>Fiskal chek</b> — Payme har to'lovga shu ma'lumot bilan chek chiqaradi.</p>
          <label class="field-label" for="pay-payme-mxik">MXIK (IKPU) kodi — 17 ta raqam</label>
          <input class="input" id="pay-payme-mxik" inputmode="numeric" autocomplete="off" maxlength="17"
                 value="${escapeHtml(pay.payme.mxik || "")}" />
          <label class="field-label" for="pay-payme-package">O'lchov birligi (qadoq) kodi</label>
          <input class="input" id="pay-payme-package" inputmode="numeric" autocomplete="off"
                 value="${escapeHtml(pay.payme.package_code || "")}" />
          <label class="field-label" for="pay-payme-vat">QQS, % (QQS to'lovchisi bo'lmasa — 0)</label>
          <input class="input" id="pay-payme-vat" inputmode="numeric" autocomplete="off"
                 value="${Number(pay.payme.vat_percent) || 0}" />

          <p class="section-label" style="margin-top:16px">CLICK ${paymentStateBadge(pay.click.enabled)}</p>
          <label class="field-label" for="pay-click-service">Service ID</label>
          <input class="input" id="pay-click-service" autocomplete="off" value="${escapeHtml(pay.click.service_id || "")}" />
          <label class="field-label" for="pay-click-merchant">Merchant ID</label>
          <input class="input" id="pay-click-merchant" autocomplete="off" value="${escapeHtml(pay.click.merchant_id || "")}" />
          <label class="field-label" for="pay-click-secret">Secret Key</label>
          <input class="input" id="pay-click-secret" type="password" autocomplete="new-password"
                 placeholder="${pay.click.secret_set ? "qo'yilgan — o'zgartirmasangiz bo'sh qoldiring" : "Click kabinetidan oling"}" />

          <button class="btn" id="pay-save" style="margin-top:14px">💾 Saqlash</button>
          <button class="btn btn-ghost" id="pay-clear" style="margin-top:8px">🗑 Kalitlarni o'chirish</button>
        </div>
      </div>

      <div class="card" style="cursor:default">
        <div class="card-body">
          <h3>🔗 Kabinetga kiritiladigan manzillar</h3>
          <p>Payme va Click kabinetida shu manzillarni ko'rsating — to'lov o'tgani haqidagi xabar shu yerga keladi. Bosilsa nusxalanadi.</p>
          <p class="subtitle" style="margin:8px 0 2px">Payme — Endpoint URL</p>
          <code class="copy-code" data-copy="${escapeHtml(pay.webhooks.payme)}">${escapeHtml(pay.webhooks.payme)}</code>
          <p class="subtitle" style="margin:10px 0 2px">Click — Prepare URL</p>
          <code class="copy-code" data-copy="${escapeHtml(pay.webhooks.click_prepare)}">${escapeHtml(pay.webhooks.click_prepare)}</code>
          <p class="subtitle" style="margin:10px 0 2px">Click — Complete URL</p>
          <code class="copy-code" data-copy="${escapeHtml(pay.webhooks.click_complete)}">${escapeHtml(pay.webhooks.click_complete)}</code>
        </div>
      </div>

      <div class="card" style="cursor:default">
        <div class="card-body">
          <h3>💾 Zaxira nusxa</h3>
          <p>
            Butun baza JSON fayl bo'lib Telegram chatingizga keladi.
            Har kuni avtomatik yuboriladi — bu tugma esa hoziroq olish uchun.
          </p>
          <button class="btn btn-ghost" id="backup-button">💾 Hozir zaxira olish</button>
        </div>
      </div>
      <div class="card" style="cursor:default">
        <div class="card-body">
          <h3>❓ Qaysi bo'limda nima bor</h3>
          <p style="margin:6px 0"><b>📊 Umumiy</b> — kutayotgan ishlar, bugun/hafta/oy bo'yicha o'sish, daromad va reytinglar.</p>
          <p style="margin:6px 0"><b>💳 To'lovlar</b> — karta to'lovlarini tasdiqlash, pul yechish so'rovlari, barcha xaridlar tarixi. Qizil raqam — nechta ish kutayotgani.</p>
          <p style="margin:6px 0"><b>👥 Odamlar</b> — istalgan foydalanuvchini topish; o'qituvchiga token berish yoki ayirish; bot orqali xabar yozish.</p>
          <p style="margin:6px 0"><b>🏫 Muassasalar</b> — barcha maktab, o'quv markazi va to'garaklar: qayerda, kimniki, nechta o'quvchi.</p>
          <p style="margin:6px 0"><b>📢 E'lon</b> — o'qituvchilar, xodimlar yoki hammaga bot orqali xabar. Avval o'zingizga sinab ko'ring.</p>
          <p style="margin:6px 0"><b>💰 Narxlar</b> — pullik testlarda muallif va platforma foizi (umumiy va har muallifga alohida), o'qituvchilar uchun Chittak Pro narxlari, test e'loni narxi va muassasalar uchun ✓ tasdiq belgisi narxi.</p>
          <p style="margin:6px 0"><b>🎁 Promo</b> — o'qituvchilarga bepul token beruvchi kodlar.</p>
          <p style="margin:6px 0"><b>⚙️ Tizim</b> — Payme/Click kalitlari (onlayn to'lovni yoqadi) va bazaning zaxira nusxasi.</p>
        </div>
      </div>
    `,
    wire() {
      document.getElementById("backup-button").addEventListener(
        "click",
        guarded(async () => {
          if (sendsViaBot()) {
            await api("/api/admin/backup", { method: "POST", body: {} });
            showToast("💾 Zaxira nusxa tayyorlanmoqda — bir necha daqiqada botga keladi");
          } else {
            window.open("/api/admin/backup", "_blank");
          }
        })
      );

      const field = (id) => document.getElementById(id).value.trim();

      document.getElementById("pay-save").addEventListener(
        "click",
        guarded(async () => {
          // Bo'sh qoldirilgan maxfiy kalit — "o'zgarishsiz qoldir" degani
          await api("/api/admin/payment-settings", {
            method: "POST",
            body: {
              payme_merchant_id: field("pay-payme-merchant"),
              payme_secret_key: field("pay-payme-secret"),
              payme_test_mode: document.getElementById("pay-payme-test").checked,
              payme_mxik: field("pay-payme-mxik"),
              payme_package_code: field("pay-payme-package"),
              payme_vat_percent: Number(field("pay-payme-vat")) || 0,
              click_service_id: field("pay-click-service"),
              click_merchant_id: field("pay-click-merchant"),
              click_secret_key: field("pay-click-secret"),
            },
          });
          showToast("✅ Saqlandi — to'lov sozlamalari darhol kuchga kirdi");
          await renderAdminDashboard("system");
        })
      );

      document.getElementById("pay-clear").addEventListener(
        "click",
        guarded(async () => {
          const question =
            "Payme va Click kalitlari o'chirilsinmi?\n\n" +
            "Shundan keyin onlayn to'lov o'chadi va to'lovlar yana qo'lda (kartaga o'tkazma va chek) qabul qilinadi.";
          if (!(await askConfirm(question))) return;
          await api("/api/admin/payment-settings", {
            method: "POST",
            body: {
              clear: ["payme_merchant_id", "payme_secret_key", "click_service_id", "click_merchant_id", "click_secret_key"],
            },
          });
          showToast("🗑 Kalitlar o'chirildi");
          await renderAdminDashboard("system");
        })
      );
    },
  };
}

/* ---------- 📢 E'lon ---------- */

let adminBroadcastDraft = "";

async function adminBroadcastView() {
  const info = await api("/api/admin/broadcast");
  const audiences = info.audiences;
  if (!audiences.some((item) => item.id === adminState.audience)) adminState.audience = "teachers";
  const selected = () => audiences.find((item) => item.id === adminState.audience);

  return {
    html: `
      ${adminHint("Tanlangan guruhdagi hammaga bot nomidan xabar yuboriladi. Yuborilgan xabarni qaytarib bo'lmaydi — avval «O'zimga sinab ko'rish» bilan tekshiring.")}
      ${
        info.running
          ? `<div class="card admin-todo" style="cursor:default"><div class="card-body">⏳ Oldingi e'lon hali yuborilmoqda. Tugagach, Telegramda hisobot keladi.</div></div>`
          : ""
      }
      <h3>1. Kimga?</h3>
      ${adminChips(
        audiences.map((item) => ({ id: item.id, label: `${item.label} · ${formatNumber(item.count)}` })),
        adminState.audience,
        "audience"
      )}
      <p class="subtitle admin-hint" data-audience-note></p>

      <h3>2. Xabar matni</h3>
      <textarea class="input" id="admin-broadcast-text" rows="6" maxlength="3500"
        placeholder="Masalan: Hurmatli ustozlar! Ertadan yangi imkoniyat ishga tushadi...">${escapeHtml(adminBroadcastDraft)}</textarea>
      <p class="subtitle" style="margin:4px 0 0"><span data-broadcast-length>0</span> / 3500 belgi</p>

      <h3>3. Yuborish</h3>
      <button class="btn btn-ghost" id="admin-broadcast-test">👀 O'zimga sinab ko'rish</button>
      <button class="btn" id="admin-broadcast-send" style="margin-top:8px" ${info.running ? "disabled" : ""}></button>
    `,
    wire() {
      const textarea = document.getElementById("admin-broadcast-text");
      const sendButton = document.getElementById("admin-broadcast-send");
      const notes = {
        all: "Botga kirgan har bir odam: o'quvchilar ham, o'qituvchilar ham.",
        teachers: "O'qituvchi sifatida ro'yxatdan o'tganlar.",
        school_staff: "Hozir biror maktab, o'quv markazi yoki to'garakda ishlayotgan xodimlar.",
        school_leaders: "Muassasa asoschilari, direktorlar va zam direktorlar.",
      };
      const refresh = () => {
        const audience = selected();
        document.querySelector("[data-audience-note]").textContent = notes[audience.id] || "";
        document.querySelector("[data-broadcast-length]").textContent = textarea.value.length;
        if (!info.running) sendButton.textContent = `📢 ${formatNumber(audience.count)} kishiga yuborish`;
      };
      refresh();
      textarea.addEventListener("input", () => {
        adminBroadcastDraft = textarea.value;
        refresh();
      });
      document.querySelectorAll("[data-audience]").forEach((chip) =>
        chip.addEventListener("click", () => {
          adminState.audience = chip.dataset.audience;
          document.querySelectorAll("[data-audience]").forEach((other) => other.classList.toggle("active", other === chip));
          refresh();
        })
      );

      document.getElementById("admin-broadcast-test").addEventListener(
        "click",
        guarded(async () => {
          const text = textarea.value.trim();
          if (!text) throw new Error("Xabar matnini yozing");
          await api("/api/admin/broadcast/test", { method: "POST", body: { text } });
          showToast("👀 Telegramingizga yuborildi — qanday ko'rinishini tekshiring");
        })
      );

      sendButton.addEventListener(
        "click",
        guarded(async () => {
          const text = textarea.value.trim();
          const audience = selected();
          if (!text) throw new Error("Xabar matnini yozing");
          if (!audience.count) throw new Error("Bu guruhda hech kim yo'q");
          const question =
            `«${audience.label}» guruhidagi ${formatNumber(audience.count)} kishiga xabar yuboriladi.\n\n` +
            `Yuborilgan xabarni qaytarib bo'lmaydi. Davom etasizmi?`;
          if (!(await askConfirm(question))) return;
          const result = await api("/api/admin/broadcast", {
            method: "POST",
            body: { text, audience: audience.id, confirm_count: audience.count },
          });
          adminBroadcastDraft = "";
          const minutes = Math.ceil(result.seconds / 60);
          showToast(`📢 Yuborilmoqda: ${formatNumber(result.recipients)} kishi (~${minutes} daqiqa). Tugagach hisobot keladi.`);
          await renderAdminDashboard("broadcast");
        })
      );
    },
  };
}

/* ---------- 💰 Narxlar ---------- */
// Oylik obuna narxlari, test e'loni narxi (Payme, 0 — bepul) va ✓ tasdiq belgisi narxi.

/*
  💼 Pullik test foizlari: o'quvchi Click/Payme orqali to'lagan puldan platforma qancha
  ushlab qoladi, muallifga (test egasiga) qancha tushadi. Umumiy foiz + ayrim mualliflarga alohida foiz.
  Foiz faqat YANGI to'lovlarga ta'sir qiladi — o'tgan to'lovlarning ulushi bazada saqlangan.
*/
const COMMISSION_EXAMPLE_PRICE = 20000;

function commissionSplitText(platformPercent, price = COMMISSION_EXAMPLE_PRICE) {
  const author = Math.round((price * (100 - platformPercent)) / 100);
  return `${formatNumber(price)} so'mlik testda: muallifga <b>${formatNumber(author)} so'm</b>, platformaga <b>${formatNumber(price - author)} so'm</b>`;
}

function commissionAuthorRow(item, globalPercent) {
  const custom = item.custom_percent != null;
  return `
    <div class="card" style="cursor:default">
      <div class="card-body" style="width:100%">
        <div class="row-between">
          <span><b data-admin-user="${item.user_id}" style="cursor:pointer">${escapeHtml(item.name)}</b>${
            item.username ? ` <span class="subtitle">@${escapeHtml(item.username)}</span>` : ""
          }</span>
          <span class="badge ${custom ? "badge-blue" : "badge-gray"}">${custom ? "alohida" : "umumiy"}</span>
        </div>
        <p class="subtitle" style="margin:6px 0">
          Muallif <b>${item.author_percent}%</b> · Platforma <b>${item.platform_percent}%</b>
          · To'lovlar: <b>${formatNumber(item.paid_count)}</b> ta (${formatNumber(item.turnover)} so'm)
          <br />Muallifga: <b>${formatNumber(item.author_income)}</b> · Platformaga: <b>${formatNumber(item.platform_income)}</b>
          · Balansida: <b>${formatNumber(item.balance)}</b> so'm
        </p>
        <button class="btn btn-ghost" data-commission-edit="${item.teacher_id}" style="margin-top:4px">✏️ Foizni o'zgartirish</button>
      </div>
    </div>`;
}

function commissionCardHtml(info) {
  const authors =
    info.authors.map((item) => commissionAuthorRow(item, info.percent)).join("") ||
    adminEmpty("Hali pullik testdan pul tushmagan va alohida foiz qo'yilgan muallif yo'q.");
  const found = adminState.commissionQuery
    ? info.found.map((item) => commissionAuthorRow(item, info.percent)).join("") || adminEmpty("Bunday muallif topilmadi.")
    : "";

  return `
    <div class="card" style="cursor:default">
      <div class="card-body" style="width:100%">
        <h3>💼 Pullik test: muallif va platforma foizi</h3>
        <p class="admin-card-note">
          Platforma foizini ushlab qoladi, qolgani muallif balansiga tushadi (u <b>/pul</b> orqali yechib oladi).
          Yangi foiz faqat keyingi to'lovlarga ta'sir qiladi.
        </p>
        <label class="field-label" for="commission-input">Platforma foizi (umumiy), %</label>
        <input class="input" id="commission-input" inputmode="numeric" autocomplete="off" maxlength="3"
               value="${info.percent}" />
        <p class="subtitle" id="commission-preview" style="margin:8px 0 0">
          Muallif <b>${info.author_percent}%</b> · Platforma <b>${info.percent}%</b><br />${commissionSplitText(info.percent)}
        </p>
        <button class="btn" id="commission-save" style="margin-top:12px">💾 Foizni saqlash</button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-tile">💵<span class="stat-value">${formatNumber(info.turnover)}</span>Jami tushum (so'm)</div>
      <div class="stat-tile">🏦<span class="stat-value">${formatNumber(info.platform_income)}</span>Platforma ulushi</div>
      <div class="stat-tile">👩‍🏫<span class="stat-value">${formatNumber(info.author_income)}</span>Mualliflar ulushi</div>
      <div class="stat-tile">⏳<span class="stat-value">${formatNumber(info.teachers_owed)}</span>Yechilmagan balans</div>
    </div>

    <h3>👩‍🏫 Mualliflar</h3>
    <div class="row-between" style="gap:8px;margin-bottom:8px">
      <input class="input" id="commission-search" autocomplete="off" placeholder="Muallifni ism yoki @username bo'yicha qidirish"
             value="${escapeHtml(adminState.commissionQuery || "")}" style="margin:0" />
      <button class="btn btn-ghost" id="commission-search-btn" style="width:auto;margin:0">🔍</button>
    </div>
    ${found ? `<p class="section-label">QIDIRUV NATIJASI</p>${found}<p class="section-label" style="margin-top:12px">FOIZI BOR / DAROMAD QILGANLAR</p>` : ""}
    ${authors}
  `;
}

function openTeacherCommissionSheet(item, globalPercent) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 6px">✏️ ${escapeHtml(item.name)}</h3>
    <p class="subtitle" style="margin:0 0 10px">
      Shu muallifning pullik testlaridan platforma oladigan foiz. Bo'sh qoldirilsa — umumiy foiz (${globalPercent}%).
      Muallifga botda xabar boradi.
    </p>
    <label class="field-label" for="teacher-commission-input">Platforma foizi, %</label>
    <input class="input" id="teacher-commission-input" inputmode="numeric" autocomplete="off" maxlength="3"
           placeholder="umumiy: ${globalPercent}" value="${item.custom_percent ?? ""}" />
    <p class="subtitle" id="teacher-commission-preview" style="margin:8px 0 0"></p>
    <button class="btn" id="teacher-commission-save" style="margin-top:12px">💾 Saqlash</button>
    ${item.custom_percent != null ? `<button class="btn btn-ghost" id="teacher-commission-reset" style="margin-top:8px">↩️ Umumiy foizga qaytarish</button>` : ""}
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  const input = sheet.querySelector("#teacher-commission-input");
  const preview = sheet.querySelector("#teacher-commission-preview");
  const refresh = () => {
    const digits = input.value.trim();
    const percent = digits === "" ? globalPercent : Number(digits);
    preview.innerHTML =
      /^\d*$/.test(digits) && percent >= 0 && percent <= 100
        ? `Muallif <b>${100 - percent}%</b> · Platforma <b>${percent}%</b><br />${commissionSplitText(percent)}`
        : "0 dan 100 gacha butun son yozing";
  };
  input.addEventListener("input", refresh);
  refresh();

  const save = async (percent) => {
    await api("/api/admin/commission/teacher", { method: "POST", body: { teacher_id: item.teacher_id, percent } });
    close();
    showToast(percent == null ? "✅ Umumiy foizga qaytarildi" : `✅ ${escapeHtml(item.name)}: muallif ${100 - percent}%, platforma ${percent}%`);
    await renderAdminDashboard("adprice");
  };
  sheet.querySelector("#teacher-commission-save").addEventListener(
    "click",
    guarded(async () => {
      const digits = input.value.trim();
      if (digits === "") return save(null);
      if (!/^\d+$/.test(digits) || Number(digits) > 100) throw new Error("Foiz 0 dan 100 gacha butun son bo'lishi kerak");
      await save(Number(digits));
    })
  );
  sheet.querySelector("#teacher-commission-reset")?.addEventListener("click", guarded(() => save(null)));
}

function wireCommissionCard(info) {
  const input = document.getElementById("commission-input");
  const preview = document.getElementById("commission-preview");
  input.addEventListener("input", () => {
    const digits = input.value.trim();
    const percent = Number(digits);
    preview.innerHTML =
      /^\d+$/.test(digits) && percent <= 100
        ? `Muallif <b>${100 - percent}%</b> · Platforma <b>${percent}%</b><br />${commissionSplitText(percent)}`
        : "0 dan 100 gacha butun son yozing";
  });

  document.getElementById("commission-save").addEventListener(
    "click",
    guarded(async () => {
      const digits = input.value.trim();
      if (!/^\d+$/.test(digits) || Number(digits) > 100) throw new Error("Foiz 0 dan 100 gacha butun son bo'lishi kerak");
      const percent = Number(digits);
      if (percent !== info.percent) {
        const question =
          `Platforma foizi ${info.percent}% → ${percent}% bo'lsinmi?\n\n` +
          `Endi har to'lovning ${100 - percent}% muallifga tushadi (alohida foiz qo'yilgan mualliflardan tashqari). ` +
          "O'tgan to'lovlar o'zgarmaydi.";
        if (!(await askConfirm(question))) return;
      }
      await api("/api/admin/commission", { method: "POST", body: { percent } });
      showToast(`✅ Muallif ${100 - percent}%, platforma ${percent}%`);
      await renderAdminDashboard("adprice");
    })
  );

  const search = guarded(async () => {
    adminState.commissionQuery = document.getElementById("commission-search").value.trim();
    await renderAdminDashboard("adprice");
  });
  document.getElementById("commission-search-btn").addEventListener("click", search);
  document.getElementById("commission-search").addEventListener("keydown", (event) => {
    if (event.key === "Enter") search();
  });

  const byId = new Map([...info.authors, ...info.found].map((item) => [String(item.teacher_id), item]));
  document.querySelectorAll("[data-commission-edit]").forEach((button) =>
    button.addEventListener("click", () => openTeacherCommissionSheet(byId.get(button.dataset.commissionEdit), info.percent))
  );
}

async function adminBroadcastPriceView() {
  const query = adminState.commissionQuery ? `?q=${encodeURIComponent(adminState.commissionQuery)}` : "";
  const [info, verify, subscription, commission] = await Promise.all([
    api("/api/admin/broadcast-price"),
    api("/api/admin/verify-price"),
    api("/api/admin/subscription-settings"),
    api(`/api/admin/commission${query}`),
  ]);
  const recent = adminList(
    info.recent.map((item) =>
      adminRow({
        title: escapeHtml(item.teacher),
        meta: `${escapeHtml(item.label)} • <span class="nowrap">${formatDateTime(item.paid_at)}</span>`,
        side: `${formatNumber(item.amount)} so'm`,
        userId: item.user_id || null,
      })
    ),
    "Hali pullik e'lon bo'lmagan."
  );

  return {
    html: `
      ${commissionCardHtml(commission)}
      <div class="admin-cols">
      <div class="card" style="cursor:default">
        <div class="card-body" style="width:100%">
          <h3>⭐ Chittak Pro narxlari</h3>
          <p class="admin-card-note">
            Pro muddatida: tekshiruvlar cheksiz (token yechilmaydi), esseni Claude AI tekshiradi, testlarda Pro belgisi.
            Narxi <b>0</b> bo'lgan muddat sotilmaydi. Yangi narx sotilgan Pro'larga ta'sir qilmaydi.
          </p>
          <p class="subtitle" style="margin:0 0 4px">Hozir Chittak Pro'si faol: <b>${formatNumber(subscription.active)} ta o'qituvchi</b></p>
          ${subscription.plans
            .map(
              (plan) => `
                <label class="field-label" for="sub-price-${plan.months}">${plan.months === 12 ? "1 yillik" : `${plan.months} oylik`} Pro (${plan.days} kun), so'm</label>
                <input class="input" id="sub-price-${plan.months}" data-sub-months="${plan.months}" inputmode="numeric"
                       autocomplete="off" placeholder="0 — sotilmaydi" value="${plan.price || ""}" />`
            )
            .join("")}
          <button class="btn" id="sub-save" style="margin-top:14px">💾 Narxlarni saqlash</button>
        </div>
      </div>

      <div class="card" style="cursor:default">
        <div class="card-body" style="width:100%">
          <h3>💰 Test e'loni narxi</h3>
          <p class="admin-card-note">
            «E'lon qilish» testni botning barcha foydalanuvchilariga yuboradi. Narx qo'yilsa, o'qituvchi avval
            <b>Payme</b> orqali to'laydi va e'lon o'zi ketadi. <b>0</b> — bepul.
          </p>
          <p class="subtitle" style="margin:6px 0 10px">
            Hozirgi narx: <b>${info.price ? `${formatNumber(info.price)} so'm` : "bepul"}</b>
            · Payme: ${paymentStateBadge(info.payme_enabled)}
          </p>
          ${
            info.price && !info.payme_enabled
              ? `<p class="subtitle" style="margin:0 0 10px;color:var(--color-danger, #d33)">
                   ⚠️ Payme sozlanmagan — o'qituvchilar hozir e'lon qila olmaydi. «⚙️ Tizim» bo'limida Payme kalitlarini kiriting.
                 </p>`
              : ""
          }
          <label class="field-label" for="adprice-input">Narx (so'm)</label>
          <input class="input" id="adprice-input" inputmode="numeric" autocomplete="off" placeholder="masalan: 20000"
                 value="${info.price || ""}" />
          <button class="btn" id="adprice-save" style="margin-top:12px">💾 Saqlash</button>
        </div>
      </div>

      <div class="card" style="cursor:default">
        <div class="card-body" style="width:100%">
          <h3>${VERIFIED_BADGE} Tasdiq belgisi narxi</h3>
          <p class="admin-card-note">
            Muassasa rahbariyati ko'k ✓ belgisini <b>Payme</b> orqali sotib oladi — belgi to'lovdan keyin o'zi qo'yiladi.
            <b>0</b> — sotilmaydi, belgini faqat siz «Muassasalar» bo'limida qo'yasiz.
          </p>
          <p class="subtitle" style="margin:6px 0 10px">
            Hozirgi narx: <b>${verify.price ? `${formatNumber(verify.price)} so'm` : "sotilmaydi"}</b>
            · Sotilgan: <b>${formatNumber(verify.paid_count)}</b> ta (${formatNumber(verify.revenue)} so'm)
            · Tasdiqlangan muassasalar: <b>${formatNumber(verify.verified_count)}</b>
          </p>
          <label class="field-label" for="verifyprice-input">Narx (so'm, bir martalik)</label>
          <input class="input" id="verifyprice-input" inputmode="numeric" autocomplete="off" placeholder="masalan: 150000"
                 value="${verify.price || ""}" />
          <button class="btn" id="verifyprice-save" style="margin-top:12px">💾 Saqlash</button>
        </div>
      </div>
      </div>

      <div class="stats-grid">
        <div class="stat-tile">📢<span class="stat-value">${formatNumber(info.paid_count)}</span>Pullik e'lon</div>
        <div class="stat-tile">💵<span class="stat-value">${formatNumber(info.revenue)}</span>Tushum (so'm)</div>
      </div>

      <h3>🧾 Oxirgi to'langan e'lonlar</h3>
      ${recent}
    `,
    wire() {
      wireCommissionCard(commission);
      document.getElementById("sub-save").addEventListener(
        "click",
        guarded(async () => {
          const prices = {};
          document.querySelectorAll("[data-sub-months]").forEach((input) => {
            const digits = input.value.replace(/\s/g, "");
            if (digits && !/^\d+$/.test(digits)) throw new Error("Narxni faqat raqam bilan yozing");
            prices[input.dataset.subMonths] = Number(digits) || 0;
          });
          await api("/api/admin/subscription-settings", { method: "POST", body: { prices } });
          showToast("✅ Chittak Pro narxlari saqlandi");
          await renderAdminDashboard("adprice");
        })
      );

      document.getElementById("adprice-save").addEventListener(
        "click",
        guarded(async () => {
          const digits = document.getElementById("adprice-input").value.replace(/\s/g, "");
          if (digits && !/^\d+$/.test(digits)) throw new Error("Narxni faqat raqam bilan yozing");
          const price = Number(digits) || 0;
          await api("/api/admin/broadcast-price", { method: "POST", body: { price } });
          showToast(price ? `✅ E'lon narxi: ${formatNumber(price)} so'm` : "✅ E'lon endi bepul");
          await renderAdminDashboard("adprice");
        })
      );
      document.getElementById("verifyprice-save").addEventListener(
        "click",
        guarded(async () => {
          const digits = document.getElementById("verifyprice-input").value.replace(/\s/g, "");
          if (digits && !/^\d+$/.test(digits)) throw new Error("Narxni faqat raqam bilan yozing");
          const price = Number(digits) || 0;
          await api("/api/admin/verify-price", { method: "POST", body: { price } });
          showToast(price ? `✅ Tasdiq belgisi narxi: ${formatNumber(price)} so'm` : "✅ Tasdiq belgisi endi sotilmaydi");
          await renderAdminDashboard("adprice");
        })
      );
    },
  };
}

const ADMIN_VIEWS = {
  home: adminHomeView,
  payments: adminPaymentsView,
  users: adminUsersView,
  schools: adminSchoolsView,
  promo: adminPromoView,
  broadcast: adminBroadcastView,
  adprice: adminBroadcastPriceView,
  system: adminSystemView,
};

async function fetchProtectedImage(path) {
  // api() bilan bir xil autentifikatsiya header'lari, lekin javob JSON emas, rasm
  const response = await fetch(path, { headers: authHeaders() });
  if (!response.ok) throw new Error("Chek rasmini olib bo'lmadi");

  return URL.createObjectURL(await response.blob());
}

/* ---------- 3) O'quvchi oqimi ---------- */

/*
  Sahifani eslangan ma'lumot bilan darhol chizadi, keyin fonda yangisini
  so'raydi; o'zgargan bo'lsa va foydalanuvchi hali shu sahifada bo'lsa
  (marker element bor) — jimgina qayta chizadi. Birinchi marta esa odatdagidek
  kutib, keyin chizadi.
*/
async function renderWithCache(key, fetcher, draw, marker) {
  const cached = pageDataCache.get(key) || staleDataCache.get(key);
  if (cached) {
    draw(cached);
    startTopLoader(); // fonda yangilanayotganini bildiradi
    fetcher()
      .then((fresh) => {
        const changed = JSON.stringify(fresh) !== JSON.stringify(cached);
        pageDataCache.set(key, fresh);
        staleDataCache.delete(key);
        if (changed && document.querySelector(marker)) draw(fresh);
      })
      .catch(() => {})
      .finally(stopTopLoader);
    return;
  }

  const data = await fetcher();
  pageDataCache.set(key, data);
  staleDataCache.delete(key);
  draw(data);
}

// Ilova ochilgach fonda: bo'limlarga kirish birinchi martadayoq darhol bo'lsin
function prefetchSectionData() {
  fetchStudentHomeData().then((data) => pageDataCache.set("student-home", data)).catch(() => {});
  if (homeSnapshot?.is_teacher) {
    fetchTeacherDashboardData().then((data) => pageDataCache.set("teacher-dashboard", data)).catch(() => {});
  }
}

function fetchStudentHomeData() {
  return Promise.all([api("/api/me"), api("/api/me/attempts")]);
}

async function renderStudentHome() {
  await renderWithCache("student-home", fetchStudentHomeData, (data) => drawStudentHome(...data), "#find-test-button");
}

// O'quvchi bosh sahifasi: "Jarayondagi" va "Yakunlangan" testlar — alohida tablarda
let studentHomeTab = null; // null — jarayondagi test bo'lsa o'sha, bo'lmasa yakunlanganlar ochiladi

function drawStudentHome(me, attempts) {
  const tab = studentHomeTab || (attempts.in_progress.length || !attempts.completed.length ? "progress" : "done");
  const inProgressRows =
    attempts.in_progress
      .map(
        (item) => `
          <div class="card card-entrance" data-resume-code="${item.code}">
            <div class="card-body">
              <h3>${escapeHtml(item.title)}</h3>
              <p>${escapeHtml(item.subject)} • Kod: ${item.code}</p>
            </div>
          </div>`
      )
      .join("") ||
    `<div class="card" style="cursor:default"><div class="card-body"><p>Hozircha sizga hech qanday test belgilanmagan.</p></div></div>`;

  const completedRows =
    attempts.completed
      .map(
        (item) => `
          <div class="card row-between" data-review-id="${item.attempt_id}" data-can-review="${item.can_review ? 1 : 0}">
            <span>${escapeHtml(item.title)}</span>
            ${
              item.can_review
                ? `<span class="badge badge-blue">📊 Natijani ko'rish ›</span>`
                : `<span class="badge badge-green">✅ Topshirildi</span>`
            }
          </div>`
      )
      .join("") ||
    `<div class="card" style="cursor:default"><div class="card-body"><p>Siz hali birorta ham testni tugatmagansiz.</p></div></div>`;

  showPage(`
    ${pageHeader("Testlar")}
    <section class="hero-card">
      <div class="hero-brand"><img src="/img/chittak-icon.png" alt="">Chittak</div>
      <div class="hero-top">
        ${heroAvatarHtml(me)}
        <div class="hero-who">
          <div class="hero-hello">Salom, ${escapeHtml((me.full_name || "").split(" ")[0] || "do'stim")}!</div>
          <div class="hero-chips">
            <span class="hero-chip is-sun">O'quvchi</span>
            <span class="hero-chip">ID ${me.tg_id}</span>
          </div>
        </div>
        <button class="hero-edit" id="edit-name-button" type="button" aria-label="Ismni o'zgartirish">✏️</button>
      </div>
      <button class="btn btn-sun" id="find-test-button" type="button">🔍 Yangi test qidirish</button>
    </section>
    <div class="card video-entry" id="pupil-entry-card">
      <div class="card-icon">🏫</div>
      <div class="card-body">
        <h3 style="margin:0">Maktabim</h3>
        <p style="margin:4px 0 0">Maktab o'quvchisi kabineti: davomat, baholar, reyting</p>
      </div>
      <span aria-hidden="true">›</span>
    </div>
    <div class="tabs student-tabs" style="margin-top:14px">
      <button class="tab ${tab === "progress" ? "active" : ""}" data-home-tab="progress">⏳ Jarayondagi (${attempts.in_progress.length})</button>
      <button class="tab ${tab === "done" ? "active" : ""}" data-home-tab="done">✅ Yakunlangan (${attempts.completed.length})</button>
    </div>
    <div data-home-panel="progress" ${tab === "progress" ? "" : "hidden"}>${inProgressRows}</div>
    <div data-home-panel="done" ${tab === "done" ? "" : "hidden"}>${completedRows}</div>
  `);

  // Tab almashganda faqat ro'yxat almashadi (ma'lumot allaqachon yuklangan); tanlov eslab qolinadi
  document.querySelectorAll("[data-home-tab]").forEach((button) =>
    button.addEventListener("click", () => {
      studentHomeTab = button.dataset.homeTab;
      document.querySelectorAll("[data-home-tab]").forEach((item) => item.classList.toggle("active", item === button));
      document.querySelectorAll("[data-home-panel]").forEach((panel) => (panel.hidden = panel.dataset.homePanel !== studentHomeTab));
    })
  );
  document.querySelector('[data-action="back"]')?.addEventListener("click", () => loadHome());
  document.getElementById("find-test-button").addEventListener("click", renderTestCodeSearch);
  document.getElementById("pupil-entry-card").addEventListener("click", guarded(renderPupilEntry));
  document.getElementById("edit-name-button").addEventListener(
    "click",
    guarded(() => renderEditName(me, renderStudentHome))
  );
  document.querySelectorAll("[data-resume-code]").forEach((card) => {
    card.addEventListener("click", guarded(() => startTest(card.dataset.resumeCode)));
  });
  // Yakunlangan test — natija faqat test tugagach ochiladi
  document.querySelectorAll("[data-review-id]").forEach((card) => {
    card.addEventListener(
      "click",
      guarded(async () => {
        if (card.dataset.canReview !== "1") {
          showToast("⏳ Natija test yakunlangach ochiladi");
          return;
        }
        await renderMyAttemptReview(Number(card.dataset.reviewId));
      })
    );
  });
  maybeGuide("student-home");
}

/*
  O'quvchi o'zi topshirgan testni ko'radi (test yakunlangach): ball, daraja,
  o'rin, bo'limlar va har bir savolda nimani belgilagani / to'g'risi nima edi.
*/
// Milliy sertifikat darajalari ranglari (natija sahifasi nishoni)
const GRADE_COLORS = {
  "A+": "#15803d", A: "#16a34a", "B+": "#2563eb", B: "#3b82f6", "C+": "#b45309", C: "#d97706", NC: "#6b7280",
};

// 0 dan qiymatgacha silliq sanab chiqadi (harakatsiz rejimda — darhol)
function countUp(element, target, decimals = 1, duration = 900) {
  if (!element) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    element.textContent = target.toFixed(decimals);
    return;
  }
  const started = performance.now();
  const step = (now) => {
    const progress = Math.min(1, (now - started) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.textContent = (target * eased).toFixed(decimals);
    if (progress < 1 && element.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/*
  O'quvchi o'zi topshirgan testni ko'radi (test yakunlangach): daraja nishoni,
  ball (sanab chiqadi), o'rin, bo'limlar chizig'i va har savol tahlili
  ("Faqat xatolar" bilan).
*/
async function renderMyAttemptReview(attemptId) {
  const review = await api(`/api/me/attempts/${attemptId}/review`);

  const rowHtml = (question) => `
        <div class="answer-row ${question.is_correct ? "" : "wrong"}">
          <b>${escapeHtml(question.label)}</b>
          <span>${question.is_correct ? "✅" : "❌"} ${escapeHtml(latexToPlain(question.chosen))}</span>
          ${question.is_correct ? "" : `<span class="right-answer">to'g'ri: ${escapeHtml(latexToPlain(question.correct))}</span>`}
        </div>`;
  const wrongCount = review.questions.filter((question) => !question.is_correct).length;
  const sections = Object.entries(review.sections || {});
  const gradeColor = GRADE_COLORS[review.grade] || "var(--color-primary)";
  const ringPercent = Math.max(0, Math.min(100, Math.round(Number(review.percent ?? (review.total ? (review.correct / review.total) * 100 : 0)) || 0)));

  showPage(`
    <div class="page-header">
      <button class="back-button" data-action="back">←</button>
      <div class="page-title-stack">
        <small>${escapeHtml(review.subject)}</small>
        <h2>Natijangiz</h2>
      </div>
    </div>
    <div class="review-hero">
      <div class="review-ring" style="--p:${ringPercent}">
        <div class="review-ring-in">
          <b>${ringPercent}<small>%</small></b>
          <span>${review.correct}/${review.total} to'g'ri</span>
        </div>
      </div>
      <h3 class="review-title">${escapeHtml(review.title)}</h3>
      ${
        review.grade
          ? `<span class="review-grade" style="--grade-color:${gradeColor}">${escapeHtml(review.grade)} ${review.ball != null || review.dtm_ball != null ? "daraja" : "baho"}</span>`
          : ""
      }
    </div>
    <div class="stats-grid">
      ${
        review.dtm_ball != null
          ? `<div class="stat-tile"><span class="stat-value">${review.dtm_ball}</span>DTM bali (${review.dtm_max} dan)</div>`
          : ""
      }
      ${review.ball != null ? `<div class="stat-tile"><span class="stat-value" id="review-ball">0.0</span>${review.test_ball != null ? "Umumiy ball" : "Ball"}</div>` : ""}
      ${
        review.test_ball != null
          ? `<div class="stat-tile"><span class="stat-value">${Number(review.test_ball).toFixed(2)}</span>Test bali</div>
             <div class="stat-tile"><span class="stat-value">${review.essay_pending ? "⏳" : formatNumber(review.essay_ball)}</span>Yozma ish (esse)</div>
             <div class="stat-tile"><span class="stat-value">${certPercentText(review.cert_percent)}</span>Foiz ko'rsatkichi</div>`
          : `<div class="stat-tile"><span class="stat-value">${review.correct}/${review.total}</span>To'g'ri (${review.percent}%)</div>
             ${
               review.cert_percent != null && review.dtm_ball == null
                 ? `<div class="stat-tile"><span class="stat-value">${certPercentText(review.cert_percent)}</span>Foiz ko'rsatkichi</div>`
                 : ""
             }`
      }
      ${review.rank ? `<div class="stat-tile"><span class="stat-value">${review.rank}</span>O'rin (${review.participants} tadan)</div>` : ""}
    </div>
    ${review.ball != null && review.dtm_ball == null ? `<p class="subtitle" style="margin:8px 0 0;font-size:13px">${RASCH_SCORE_NOTE}</p>` : ""}
    ${
      sections.length
        ? `<div class="panel section-bars">
             <p class="section-label" style="margin:0 0 10px">BO'LIMLAR BO'YICHA</p>
             ${sections
               .map(
                 ([name, value]) => `
                   <div class="section-bar">
                     <div class="row-between"><span>${escapeHtml(name)}</span><b>${value}%</b></div>
                     <div class="progress-track" style="margin:4px 0 0"><div class="progress-fill" data-width="${Math.min(100, Number(value) || 0)}" style="width:0"></div></div>
                   </div>`
               )
               .join("")}
           </div>`
        : ""
    }
    <div class="row-between" style="margin:22px 2px 8px">
      <p class="section-label" style="margin:0">JAVOBLARINGIZ</p>
      ${wrongCount ? `<button type="button" class="share-pill" id="only-wrong-button">❌ Faqat xatolar (${wrongCount})</button>` : ""}
    </div>
    <div id="review-answers">${review.questions.map(rowHtml).join("")}</div>
  `);

  document.querySelector('[data-action="back"]').addEventListener("click", guarded(renderStudentHome));
  if (review.ball != null) countUp(document.getElementById("review-ball"), review.ball, review.test_ball != null ? 2 : 1);
  // Bo'lim chiziqlari 0 dan o'sib chiqadi
  requestAnimationFrame(() =>
    document.querySelectorAll(".section-bars .progress-fill").forEach((bar) => {
      bar.style.width = `${bar.dataset.width}%`;
    })
  );

  let onlyWrong = false;
  document.getElementById("only-wrong-button")?.addEventListener("click", (event) => {
    onlyWrong = !onlyWrong;
    const list = onlyWrong ? review.questions.filter((question) => !question.is_correct) : review.questions;
    document.getElementById("review-answers").innerHTML = list.map(rowHtml).join("");
    event.currentTarget.textContent = onlyWrong ? "📋 Hammasini ko'rsatish" : `❌ Faqat xatolar (${wrongCount})`;
  });
}

function renderEditName(me, onDone) {
  const [currentFirst, ...rest] = (me.full_name || "").split(" ");
  const currentLast = rest.join(" ");

  showPage(`
    <button class="back-button" data-action="back">←</button>
    <h2>Ism-familiyani tahrirlash</h2>
    <input class="input" id="edit-first-name" placeholder="Ism" value="${escapeHtml(currentFirst || "")}" />
    <input class="input" id="edit-last-name" placeholder="Familiya" value="${escapeHtml(currentLast || "")}" />
    <button class="btn" id="save-name-button">✅ Saqlash</button>
  `);

  document.querySelector('[data-action="back"]').addEventListener("click", guarded(onDone));
  document.getElementById("save-name-button").addEventListener(
    "click",
    guarded(async () => {
      const first_name = document.getElementById("edit-first-name").value.trim();
      const last_name = document.getElementById("edit-last-name").value.trim();
      const result = await api("/api/me/name", { method: "POST", body: { first_name, last_name } });
      if (homeSnapshot) homeSnapshot.full_name = result.full_name;
      showToast("✅ Saqlandi");
      await onDone();
    })
  );
}

function renderTestCodeSearch() {
  showPage(`
    <button class="back-button" data-action="student-home">←</button>
    <h2>Test qidirish</h2>
    <input
      class="input"
      id="test-code-input"
      placeholder="Test kodini kiriting..."
      style="text-transform:uppercase;text-align:center;letter-spacing:2px;font-size:18px"
    />
    <button class="btn" id="search-button">🔍 Qidirish</button>
    <div id="search-result"></div>
  `);

  document.querySelector('[data-action="student-home"]').addEventListener("click", guarded(renderStudentHome));
  document.getElementById("search-button").addEventListener(
    "click",
    guarded(async () => {
      const code = document.getElementById("test-code-input").value.trim();
      if (!code) {
        showToast("Test kodini kiriting");
        return;
      }
      const test = await api(`/api/tests/${encodeURIComponent(code)}`);
      renderTestFound(test);
    })
  );
}

function renderTestFound(test) {
  // Obuna ekranidagi "←" kabi boshqa sahifadan chaqirilganda qidiruv sahifasi
  // yo'q bo'ladi — ilgari shu sabab "Cannot set properties of null" xatosi chiqardi.
  if (!document.getElementById("search-result")) {
    renderTestCodeSearch();
    document.getElementById("test-code-input").value = test.code;
  }

  const priceLabel = test.essay_fee
    ? `Esse AI tekshiruvi — ${formatNumber(test.price)} so'm`
    : test.price
      ? `${formatNumber(test.price)} so'm`
      : "Bepul";

  const now = new Date();
  let blockedMessage = "";

  if (test.enrollment_type === "closed") {
    blockedMessage = "🔒 Bu offline test — ichki imtihon, javoblar titulda belgilanadi.";
  } else if (test.start_time && now < parseUtc(test.start_time)) {
    blockedMessage = `⏳ Test hali boshlanmagan. Boshlanish vaqti: ${formatDateTime(test.start_time)}`;
  } else if (test.end_time && now > parseUtc(test.end_time)) {
    blockedMessage = "⌛ Test vaqti tugagan.";
  }

  const actionButton = blockedMessage
    ? `<button class="btn btn-sun" disabled>▶️ TESTNI BOSHLASH</button>`
    : test.paid
      ? `<button class="btn btn-sun" id="start-test-button">▶️ TESTNI BOSHLASH</button>`
      : studentPaymentHtml(test);

  document.getElementById("search-result").innerHTML = `
    <section class="hero-card test-found">
      <div class="hero-who">
        <div class="hero-hello">${escapeHtml(test.title)}</div>
        <div class="hero-chips">
          ${test.author_pro ? `<span class="hero-chip is-pro">⭐ Pro o'qituvchi</span>` : ""}
          ${test.subject ? `<span class="hero-chip">${escapeHtml(test.subject)}</span>` : ""}
          <span class="hero-chip">${test.count} ta savol</span>
          <span class="hero-chip">⏱ ${test.duration} daqiqa</span>
          <span class="hero-chip is-sun">${priceLabel}</span>
        </div>
      </div>
      ${blockedMessage ? `<p class="test-blocked">${blockedMessage}</p>` : ""}
      <div class="hero-light">
        ${channelRowsHtml(test)}
        ${actionButton}
      </div>
    </section>
  `;

  wireChannelRows(test);

  document.getElementById("start-test-button")?.addEventListener(
    "click",
    guarded(async () => {
      try {
        await startTest(test.code);
      } catch (error) {
        // Obuna yo'q — kanallar qatori yangilanadi (qaysi biri qolgani ko'rinadi)
        if (error.status === 451) {
          showToast("Avval kanallarga obuna bo'ling");
          testChannels(test).forEach((channel) => checkChannel(test, channel));
          return;
        }
        throw error; // 409 (allaqachon ishlagan), 503 (qayta urinish) — xabar sifatida
      }
    })
  );

  wireStudentCardPayment(test);

  document.querySelectorAll("[data-test-pay]").forEach((button) => button.addEventListener(
    "click",
    guarded(async () => {
      const payment = await api(`/api/tests/${test.code}/pay?provider=${button.dataset.testPay}`, { method: "POST", body: {} });

      if (payment.paid) {
        renderTestFound(await api(`/api/tests/${test.code}`));
        return;
      }

      // Payme'ning to'lov sahifasi ochiladi. To'lov o'tgani Payme'ning
      // webhook'i orqali serverga keladi, shuning uchun o'quvchi qaytib
      // kelganda "To'lovni tekshirish" tugmasi bilan holatni yangilaydi.
      openExternalLink(payment.checkout_url);
      showToast("💳 To'lov sahifasi ochildi. To'lagach, \"To'lovni tekshirish\" ni bosing");
    })
  ));

  document.getElementById("recheck-payment-button")?.addEventListener(
    "click",
    guarded(async () => {
      const fresh = await api(`/api/tests/${test.code}`);
      if (fresh.paid) {
        showToast("✅ To'lov tasdiqlandi");
      } else {
        showToast("To'lov hali tasdiqlanmadi, bir oz kutib qayta tekshiring");
      }
      renderTestFound(fresh);
    })
  );
}

/*
  Pullik test, hali to'lanmagan: o'quvchi o'qituvchi kartasiga pul o'tkazadi va
  chek yuboradi (o'qituvchi tasdiqlagach test ochiladi va botda xabar keladi).
  Payme/Click ulangan bo'lsa, ularning tugmalari ham chiqadi.
*/
function studentPaymentHtml(test) {
  const recheck = `<button class="btn btn-ghost" id="recheck-payment-button">🔄 To'lovni tekshirish</button>`;
  if (test.card_payment_pending) {
    return `<div class="notice">⏳ Chekingiz o'qituvchiga yuborildi. U chekni ko'rib ruxsat bergach, testga kira olasiz — botda xabar keladi.</div>
      ${recheck}
      <button class="btn btn-ghost" id="remind-teacher-button">🔔 O'qituvchiga eslatish</button>
      <p class="subtitle" style="margin:4px 4px 0;font-size:12px">Uzoq javob bo'lmasa — chekingiz o'qituvchiga qayta yuboriladi (10 daqiqadan keyin).</p>`;
  }

  const card = test.teacher_card;
  const cardBlock = card
    ? `<div class="panel" style="margin:10px 0 0">
         <p style="margin:0 0 6px"><b>1.</b> <b>${formatNumber(test.price)} so'm</b>ni o'qituvchi kartasiga o'tkazing:</p>
         <p style="margin:0"><span class="copy-code" data-copy="${escapeHtml(card.number.replace(/\s/g, ""))}" style="font-size:18px;letter-spacing:1px"><b>${escapeHtml(card.number)}</b>${COPY_ICON}</span></p>
         <p class="subtitle" style="margin:2px 0 10px">${escapeHtml(card.holder)}</p>
         <button class="btn" id="paid-yes-button">✅ Ha, to'ladim</button>
         <div id="receipt-step" hidden>
           <p style="margin:4px 0 6px"><b>2.</b> To'lov chekini (skrinshot) shu yerga joylang:</p>
           <input id="test-receipt-input" type="file" accept="image/*" hidden />
           <label for="test-receipt-input" class="btn btn-ghost" id="test-receipt-label" style="display:block;text-align:center;cursor:pointer">🧾 Chek rasmini tanlash</label>
           <img id="test-receipt-preview" alt="" hidden style="max-width:100%;max-height:220px;border-radius:10px;margin:6px 0;display:block" />
           <p style="margin:8px 0 6px"><b>3.</b> Yuboring — o'qituvchi chekni ko'rib ruxsat bergach, testga kira olasiz.</p>
           <button class="btn" id="send-test-receipt-button">📤 Chekni o'qituvchiga yuborish</button>
         </div>
       </div>`
    : "";
  const providerButtons = (test.payment_providers || [])
    .map(
      (provider) =>
        `<button class="btn btn-ghost" data-test-pay="${provider}">${provider === "click" ? "🔵 Click" : "🅿️ Payme"} orqali ${formatNumber(test.price)} so'm to'lash</button>`
    )
    .join("");

  if (!cardBlock && !providerButtons) {
    return `<div class="notice">To'lov hozircha qabul qilinmayapti (Payme/Click ulanmoqda) — keyinroq qayta urinib ko'ring.</div>`;
  }
  // Bepul test, lekin esseni AI tekshiradi va uning pulini o'quvchi to'laydi
  const essayNote = test.essay_fee
    ? `<p class="subtitle" style="margin:0 0 8px">🤖 Test bepul. ${formatNumber(test.price)} so'm — essengizni AI tekshirishi uchun
         (ball va izoh). Bir marta to'lanadi.</p>`
    : "";
  return `${essayNote}${cardBlock}${providerButtons}${providerButtons ? recheck : ""}`;
}

function wireStudentCardPayment(test) {
  document.getElementById("remind-teacher-button")?.addEventListener(
    "click",
    guarded(async () => {
      await api(`/api/tests/${test.code}/pay-card/remind`, { method: "POST", body: {} });
      showToast("🔔 O'qituvchiga eslatildi — chekingiz unga qayta yuborildi");
    })
  );

  const input = document.getElementById("test-receipt-input");
  if (!input) return;
  // "Ha, to'ladim" bosilgandagina chek joylash qadami ochiladi
  document.getElementById("paid-yes-button").addEventListener("click", (event) => {
    event.currentTarget.hidden = true;
    const step = document.getElementById("receipt-step");
    step.hidden = false;
    step.scrollIntoView({ behavior: "smooth", block: "center" });
  });
  const preview = document.getElementById("test-receipt-preview");
  let receiptData = null;

  input.addEventListener(
    "change",
    guarded(async () => {
      const file = input.files?.[0];
      receiptData = null;
      preview.hidden = true;
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        input.value = "";
        throw new Error("Chek rasm bo'lishi kerak (skrinshot yoki foto)");
      }
      receiptData = await compressImage(file);
      preview.src = receiptData;
      preview.hidden = false;
      document.getElementById("test-receipt-label").textContent = "🔄 Boshqa rasm tanlash";
    })
  );

  document.getElementById("send-test-receipt-button").addEventListener(
    "click",
    guarded(async () => {
      if (!receiptData) throw new Error("Avval chek rasmini tanlang");
      if (!(await askConfirm(`${formatNumber(test.price)} so'm uchun chek o'qituvchiga yuborilsinmi?`))) return;
      await api(`/api/tests/${test.code}/pay-card`, { method: "POST", body: { receipt_base64: receiptData } });
      showToast("✅ Chek yuborildi. O'qituvchi ruxsat bergach, botda xabar keladi");
      renderTestFound(await api(`/api/tests/${test.code}`));
    })
  );
}

/*
  Majburiy kanallar — har biri bitta ixcham qatorda va ALOHIDA tekshiriladi:
  holat belgisi, kanal nomi va o'z tugmasi. "Obuna bo'lish" bosilib Telegram'dan
  qaytilganda faqat o'sha kanal qayta tekshiriladi.
*/
function channelRowsHtml(test) {
  const channels = testChannels(test);
  if (!channels.length) return "";
  return `
    <div class="channel-rows">
      ${channels
        .map(
          (channel) => `
            <div class="channel-row" data-channel-row="${escapeHtml(channel)}">
              <span class="channel-dot wait" aria-hidden="true"></span>
              <span class="channel-name">${escapeHtml(channel)}</span>
              <span class="channel-action"><span class="subtitle" style="margin:0">tekshirilmoqda…</span></span>
            </div>`
        )
        .join("")}
    </div>`;
}

function wireChannelRows(test) {
  testChannels(test).forEach((channel) => checkChannel(test, channel));
}

// Bitta kanalni tekshiradi va uning qatorini yangilaydi
async function checkChannel(test, channel) {
  const row = [...document.querySelectorAll("[data-channel-row]")].find((item) => item.dataset.channelRow === channel);
  if (!row) return;
  let status = "unknown";
  try {
    const { channels } = await api(`/api/tests/${test.code}/subscriptions?channel=${encodeURIComponent(channel)}`);
    status = channels[0]?.status || "unknown";
  } catch (_) {
    /* tarmoq xatosi — "qayta tekshirish" taklif qilinadi */
  }
  if (!row.isConnected) return;
  const dot = row.querySelector(".channel-dot");
  const action = row.querySelector(".channel-action");
  dot.className = `channel-dot ${status === "yes" ? "ok" : status === "no" ? "bad" : "wait"}`;
  if (status === "yes") {
    action.innerHTML = `<span class="channel-ok">Obuna ✓</span>`;
  } else {
    // Obuna tasdiqlanmagan har qanday holatda (yo'q yoki tekshirib bo'lmadi) — tugma chiqadi
    action.innerHTML = `
      ${channelLink(channel) ? `<button type="button" class="share-pill" data-join>Obuna bo'lish</button>` : ""}
      <button type="button" class="share-pill" data-recheck aria-label="Qayta tekshirish">↻</button>`;
    action.querySelector("[data-join]")?.addEventListener("click", () => {
      openExternalLink(channelLink(channel));
      // Telegram'dan qaytganda — faqat shu kanal qayta tekshiriladi
      const onBack = () => {
        if (document.visibilityState !== "visible") return;
        document.removeEventListener("visibilitychange", onBack);
        checkChannel(test, channel);
      };
      document.addEventListener("visibilitychange", onBack);
    });
    action.querySelector("[data-recheck]").addEventListener("click", () => {
      action.innerHTML = `<span class="subtitle" style="margin:0">tekshirilmoqda…</span>`;
      checkChannel(test, channel);
    });
  }
}

// Testdagi barcha majburiy kanallar (adminlar kanali + o'qituvchi kanali)
function testChannels(test) {
  return test.required_channels || (test.required_channel ? [test.required_channel] : []);
}

function subscribeButtonsHtml(channels, className = "btn") {
  return channels
    .filter((channel) => channelLink(channel))
    .map((channel) => `<button class="${className}" data-subscribe="${escapeHtml(channel)}" style="margin-top:8px">📢 ${escapeHtml(channel)} — obuna bo'lish</button>`)
    .join("");
}

function wireSubscribeButtons() {
  document.querySelectorAll("[data-subscribe]").forEach((button) => {
    button.addEventListener("click", () => openExternalLink(channelLink(button.dataset.subscribe)));
  });
}

function channelLink(channel) {
  // "@kanal" -> havola. Raqamli ID'li yopiq guruhga havola yasab bo'lmaydi.
  const value = String(channel || "");
  return value.startsWith("@") ? `https://t.me/${value.slice(1)}` : "";
}

async function startTest(code) {
  const data = await api(`/api/tests/${code}/start`, { method: "POST", body: {} });

  // Javoblar ikki joyda saqlanadi: serverda va telefon xotirasida. Telefon
  // nusxasi yangiroq bo'lishi mumkin (oxirgi so'rov internet uzilgani uchun
  // yetib bormagan bo'lsa), shuning uchun u ustun turadi.
  const serverAnswers = data.answers || {};
  const localAnswers = readLocalAnswers(data.attempt_id);

  answerKeyboard = data.keyboard || "math";
  quizState = {
    attemptId: data.attempt_id,
    mode: data.mode,
    questions: data.questions,
    essay: data.essay || null, // {number, topic} — esse bor testda
    pdfPages: data.pdf_pages || 0, // savollar PDF'i sahifalari (faqat kalit testida)
    index: 0,
    answers: { ...serverAnswers, ...localAnswers },
    endsAt: Date.now() + data.remaining * 1000,
    code,
    finished: false,
    saveTimerId: null,
    savedSnapshot: JSON.stringify(serverAnswers),
  };

  const answeredCount = Object.keys(quizState.answers).length;
  if (answeredCount) {
    showToast(`↩️ Davom etamiz — ${answeredCount} ta javobingiz saqlanib qolgan`);
  }

  renderQuizQuestion();
  clearInterval(quizTimerId);
  quizTimerId = setInterval(() => guarded(updateQuizTimer)(), 1000);
}

/*
  Javoblarni serverda saqlash.

  Telegram Mini App juda oson yopiladi (pastga surish, qo'ng'iroq kelishi) —
  ilgari javoblar faqat "YAKUNLASH" bosilganda yuborilardi, ya'ni yarmida
  yopilsa o'quvchining butun mehnati yo'qolardi. Endi har bir o'zgarishdan
  keyin (bir oz kutib, bir yo'la) serverga yuboriladi.
*/
function answerStorageKey(attemptId) {
  return `quiz-answers-${attemptId}`;
}

function readLocalAnswers(attemptId) {
  // Telefon xotirasi yopiq bo'lishi mumkin (maxfiy oyna, cheklovlar) —
  // shuning uchun har bir murojaat himoyalangan.
  try {
    const stored = localStorage.getItem(answerStorageKey(attemptId));
    const parsed = stored ? JSON.parse(stored) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeLocalAnswers(attemptId, answers) {
  try {
    localStorage.setItem(answerStorageKey(attemptId), JSON.stringify(answers));
  } catch (_) {
    /* joy yo'q yoki xotira yopiq — serverdagi nusxa yetarli */
  }
}

function clearLocalAnswers(attemptId) {
  try {
    localStorage.removeItem(answerStorageKey(attemptId));
  } catch (_) {
    /* ahamiyatsiz */
  }
}

function scheduleAnswerSave() {
  if (!quizState || quizState.finished) return;

  // Telefon xotirasiga DARHOL yoziladi: bu tezkor va internetga bog'liq emas,
  // ya'ni aloqa butunlay yo'q bo'lsa ham javoblar yo'qolmaydi.
  writeLocalAnswers(quizState.attemptId, quizState.answers);

  // Serverga esa ko'pi bilan 4 soniyada BIR marta, bir yo'la yuboriladi.
  // O'quvchi javob varaqasini tez to'ldirsa, har bosish alohida so'rov bo'lib,
  // imtihonda yuzlab o'quvchi serverni bo'g'ib qo'yardi (yuklama sinovida
  // so'rovlarning 60%i shu edi). Taymer har bosishda qayta boshlanmaydi —
  // shuning uchun to'xtovsiz belgilayotganda ham javob 4 s ichida serverda bo'ladi.
  // Ilova yopilsa/fonga o'tsa — darhol yuboriladi (pastda: visibilitychange, pagehide).
  if (!quizState.saveTimerId) {
    quizState.saveTimerId = setTimeout(() => {
      if (quizState) quizState.saveTimerId = null;
      saveAnswersNow();
    }, 4000);
  }
}

async function saveAnswersNow({ keepalive = false } = {}) {
  if (!quizState || quizState.finished) return;

  const snapshot = JSON.stringify(quizState.answers);
  if (snapshot === quizState.savedSnapshot) return; // o'zgarish yo'q — so'rov yubormaymiz

  try {
    await api(`/api/attempts/${quizState.attemptId}/answers`, {
      method: "POST",
      body: { answers: quizState.answers },
      keepalive,
    });
    quizState.savedSnapshot = snapshot;
  } catch (_) {
    // Internet uzilgan yoki server band (503) — javoblar telefon xotirasida va
    // ekranda saqlanib turadi. O'quvchini bezovta qilmaymiz: 10 s dan keyin
    // o'zimiz qayta urinamiz (yangi javob belgilanishini kutmasdan).
    if (quizState && !quizState.finished && !quizState.saveTimerId && !keepalive) {
      quizState.saveTimerId = setTimeout(() => {
        if (quizState) quizState.saveTimerId = null;
        saveAnswersNow();
      }, 10000);
    }
  }
}

function renderQuizQuestion() {
  if (quizState.mode === "key") {
    renderKeyQuizQuestion();
  } else {
    renderFullQuizQuestion();
  }
}

function renderFullQuizQuestion() {
  const question = quizState.questions[quizState.index];
  const total = quizState.questions.length;
  const isLast = quizState.index === total - 1;
  const progressPercent = Math.round(((quizState.index + 1) / total) * 100);

  const optionsHtml = ["A", "B", "C", "D"]
    .map((letter) => {
      const selected = quizState.answers[question.id] === letter ? "selected" : "";
      return `<div class="option ${selected}" data-letter="${letter}"><b>${letter})</b> ${escapeHtml(question[letter.toLowerCase()])}</div>`;
    })
    .join("");

  showPage(`
    ${quizExitButtonHtml()}
    <div class="row-between">
      <b>Savol ${quizState.index + 1} / ${total}</b>
      <b id="quiz-timer"></b>
    </div>
    <div class="progress-track"><div class="progress-fill" style="width:${progressPercent}%"></div></div>
    <h2>${escapeHtml(question.text)}</h2>
    <div id="options-container">${optionsHtml}</div>
    <button class="btn" id="next-button">${isLast ? "🏁 TESTNI YAKUNLASH" : "Keyingi →"}</button>
  `);

  setExitProtection(true); // test paytida Mini App tasodifan yopilmasin
  wireQuizExit();

  document.querySelectorAll("#options-container .option").forEach((optionEl) => {
    optionEl.addEventListener("click", () => {
      quizState.answers[question.id] = optionEl.dataset.letter;
      document.querySelectorAll("#options-container .option").forEach((el) => el.classList.remove("selected"));
      optionEl.classList.add("selected");
      scheduleAnswerSave();
    });
  });

  document.getElementById("next-button").addEventListener(
    "click",
    guarded(async () => {
      if (isLast) {
        if (!(await askConfirm("Testni yakunlaysizmi? Yakunlangach javoblarni o'zgartirib bo'lmaydi."))) return;
        saveAnswersNow();
        await finishQuiz();
      } else {
        // Keyingi savolga o'tishdan oldin javoblar serverga yetib boradi —
        // shu paytda ilova yopilib qolsa ham hech narsa yo'qolmaydi.
        saveAnswersNow();
        quizState.index += 1;
        renderQuizQuestion();
      }
    })
  );

  updateQuizTimer();
}

/*
  Kalit rejimidagi test — javob varaqasi ko'rinishida: barcha savollar bitta
  sahifada, "Keyingi" bosish shart emas. O'quvchi istalgan savolga qaytib,
  javobini o'zgartira oladi. Tepada taymer va nechta savol belgilangani turadi.
*/
function updateAnsweredCounter() {
  // Savollar bo'yicha sanaladi (a/b qismli yozma savol — BITTA savol, hamma qismi
  // to'ldirilganda javob berilgan): ilgari "12 / 55" chiqardi, test esa 45 savollik.
  const filled = (ref) => String(quizState.answers[ref] || "").trim() !== "";
  const total = quizState.questions.length;
  const answered = quizState.questions.filter((question) =>
    (question.parts || [{ ref: question.number ?? question.id }]).every((part) => filled(part.ref))
  ).length;

  const counter = document.getElementById("answered-counter");
  if (counter) counter.textContent = `✅ ${answered}/${total}`;

  const fill = document.getElementById("answered-progress");
  if (fill) fill.style.width = `${total ? Math.round((answered / total) * 100) : 0}%`;

  // Javob berilgan savol raqami rangi bilan ajralib turadi — o'quvchi qolganlarini tez topadi
  document.querySelectorAll(".answer-sheet .sheet-row").forEach((row) => {
    const rowRefs = [...row.querySelectorAll("[data-ref]")].map((element) => element.dataset.ref);
    const done = rowRefs.length > 0 && rowRefs.every((ref) => String(quizState.answers[ref] || "").trim());
    row.classList.toggle("is-answered", done);
  });
  const jump = document.getElementById("jump-unanswered");
  if (jump) {
    jump.hidden = answered >= total;
    jump.textContent = `⤵ Javobsiz: ${total - answered}`;
  }

  return { answered, total };
}

// Birinchi javob berilmagan savolga o'tadi va uni qisqa yoritadi
function jumpToUnanswered() {
  const row = [...document.querySelectorAll(".answer-sheet .sheet-row")].find((item) => !item.classList.contains("is-answered"));
  if (!row) return;
  row.scrollIntoView({ behavior: "smooth", block: "center" });
  row.classList.remove("is-flash");
  void row.offsetWidth; // animatsiyani qayta boshlash uchun
  row.classList.add("is-flash");
}

// 📄 Savollar PDF'i: sahifalar rasm bo'lib, javoblar varaqasi ustida (ochib-yopiladi)
function quizPdfHtml() {
  const pages = Array.from(
    { length: quizState.pdfPages },
    (_, index) => `<img class="questions-pdf-page" data-pdf-page="${index + 1}" alt="${index + 1}-sahifa" hidden />
      <p class="subtitle questions-pdf-loading" data-pdf-loading="${index + 1}">⏳ ${index + 1}-sahifa yuklanmoqda…</p>`
  ).join("");
  return `<details class="panel questions-pdf" open>
      <summary>📄 Savollar <small>(${quizState.pdfPages} sahifa)</small></summary>
      <div class="questions-pdf-pages">${pages}</div>
    </details>`;
}

// Sahifalar ketma-ket yuklanadi; bir marta olingani shu test davomida xotirada qoladi
const quizPdfCache = new Map();
async function loadQuizPdfPages() {
  const { attemptId, pdfPages } = quizState;
  for (let page = 1; page <= pdfPages; page += 1) {
    const key = `${attemptId}:${page}`;
    let image = quizPdfCache.get(key);
    if (!image) {
      try {
        ({ image } = await api(`/api/attempts/${attemptId}/questions-pdf/${page}`));
        quizPdfCache.set(key, image);
      } catch (_) {
        const status = document.querySelector(`[data-pdf-loading="${page}"]`);
        if (status) status.textContent = `📶 ${page}-sahifani yuklab bo'lmadi — sahifani yangilang`;
        continue;
      }
    }
    if (quizState?.attemptId !== attemptId) return; // test yopildi
    const img = document.querySelector(`[data-pdf-page="${page}"]`);
    if (!img) return;
    img.src = image;
    img.hidden = false;
    document.querySelector(`[data-pdf-loading="${page}"]`)?.remove();
  }
}

function renderKeyQuizQuestion() {
  const rowsHtml = quizState.questions
    .map((question) => {
      const parts = question.parts || [{ ref: question.number, label: "" }];
      const isText = question.question_type === "text";
      const isMulti = question.question_type === "multi";

      if (isText) {
        const partsHtml = parts
          .map((part) => {
            const saved = quizState.answers[part.ref] || "";
            const partLabel = part.label ? `<span class="sheet-part">${part.label})</span>` : "";
            return `<div class="sheet-text-part">${partLabel}
              ${mathFieldHtml(saved, `data-ref="${part.ref}" placeholder="Javob"`)}
            </div>`;
          })
          .join("");

        return `<div class="sheet-row sheet-row-text">
          <span class="sheet-number">${question.number}</span>
          <div class="sheet-text-parts">${partsHtml}</div>
        </div>`;
      }

      return parts
        .map((part) => {
          const chosen = String(quizState.answers[part.ref] || "").split(",");
          const label = part.label ? `${question.number}${part.label}` : question.number;
          const buttons = Array.from({ length: question.option_count }, (_, index) => {
            const letter = String.fromCharCode(65 + index);
            return `<button type="button" class="sheet-option ${chosen.includes(letter) ? "selected" : ""}"
                            data-letter="${letter}">${letter}</button>`;
          }).join("");

          return `<div class="sheet-row">
            <span class="sheet-number">${label}</span>
            <div class="sheet-options" data-ref="${part.ref}" ${isMulti ? 'data-multi="1"' : ""}>${buttons}</div>
          </div>`;
        })
        .join("");
    })
    .join("");

  const hasText = quizState.questions.some((question) => question.question_type === "text");
  const hasMulti = quizState.questions.some((question) => question.question_type === "multi");

  showPage(`
    ${quizExitButtonHtml()}
    <div class="quiz-sticky">
      <div class="row-between">
        <b id="answered-counter"></b>
        <button type="button" class="jump-unanswered" id="jump-unanswered" hidden></button>
        <b id="quiz-timer" class="quiz-timer"></b>
      </div>
      <div class="progress-track" style="margin-bottom:0"><div class="progress-fill" id="answered-progress"></div></div>
    </div>
    ${quizState.pdfPages ? quizPdfHtml() : ""}
    <p class="subtitle">Har bir savolning to'g'ri javobini belgilang. Javobni istalgan payt o'zgartirish mumkin.</p>
    ${hasMulti ? `<p class="subtitle" style="margin-top:0">Bir nechta javobli savollarda keraklilarining hammasini belgilang.</p>` : ""}
    <div class="panel answer-sheet">${rowsHtml}</div>
    ${hasText ? `<p class="subtitle answer-hint">${answerInputHint()}</p>` : ""}
    ${quizState.essay ? quizEssayHtml() : ""}
    <button class="btn" id="finish-quiz-button" style="margin-top:16px">🏁 TESTNI YAKUNLASH</button>
  `);

  updateAnsweredCounter();
  setExitProtection(true); // test paytida Mini App tasodifan yopilmasin
  wireQuizExit();
  document.getElementById("jump-unanswered").addEventListener("click", jumpToUnanswered);
  if (quizState.pdfPages) loadQuizPdfPages();

  const essayInput = document.getElementById("quiz-essay");
  if (essayInput) {
    updateEssayWordCount();
    essayInput.addEventListener("input", () => {
      quizState.answers[ESSAY_KEY] = essayInput.value;
      updateEssayWordCount();
      scheduleAnswerSave();
    });
    wireEssayPhotos(essayInput);
  }

  // Bitta tinglovchi butun varaq uchun — 45 ta savolda ham tez ishlaydi
  appElement.querySelector(".answer-sheet").addEventListener("click", (event) => {
    const button = event.target.closest(".sheet-option");
    if (!button) return;

    const group = button.closest(".sheet-options");
    const ref = group.dataset.ref;
    const letter = button.dataset.letter;

    if (group.dataset.multi) {
      button.classList.toggle("selected");
      quizState.answers[ref] = [...group.querySelectorAll(".sheet-option.selected")]
        .map((item) => item.dataset.letter)
        .join(",");
    } else if (button.classList.contains("selected")) {
      // Tanlangan javobni qayta bosish — belgini olib tashlaydi
      button.classList.remove("selected");
      quizState.answers[ref] = "";
    } else {
      group.querySelectorAll(".sheet-option").forEach((item) => item.classList.toggle("selected", item === button));
      quizState.answers[ref] = letter;
    }
    if (button.classList.contains("selected")) {
      button.classList.remove("just-picked");
      void button.offsetWidth;
      button.classList.add("just-picked");
    }

    telegram?.HapticFeedback?.selectionChanged?.();
    updateAnsweredCounter();
    scheduleAnswerSave();
  });

  setupMathFields(appElement, (field, value) => {
    quizState.answers[field.dataset.ref] = value;
    updateAnsweredCounter();
    scheduleAnswerSave();
  });

  document.getElementById("finish-quiz-button").addEventListener(
    "click",
    guarded(async () => {
      // Har doim so'raladi — tasodifan bosib yuborilsa test yopilib qolmasin
      const { answered, total } = updateAnsweredCounter();
      // Qog'ozdagi esse rasmi yuklangan bo'lsa — esse bor (matni bo'sh bo'lsa ham o'qituvchi rasmdan baholaydi)
      const essayMissing =
        quizState.essay && !String(quizState.answers[ESSAY_KEY] || "").trim() && !quizState.essay.photos?.length;
      const question =
        answered < total
          ? `${total - answered} ta savolga javob belgilanmagan${essayMissing ? ", esse yozilmagan" : ""}. Baribir testni yakunlaysizmi?`
          : essayMissing
            ? "Esse yozilmagan. Baribir testni yakunlaysizmi?"
            : "Testni yakunlaysizmi? Yakunlangach javoblarni o'zgartirib bo'lmaydi.";
      if (!(await askConfirm(question))) return;
      saveAnswersNow();
      await finishQuiz();
    })
  );

  updateQuizTimer();
}

// Esse (Ona tili 45) — o'quvchi ilovada yozadi, o'qituvchi 0–24 ball qo'yadi
const ESSAY_KEY = "essay";
const ESSAY_SECTION = "Esse";

function countWords(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}

function quizEssayHtml() {
  const essay = quizState.essay;
  return `
    <p class="section-label" style="margin-top:16px">${essay.number}. ESSE</p>
    <div class="panel">
      ${essay.topic ? `<p style="margin:0 0 8px;white-space:pre-line;overflow-wrap:anywhere"><b>Mavzu:</b> ${escapeHtml(essay.topic)}</p>` : ""}
      <p class="subtitle" style="margin:0 0 8px">Berilgan mavzuda esse yozing: kirish, asosiy qism (fikr va dalillar)
        va xulosa. Lotin yozuvida. So'zlar soniga qat'iy chegara yo'q — mavzuni to'liq ochib bering.
        Esseni shu maydonga yozing yoki daftarga yozib, pastdan rasmini yuboring.</p>
      <textarea class="input" id="quiz-essay" rows="12" maxlength="10000" placeholder="Esse matni..."
                style="min-height:240px;line-height:1.5;resize:vertical">${escapeHtml(quizState.answers[ESSAY_KEY] || "")}</textarea>
      <p class="subtitle" id="essay-word-count" style="margin:6px 0 0"></p>
      <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--color-border, #e5e7eb)">
        <p class="subtitle" style="margin:0 0 8px">📄 Esseni qog'ozga qo'lda yozdingizmi? Har sahifani aniq, yorug' joyda,
          tekis suratga oling (ko'pi bilan ${ESSAY_PHOTO_PAGES} sahifa).${
            essay.ai ? " Matn avtomatik o'qilib, yuqoridagi maydonga qo'shiladi — rasm bilan solishtirib, xatosini tuzating." : " Rasmni o'qituvchi ko'rib baholaydi."
          }</p>
        <div id="essay-photo-list" class="row-between" style="flex-wrap:wrap;gap:6px;justify-content:flex-start"></div>
        <input type="file" id="essay-photo-input" accept="image/*" hidden />
        <button type="button" class="btn btn-ghost" id="essay-photo-button" style="margin-top:8px">📷 Esse rasmini yuklash</button>
      </div>
    </div>`;
}

const ESSAY_PHOTO_PAGES = 4;

// Qog'ozdagi esse rasmlari: har sahifa alohida yuklanadi; AI o'qigan matn esse maydoniga qo'shiladi
function wireEssayPhotos(essayInput) {
  const list = document.getElementById("essay-photo-list");
  const button = document.getElementById("essay-photo-button");
  const fileInput = document.getElementById("essay-photo-input");
  if (!list || !button || !fileInput) return;
  quizState.essay.photos = quizState.essay.photos || [];

  const draw = () => {
    const pages = quizState.essay.photos;
    list.innerHTML = pages
      .map(
        (page) => `<span class="share-pill" style="display:inline-flex;gap:6px;align-items:center">📄 ${page}-sahifa
          <button type="button" data-remove-page="${page}" aria-label="${page}-sahifani o'chirish"
                  style="border:0;background:none;color:#dc2626;font-weight:700;cursor:pointer;padding:0 2px">✕</button></span>`
      )
      .join("");
    button.disabled = pages.length >= ESSAY_PHOTO_PAGES;
    button.textContent = pages.length ? `📷 Yana sahifa qo'shish (${pages.length}/${ESSAY_PHOTO_PAGES})` : "📷 Esse rasmini yuklash";
  };
  draw();

  button.addEventListener("click", () => fileInput.click());
  list.addEventListener(
    "click",
    guarded(async (event) => {
      const remove = event.target.closest("[data-remove-page]");
      if (!remove) return;
      if (!(await askConfirm(`${remove.dataset.removePage}-sahifa rasmi o'chirilsinmi? (Maydondagi matn o'zgarmaydi)`))) return;
      const result = await api(`/api/attempts/${quizState.attemptId}/essay/photo/${remove.dataset.removePage}`, { method: "DELETE" });
      quizState.essay.photos = result.pages;
      draw();
    })
  );

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    const used = new Set(quizState.essay.photos);
    const page = Array.from({ length: ESSAY_PHOTO_PAGES }, (_, index) => index + 1).find((number) => !used.has(number));
    if (!page) return;
    button.disabled = true;
    button.textContent = quizState.essay.ai ? "⏳ Rasm yuklanmoqda va o'qilmoqda..." : "⏳ Rasm yuklanmoqda...";
    try {
      // Qo'lyozma o'qilishi uchun kattaroq o'lcham (2000 px) — JPEG odatda 300–700 KB
      const image = await compressImage(file, 2000, 0.85);
      const result = await api(`/api/attempts/${quizState.attemptId}/essay/photo`, {
        method: "POST",
        body: { image, page },
      });
      quizState.essay.photos = result.pages;
      if (result.text) {
        const current = essayInput.value.trim();
        essayInput.value = current ? `${current}\n\n${result.text}` : result.text;
        quizState.answers[ESSAY_KEY] = essayInput.value;
        updateEssayWordCount();
        scheduleAnswerSave();
        showToast(`✅ ${page}-sahifa o'qildi — matnni rasm bilan solishtirib tekshiring`);
      } else if (result.ai) {
        showToast(result.error ? `⚠️ Rasm saqlandi, lekin matn o'qilmadi: ${result.error}` : "⚠️ Rasm saqlandi, lekin unda matn topilmadi");
      } else {
        showToast(`✅ ${page}-sahifa saqlandi — o'qituvchi rasmdan baholaydi`);
      }
    } catch (error) {
      showToast(`❌ ${error.message || "Rasm yuklanmadi"}`);
    } finally {
      draw();
    }
  });
}

function updateEssayWordCount() {
  const label = document.getElementById("essay-word-count");
  if (!label || !quizState?.essay) return;
  label.textContent = `${countWords(quizState.answers[ESSAY_KEY])} so'z`;
}

async function updateQuizTimer() {
  const timerEl = document.getElementById("quiz-timer");

  // Test ekranidan chiqib ketilgan bo'lsa, taymerni to'xtatamiz. Aks holda u
  // fonda ishlashda davom etib, vaqt tugaganda butunlay boshqa sahifani
  // natija ekraniga almashtirib yuborardi. Tashlab ketilgan urinishni server
  // o'zi tekshiradi (qarang: _finish_expired_attempts).
  if (!timerEl) {
    clearInterval(quizTimerId);
    return;
  }

  const secondsLeft = Math.max(0, Math.round((quizState.endsAt - Date.now()) / 1000));
  timerEl.textContent = "⏱️ " + formatDuration(secondsLeft);
  timerEl.classList.toggle("is-warning", secondsLeft <= 600 && secondsLeft > 120);
  timerEl.classList.toggle("is-danger", secondsLeft <= 120);

  // Bir martalik eslatma: 10 va 2 daqiqa qolganda (test boshida allaqachon kam bo'lsa — aytilmaydi)
  quizState.timeWarnings = quizState.timeWarnings || {};
  for (const [limit, text] of [[600, "⏰ 10 daqiqa qoldi"], [120, "⏰ 2 daqiqa qoldi — javoblarni tekshiring"]]) {
    if (secondsLeft <= limit && secondsLeft > limit - 5 && !quizState.timeWarnings[limit]) {
      quizState.timeWarnings[limit] = true;
      showToast(text);
      telegram?.HapticFeedback?.notificationOccurred?.("warning");
    }
  }

  if (secondsLeft <= 0 && !quizState.finished) {
    await finishQuiz();
  }
}

// Testni yakunlamasdan chiqish: javoblar darhol saqlanadi, test "Jarayondagi testlar"da qoladi — keyin davom
// ettiriladi. Vaqt to'xtamaydi (tugasa — server testni o'zi yakunlaydi)
function quizExitButtonHtml() {
  return `<button type="button" class="btn btn-ghost" id="quiz-exit-button"
            style="width:auto;padding:6px 14px;margin:0 0 10px">← Chiqish (keyin davom ettirish)</button>`;
}

function wireQuizExit() {
  document.getElementById("quiz-exit-button")?.addEventListener(
    "click",
    guarded(async () => {
      const confirmed = await askConfirm(
        "Test yakunlanmaydi — javoblaringiz saqlanadi va «Jarayondagi» testlardan davom ettirasiz. " +
          "Vaqt to'xtamaydi: tugasa, test o'zi yakunlanadi. Chiqasizmi?"
      );
      if (!confirmed || !quizState || quizState.finished) return;
      clearTimeout(quizState.saveTimerId);
      quizState.saveTimerId = null;
      await saveAnswersNow();
      clearInterval(quizTimerId);
      quizState = null; // fonda saqlash va taymer to'xtaydi
      showToast("💾 Javoblar saqlandi — testni keyin davom ettirasiz");
      await loadHome();
    })
  );
}

async function finishQuiz() {
  if (quizState.finished) return;
  quizState.finished = true;

  clearInterval(quizTimerId);
  clearTimeout(quizState.saveTimerId);
  quizState.saveTimerId = null; // yakunlash muvaffaqiyatsiz bo'lsa, saqlash keyin ham ishlashi uchun

  try {
    const result = await api(`/api/attempts/${quizState.attemptId}/finish`, {
      method: "POST",
      body: { answers: quizState.answers },
    });

    clearLocalAnswers(quizState.attemptId);
    renderQuizResult(result);
  } catch (error) {
    // Yakunlash o'tmasa (internet uzilgan bo'lsa), o'quvchi qaytib urinishi
    // kerak — shuning uchun "yakunlandi" belgisini orqaga qaytaramiz.
    quizState.finished = false;
    quizTimerId = setInterval(() => guarded(updateQuizTimer)(), 1000);
    throw error;
  }
}

/*
  Ilova yopilayotganda yoki fonga o'tayotganda javoblarni oxirgi marta
  yuboramiz. Telegram'da Mini App'ni pastga surib yopish eng ko'p uchraydigan
  holat — aynan shu paytda saqlanmagan javoblar yo'qolib ketardi.
*/
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveAnswersNow({ keepalive: true });
});

window.addEventListener("pagehide", () => saveAnswersNow({ keepalive: true }));

function renderQuizResult(result) {
  // Natija (ball, foiz, nechta savolga javob berilgani) hozir ko'rsatilmaydi — test
  // yakunlangach "Yakunlangan testlar" bo'limida ochiladi (qarang: renderMyAttemptReview).
  const title = result?.test_title ? `«${escapeHtml(result.test_title)}»` : "";

  showPage(`
    <div class="finish-hero">
      <svg class="finish-check" viewBox="0 0 96 96" aria-hidden="true">
        <circle class="finish-check-ring" cx="48" cy="48" r="42" />
        <path class="finish-check-mark" d="M30 50 l12 12 l24 -26" />
      </svg>
      <h2>Test yakunlandi!</h2>
      ${title ? `<p class="subtitle" style="margin:0">${title}</p>` : ""}
    </div>
    <div class="card" style="cursor:default">
      <div class="card-body">
        <p style="margin:0">✅ Javoblaringiz qabul qilindi va o'qituvchingizga yuborildi.</p>
        <p class="subtitle" style="margin:8px 0 0">📊 Natijangiz (ball, daraja, har savol tahlili) test yakunlangach
          <b>Yakunlangan testlar</b> bo'limida ochiladi.</p>
      </div>
    </div>
    <button class="btn" id="my-tests-button">📋 Mening testlarim</button>
    <button class="btn btn-ghost" id="home-button">🏠 Bosh sahifa</button>
  `);

  launchConfetti();
  telegram?.HapticFeedback?.notificationOccurred?.("success");
  document.getElementById("my-tests-button").addEventListener("click", guarded(renderStudentHome));
  document.getElementById("home-button").addEventListener("click", loadHome);
}

// Yengil konfetti: 28 ta rangli bo'lakcha 2.6 s tushadi va o'zi o'chadi (harakatsiz rejimda — yo'q)
function launchConfetti() {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const layer = document.createElement("div");
  layer.className = "confetti-layer";
  const colors = ["#00c853", "#a8f063", "#0b1f2a", "#f59e0b", "#ef4444", "#00a844"];
  layer.innerHTML = Array.from({ length: 28 }, (_, index) => {
    const left = Math.round(Math.random() * 100);
    const delay = (Math.random() * 0.5).toFixed(2);
    const duration = (1.8 + Math.random() * 0.9).toFixed(2);
    const drift = Math.round(Math.random() * 80 - 40);
    return `<i style="left:${left}%;background:${colors[index % colors.length]};animation-delay:${delay}s;animation-duration:${duration}s;--drift:${drift}px"></i>`;
  }).join("");
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 3200);
}

/* ---------- 4) O'qituvchi oqimi ---------- */

async function enterTeacherArea() {
  // Serverdan qayta so'raymiz: agar internet uzilgan bo'lsa, "ro'yxatdan o'ting"
  // degan ekranni ko'rsatib yubormaslik uchun. Ro'yxatdan o'tgan o'qituvchidan
  // hech qachon qayta ism-familiya so'ralmaydi.
  // Bosh sahifada allaqachon bilingan bo'lsa — qayta so'ramaymiz (darhol kirish)
  if (homeSnapshot && homeSnapshot.is_teacher) {
    isTeacher = true;
    await renderTeacherDashboard();
    return;
  }

  const me = await api("/api/me");
  isTeacher = Boolean(me.is_teacher);

  if (isTeacher) {
    await renderTeacherDashboard();
  } else {
    renderTeacherRegister();
  }
}

function renderTeacherRegister() {
  showPage(`
    <button class="back-button" data-action="home">←</button>
    <h2>O'qituvchi sifatida ro'yxatdan o'tish</h2>
    <p class="subtitle">
      Alohida login/parol kerak emas — Telegram orqali kim ekaningiz allaqachon aniq.
      Faqat ism-familiyangizni kiriting (natijalar va hisobotlarda shu ko'rinadi).
    </p>
    <input class="input" id="first-name-input" placeholder="Ism" />
    <input class="input" id="last-name-input" placeholder="Familiya" />
    <button class="btn" id="submit-register-button">✅ Ro'yxatdan o'tish</button>
  `);

  document.querySelector('[data-action="home"]').addEventListener("click", () => loadHome());
  document.getElementById("submit-register-button").addEventListener("click", guarded(submitTeacherRegister));
}

async function submitTeacherRegister() {
  const firstName = document.getElementById("first-name-input").value.trim();
  const lastName = document.getElementById("last-name-input").value.trim();

  await api("/api/teacher/register", { method: "POST", body: { first_name: firstName, last_name: lastName } });
  isTeacher = true;
  await renderTeacherDashboard();
}

/*
  Referal: o'qituvchi havolasini tarqatadi. Havola orqali kelgan yangi odam
  @sukhrobmath kanaliga obuna bo'lib, o'qituvchi bo'lib ro'yxatdan o'tsa —
  havola egasiga token (server beradi, bot xabar qiladi).
*/
function referralCardHtml(referral) {
  return `
    <div class="card tone-peach" style="cursor:default">
      <div class="card-body" style="width:100%">
        <div class="row-between"><span class="card-title-row"><span class="card-title-icon">🤝</span>Do'stlarni taklif qiling</span><b style="font-size:18px">+${referral.reward} token</b></div>
        <p>Havolangiz orqali kelgan har bir yangi odam kanalga obuna bo'lib, o'qituvchi sifatida ro'yxatdan o'tsa — sizga ${referral.reward} token.</p>
        <p class="subtitle" style="margin:6px 0 0">👥 Taklif qilinganlar: <b>${referral.invited}</b> · ✅ O'qituvchi bo'ldi: <b>${referral.joined}</b> · 🎫 Olingan: <b>${referral.earned}</b> token</p>
        ${
          referral.link
            ? `<div class="contact-actions" style="margin-top:10px">
                 <button class="btn" id="referral-share-button">📤 Ulashish</button>
                 <button class="btn btn-ghost" id="referral-copy-button">📋 Nusxalash</button>
               </div>`
            : `<p class="subtitle" style="margin:8px 0 0">Havola hozir tayyor emas — birozdan keyin qayta oching.</p>`
        }
      </div>
    </div>`;
}

function shareReferral(referral) {
  const text = "📚 Chittak: test yarating, natijalarni avtomatik oling. Havola orqali kiring 👇";
  openExternalLink(`https://t.me/share/url?url=${encodeURIComponent(referral.link)}&text=${encodeURIComponent(text)}`);
}

function fetchTeacherDashboardData() {
  return Promise.all([api("/api/me"), api("/api/teacher/stats"), api("/api/teacher/tests")]);
}

async function renderTeacherDashboard() {
  testForClass = null;
  try {
    await renderWithCache(
      "teacher-dashboard",
      fetchTeacherDashboardData,
      (data) => drawTeacherDashboard(...data),
      "#new-test-button"
    );
  } catch (error) {
    isTeacher = false;
    throw error;
  }
}

// "Ulug'bek Sultonmurodov" -> "US" (avatar doirasi uchun)
function initialsOf(fullName) {
  const letters = String(fullName || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]);
  return (letters.join("") || "?").toUpperCase();
}

// Telegram profil rasmi; rasm yo'q yoki ochilmasa — ism-familiya bosh harflari ("US")
function heroAvatarHtml(me) {
  const initials = escapeHtml(initialsOf(me.full_name));
  const photo = me.photo_url || telegram?.initDataUnsafe?.user?.photo_url;
  if (!photo) return `<div class="hero-avatar">${initials}</div>`;
  return `<div class="hero-avatar has-photo"><img src="${escapeHtml(photo)}" alt=""
            onerror="this.parentElement.classList.remove('has-photo');this.replaceWith(document.createTextNode(this.dataset.initials))"
            data-initials="${initials}" /></div>`;
}

// Chittak Pro afzalliklari — bosh sahifadagi kartada va xarid oynasida bir xil
function proPerksHtml(essayPrice) {
  return `
    <ul class="pro-perks">
      <li><span>♾️</span><span><b>Cheksiz tekshiruv</b> — natijalar uchun token yechilmaydi</span></li>
      <li><span>🤖</span><span><b>Claude AI esse tekshiruvi</b> — faqat Pro'da, har esse ${formatNumber(essayPrice)} so'm</span></li>
      <li><span>⭐</span><span><b>Pro belgisi</b> — o'quvchilar testingizda ko'radi</span></li>
    </ul>`;
}

// Bosh sahifadagi Chittak Pro kartasi: faol bo'lsa — muddati, bo'lmasa — taklif (afzalliklar va "Pro olish")
function proCardHtml(stats) {
  const perks = proPerksHtml(stats.pro_essay_price || 500);
  if (stats.subscription_active) {
    return `
    <div class="card pro-card" style="cursor:default">
      <div class="card-body" style="width:100%">
        <div class="row-between"><span class="card-title-row"><span class="card-title-icon">⭐</span>Chittak Pro faol</span>
          <span class="badge badge-green">${subscriptionUntilText(stats.subscription_until)} gacha</span></div>
        ${perks}
        <p class="subtitle" style="margin:0 0 8px">Token: <b>${formatNumber(stats.credits)} ta</b> (Pro tugagach ishlatiladi)</p>
        <button class="btn" id="buy-credit-button">⭐ Pro'ni uzaytirish yoki token olish</button>
      </div>
    </div>`;
  }
  return `
    <div class="card pro-card is-offer" style="cursor:default">
      <div class="card-body" style="width:100%">
        <div class="row-between"><span class="card-title-row"><span class="card-title-icon">⭐</span>Chittak Pro</span>
          <span class="pro-badge">PRO</span></div>
        <p style="margin:6px 0 0">Ko'proq imkoniyat — kamroq tashvish:</p>
        ${perks}
        <button class="btn btn-sun" id="buy-pro-button">⭐ Chittak Pro olish</button>
        <div class="row-between" style="margin-top:10px;gap:8px">
          <span class="subtitle" style="margin:0">🎫 Token: <b>${formatNumber(stats.credits)} ta</b> · 1 natija = 1 token</span>
          <button class="btn btn-ghost" id="buy-credit-button" style="width:auto;margin:0;padding:8px 12px">Token olish</button>
        </div>
      </div>
    </div>`;
}

function drawTeacherDashboard(me, stats, tests) {
  // "←" — kelgan joyiga (odatda bosh sahifa)
  showPage(`
    ${pageHeader("Testlar")}
    <section class="hero-card">
      <div class="hero-brand"><img src="/img/chittak-icon.png" alt="">Chittak</div>
      <div class="hero-top">
        ${heroAvatarHtml(me)}
        <div class="hero-who">
          <div class="hero-hello">Salom, ${escapeHtml((me.full_name || "").split(" ")[0] || "ustoz")}!</div>
          <div class="hero-chips">
            <span class="hero-chip is-sun">O'qituvchi</span>
            ${stats.subscription_active ? `<span class="hero-chip is-pro">⭐ Pro</span>` : ""}
            <span class="hero-chip">ID ${me.tg_id}</span>
          </div>
        </div>
        <button class="hero-edit" id="edit-name-button" type="button" aria-label="Ismni o'zgartirish">✏️</button>
      </div>
      <div class="hero-stats">
        <div class="hero-stat"><b>${stats.tests}</b><small>testlar</small></div>
        <div class="hero-stat"><b>${stats.students}</b><small>o'quvchilar</small></div>
        <div class="hero-stat"><b>${stats.avg}%</b><small>o'rtacha</small></div>
        <div class="hero-stat is-sun"><b>${stats.max}%</b><small>eng yuqori</small></div>
      </div>
      <button class="btn btn-sun" id="new-test-button" type="button">＋ Yangi test yaratish</button>
    </section>
    <div class="card tone-peach" style="cursor:default">
      <div class="card-body" style="width:100%">
        <div class="row-between">
          <span class="card-title-row"><span class="card-title-icon">💳</span>Pul hisobi</span>
          <b>${formatNumber(stats.balance || 0)} so'm</b>
        </div>
        <p>${
          stats.payment_providers?.length
            ? `O'quvchilar Payme yoki Click orqali to'laydi — pul balansingizga tushadi${
                stats.commission_percent ? ` (platforma ulushi ${stats.commission_percent}%)` : ""
              }, so'ng uni kartangizga yechib olasiz.`
            : "Pullik test hozircha mavjud emas — Payme/Click to'lov tizimi ulanmoqda."
        }</p>
        <p class="subtitle" style="margin:4px 0 8px">${
          stats.card ? `Pul yechish kartasi: <b>${escapeHtml(stats.card.number)}</b>` : "Pul yechish uchun karta kiritilmagan."
        }</p>
        <p class="subtitle" style="margin:0 0 8px">Chittak Pro'da bepul testning AI esse tekshiruvi (har esse — ${formatNumber(
          stats.pro_essay_price || 500
        )} so'm) shu hisobdan to'lanadi.</p>
        <div class="contact-actions">
          ${stats.payment_providers?.length ? `<button class="btn btn-ghost" id="topup-button">➕ To'ldirish</button>` : ""}
          ${stats.balance > 0 ? `<button class="btn" id="withdraw-button">💸 Yechish</button>` : ""}
          <button class="btn btn-ghost" id="card-settings-button">${stats.card ? "✏️ Karta" : "+ Karta qo'shish"}</button>
          ${
            stats.pending_payments
              ? `<button class="btn" id="test-payments-button">🧾 Eski cheklar (${stats.pending_payments})</button>`
              : ""
          }
        </div>
      </div>
    </div>
    ${proCardHtml(stats)}
    ${stats.referral ? referralCardHtml(stats.referral) : ""}
  `);

  wireTeacherChrome("tests");
  document.getElementById("edit-name-button").addEventListener(
    "click",
    guarded(() => renderEditName(me, renderTeacherDashboard))
  );
  document.getElementById("withdraw-button")?.addEventListener("click", guarded(renderWithdrawalForm));
  document.getElementById("topup-button")?.addEventListener("click", () => openBalanceTopUpSheet(stats.payment_providers));
  document.getElementById("test-payments-button")?.addEventListener("click", guarded(renderTestPaymentsPage));
  document.getElementById("card-settings-button").addEventListener("click", () => openCardSettingsSheet(renderTeacherDashboard));
  // Pro'si faol o'qituvchi uchun oyna Pro tabida ochiladi (uzaytirish uchun)
  document
    .getElementById("buy-credit-button")
    .addEventListener("click", guarded(() => renderCreditPurchaseForm(stats.subscription_active ? "subscription" : "tokens")));
  document.getElementById("buy-pro-button")?.addEventListener("click", guarded(() => renderCreditPurchaseForm("subscription")));
  document.getElementById("referral-share-button")?.addEventListener("click", () => shareReferral(stats.referral));
  document.getElementById("referral-copy-button")?.addEventListener(
    "click",
    () => copyToClipboard(stats.referral.link, "📋 Havola nusxalandi")
  );
  document.getElementById("new-test-button").addEventListener("click", () => renderNewTestKindChoice());
  maybeGuide("teacher-home");
}

// «Testlar» bo'limi (pastki menyu): jarayondagi va yopilgan testlar. Natijalar — test ichida.
async function renderTeacherTests() {
  testForClass = null;
  await renderWithCache("teacher-tests", () => api("/api/teacher/tests"), drawTeacherTests, "#teacher-test-list");
}

function drawTeacherTests(tests) {
  showPage(`
    ${pageHeader("Testlar")}
    <div class="tabs">
      <button class="tab ${teacherTestsTab === "active" ? "active" : ""}" data-tab="active">Jarayondagi testlar</button>
      <button class="tab ${teacherTestsTab === "closed" ? "active" : ""}" data-tab="closed">Yopilgan testlar</button>
    </div>
    <div id="teacher-test-list"></div>
  `);
  wireTeacherChrome("list");

  // Tab almashganda faqat ro'yxat qayta chiziladi — testlar allaqachon yuklangan
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      if (teacherTestsTab === tab.dataset.tab) return;
      teacherTestsTab = tab.dataset.tab;
      document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item === tab));
      renderTeacherTestList(tests);
    });
  });

  renderTeacherTestList(tests);
}

/*
  O'qituvchining kartasi — pullik test pullari shu kartaga to'g'ridan-to'g'ri
  o'tkaziladi (platforma pulni ushlamaydi, token ishlatilmaydi).
*/
// Pul hisobini to'ldirish (Payme/Click): summa tanlanadi, to'lov sahifasi ochiladi — to'lov o'tgach balansga qo'shiladi
function openBalanceTopUpSheet(providers) {
  const presets = [10000, 20000, 50000, 100000];
  const { sheet, close } = openSheet(`
    <div class="broadcast-sheet">
      <div class="broadcast-icon">💰</div>
      <h3>Hisobni to'ldirish</h3>
      <p class="subtitle">Chittak Pro'dagi AI esse tekshiruvi shu hisobdan to'lanadi</p>
      <div class="row-between" style="gap:6px;flex-wrap:wrap;margin:0 0 10px">
        ${presets.map((value) => `<button type="button" class="btn btn-ghost" data-topup="${value}" style="flex:1;min-width:70px;margin:0;padding:8px 4px">${formatNumber(value)}</button>`).join("")}
      </div>
      <input class="input" id="topup-amount" inputmode="numeric" placeholder="Summa: 5 000 — 2 000 000 so'm" value="20000" />
      ${(providers || [])
        .map((provider) => `<button class="btn" data-topup-pay="${provider}" style="margin-top:10px">${provider === "click" ? "🔵 Click" : "🅿️ Payme"} orqali to'lash</button>`)
        .join("")}
      <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
    </div>`);
  const input = sheet.querySelector("#topup-amount");
  sheet.querySelectorAll("[data-topup]").forEach((button) => button.addEventListener("click", () => (input.value = button.dataset.topup)));
  sheet.querySelectorAll("[data-topup-pay]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        const amount = Number(String(input.value).replace(/\D/g, ""));
        if (!amount || amount < 5000 || amount > 2000000) throw new Error("Summa 5 000 dan 2 000 000 so'mgacha bo'lsin");
        const order = await api("/api/teacher/balance/topup", { method: "POST", body: { amount, provider: button.dataset.topupPay } });
        close();
        openExternalLink(order.checkout_url);
        showToast("💳 To'lov sahifasi ochildi — to'lov o'tgach summa hisobingizga qo'shiladi va botga xabar keladi");
      })
    )
  );
}

async function openCardSettingsSheet(onSaved) {
  const current = await api("/api/teacher/card");
  const formatCard = (value) => value.replace(/\D/g, "").slice(0, 16).replace(/(\d{4})(?=\d)/g, "$1 ");
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">💳 Karta raqamingiz</h3>
    <p class="subtitle" style="margin:0 0 10px">Pullik testda o'quvchilar pulni shu kartaga o'tkazib, chek yuboradi. Siz botda tasdiqlaysiz.</p>
    <label class="field-label" style="margin:0">Karta raqami
      <input class="input" id="card-number-input" inputmode="numeric" autocomplete="cc-number" maxlength="19"
             placeholder="8600 1234 5678 9012" value="${escapeHtml(formatCard(current.card_number))}" style="margin:4px 0 0;letter-spacing:1px" /></label>
    <label class="field-label">Karta egasi (ism familiya)
      <input class="input" id="card-holder-input" maxlength="100" placeholder="Ali Valiyev"
             value="${escapeHtml(current.card_holder)}" style="margin:4px 0 0" /></label>
    <label class="field-label">Amal qilish muddati
      <input class="input" id="card-expiry-input" inputmode="numeric" autocomplete="cc-exp" maxlength="5"
             placeholder="OO/YY" value="${escapeHtml(current.card_expiry || "")}" style="margin:4px 0 0;width:120px" /></label>
    <p class="subtitle" style="margin:6px 0 0;font-size:12px">O'quvchilarga faqat karta raqami va ism-familiya ko'rinadi.</p>
    <button class="btn" id="card-save-button" style="margin-top:12px">💾 Saqlash</button>
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);
  const numberInput = sheet.querySelector("#card-number-input");
  numberInput.addEventListener("input", () => {
    numberInput.value = formatCard(numberInput.value);
  });
  const expiryInput = sheet.querySelector("#card-expiry-input");
  expiryInput.addEventListener("input", () => {
    const digits = expiryInput.value.replace(/\D/g, "").slice(0, 4);
    expiryInput.value = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
  });
  sheet.querySelector("#card-save-button").addEventListener(
    "click",
    guarded(async () => {
      const cardNumber = numberInput.value.replace(/\D/g, "");
      const cardHolder = sheet.querySelector("#card-holder-input").value.trim();
      if (cardNumber.length !== 16) throw new Error("Karta raqami 16 ta raqam bo'lishi kerak");
      if (cardHolder.length < 3) throw new Error("Karta egasining ism-familiyasini kiriting");
      const cardExpiry = expiryInput.value.trim();
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(cardExpiry)) throw new Error("Amal qilish muddatini OO/YY ko'rinishida kiriting (masalan 08/28)");
      await api("/api/teacher/card", {
        method: "PUT",
        body: { card_number: cardNumber, card_holder: cardHolder, card_expiry: cardExpiry },
      });
      close();
      showToast("✅ Karta saqlandi");
      await onSaved?.();
    })
  );
}

/*
  O'quvchilar yuborgan cheklar. Asosan o'qituvchi chekni botda ko'rib, o'sha
  yerda ✅/❌ bosadi — bu sahifa zaxira yo'l (xabar o'tkazib yuborilgan bo'lsa).
*/
async function renderTestPaymentsPage() {
  const data = await api("/api/teacher/test-payments");
  const statusBadge = (status) =>
    status === "paid"
      ? `<span class="badge badge-green">✅ Ruxsat berilgan</span>`
      : `<span class="badge badge-gray">❌ Ruxsat yo'q</span>`;

  // Har bir so'rov — bitta konteyner: o'quvchi profili, chek rasmi (o'zi ochiladi) va ruxsat tugmalari
  const pendingCards =
    data.pending
      .map(
        (item) => `
          <div class="card payment-request" style="cursor:default" data-payment-id="${item.id}" data-student="${escapeHtml(item.student)}">
            <div class="card-body" style="width:100%">
              <div class="payment-student">
                ${memberAvatarHtml({ name: item.student, photo_url: item.photo_url }, 46)}
                <div style="min-width:0;flex:1">
                  <b>${escapeHtml(item.student)}</b>
                  <p class="subtitle" style="margin:0">${item.username ? `@${escapeHtml(item.username)} · ` : ""}${formatDateTime(item.created_at)}</p>
                </div>
                <b style="white-space:nowrap">${formatNumber(item.amount)} so'm</b>
              </div>
              <p class="subtitle" style="margin:8px 0">📝 «${escapeHtml(item.test_title)}» (kod: ${escapeHtml(item.test_code)})</p>
              <div class="payment-receipt">
                <img data-receipt-image alt="Chek" hidden />
                <p class="subtitle" data-receipt-status style="margin:0">${item.has_receipt ? "⏳ Chek yuklanmoqda…" : "Chek yo'q"}</p>
              </div>
              <div class="contact-actions" style="margin-top:10px">
                <button class="btn" data-action="approve">✅ Ruxsat berish</button>
                <button class="btn btn-ghost" data-action="reject">❌ Ruxsat yo'q</button>
              </div>
            </div>
          </div>`
      )
      .join("") || `<p class="subtitle">Ruxsat kutayotgan o'quvchi yo'q ✨</p>`;

  const recentRows = data.recent
    .map(
      (item) => `
        <div class="list-row">
          <div><b>${escapeHtml(item.student)}</b><p class="subtitle" style="margin:2px 0 0">«${escapeHtml(item.test_title)}» · ${formatNumber(item.amount)} so'm</p></div>
          ${statusBadge(item.status)}
        </div>`
    )
    .join("");

  showPage(`
    <button class="back-button" data-action="dashboard">←</button>
    <h2>🧾 Ruxsat so'rovlari</h2>
    <p class="subtitle" style="margin-top:-6px">Chekni ko'ring va kartangizga pul tushganini tekshiring. "Ruxsat berish" bosilsa, o'sha o'quvchi testga kira oladi va unga botda xabar boradi.</p>
    <h3>Kutmoqda (${data.pending.length})</h3>
    ${pendingCards}
    ${recentRows ? `<h3>Oxirgi to'lovlar</h3>${recentRows}` : ""}
  `);

  document.querySelector('[data-action="dashboard"]').addEventListener("click", guarded(renderTeacherDashboard));
  document.querySelectorAll("[data-payment-id]").forEach((card) => {
    const paymentId = card.dataset.paymentId;
    const name = card.dataset.student;
    const image = card.querySelector("[data-receipt-image]");
    const status = card.querySelector("[data-receipt-status]");

    // Chek darhol ochiladi — o'qituvchi alohida tugma bosmaydi
    if (status.textContent.includes("yuklanmoqda")) {
      fetchProtectedImage(`/api/teacher/test-payments/${paymentId}/receipt`)
        .then((url) => {
          image.src = url;
          image.hidden = false;
          status.hidden = true;
        })
        .catch(() => {
          status.textContent = "Chekni yuklab bo'lmadi — botdagi xabarda ko'ring";
        });
    }
    // Bosilsa — to'liq o'lchamda
    image.addEventListener("click", () => openSheet(`<img src="${image.src}" alt="Chek" style="width:100%;border-radius:10px" />
      <button class="btn btn-ghost" data-sheet-close style="margin-top:10px">Yopish</button>`));

    card.querySelector('[data-action="approve"]').addEventListener(
      "click",
      guarded(async () => {
        if (!(await askConfirm(`Kartangizga pul tushganini tekshirdingizmi? ${name} testga kira oladi.`))) return;
        await api(`/api/teacher/test-payments/${paymentId}/approve`, { method: "POST", body: {} });
        showToast(`✅ Ruxsat berildi — ${name} testga kira oladi`);
        await renderTestPaymentsPage();
      })
    );
    card.querySelector('[data-action="reject"]').addEventListener(
      "click",
      guarded(async () => {
        if (!(await askConfirm(`${name}ga ruxsat berilmasinmi? Unga botda xabar boradi.`))) return;
        await api(`/api/teacher/test-payments/${paymentId}/reject`, { method: "POST", body: {} });
        showToast("❌ Ruxsat berilmadi");
        await renderTestPaymentsPage();
      })
    );
  });
}

function renderTeacherTestList(tests) {
  const container = document.getElementById("teacher-test-list");
  if (!container) return;

  const visibleTests = tests.filter((test) => (teacherTestsTab === "closed" ? test.status === "closed" : test.status !== "closed"));

  container.innerHTML =
    visibleTests
      .map(
        (test) => `
          <div class="card card-entrance test-card${test.status === "closed" ? " is-closed" : ""}" data-test-id="${test.id}">
            <div class="test-card-head">
              <span class="test-card-badges">${testBadges(test)}</span>
              ${copyCodeChip(test.code)}
            </div>
            <h3 class="test-card-title">${escapeHtml(test.title)}</h3>
            <small class="test-card-meta">${escapeHtml(test.subject)} · ${test.count} savol · ${formatDateTime(test.created_at)}</small>
            <div class="test-card-foot">
              <span><b>${test.students || 0}</b> ta natija</span>
              ${deleteButton("data-delete-test", test.id)}
            </div>
          </div>`
      )
      .join("") ||
    `<p class="subtitle">${teacherTestsTab === "closed" ? "Yopilgan testlar yo'q" : "Hali testlar yo'q"}</p>`;

  container.querySelectorAll("[data-test-id]").forEach((card) => {
    card.addEventListener("click", guarded(() => renderTestDetail(Number(card.dataset.testId))));
  });

  container.querySelectorAll("[data-delete-test]").forEach((button) => {
    button.addEventListener(
      "click",
      guarded(async (event) => {
        event.stopPropagation(); // kartaning o'zi ochilib ketmasin
        const testId = Number(button.dataset.deleteTest);
        const test = tests.find((item) => item.id === testId);

        const results = test.students ? ` Unda ${test.students} ta o'quvchi natijasi bor.` : "";
        if (!(await askConfirm(`"${test.title}" testi o'chirilsinmi?${results}`))) {
          return;
        }

        await api(`/api/teacher/tests/${testId}`, { method: "DELETE" });
        showToast("🗑 Test o'chirildi");
        await renderTeacherTests();
      })
    );
  });
}

async function renderWithdrawalForm() {
  const [balanceInfo, history] = await Promise.all([
    api("/api/teacher/balance"),
    api("/api/teacher/withdrawal-requests"),
  ]);

  const statusLabels = { pending: "⏳ Kutilmoqda", approved: "✅ To'landi", rejected: "❌ Rad etildi" };
  const historyRows =
    history
      .map(
        (request) => `
          <div class="card row-between" style="cursor:default">
            <span>${formatNumber(request.amount)} so'm</span>
            <b>${statusLabels[request.status]}</b>
          </div>`
      )
      .join("") || "<p>Hali so'rovlar yo'q</p>";

  showPage(`
    <button class="back-button" data-action="dashboard">←</button>
    <h2>Pul yechish</h2>
    <div class="card" style="cursor:default">
      <div class="card-body">
        <h3>💸 Qanday ishlaydi</h3>
        <p>1. Qancha pul yechmoqchi ekaningizni va kartangiz raqamini kiriting.</p>
        <p>2. So'rov adminga yuboriladi.</p>
        <p>3. Admin pulni kartangizga o'tkazib, tasdiqlaydi — shunda balansingizdan yechiladi.</p>
      </div>
    </div>
    <p class="subtitle">Yechish mumkin bo'lgan balans: <b>${formatNumber(balanceInfo.balance)} so'm</b></p>
    <input class="input" id="withdrawal-amount-input" type="number" min="1000" step="1000" placeholder="Summa (so'm)" />
    <input class="input" id="withdrawal-card-input" placeholder="Karta raqamingiz (masalan 8600 1234 5678 9012)" />
    <button class="btn" id="submit-withdrawal-button">📨 So'rov yuborish</button>
    <h3>So'rovlar tarixi</h3>
    ${historyRows}
    ${supportCardHtml("Pul yechish bo'yicha savol bo'lsa — yozing")}
  `);

  document.querySelector('[data-action="dashboard"]').addEventListener("click", guarded(renderTeacherDashboard));
  document.getElementById("submit-withdrawal-button").addEventListener(
    "click",
    guarded(async () => {
      const amount = Number(document.getElementById("withdrawal-amount-input").value) || 0;
      const cardNumber = document.getElementById("withdrawal-card-input").value.trim();

      if (amount <= 0) {
        showToast("To'g'ri summa kiriting");
        return;
      }
      if (cardNumber.length < 8) {
        showToast("Karta raqamini to'liq kiriting");
        return;
      }

      const confirmed = await askConfirm(
        `${formatNumber(amount)} so'm ${cardNumber} kartasiga yechib olinsinmi? Karta raqami to'g'riligini tekshiring.`
      );
      if (!confirmed) return;

      await api("/api/teacher/withdrawal-requests", { method: "POST", body: { amount, card_number: cardNumber } });
      showToast("✅ So'rov yuborildi, admin tasdiqlashini kuting");
      await renderWithdrawalForm();
    })
  );
}

// Obuna tugash sanasi: "12-dekabr 2026"
function subscriptionUntilText(isoString) {
  const date = parseUtc(isoString);
  return date ? `${date.getDate()}-${FEE_MONTH_NAMES[date.getMonth()].toLowerCase()} ${date.getFullYear()}` : "";
}

// Xarid nomi tarixda va tasdiqlashda: "50 ta token" yoki "3 oylik obuna"
const purchaseLabel = (purchase) =>
  purchase.kind === "broadcast"
    ? `📢 ${escapeHtml(purchase.label || "Test e'loni")}`
    : purchase.kind === "subscription"
      ? `⭐ Chittak Pro — ${purchase.months} oy`
      : `🎫 ${formatNumber(purchase.credits)} ta token`;

const planTitle = (months) => (months === 12 ? "1 yil" : `${months} oy`);

/*
  Token yoki oylik obuna sotib olish. O'qituvchi o'zi tanlaydi:
    • Token — 1 tekshiruv = 1 token (optom chegirma bilan);
    • Oylik obuna — muddat davomida tekshiruv cheksiz, token yechilmaydi.
  Ikkala tab bir sahifada turadi (almashtirganda qayta yuklanmaydi); pastdagi
  to'lov qismi (karta / Payme / Click) tanlangan narsani to'laydi.
*/
let purchaseTab = "tokens";
let purchasePlan = null;

async function renderCreditPurchaseForm(tab = purchaseTab) {
  purchaseTab = tab;
  const [balanceInfo, history] = await Promise.all([
    api("/api/teacher/balance"),
    api("/api/teacher/credit-purchases"),
  ]);
  const plans = balanceInfo.subscription_plans || [];
  if (!plans.some((plan) => plan.months === purchasePlan)) purchasePlan = plans[0]?.months ?? null;

  const tierRows = balanceInfo.credit_price_tiers
    .map((tier) => {
      const range = tier.to ? `${tier.from}-${tier.to} ta` : `${tier.from}+ ta`;
      return `<p>${range} token: ${formatNumber(tier.price_per_credit)} so'm/token</p>`;
    })
    .join("");

  // Uzoq muddatli obuna 1 oylikka nisbatan qancha arzon — admin qo'ygan narxlardan hisoblanadi
  const monthly = plans.find((plan) => plan.months === 1)?.price;
  const planCards = plans
    .map((plan) => {
      const perMonth = Math.round(plan.price / plan.months);
      const saving = monthly && plan.months > 1 ? Math.round((1 - perMonth / monthly) * 100) : 0;
      return `
        <button type="button" class="plan-card${plan.months === purchasePlan ? " selected" : ""}" data-plan-months="${plan.months}">
          <span class="plan-radio" aria-hidden="true"></span>
          <span class="plan-card-main">
            <b>${planTitle(plan.months)}</b>
            <small>${plan.months > 1 ? `oyiga ${formatNumber(perMonth)} so'm · ` : ""}${plan.days} kun Pro</small>
          </span>
          ${saving > 0 ? `<span class="plan-save">−${saving}%</span>` : ""}
          <span class="plan-card-price">${formatNumber(plan.price)} so'm</span>
        </button>`;
    })
    .join("");

  const statusLabels = {
    pending: "⏳ Tekshirilmoqda",
    paid: "✅ Qabul qilindi",
    cancelled: "❌ Rad etildi",
    failed: "⚠️ Chek yetib bormadi",
  };
  const methodIcons = { card: "💳", payme: "🅿️", click: "🔵" };

  const historyRows =
    history
      .map(
        (purchase) => `
          <div class="card row-between" style="cursor:default">
            <span>${methodIcons[purchase.method] || ""} ${purchaseLabel(purchase)} (${formatNumber(purchase.amount)} so'm)</span>
            <b>${statusLabels[purchase.status] || purchase.status}</b>
          </div>`
      )
      .join("") || "<p>Hali buyurtmalar yo'q</p>";

  // Kutilayotgan karta to'lovi bo'lsa, yangisini yuborib bo'lmaydi (server ham to'xtatadi)
  const hasPendingCard = history.some((purchase) => purchase.method === "card" && purchase.status === "pending");

  // Karta orqali to'lash: kartaga o'tkazish -> chek yuklash -> admin tasdiqlaydi
  const cardSection = balanceInfo.card_enabled
    ? `
      <div class="card" style="cursor:default">
        <div class="card-body" style="width:100%">
          <h3>💳 Karta orqali</h3>
          ${
            hasPendingCard
              ? `<p>⏳ Oldingi to'lovingiz tekshirilmoqda. Admin tasdiqlagach, xaridingiz o'zi
                 kuchga kiradi va bot sizga xabar beradi.</p>`
              : `
                <p><b>1.</b> ${(balanceInfo.admin_cards || []).length > 1 ? "Quyidagi kartalardan biriga" : "Quyidagi kartaga"} <b id="card-amount">—</b> o'tkazing:</p>
                ${(balanceInfo.admin_cards || [balanceInfo.admin_card])
                  .map((card) => `<div style="margin:4px 0">${copyCodeChip(escapeHtml(card))}</div>`)
                  .join("")}
                <p style="margin-top:12px"><b>2.</b> To'lov chekining rasmini (skrinshot) tanlang:</p>
                <!-- Brauzerning o'z fayl tugmasi telefon tilida ("Выберите файл")
                     chiqadi — uni yashirib, o'rniga o'zimizning tugmani qo'yamiz -->
                <input id="receipt-input" type="file" accept="image/*" hidden />
                <label for="receipt-input" class="btn btn-ghost" id="receipt-label"
                       style="display:block;text-align:center;cursor:pointer">🧾 Chek rasmini tanlash</label>
                <img id="receipt-preview" alt="" hidden
                     style="max-width:100%;max-height:220px;border-radius:10px;margin:6px 0;display:block" />
                <p style="margin-top:8px"><b>3.</b> Yuboring — admin tekshirgach, xaridingiz o'zi kuchga kiradi.</p>
                <button class="btn" id="send-receipt-button">📤 Chekni yuborish</button>`
          }
        </div>
      </div>`
    : "";

  // Avtomatik to'lov: karta ma'lumoti faqat to'lov tizimi sahifasida kiritiladi,
  // to'lov o'tishi bilan xarid o'zi kuchga kiradi
  const paymeSection = [
    balanceInfo.payme_enabled
      ? `<button class="btn ${balanceInfo.card_enabled ? "btn-ghost" : ""}" data-pay-provider="payme">🅿️ Payme orqali to'lash</button>`
      : "",
    balanceInfo.click_enabled
      ? `<button class="btn ${balanceInfo.card_enabled || balanceInfo.payme_enabled ? "btn-ghost" : ""}" data-pay-provider="click">🔵 Click orqali to'lash</button>`
      : "",
  ].join("");

  const noMethods =
    !balanceInfo.card_enabled && !balanceInfo.payme_enabled && !balanceInfo.click_enabled
      ? `<div class="card" style="cursor:default"><div class="card-body">
           <p>To'lov usullari hali sozlanmagan. Chittak Pro yoki token olish uchun admin bilan bog'laning.</p>
         </div></div>`
      : "";

  const status = balanceInfo.subscription_active
    ? `⭐ Chittak Pro faol: <b>${subscriptionUntilText(balanceInfo.subscription_until)} gacha</b> · Token: <b>${formatNumber(balanceInfo.credits)} ta</b>`
    : `Token: <b>${formatNumber(balanceInfo.credits)} ta</b> · Chittak Pro yo'q`;

  showPage(`
    <button class="back-button" data-action="dashboard">←</button>
    <h2>Chittak Pro yoki token</h2>
    <p class="subtitle">${status}</p>

    <div class="purchase-tabs" role="tablist">
      <button type="button" role="tab" class="purchase-tab${tab === "tokens" ? " active" : ""}" data-purchase-tab="tokens">🎫 Token</button>
      <button type="button" role="tab" class="purchase-tab${tab === "subscription" ? " active" : ""}" data-purchase-tab="subscription">⭐ Chittak Pro</button>
    </div>

    <section data-purchase-panel="tokens" ${tab === "tokens" ? "" : "hidden"}>
      <p class="subtitle">1 tekshiruv = 1 token. Necha dona sotib olmoqchisiz?</p>
      <input class="input" id="credit-count-input" type="text" inputmode="numeric" autocomplete="off"
             placeholder="Token miqdori" value="50" />
      <p class="subtitle" id="credit-price-line">Jami narx: <b id="credit-price-preview">—</b></p>
      <div class="card" style="cursor:default">
        <div class="card-body">
          <h3>Narxlash tizimi</h3>
          ${tierRows}
        </div>
      </div>
    </section>

    <section data-purchase-panel="subscription" ${tab === "subscription" ? "" : "hidden"}>
      ${
        plans.length
          ? `${proPerksHtml(balanceInfo.pro_essay_price || 500)}
             <p class="subtitle">${
               balanceInfo.subscription_active ? "Yangi muddat hozirgi Pro'ning qolgan kunlariga qo'shiladi." : "Muddatni tanlang:"
             }</p>
             <div class="plan-grid">${planCards}</div>`
          : `<div class="card" style="cursor:default"><div class="card-body">
               <p>Chittak Pro hozircha sotilmayapti. Hozircha token sotib olishingiz mumkin.</p>
             </div></div>`
      }
    </section>

    <div id="purchase-pay" ${tab === "subscription" && !plans.length ? "hidden" : ""}>
      <p class="section-label" style="margin-top:18px">TO'LOV — <span id="purchase-summary">—</span></p>
      ${cardSection}
      ${paymeSection}
      ${noMethods}
    </div>

    <h3>Buyurtmalar tarixi</h3>
    ${historyRows}
    ${supportCardHtml("To'lov, token yoki obuna bo'yicha muammo bo'lsa — yozing")}
  `);

  document.querySelector('[data-action="dashboard"]').addEventListener("click", guarded(renderTeacherDashboard));

  const creditInput = document.getElementById("credit-count-input");
  const pricePreview = document.getElementById("credit-price-preview");
  const cardAmount = document.getElementById("card-amount");
  const summary = document.getElementById("purchase-summary");

  /*
    Yashirin promo kod: shu maydonga yoziladi. Hech qanday tugma yoki belgi
    chiqmaydi — yozuv promo kodga o'xshasa (harf qatnashsa yoki 7+ xonali son)
    va 5 soniya hech narsa yozilmasa, kod jimgina tekshiriladi. To'g'ri bo'lsa —
    token tushadi; noto'g'ri bo'lsa — hech narsa ko'rinmaydi.
  */
  const PROMO_IDLE_MS = 5000;
  const looksLikePromo = (value) => /[a-z]/i.test(value) || value.replace(/\s/g, "").length >= 7;
  let promoTimer = null;
  let lastTriedCode = "";
  const tryPromoSilently = async () => {
    const code = creditInput.value.trim();
    if (!looksLikePromo(code) || code === lastTriedCode || !creditInput.isConnected) return;
    lastTriedCode = code;
    try {
      const result = await api("/api/teacher/promo", { method: "POST", body: { code } });
      telegram?.HapticFeedback?.notificationOccurred?.("success");
      showToast(`🎉 +${formatNumber(result.credits_added)} token! Hozir: ${formatNumber(result.credits)} ta`);
      await renderCreditPurchaseForm();
    } catch (_) {
      /* noto'g'ri kod — jim; hech qanday ishora berilmaydi */
    }
  };
  creditInput.addEventListener("input", () => {
    clearTimeout(promoTimer);
    if (looksLikePromo(creditInput.value)) promoTimer = setTimeout(tryPromoSilently, PROMO_IDLE_MS);
  });

  // Narx sahifadagi jadval bo'yicha DARHOL hisoblanadi (har harfda serverga so'rov
  // ketmaydi). Server baribir buyurtmada narxni o'zi qayta hisoblaydi.
  const priceFor = (credits) => {
    const tier =
      balanceInfo.credit_price_tiers.find((item) => credits >= item.from && (item.to === null || credits <= item.to)) ||
      balanceInfo.credit_price_tiers[0];
    return credits * tier.price_per_credit;
  };

  const readCredits = () => {
    const credits = Number(creditInput.value) || 0;
    if (credits < 1) throw new Error("Token sonini kiriting");
    if (credits > 100000) throw new Error("Bir martada eng ko'pi 100 000 ta token");
    return credits;
  };

  // Hozir nima to'lanayapti: tanlangan tab bo'yicha token soni yoki obuna muddati
  const currentOrder = () => {
    if (purchaseTab === "subscription") {
      const plan = plans.find((item) => item.months === purchasePlan);
      if (!plan) throw new Error("Pro muddatini tanlang");
      return { body: { months: plan.months }, amount: plan.price, label: `Chittak Pro — ${planTitle(plan.months)}` };
    }
    const credits = readCredits();
    return { body: { credits }, amount: priceFor(credits), label: `${formatNumber(credits)} ta token` };
  };

  // Narx va kartaga o'tkaziladigan summa — admin chekni aynan shu summa bilan solishtiradi
  const updateAmounts = () => {
    const credits = Number(creditInput.value) || 0;
    pricePreview.textContent =
      credits < 1 ? "—" : credits > 100000 ? "bir martada eng ko'pi 100 000 ta" : `${formatNumber(priceFor(credits))} so'm`;
    let text = "—";
    try {
      const order = currentOrder();
      text = `${formatNumber(order.amount)} so'm`;
      summary.textContent = `${order.label}, ${text}`;
    } catch (_) {
      summary.textContent = "—";
    }
    if (cardAmount) cardAmount.textContent = text;
  };

  creditInput.addEventListener("input", updateAmounts);
  updateAmounts();

  document.querySelectorAll("[data-purchase-tab]").forEach((button) =>
    button.addEventListener("click", () => {
      purchaseTab = button.dataset.purchaseTab;
      document.querySelectorAll("[data-purchase-tab]").forEach((item) => item.classList.toggle("active", item === button));
      document.querySelectorAll("[data-purchase-panel]").forEach((panel) => {
        panel.hidden = panel.dataset.purchasePanel !== purchaseTab;
      });
      document.getElementById("purchase-pay").hidden = purchaseTab === "subscription" && !plans.length;
      updateAmounts();
    })
  );

  document.querySelectorAll("[data-plan-months]").forEach((card) =>
    card.addEventListener("click", () => {
      purchasePlan = Number(card.dataset.planMonths);
      document.querySelectorAll("[data-plan-months]").forEach((item) => item.classList.toggle("selected", item === card));
      updateAmounts();
    })
  );

  // --- Karta orqali ---
  const receiptInput = document.getElementById("receipt-input");
  const receiptPreview = document.getElementById("receipt-preview");
  let receiptData = null;

  receiptInput?.addEventListener(
    "change",
    guarded(async () => {
      const file = receiptInput.files?.[0];
      receiptData = null;
      receiptPreview.hidden = true;
      if (!file) return;

      if (!file.type.startsWith("image/")) {
        receiptInput.value = "";
        throw new Error("Chek rasm bo'lishi kerak (skrinshot yoki foto)");
      }

      receiptData = await compressImage(file);
      receiptPreview.src = receiptData;
      receiptPreview.hidden = false;
      document.getElementById("receipt-label").textContent = "🔄 Boshqa rasm tanlash";
    })
  );

  document.getElementById("send-receipt-button")?.addEventListener(
    "click",
    guarded(async () => {
      const order = currentOrder();
      if (!receiptData) throw new Error("Avval chek rasmini tanlang");
      if (!(await askConfirm(`${order.label} (${formatNumber(order.amount)} so'm) uchun chek yuborilsinmi?`))) return;

      const button = document.getElementById("send-receipt-button");
      button.disabled = true;
      button.textContent = "⏳ Yuborilmoqda...";

      try {
        await api("/api/teacher/card-topups", {
          method: "POST",
          body: { ...order.body, receipt_base64: receiptData },
        });
      } catch (error) {
        button.disabled = false;
        button.textContent = "📤 Chekni yuborish";
        throw error;
      }

      showToast("✅ Chek yuborildi. Admin tasdiqlagach, xaridingiz o'zi kuchga kiradi");
      await renderCreditPurchaseForm();
    })
  );

  // --- Payme / Click orqali ---
  document.querySelectorAll("[data-pay-provider]").forEach((button) => {
    button.addEventListener(
      "click",
      guarded(async () => {
        const order = currentOrder();
        const purchase = await api("/api/teacher/credit-purchases", {
          method: "POST",
          body: { ...order.body, provider: button.dataset.payProvider },
        });
        openExternalLink(purchase.checkout_url);
        showToast("💳 To'lov sahifasi ochildi — to'lov o'tishi bilan xaridingiz o'zi kuchga kiradi");
      })
    );
  });
}

/*
  Rasmni yuborishdan oldin kichraytiradi.

  Telefon kamerasidagi surat 4-8 MB bo'ladi — sekin internetda yuborish uzoq
  cho'ziladi va server chegarasidan oshib ketishi mumkin. Chekni o'qish uchun
  1600 piksel yetarli; JPEG ko'rinishida u odatda 200-500 KB bo'ladi.
*/
async function compressImage(file, maxSide = 1600, quality = 0.85) {
  const readAsDataUrl = () =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Rasm o'qilmadi"));
      reader.readAsDataURL(file);
    });

  const original = await readAsDataUrl();

  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Rasm ochilmadi"));
      element.src = original;
    });

    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);

    return canvas.toDataURL("image/jpeg", quality);
  } catch (_) {
    // Kichraytirib bo'lmasa (eski brauzer), asl rasmning o'zi yuboriladi
    return original;
  }
}

const SUBJECTS = [
  "Matematika",
  "Fizika",
  "Kimyo",
  "Biologiya",
  "Ona tili va adabiyot",
  "Ingliz tili",
  "Rus tili",
  "Tarix",
  "Geografiya",
  "Informatika",
  "Huquq",
  "Boshqa fan",
];

// Test turiga qarab fanlar ro'yxati
// DTM testi: 3 ta majburiy fan va o'qituvchi tanlaydigan 2 ta asosiy fan
const DTM_SUBJECT = "DTM testi";
const DTM_MAIN_SUBJECTS = [
  "Matematika", "Fizika", "Kimyo", "Biologiya", "Ona tili va adabiyot", "Ingliz tili", "Rus tili",
  "Nemis tili", "Fransuz tili", "Tarix", "Geografiya", "Huquq", "Informatika", "Ijodiy imtihon",
];

function dtmSubjectOptions() {
  return `<option value="">— tanlang —</option>${DTM_MAIN_SUBJECTS.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")}`;
}

function dtmSectionsText(first, second) {
  return [
    "Ona tili (majburiy): 1-10",
    "Matematika (majburiy): 11-20",
    "O'zbekiston tarixi (majburiy): 21-30",
    `${first || "1-asosiy fan"}: 31-60`,
    `${second || "2-asosiy fan"}: 61-90`,
  ].join("\n");
}

// DTM ballari o'zbekcha yoziladi: 86,8
function dtmNumber(value) {
  return value == null ? "—" : String(value).replace(".", ",");
}

const DTM_CERT_HINT =
  "Sertifikati bor fanning bloki ishlanmaydi: majburiy fanda — 10 dan 10, asosiy fanda — foiz ko'rsatkichi bo'yicha " +
  "(Milliy sertifikat: ball ÷ 65 × 100, ko'pi bilan 100 %; chet tili: C1 va B2 — 100 %, B1 — 75 %).";

// DTM natijasi: har blok uchun sertifikat — titulda belgilangani, shu testga kiritilgani yoki yo'q
function dtmCertificatesHtml(dtm) {
  const option = (value, label, selected) =>
    `<option value="${value}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const rows = dtm.blocks.map((block) => {
    const current = block.override?.kind || "auto";
    const value = block.override?.value || "";
    const auto = option("auto", "Yo'q — javoblari hisoblanadi", current === "auto" || current === "none");
    const sheetValue = block.override?.sheet_value;
    const sheetText = sheetValue ? (block.override.sheet_kind === "ms" ? `${sheetValue.replace(".", ",")} ball` : sheetValue) : null;
    const claimedText = block.mandatory
      ? `Titulda ${sheetText ? sheetText : "«Ha»"} — 10 dan 10`
      : sheetText
          ? `Titulda: ${sheetText}`
          : "Titulda «Ha» — bali kiritilmagan";
    const claimed = current === "claimed" ? [option("claimed", claimedText, true)] : [];
    const choices = block.mandatory
      ? [option("cert", "Sertifikati bor — 10 dan 10", current === "cert")]
      : [
          option("ms", "Milliy sertifikat (ball)", current === "ms"),
          ...dtm.levels.map((level) => option(`lang:${level}`, `Chet tili sertifikati — ${level}`, current === "lang" && value === level)),
        ];
    return `
      <div class="dtm-cert-row" data-index="${block.index}" style="padding:8px 0;border-bottom:1px solid var(--color-border)">
        <div class="row-between" style="gap:8px">
          <b>${escapeHtml(block.name)}</b>
          <span>${dtmNumber(block.ball)} / ${dtmNumber(block.max)}${block.certificate ? " 🎓" : ""}</span>
        </div>
        ${
          block.missing
            ? `<p class="subtitle" style="margin:4px 0 0;font-size:12px;color:#d97706">⚠️ Titulda «Ha» bo'yalgan, lekin sertifikat bali yo'q —
                 bu yerda kiriting yoki «Yo'q» ni tanlang.</p>`
            : ""
        }
        <div class="row-between" style="gap:8px;margin-top:6px">
          <select class="input" data-cert-kind style="margin:0;flex:1;min-width:0">${[...claimed, auto, ...choices].join("")}</select>
          <input class="input" data-cert-ball type="text" inputmode="decimal" placeholder="57.90"
                 value="${current === "ms" ? escapeHtml(value) : ""}" style="margin:0;width:92px;${current === "ms" ? "" : "display:none"}" />
        </div>
      </div>`;
  });
  return `
    <p class="section-label" style="margin-top:6px">🎓 SERTIFIKATLAR</p>
    <div class="panel">
      <p class="subtitle" style="margin:0 0 4px;font-size:12px">${DTM_CERT_HINT}</p>
      ${rows.join("")}
      <p style="margin:10px 0 0">DTM bali: <b>${dtmNumber(dtm.dtm_ball)}</b></p>
      <button class="btn" id="dtm-cert-save" style="margin-top:10px">💾 Sertifikatlarni saqlash</button>
    </div>`;
}

function bindDtmCertificates(testId, attemptId) {
  document.querySelectorAll(".dtm-cert-row").forEach((row) => {
    const select = row.querySelector("[data-cert-kind]");
    const ball = row.querySelector("[data-cert-ball]");
    select.addEventListener("change", () => {
      ball.style.display = select.value === "ms" ? "" : "none";
      if (select.value === "ms") ball.focus();
    });
  });
  document.getElementById("dtm-cert-save").addEventListener(
    "click",
    guarded(async () => {
      const blocks = Array.from(document.querySelectorAll(".dtm-cert-row")).map((row) => {
        const index = Number(row.dataset.index);
        const choice = row.querySelector("[data-cert-kind]").value;
        if (choice.startsWith("lang:")) return { index, kind: "lang", value: choice.slice(5) };
        if (choice === "ms") {
          const value = row.querySelector("[data-cert-ball]").value.trim();
          if (!value) throw new Error("Milliy sertifikat balini kiriting (masalan 57.90)");
          return { index, kind: "ms", value };
        }
        return { index, kind: choice };
      });
      await api(`/api/teacher/tests/${testId}/students/${attemptId}/certificates`, { method: "PUT", body: { blocks } });
      showToast("🎓 Sertifikatlar saqlandi — DTM bali qayta hisoblandi");
      await renderStudentDetail(testId, attemptId);
    })
  );
}

// Natijalar jadvali ustunlari: "1-majburiy fan / Ona tili", "1-asosiy fan / Fizika"
function dtmSectionTitle(name, index) {
  const subject = name.replace(" (majburiy)", "");
  if (index < 3) return `${index + 1}-majburiy fan<br>${escapeHtml(subject)}`;
  const kind = `${index - 2}-asosiy fan`;
  return subject === kind ? kind : `${kind}<br>${escapeHtml(subject)}`;
}

const SUBJECTS_BY_TYPE = {
  rash: ["Tarix", "Matematika", "Kimyo", "Biologiya", "Huquq", "Fizika", "Ona tili va adabiyot"],
  boshlangich: SUBJECTS, // barcha fanlar
  dtm: [DTM_SUBJECT], // fanlar qat'iy: 3 ta majburiy + o'qituvchi tanlaydigan 2 ta asosiy fan
};

// Milliy sertifikatda har bir fanning o'z tuzilishi bor. U BITTA joyda —
// serverdagi backend/subjects.py — va sahifaga window.SUBJECTS_CONFIG bo'lib keladi
// (savollar soni, A–F savollar, yozma savollar, vaqt, klaviatura, bo'limlar).
const SUBJECT_PRESETS = Object.fromEntries(
  Object.entries(window.SUBJECTS_CONFIG || {}).map(([name, config]) => [
    name,
    {
      testCount: config.tests,
      options: config.options || {},
      textCount: config.written,
      textParts: config.parts,
      partOverrides: config.part_overrides || {},
      fixedParts: config.fixed_parts || {},
      essay: config.essay || 0,
      duration: config.duration,
      keyboard: config.keyboard,
      sections: config.sections || [],
      note: config.note,
    },
  ])
);

// "1-10, 36-38" → [1..10, 36, 37, 38]
function rangesToNumbers(ranges) {
  return String(ranges || "")
    .split(",")
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .flatMap((chunk) => {
      const [low, high] = chunk.split("-").map((value) => Number(value.trim()));
      return Array.from({ length: (high || low) - low + 1 }, (_, index) => low + index);
    });
}

// Fan shablonidagi bo'limlar → [{name, numbers}] ("qolgani" — boshqalarga kirmagan savollar)
function subjectSections(subject, numbers) {
  const sections = SUBJECT_PRESETS[subject]?.sections || [];
  const explicit = sections.filter((section) => section.ranges).flatMap((section) => rangesToNumbers(section.ranges));
  return sections.map((section) => ({
    name: section.name,
    numbers: section.ranges ? rangesToNumbers(section.ranges) : numbers.filter((number) => !explicit.includes(number)),
  }));
}

function sectionsToText(sections) {
  return sections.map((section) => `${section.name}: ${compressNumbers(section.numbers)}`).join("\n");
}

function subjectStructure(subject, typePreset) {
  const preset = SUBJECT_PRESETS[subject] || {};
  return {
    testCount: preset.testCount ?? typePreset.testCount,
    textCount: preset.textCount ?? typePreset.textCount,
    textParts: preset.textParts ?? typePreset.textParts,
    partOverrides: preset.partOverrides || {},
    fixedParts: preset.fixedParts || {},
    options: preset.options || {},
    duration: preset.duration,
    keyboard: preset.keyboard || "math",
    note: preset.note || "",
  };
}

// Test turlari. Ikkalasi ham "javoblar kaliti" usulida ishlaydi (savol matni
// o'qituvchining kanalida bo'ladi), farqi — standart savollar tuzilishida.
// Offline test tituli — ko'pi bilan 120 savol (titul savollar soniga qarab kichrayadi/kattalashadi)
const OFFLINE_MAX_QUESTIONS = 120;
const OFFLINE_MAX_OPTIONS = 6; // titulda bir qatorga 6 ta doiracha (A–F) sig'adi

const TEST_TYPES = {
  rash: {
    label: "Rash test",
    testCount: 35,
    optionCount: 4,
    textCount: 10,
    textParts: 2, // har bir yozma savol a va b qismlardan iborat
    duration: 150,
    allowText: true,
    hint: "Milliy sertifikat uslubida: 35 ta variantli + 10 ta yozma (a, b) savol, 150 daqiqa.",
  },
  boshlangich: {
    label: "Oddiy test",
    testCount: 30,
    optionCount: 4,
    textCount: 0,
    textParts: 1,
    duration: 60,
    allowText: false,
    hint: "Oddiy test: barcha savollar variantli (A/B/C/D). Natija — to'g'ri javoblar soni va foiz.",
  },
  dtm: {
    label: "DTM test",
    testCount: 90,
    optionCount: 4,
    textCount: 0,
    textParts: 1,
    duration: 180,
    allowText: false,
    hint: "Oliygohga kirish testi: 90 ta savol — majburiy fanlar 1–30, asosiy fanlar 31–60 va 61–90; 180 daqiqa. Natija DTM bali bilan.",
  },
};

/*
  Test yaratish 1-qadam: o'quvchilardan pul olinadimi? Tanlov formaning ichida
  emas — alohida so'raladi va formaning tepasida yozilib turadi.
  draft — "O'zgartirish" bosilganda formada kiritilganlar saqlanib qoladi.
*/
// Click/Payme ulangan bo'lsa pul platformaga (balansga) tushadi, aks holda — o'qituvchi kartasiga
function paidTestHint() {
  return homeSnapshot?.payment_providers?.length
    ? `O'quvchilar Click/Payme orqali to'laydi — ${
        homeSnapshot.author_percent != null ? `har to'lovning ${homeSnapshot.author_percent}% ` : "pul "
      }balansingizga tushadi, botda /pul bilan yechasiz`
    : "O'quvchilar to'lab ishlaydi — pul to'g'ridan-to'g'ri kartangizga tushadi";
}

function renderNewTestKindChoice(draft = {}, testType = "rash") {
  showPage(`
    ${pageHeader("Yangi test")}
    <h3 style="margin:4px 0 4px">O'quvchilardan test uchun pul olasizmi?</h3>
    <p class="subtitle" style="margin:0 0 14px">Keyin ham o'zgartirish mumkin.</p>
    ${roleCard("kind-paid", "💰", "PULLIK TEST", paidTestHint())}
    ${roleCard("kind-free", "🆓", "BEPUL TEST", "O'quvchilar bepul ishlaydi — har bir natija uchun sizdan 1 token")}
  `);
  wireTeacherChrome("create");
  document.querySelector('[data-action="kind-paid"]').addEventListener("click", () =>
    renderNewTestForm(testType, { ...draft, paid: true })
  );
  document.querySelector('[data-action="kind-free"]').addEventListener("click", () =>
    renderNewTestForm(testType, { ...draft, paid: false })
  );
}

function renderNewTestForm(testType, draft = {}) {
  const type = TEST_TYPES[testType] ? testType : "rash";
  const preset = TEST_TYPES[type];

  const selectOption = (value, label, selected) =>
    `<option value="${value}" ${selected === value ? "selected" : ""}>${label}</option>`;

  const typeSubjects = SUBJECTS_BY_TYPE[type] || SUBJECTS;
  const subject = typeSubjects.includes(draft.subject) ? draft.subject : typeSubjects[0];
  const isDtm = type === "dtm";
  const subjectOptions = typeSubjects.map((item) => selectOption(item, item, subject)).join("");

  // Offline test — mock emas: o'qituvchi savollar sonini o'zi kiritadi, hammasi A/B/C/D, yozmasiz
  // (titul ixcham chiqadi — savollar soniga qarab bitta A4 ga 2–3 ta)
  const offline = draft.enrollment === "closed" && !draft.paid;
  /*
    Rash testda Milliy sertifikat formati — TANLOV (onlayn ham, oflayn ham):
      • yoqilsa — fan bo'yicha MS tuzilishi (masalan Matematika: 35 test, 33–35 — A–F, 10 ta yozma a/b);
      • o'chiq bo'lsa — savollar, variantlar va yozmalar sonini o'qituvchi o'zi kiritadi.
    Ikkala holatda ham natija Rasch modeli bilan hisoblanadi.
    Oflaynda faqat yozma savolli fanlarda: yozma javob tituldagi katakka qo'lda yoziladi,
    skaner uni rasm qilib saqlaydi, o'qituvchi baholaydi.
  */
  const msAvailable = type === "rash" && (!offline || (SUBJECT_PRESETS[subject]?.textCount || 0) > 0);
  const msFormat = msAvailable && Boolean(draft.msFormat);
  // 45. Esse: "none" (essesiz mock), "teacher" yoki "ai"; "" — hali tanlanmagan (saqlashda so'raladi).
  // AI — faqat onlayn (oflaynda esse qog'ozda yoziladi)
  const essayMode = offline && draft.essayMode === "ai" ? "" : draft.essayMode || "";
  const ownRashFormat = type === "rash" && !msFormat;
  const structure = msFormat
    ? subjectStructure(subject, preset)
    : offline
      ? { ...preset, testCount: subject === DTM_SUBJECT ? 90 : "", optionCount: 4, textCount: 0, textParts: 1, partOverrides: {}, fixedParts: {}, options: {}, note: "" }
      : ownRashFormat
        ? { ...preset, testCount: "", optionCount: 4, textCount: 0, textParts: 1, partOverrides: {}, fixedParts: {}, options: {}, note: "" }
        : isDtm
          ? subjectStructure(subject, preset)
          : { ...preset, options: {}, note: "" };
  // Kalitdagi yozma javoblar ham fanga mos klaviatura bilan kiritiladi
  answerKeyboard = SUBJECT_PRESETS[subject]?.keyboard || "math";

  const header = `
    ${pageHeader("Yangi test")}
    ${
      testForClass
        ? `<div class="notice is-info" style="margin:0 0 10px">🏫 Oflayn (titulli) test «${escapeHtml(testForClass.name)}» sinfiga avtomatik biriktiriladi.</div>`
        : ""
    }

    <div class="test-kind-banner ${draft.paid ? "is-paid" : "is-free"}">
      <div style="min-width:0">
        <b>${draft.paid ? "💰 Pullik test" : "🆓 Bepul test"}</b>
        <p class="subtitle" style="margin:2px 0 0">${
          draft.paid
            ? paidTestHint()
            : "O'quvchilar bepul ishlaydi — har natija uchun 1 token"
        }</p>
      </div>
      <button type="button" class="share-pill" id="change-kind-button">O'zgartirish</button>
    </div>
    <div id="price-toggle" data-value="${draft.paid ? "paid" : "free"}" hidden></div>
    <div id="price-wrapper" style="display:${draft.paid ? "block" : "none"};margin:0 0 14px">
      <label class="field-label" for="field-price" style="margin-top:0">Narxi (so'm)</label>
      <input class="input" id="field-price" type="number" min="${PRICE_MIN}" max="${PRICE_MAX}" step="1000"
             value="${draft.price || ""}" placeholder="5 000 — 100 000" style="margin:0" />
      <!-- O'quvchilar pulni o'qituvchi kartasiga o'tkazadi (pastda /api/teacher/card dan to'ldiriladi) -->
      <div class="row-between" style="margin-top:8px;gap:10px">
        <span class="subtitle" id="price-card-summary" style="margin:0;min-width:0">💳 Tekshirilmoqda…</span>
        <button type="button" class="btn btn-ghost" id="price-card-button" style="width:auto;padding:6px 12px;margin:0">Karta</button>
      </div>
    </div>

    <input class="input" id="field-title" placeholder="Test nomini kiriting" value="${escapeHtml(draft.title || "")}" />

    <div>
      <label class="field-label" for="field-type">Test turi</label>
      <select class="input" id="field-type">
        ${Object.entries(TEST_TYPES)
          .map(([value, item]) => selectOption(value, item.label, type))
          .join("")}
      </select>
      <p class="subtitle" style="margin:-6px 0 0">${
        msFormat
          ? offline
            ? "Offline, Milliy sertifikat formati: test savollari titulda bo'yaladi, yozma javoblar kataklarga yoziladi."
            : "Milliy sertifikat formati: savollar tuzilishi va vaqt tanlangan fan bo'yicha qo'yiladi. Natija Rasch bo'yicha."
          : offline && !isDtm
            ? `Offline: savollar va variantlar sonini o'zingiz kiritasiz (2–${OFFLINE_MAX_OPTIONS} variant). ${
                type === "rash" ? "Milliy sertifikat fanlari." : "Barcha fanlar."
              }`
            : ownRashFormat
              ? "O'z formatingiz: test savollari, variantlar va yozma savollar sonini o'zingiz kiritasiz. Natija Rasch modeli bilan (ball va daraja)."
              : preset.hint
      }</p>
    </div>

    <!-- DTM testida fan qat'iy (DTM testi) — fan o'rniga 2 ta asosiy fan tanlanadi -->
    <div ${isDtm ? "hidden" : ""}>
      <label class="field-label" for="field-subject">Fanni tanlang</label>
      <select class="input" id="field-subject">
        ${subjectOptions}
      </select>
    </div>
    <div id="dtm-main-subjects" ${isDtm ? "" : "hidden"}>
      <div class="row-between" style="gap:8px;align-items:flex-end">
        <div style="flex:1;min-width:0">
          <label class="field-label" for="dtm-first-subject">1-asosiy fan (31–60)</label>
          <select class="input" id="dtm-first-subject">${dtmSubjectOptions()}</select>
        </div>
        <div style="flex:1;min-width:0">
          <label class="field-label" for="dtm-second-subject">2-asosiy fan (61–90)</label>
          <select class="input" id="dtm-second-subject">${dtmSubjectOptions()}</select>
        </div>
      </div>
    </div>
    <p class="subtitle" id="subject-note" style="margin:-6px 0 0">${isDtm ? "" : structure.note}</p>
    <div class="setting-card" id="ms-format-card" style="margin-top:10px;${msAvailable ? "" : "display:none"}">
      <label class="setting-row">
        <input type="checkbox" id="field-ms-format" ${msFormat ? "checked" : ""} />
        <span>
          <b>📝 Milliy sertifikat formati${offline ? " (yozma javoblar bilan)" : ""}</b>
          <p class="subtitle" style="margin:4px 0 0">${
            offline
              ? `1–35 test (33–35 — A–F) va yozma savollar. O'quvchi yozma javobni tituldagi katakka qo'lda yozadi,
                 skaner uni rasm qilib saqlaydi, siz rasmga qarab ✓ yoki ✗ qo'yasiz. Natija Rasch bo'yicha.`
              : `Yoqilsa — savollar soni, variantlar (masalan 33–35 — A–F), yozma savollar (a, b) va vaqt
                 fan bo'yicha avtomatik qo'yiladi. O'chiq bo'lsa — formatni o'zingiz tuzasiz. Ikkalasida ham natija Rasch bo'yicha.`
          }</p>
        </span>
      </label>
    </div>
    <div class="setting-card" id="essay-card" style="margin-top:10px;${SUBJECT_PRESETS[subject]?.essay && msFormat ? "" : "display:none"}">
      <p class="field-label" style="margin:0 0 6px">45. Esse — bittasini tanlang</p>
      <label class="setting-row">
        <input type="radio" name="essay-mode" value="none" ${essayMode === "none" ? "checked" : ""} />
        <span>
          <b>🚫 Essesiz (mock test)</b>
          <p class="subtitle" style="margin:4px 0 0">Faqat 1–44 savollar. Natija — Rasch balli.</p>
        </span>
      </label>
      <label class="setting-row" style="margin-top:10px">
        <input type="radio" name="essay-mode" value="teacher" ${essayMode === "teacher" ? "checked" : ""} />
        <span>
          <b>📝 Esse (o'qituvchi baholaydi)</b>
          <p class="subtitle" style="margin:4px 0 0">${
            offline
              ? "O'quvchilar esseni qog'ozda yozadi. Siz har biriga"
              : "O'quvchi esseni ilovada yozadi. Siz natijalarda o'qib,"
          } 0–${SUBJECT_PRESETS[subject]?.essay || 24} ball qo'yasiz — natijada 0–75 ga o'giriladi.</p>
        </span>
      </label>
      ${
        offline
          ? ""
          : `<label class="setting-row" style="margin-top:10px">
        <input type="radio" name="essay-mode" value="ai" ${essayMode === "ai" ? "checked" : ""} />
        <span>
          <b>🤖 AI orqali tekshirish</b> <span class="pro-badge">PRO</span>
          <p class="subtitle" style="margin:4px 0 0">O'quvchi testni topshirishi bilan AI esseni o'qib, ballni
            o'zi qo'yadi va qisqa izoh yozadi — har birini tasdiqlab chiqish shart emas. Istalgan o'quvchining
            esse balini natijalarda o'zgartirishingiz mumkin.</p>
          <p class="subtitle" id="essay-ai-pro-note" style="margin:6px 0 0;color:#b45309;display:none">⭐ Faqat Chittak Pro'da
            ishlaydi — bosh sahifadagi «Chittak Pro» kartasidan oling.</p>
        </span>
      </label>`
      }
      <div id="essay-topic-block" style="margin-top:10px;${essayMode === "teacher" || essayMode === "ai" ? "" : "display:none"}">
        <p class="field-label" style="margin:0 0 4px">Esse mavzusi <span style="color:#dc2626">*</span></p>
        <textarea class="input" id="field-essay-topic" maxlength="2000" rows="4" style="margin:0;resize:vertical;line-height:1.45"
               placeholder="Masalan: Kitob — bilim bulog'i (vaziyat matni va topshiriq shartlari bilan birga yozish mumkin)">${escapeHtml(draft.essayTopic || "")}</textarea>
        <p class="subtitle" style="margin:4px 0 0;font-size:12px">Majburiy. ${
          offline
            ? "Mavzu natijalarda esse yonida ko'rinadi — o'quvchilarga uni qog'ozda bering."
            : "Mavzu o'quvchiga test ichida, esse maydoni ustida ko'rinadi."
        }<span id="essay-topic-ai-note" style="${essayMode === "ai" ? "" : "display:none"}"> AI esseni shu mavzuga mosligi bo'yicha ham baholaydi.</span></p>
        ${
          offline
            ? ""
            : draft.paid
              ? `<p class="subtitle" id="essay-ai-warning" style="margin:8px 0 0;${essayMode === "ai" ? "" : "display:none"}">
          Pullik testda AI tekshiruvi bepul. AI ham xato qilishi mumkin — shubhali ballarni ko'rib chiqing.</p>`
              : `<div id="essay-ai-warning" style="margin:8px 0 0;${essayMode === "ai" ? "" : "display:none"}">
          <p class="subtitle" style="margin:0;color:#d97706">⚠️ <b>Pullik xizmat:</b> AI tekshirgan har bir esse uchun to'lanadi.
            Kim to'laydi?</p>
          <label class="setting-row" style="margin-top:6px">
            <input type="radio" name="essay-fee" value="teacher" ${draft.essayFee === "student" ? "" : "checked"} />
            <span><b>Men to'layman</b> — har esse 500 so'm (Pro chegirmasi)
              <p class="subtitle" style="margin:2px 0 0">Pul hisobingizdan (bosh sahifadagi «Pul hisobi») yechiladi.
                Mablag' yetmasa AI baholamaydi — esseni o'zingiz baholaysiz.</p></span>
          </label>
          <label class="setting-row" style="margin-top:6px">
            <input type="radio" name="essay-fee" value="student" ${draft.essayFee === "student" ? "checked" : ""} />
            <span><b>O'quvchi to'laydi</b>
              <p class="subtitle" style="margin:2px 0 0">Har bir o'quvchi testni boshlashdan oldin 1 000 so'mni
                Payme yoki Click orqali to'laydi.</p></span>
          </label>
          <p class="subtitle" style="margin:6px 0 0">AI ham xato qilishi mumkin — shubhali ballarni ko'rib chiqing.</p>
        </div>`
        }
      </div>
      <p class="subtitle" style="margin:10px 0 0;font-size:12px">Esseli testda umumiy ball =
        (1–44 savollar bo'yicha Rasch balli + esse bali) ÷ 2. Esse baholanguncha natijada faqat test qismi turadi.</p>
    </div>

    <p class="field-label" style="margin-top:14px">Testga qo'shilish turi</p>
    <div class="row-between" id="enrollment-toggle" data-value="${draft.enrollment || "open"}" style="gap:8px;margin-bottom:6px">
      <button type="button" class="btn ${draft.enrollment === "closed" ? "btn-ghost" : ""}" id="enrollment-open-button" style="flex:1">Online test</button>
      <button type="button" class="btn ${draft.enrollment === "closed" ? "" : "btn-ghost"}" id="enrollment-closed-button" style="flex:1">Offline test</button>
    </div>
    <p class="subtitle" id="enrollment-hint" style="margin-bottom:16px">
      ${
        draft.enrollment === "closed"
          ? "Ichki imtihon uchun: o'quvchilar titulga (javoblar varaqasiga) belgilaydi, natija skaner orqali tekshiriladi"
          : "O'quvchilar test kodini kiritib, testni ilovada ishlaydi"
      }
    </p>

    <!-- Offline (titulli) testda vaqt kerak emas — o'quvchilar sinfda qog'ozda ishlaydi -->
    <div style="display:${offline ? "none" : "block"}">
      <label class="field-label" for="field-start-time">Boshlanish vaqti (ixtiyoriy)</label>
      <input class="input" id="field-start-time" type="datetime-local" value="${offline ? "" : draft.startTime || ""}" />

      <label class="field-label" for="field-end-time">Tugash vaqti (ixtiyoriy)</label>
      <input class="input" id="field-end-time" type="datetime-local" value="${offline ? "" : draft.endTime || ""}" />

      <label class="field-label" for="field-duration">Davomiyligi (daqiqa)</label>
      <input class="input" id="field-duration" type="number" min="1"
             value="${draft.duration ?? (offline || ownRashFormat ? 60 : structure.duration || preset.duration)}" />
    </div>
  `;

  const channelSettings = `
    <h3 style="margin-top:22px">Qo'shimcha sozlamalar</h3>
    <p class="subtitle" id="default-channels-note" style="margin:0 0 10px"></p>
    <div class="setting-card">
      <label class="setting-row">
        <input type="checkbox" id="field-require-channel" ${draft.channel ? "checked" : ""} />
        <span>
          <b>O'z kanalingizga ham majburiy obuna</b>
          <p class="subtitle" style="margin:4px 0 0">
            Yoqilsa, o'quvchi sizning kanalingiz yoki guruhingizga ham obuna bo'lmaguncha testni boshlay olmaydi.
          </p>
        </span>
      </label>
      <div id="channel-input-wrapper" style="display:${draft.channel ? "block" : "none"};margin-top:10px">
        <input class="input" id="field-channel" placeholder="@kanalingiz yoki -100… (guruh ID)" value="${escapeHtml(draft.channel || "")}" style="margin:0" />
        <p class="subtitle" style="margin:6px 0 0;color:var(--color-primary)">
          Avval botni shu kanal yoki guruhga <b>administrator</b> qilib qo'shing — saqlashda bot buni
          tekshiradi, admin bo'lmasa test saqlanmaydi.
        </p>
      </div>
    </div>
  `;

  const testCount = draft.testCount ?? structure.testCount;
  // Oflayn testda ham variantlar soni o'zgaradi: 2–6 (titul ustuniga 6 ta doiracha — A–F sig'adi)
  const optionCount = offline ? Math.min(OFFLINE_MAX_OPTIONS, Number(draft.optionCount) || 4) : draft.optionCount ?? preset.optionCount;
  const textCount = offline && !msFormat ? 0 : draft.textCount ?? structure.textCount;

  const questionsSection = `
    <div class="panel">
      <div class="row-between" style="gap:8px;align-items:flex-end">
        <div style="flex:1">
          <label class="field-label" for="field-test-count">${offline ? "Nechta test savoli?" : "Test savollari"}</label>
          <input class="input" id="field-test-count" type="number" min="0" max="${offline ? OFFLINE_MAX_QUESTIONS : 300}" value="${testCount}"
                 ${offline || ownRashFormat ? `placeholder="masalan 25"` : ""} style="margin:0" />
        </div>
        <div style="flex:1">
          <label class="field-label" for="field-option-count">Variantlar</label>
          <input class="input" id="field-option-count" type="number" min="2" max="${offline ? OFFLINE_MAX_OPTIONS : 8}"
                 value="${optionCount}" style="margin:0" />
        </div>
        <div style="flex:1;display:${preset.allowText && (!offline || msFormat) ? "block" : "none"}">
          <label class="field-label" for="field-text-count">Yozma</label>
          <input class="input" id="field-text-count" type="number" min="0" max="300" value="${textCount}" style="margin:0" />
        </div>
      </div>
      <div class="row-between" style="margin-top:10px">
        <span class="subtitle" style="margin:0" id="total-questions-hint"></span>
        <button class="btn btn-ghost" id="build-key-rows-button" style="width:auto;padding:8px 14px;margin:0">🔄 Yangilash</button>
      </div>
    </div>
    <div id="key-questions-container" data-default-parts="${structure.textParts}"
         data-part-overrides='${JSON.stringify(structure.partOverrides || {})}'
         data-fixed-parts='${JSON.stringify(structure.fixedParts || {})}'
         data-option-overrides='${JSON.stringify(structure.options)}'></div>
    <div class="panel" style="margin-top:12px;padding:10px 14px">
      <div class="row-between" style="gap:10px">
        <span style="min-width:0"><b>🧩 Bo'limlar:</b> <span id="geometry-summary"></span></span>
        <button class="btn btn-ghost" id="pick-geometry-button" style="width:auto;padding:6px 12px;margin:0">Belgilash</button>
      </div>
    </div>`;

  showPage(`
    ${header}
    ${questionsSection}
    ${offline ? "" : channelSettings}
    <div class="sticky-footer">
      <button class="btn" id="save-test-button" style="margin:0">Testni saqlash</button>
    </div>
  `);

  wireTeacherChrome("create");

  // Forma to'ldirila boshlansa — tasodifan chiqib ketishdan himoya yoqiladi
  // (sahifaning o'ziga ulanadi: #app boshqa sahifalarda ham qoladi)
  const formPage = appElement.querySelector(".page");
  formPage.addEventListener("input", markUnsaved);
  formPage.addEventListener("change", markUnsaved);

  const subjectSelect = document.getElementById("field-subject");

  // Milliy sertifikat formati yoqilsa/o'chirilsa — savollar (va vaqt) yangi format bo'yicha qaytadan chiziladi
  const rerenderWithFormat = (enabled) => {
    const carried = collectTestFormDraft();
    delete carried.testCount;
    delete carried.optionCount;
    delete carried.textCount;
    delete carried.answers;
    delete carried.duration;
    renderNewTestForm(type, { ...carried, msFormat: enabled });
  };
  document.getElementById("field-ms-format").addEventListener("change", (event) => rerenderWithFormat(event.target.checked));

  // Fan almashtirilganda, o'sha fandagi Milliy sertifikat tuzilishi qo'llanadi
  // Esse: bitta tanlov (radio); esse bo'lsa (o'qituvchi yoki AI) — mavzu maydoni, AI'da — "pullik xizmat" ham
  document.querySelectorAll('input[name="essay-mode"]').forEach((radio) =>
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      const withEssay = radio.value === "teacher" || radio.value === "ai";
      document.getElementById("essay-topic-block").style.display = withEssay ? "" : "none";
      document.getElementById("essay-topic-ai-note").style.display = radio.value === "ai" ? "" : "none";
      const warning = document.getElementById("essay-ai-warning");
      if (warning) warning.style.display = radio.value === "ai" ? "" : "none";
      if (withEssay) document.getElementById("field-essay-topic").focus();
    })
  );

  subjectSelect.addEventListener("change", () => {
    document.getElementById("essay-card").style.display =
      SUBJECT_PRESETS[subjectSelect.value]?.essay && msFormat ? "" : "none";
    // DTM testi — oflayn (titulli) testda ham savollar soni darhol 90 ta (titul shunga moslashadi)
    if (offline && subjectSelect.value === DTM_SUBJECT) {
      document.getElementById("field-test-count").value = 90;
      updateTotalHint();
      buildKeyQuestionRows();
      return;
    }
    if (offline) {
      // Milliy sertifikat formati faqat yozma savolli fanlarda; yoqilgan bo'lsa — yangi fan tuzilishi bilan
      const canMs = type === "rash" && (SUBJECT_PRESETS[subjectSelect.value]?.textCount || 0) > 0;
      document.getElementById("ms-format-card").style.display = canMs ? "" : "none";
      if (msFormat) rerenderWithFormat(canMs);
      return;
    }
    // O'z formatida savollar sonini o'qituvchi o'zi tuzgan — fan almashsa ham tegilmaydi
    if (type !== "rash" || !msFormat) return;

    const next = subjectStructure(subjectSelect.value, preset);
    const container = document.getElementById("key-questions-container");

    answerKeyboard = next.keyboard;
    if (next.duration) document.getElementById("field-duration").value = next.duration;
    document.getElementById("field-test-count").value = next.testCount;
    document.getElementById("field-text-count").value = next.textCount;
    container.dataset.defaultParts = next.textParts;
    container.dataset.partOverrides = JSON.stringify(next.partOverrides);
    container.dataset.fixedParts = JSON.stringify(next.fixedParts);
    container.dataset.optionOverrides = JSON.stringify(next.options);
    document.getElementById("subject-note").textContent = next.note;

    updateTotalHint();
    buildKeyQuestionRows(undefined, { resetOptions: true });
  });

  // Test turi o'zgartirilganda forma qaytadan chiziladi va savollar soni
  // yangi turning standartiga o'tadi. Nomi, fani kabi ma'lumotlar saqlanadi.
  document.getElementById("field-type").addEventListener("change", (event) => {
    const carried = collectTestFormDraft();
    delete carried.testCount;
    delete carried.optionCount;
    delete carried.textCount;
    delete carried.duration;
    delete carried.answers;
    renderNewTestForm(event.target.value, carried);
  });

  // "O'zgartirish" — tanlov ekraniga qaytadi, formada kiritilganlar saqlanadi
  document.getElementById("change-kind-button").addEventListener("click", () => {
    const carried = collectTestFormDraft();
    renderNewTestKindChoice(carried, document.getElementById("field-type").value);
  });

  // Pullik test: o'quvchilar Payme/Click orqali to'laydi — pul o'qituvchi balansiga tushadi; karta — pul yechish uchun
  const priceCardSummary = document.getElementById("price-card-summary");
  const priceCardButton = document.getElementById("price-card-button");
  const refreshPriceCard = async () => {
    const card = await api("/api/teacher/card").catch(() => null);
    if (!priceCardSummary.isConnected) return;
    newTestCanSell = Boolean(card?.payment_providers?.length);
    const share = card?.commission_percent ? ` (platforma ulushi ${card.commission_percent}%)` : "";
    priceCardSummary.innerHTML = newTestCanSell
      ? `💳 O'quvchilar Payme/Click orqali to'laydi — pul balansingizga tushadi${share}`
      : `⚠️ Pullik test hozircha mavjud emas — Payme/Click to'lov tizimi ulanmagan`;
    priceCardButton.textContent = card?.card_number ? "✏️ Yechish kartasi" : "+ Yechish kartasi";
    priceCardButton.classList.toggle("btn-ghost", true);
    // AI esse tekshiruvi — faqat Chittak Pro'da: Pro yo'q bo'lsa tanlov o'chiriladi (server ham rad etadi)
    const aiRadio = document.querySelector('input[name="essay-mode"][value="ai"]');
    if (aiRadio && card && !card.pro) {
      aiRadio.disabled = true;
      document.getElementById("essay-ai-pro-note").style.display = "";
      if (aiRadio.checked) {
        const byTeacher = document.querySelector('input[name="essay-mode"][value="teacher"]');
        byTeacher.checked = true;
        byTeacher.dispatchEvent(new Event("change"));
      }
    }
  };
  refreshPriceCard();
  priceCardButton.addEventListener("click", () => openCardSettingsSheet(refreshPriceCard));


  const enrollmentToggle = document.getElementById("enrollment-toggle");
  const enrollmentOpenButton = document.getElementById("enrollment-open-button");
  const enrollmentClosedButton = document.getElementById("enrollment-closed-button");
  const enrollmentHint = document.getElementById("enrollment-hint");

  function selectOpenEnrollment() {
    enrollmentToggle.dataset.value = "open";
    enrollmentOpenButton.classList.remove("btn-ghost");
    enrollmentClosedButton.classList.add("btn-ghost");
    enrollmentHint.textContent = "O'quvchilar test kodini kiritib, testni ilovada ishlaydi";
  }

  // Online ↔ offline almashganda savollar qismi qaytadan chiziladi (offline — mock emas, faqat A/B/C/D)
  const switchEnrollment = (value) => {
    const carried = collectTestFormDraft();
    delete carried.testCount;
    delete carried.optionCount;
    delete carried.textCount;
    delete carried.answers;
    delete carried.duration;
    renderNewTestForm(type, { ...carried, enrollment: value });
  };

  enrollmentOpenButton.addEventListener("click", () => {
    if (offline) switchEnrollment("open");
    else selectOpenEnrollment();
  });
  if (draft.paid) selectOpenEnrollment(); // pullik test faqat ochiq bo'ladi
  enrollmentClosedButton.addEventListener("click", () => {
    // Pullik test faqat ochiq bo'ladi — o'quvchi o'zi to'lab, o'zi ishlaydi.
    if (document.getElementById("price-toggle").dataset.value === "paid") {
      showToast("Pullik test faqat online bo'ladi");
      return;
    }
    if (!offline) {
      switchEnrollment("closed");
      return;
    }
    enrollmentToggle.dataset.value = "closed";
    enrollmentClosedButton.classList.remove("btn-ghost");
    enrollmentOpenButton.classList.add("btn-ghost");
    enrollmentHint.textContent = "Ichki imtihon uchun: o'quvchilar titulga (javoblar varaqasiga) belgilaydi, natija skaner orqali tekshiriladi";
  });

  const channelCheckbox = document.getElementById("field-require-channel");
  channelCheckbox?.addEventListener("change", () => {
    document.getElementById("channel-input-wrapper").style.display = channelCheckbox.checked ? "block" : "none";
  });

  // Adminlar kanali har bir testda majburiy — o'qituvchi buni oldindan bilsin
  api("/api/me")
    .then((me) => {
      const note = document.getElementById("default-channels-note");
      if (note && me.default_channels?.length) {
        note.innerHTML = `📢 Barcha testlarda majburiy obuna: <b>${me.default_channels.map(escapeHtml).join(", ")}</b>. Xohlasangiz, pastda o'z kanalingizni ham qo'shing.`;
      }
    })
    .catch(() => {});

  document.getElementById("save-test-button").addEventListener("click", guarded(saveNewTest));

  // Bo'limlar — fanning Milliy sertifikat bo'limlari (pasportdan). Test tuzilishi
  // shablonga mos bo'lsa, o'qituvchi hech narsa bosmaydi: server bo'limlarni o'zi
  // qo'llaydi (bu yerda faqat ko'rsatiladi). Ikki bo'limli fanda (Matematika) —
  // raqamlarni bosib belgilash oynasi, ko'p bo'limlida — matn muharriri.
  newTestSections = { text: "", picked: [], pickedName: "Geometriya", restName: "Algebra" };
  const geometrySummary = document.getElementById("geometry-summary");
  const geometryButton = document.getElementById("pick-geometry-button");
  const keyNumbers = () =>
    [...new Set(
      [...document.querySelectorAll("#key-questions-container .key-row")]
        .map((row) => parseInt(row.dataset.label, 10))
        .filter((number) => number > 0)
    )].sort((a, b) => a - b);
  const templateSections = () => {
    const preset = SUBJECT_PRESETS[subjectSelect.value];
    if (!preset?.sections?.length) return [];
    const numbers = keyNumbers();
    if (numbers.length !== preset.testCount + preset.textCount) return [];
    return subjectSections(subjectSelect.value, numbers);
  };
  const refreshGeometrySummary = () => {
    const template = templateSections();
    if (newTestSections.text) {
      geometrySummary.textContent = newTestSections.summary || compressNumbers(newTestSections.picked);
      geometryButton.textContent = "O'zgartirish";
    } else if (template.length && !newTestSections.cleared) {
      geometrySummary.textContent = `avtomatik ✅ (${template.map((section) => section.name).join(", ")})`;
      geometryButton.textContent = "O'zgartirish";
    } else {
      geometrySummary.textContent = "yo'q";
      geometryButton.textContent = "Belgilash";
    }
  };
  refreshGeometrySummary();
  subjectSelect.addEventListener("change", () => {
    newTestSections = { text: "", picked: [], pickedName: "Geometriya", restName: "Algebra" };
    refreshGeometrySummary();
  });

  // DTM: asosiy fanlar tanlansa — bo'limlar shu nomlar bilan ("Fizika: 31-60"), natijada ustun sarlavhasi bo'ladi
  const dtmBox = document.getElementById("dtm-main-subjects");
  const dtmFirst = document.getElementById("dtm-first-subject");
  const dtmSecond = document.getElementById("dtm-second-subject");
  const applyDtmSubjects = () => {
    if (subjectSelect.value !== DTM_SUBJECT) return;
    if (dtmFirst.value && dtmFirst.value === dtmSecond.value) {
      showToast("1- va 2-asosiy fan bir xil bo'lmasin");
      dtmSecond.value = "";
    }
    if (!dtmFirst.value && !dtmSecond.value) {
      newTestSections = { text: "", picked: [], pickedName: "Geometriya", restName: "Algebra" };
    } else {
      const text = dtmSectionsText(dtmFirst.value, dtmSecond.value);
      newTestSections = { text, multi: true, summary: text.split("\n").map((line) => line.split(":")[0]).join(", ") };
    }
    refreshGeometrySummary();
  };
  dtmFirst.addEventListener("change", applyDtmSubjects);
  dtmSecond.addEventListener("change", applyDtmSubjects);
  subjectSelect.addEventListener("change", () => {
    dtmBox.hidden = subjectSelect.value !== DTM_SUBJECT;
    dtmFirst.value = "";
    dtmSecond.value = "";
  });
  new MutationObserver(refreshGeometrySummary).observe(document.getElementById("key-questions-container"), { childList: true, subtree: true });
  geometryButton.addEventListener("click", () => {
    const numbers = keyNumbers();
    if (!numbers.length) {
      showToast("Avval savollar sonini kiriting");
      return;
    }
    const template = newTestSections.text || newTestSections.cleared ? [] : templateSections();
    const onSave = async (choice) => {
      // "Bo'limsiz" ataylab tanlansa — server shablonni ham qo'llamasligi uchun eslab qolinadi
      newTestSections = { ...choice, cleared: !choice.text };
      refreshGeometrySummary();
    };

    if (template.length > 2 || newTestSections.multi) {
      openSectionsTextSheet({
        text: newTestSections.text || sectionsToText(template),
        onSave: async (text) =>
          onSave({ text, multi: true, summary: text ? text.split("\n").map((line) => line.split(":")[0]).join(", ") : "" }),
      });
      return;
    }
    openNumberPicker({
      numbers,
      // Shablon bo'yicha oyna belgilangan holda ochiladi — o'qituvchi faqat farqini o'zgartiradi
      picked: (template.length === 2 ? template[1].numbers : newTestSections.picked).filter((number) => numbers.includes(number)),
      pickedName: template.length === 2 ? template[1].name : newTestSections.pickedName,
      restName: template.length === 2 ? template[0].name : newTestSections.restName,
      onSave,
    });
  });
  document.getElementById("build-key-rows-button").addEventListener("click", () => buildKeyQuestionRows());

  // Variantlar soni o'zgarishi bilan javoblar katakchalari darhol yangilanadi
  document.getElementById("field-option-count").addEventListener("input", (event) => {
    const value = Number(event.target.value);
    if (value >= 2 && value <= 8) buildKeyQuestionRows();
  });

  // "Jami 45 ta savol" degan eslatma sonlar o'zgarganda yangilanib turadi
  const updateTotalHint = () => {
    const total =
      (Number(document.getElementById("field-test-count").value) || 0) +
      (Number(document.getElementById("field-text-count").value) || 0);
    document.getElementById("total-questions-hint").textContent = `Jami ${total} ta savol`;
  };

  ["field-test-count", "field-text-count"].forEach((id) => {
    document.getElementById(id).addEventListener("input", updateTotalHint);
  });
  if (offline || ownRashFormat) {
    // Savollar soni yozilishi bilan javob katakchalari chiqadi (kiritilgan javoblar saqlanadi)
    ["field-test-count", "field-text-count"].forEach((id) =>
      document.getElementById(id).addEventListener("input", () => {
        const tests = Number(document.getElementById("field-test-count").value) || 0;
        const texts = Number(document.getElementById("field-text-count").value) || 0;
        if (tests + texts >= 1 && tests <= (offline ? OFFLINE_MAX_QUESTIONS : 300) && texts <= 300) buildKeyQuestionRows();
      })
    );
  }

  updateTotalHint();
  // Offline'da va o'z formatida savollar soni hali kiritilmagan — "kamida bitta savol" deb ogohlantirilmaydi
  if ((!offline && !ownRashFormat) || (Number(testCount) || 0) + (Number(textCount) || 0) > 0) {
    buildKeyQuestionRows(draft.answers);
  }
}

function collectTestFormDraft() {
  const answers = {};
  document.querySelectorAll("#key-questions-container .key-row").forEach((row) => {
    answers[row.dataset.label] = { answer: row.dataset.answer || "", options: row.dataset.options };
  });

  return {
    title: document.getElementById("field-title").value,
    subject: document.getElementById("field-subject").value,
    enrollment: document.getElementById("enrollment-toggle").dataset.value,
    startTime: document.getElementById("field-start-time").value,
    endTime: document.getElementById("field-end-time").value,
    paid: document.getElementById("price-toggle").dataset.value === "paid",
    price: document.getElementById("field-price").value,
    duration: document.getElementById("field-duration").value,
    channel: document.getElementById("field-require-channel")?.checked
      ? document.getElementById("field-channel").value
      : "",
    testCount: document.getElementById("field-test-count").value,
    optionCount: document.getElementById("field-option-count").value,
    textCount: document.getElementById("field-text-count").value,
    msFormat: Boolean(document.getElementById("field-ms-format")?.checked),
    essayMode: document.querySelector('input[name="essay-mode"]:checked')?.value || "",
    essayTopic: document.getElementById("field-essay-topic")?.value || "",
    essayFee: document.querySelector('input[name="essay-fee"]:checked')?.value || "teacher",
    answers,
  };
}

function buildKeyQuestionRows(savedAnswers, { resetOptions = false } = {}) {
  const container = document.getElementById("key-questions-container");
  const testCount = Math.max(0, Number(document.getElementById("field-test-count").value) || 0);
  const defaultOptions = Math.min(8, Math.max(2, Number(document.getElementById("field-option-count").value) || 4));
  const textCount = Math.max(0, Number(document.getElementById("field-text-count").value) || 0);
  const parts = Number(container.dataset.defaultParts) || 1;
  // Yozma ish (Kimyo/Biologiya 41–43): savolga qarab bandlar soni — o'qituvchi [−]/[+] bilan o'zgartiradi
  let partOverrides = {};
  try {
    partOverrides = JSON.parse(container.dataset.partOverrides || "{}");
  } catch (_) {
    partOverrides = {};
  }
  // Qismlari boshqacha, lekin o'zgarmaydigan savollar (Ona tili 36–39 — bitta javob)
  let fixedParts = {};
  try {
    fixedParts = JSON.parse(container.dataset.fixedParts || "{}");
  } catch (_) {
    fixedParts = {};
  }

  // Fan bo'yicha istisnolar: masalan matematikada 33-35 savollar A-F bo'ladi
  let optionOverrides = {};
  try {
    optionOverrides = JSON.parse(container.dataset.optionOverrides || "{}");
  } catch (_) {
    optionOverrides = {};
  }

  if (testCount + textCount === 0) {
    showToast("Kamida bitta savol bo'lsin");
    return;
  }

  // "Variantlar" soni o'zgargan bo'lsa, eski umumiy songa ega savollar yangi
  // songa o'tadi. Ilgari ular eski sonda (masalan, 4 ta — ABCD) qolib ketardi:
  // 3 yoki 6 kiritilsa ham hammasi ABCD bo'lib turardi. Fan bo'yicha alohida
  // sonli savollar (masalan, matematikada 33–35 — A–F) o'zgarmaydi.
  const previousDefault = Number(container.dataset.defaultOptions) || 0;
  container.dataset.defaultOptions = defaultOptions;

  // Savollar soni o'zgartirilganda belgilangan javoblar yo'qolmasin
  const previous = { ...(savedAnswers || {}) };
  container.querySelectorAll(".key-row").forEach((row) => {
    const variants = [...row.querySelectorAll(".math-input")].map(readMathValue);
    const followsDefault = Number(row.dataset.options) === previousDefault;
    previous[row.dataset.label] = {
      answer: row.dataset.answer || "",
      variants: variants.length ? variants : undefined,
      options: resetOptions || followsDefault ? undefined : row.dataset.options,
    };
  });

  // 1) Variantli savollar — ixcham katakchalar panjarasi.
  //    Katakchani bosganda javob A -> B -> C -> D -> A tarzida almashadi.
  const cells = [];
  for (let number = 1; number <= testCount; number += 1) {
    const saved = previous[number] || {};
    const options = Number(saved.options) || Number(optionOverrides[number]) || defaultOptions;
    // Variantlar kamaytirilsa (masalan, 4 dan 3 ga), endi yo'q harf ("D") qolmasin
    // Har doim bir xil: katak bo'sh ("—") boshlanadi — o'qituvchi javobni o'zi belgilaydi
    const blank = "";
    const savedAnswer = String(saved.answer ?? blank).toUpperCase() || blank;
    const fitsOptions = [...savedAnswer.replace(/,/g, "")].every((letter) => letter.charCodeAt(0) - 65 < options);
    const answer = fitsOptions ? savedAnswer : blank;

    cells.push(`
      <button class="answer-cell key-row${answer ? "" : " is-empty"}" type="button" data-label="${number}" data-kind="letters"
              data-options="${options}" data-answer="${answer}">
        <span class="cell-number">${number}</span>
        <span class="cell-letter">${answer || "—"}</span>
      </button>`);
  }

  const lettersSection = testCount
    ? `<p class="section-label">1–${testCount}: TO'G'RI JAVOBLAR</p>
       <div class="panel">
         <div class="answer-grid">${cells.join("")}</div>
         <p class="subtitle" style="margin:10px 0 0">Katakchani bosing: — → A → B … Javoblarni hozir kiritmasangiz ham bo'ladi —
           keyin «Kalit → Kalitni tuzatish» da kiritasiz.</p>
       </div>`
    : "";

  // 2) Yozma savollar — har bir qism alohida qatorda (36a, keyin 36b).
  //    Yonma-yon qilsak telefon ekranida tor bo'lib qolardi.
  const writtenRows = [];
  for (let index = 0; index < textCount; index += 1) {
    const questionNumber = testCount + index + 1;
    const bandCount = Number(partOverrides[questionNumber]) || Number(fixedParts[questionNumber]) || parts;
    const isBanded = partOverrides[questionNumber] !== undefined;
    if (isBanded) {
      writtenRows.push(`
        <div class="row-between written-row-gap" style="margin:4px 0">
          <b>${questionNumber} — yozma ish</b>
          <span class="band-stepper">
            <span class="subtitle" style="margin:0">bandlar:</span>
            <button type="button" class="icon-button" data-band-step="-1" data-band-question="${questionNumber}" aria-label="Band kamaytirish">−</button>
            <b>${bandCount}</b>
            <button type="button" class="icon-button" data-band-step="1" data-band-question="${questionNumber}" aria-label="Band qo'shish">+</button>
          </span>
        </div>`);
    }

    for (let partIndex = 0; partIndex < bandCount; partIndex += 1) {
      const label = bandCount > 1 ? `${questionNumber}${String.fromCharCode(97 + partIndex)}` : String(questionNumber);
      const savedRow = previous[label] || {};
      // Qoralamadan tiklanganda faqat "answer" ("0,5|1/2") bo'ladi — variantlarga ajratamiz
      const variants = savedRow.variants || (savedRow.answer ? String(savedRow.answer).split("|") : [""]);
      const isFirstPart = partIndex === 0;

      writtenRows.push(`
        <div class="written-row ${isFirstPart && index && !isBanded ? "written-row-gap" : ""}">
          <span class="written-number">${isBanded ? `${questionNumber}.${partIndex + 1}` : label}</span>
          <div class="written-cell key-row" data-label="${label}" data-kind="text"
               data-answer="${escapeHtml(variants.filter(Boolean).join("|"))}">
            ${variants.map((variant) => mathFieldHtml(variant, 'placeholder="javob"')).join("")}
          </div>
        </div>`);
    }
  }

  const writtenSection = textCount
    ? `<p class="section-label">${testCount + 1}–${testCount + textCount}: YOZMA JAVOBLAR</p>
       <div class="panel">
         ${writtenRows.join("")}
         <p class="subtitle answer-hint">${answerInputHint()}</p>
         <p class="subtitle" style="margin:4px 0 0">
           Bir nechta to'g'ri javob bo'lsa, | belgisi bilan ajrating: <b>0,5|1/2</b>
         </p>
       </div>`
    : "";

  container.innerHTML = lettersSection + writtenSection;

  container.removeEventListener("click", handleAnswerCellTap);
  container.addEventListener("click", handleAnswerCellTap);

  setupMathFields(container, (field) => {
    const cell = field.closest(".key-row");
    cell.dataset.answer = [...cell.querySelectorAll(".math-input")].map(readMathValue).filter(Boolean).join("|");
  });
}

function handleAnswerCellTap(event) {
  // Yozma ish bandlari: [−] / [+] — 1 dan 7 gacha (Milliy sertifikatda 7 tagacha); yozilgan javoblar saqlanib qoladi
  const step = event.target.closest("[data-band-step]");
  if (step) {
    const container = document.getElementById("key-questions-container");
    let overrides = {};
    try {
      overrides = JSON.parse(container.dataset.partOverrides || "{}");
    } catch (_) {
      overrides = {};
    }
    const question = step.dataset.bandQuestion;
    const current = Number(overrides[question]) || 1;
    overrides[question] = Math.min(7, Math.max(1, current + Number(step.dataset.bandStep)));
    container.dataset.partOverrides = JSON.stringify(overrides);
    telegram?.HapticFeedback?.selectionChanged?.();
    buildKeyQuestionRows();
    return;
  }

  const cell = event.target.closest(".answer-cell");
  if (!cell) return;

  // Keyingi harfga o'tadi: — -> A -> B -> C -> D -> — (variantlar soniga qarab), hamma test turida bir xil
  const options = Number(cell.dataset.options) || 4;
  let next;
  if (!cell.dataset.answer) next = "A";
  else {
    const current = cell.dataset.answer.charCodeAt(0) - 65;
    next = current + 1 < options ? String.fromCharCode(65 + current + 1) : "";
  }

  cell.dataset.answer = next;
  cell.querySelector(".cell-letter").textContent = next || "—";
  cell.classList.toggle("is-empty", !next);
  telegram?.HapticFeedback?.selectionChanged?.();
}

// Test yaratish formasida tanlangan bo'limlar (saqlashda testga yoziladi)
let newTestSections = { text: "", picked: [], pickedName: "Geometriya", restName: "Algebra" };
let newTestCanSell = false; // pullik test sotish mumkinmi (Payme/Click ulangan)

async function saveNewTest() {
  const titleValue = document.getElementById("field-title").value.trim();
  if (titleValue.length < 2) {
    throw new Error("Test nomini kiriting");
  }

  // Oflayn testda kanal bo'limi umuman yo'q (o'quvchi ilovaga kirmaydi)
  const requireChannel = Boolean(document.getElementById("field-require-channel")?.checked);
  const channelValue = document.getElementById("field-channel")?.value.trim() || "";

  if (requireChannel && channelValue.length < 2) {
    throw new Error("Kanal nomini kiriting (masalan @kanalingiz)");
  }

  const isPaid = document.getElementById("price-toggle").dataset.value === "paid";
  const price = isPaid ? Number(document.getElementById("field-price").value) || 0 : 0;

  if (isPaid && price <= 0) {
    throw new Error("Pullik test uchun narxini kiriting");
  }
  if (isPaid) checkPrice(price);
  if (isPaid && !newTestCanSell) {
    throw new Error("Pullik test hozircha mavjud emas — Payme/Click to'lov tizimi ulanmagan");
  }

  // Esse — faqat esseli fanda va Milliy sertifikat formatida; o'qituvchi YOKI AI tekshiradi
  const essayShown =
    Boolean(SUBJECT_PRESETS[document.getElementById("field-subject").value]?.essay) &&
    Boolean(document.getElementById("field-ms-format")?.checked);
  const essayMode = document.querySelector('input[name="essay-mode"]:checked')?.value || "";
  const essayByTeacher = essayMode === "teacher";
  const essayByAi = essayMode === "ai";
  const essayTopic = (document.getElementById("field-essay-topic")?.value || "").trim();
  if (essayShown && !essayMode) {
    document.getElementById("essay-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
    throw new Error("45. Esse bo'yicha tanlang: essesiz, o'qituvchi baholaydi yoki AI orqali tekshirish");
  }
  if (essayShown && (essayByTeacher || essayByAi) && !essayTopic) {
    document.getElementById("field-essay-topic")?.focus();
    throw new Error("Esse mavzusini kiriting — o'quvchilar esseni shu mavzuda yozadi");
  }
  // Bepul testda AI esse puli: o'qituvchi (balansidan) yoki o'quvchi (testdan oldin Payme/Click orqali)
  const essayFeePayer =
    essayShown && essayByAi && !isPaid ? document.querySelector('input[name="essay-fee"]:checked')?.value || "teacher" : "teacher";
  if (essayFeePayer === "student" && !newTestCanSell) {
    throw new Error("Esse pulini o'quvchi to'lashi uchun Payme/Click kerak — hozircha ulanmagan. «Men to'layman» ni tanlang");
  }

  const body = {
    title: titleValue,
    subject: document.getElementById("field-subject").value,
    topic: "",
    price,
    duration: Number(document.getElementById("field-duration").value) || 30,
    // Ikkala test turi ham javoblar kaliti usulida ishlaydi — savol matni
    // o'qituvchining kanalida bo'ladi, botga faqat javoblar kiritiladi.
    mode: "key",
    telegram_group_id: null,
    required_channel: requireChannel ? channelValue : null,
    enrollment_type: document.getElementById("enrollment-toggle").dataset.value,
    start_time: localTimeToUtcIso(document.getElementById("field-start-time").value),
    end_time: localTimeToUtcIso(document.getElementById("field-end-time").value),
    questions: [],
    key_questions: [],
    // Hisoblash usuli: Rash test — Rasch modeli, Oddiy test — to'g'ri javoblar soni va foiz
    test_type: { boshlangich: "boshlangich", dtm: "dtm" }[document.getElementById("field-type").value] || "rash",
    essay: essayShown && (essayByTeacher || essayByAi),
    essay_ai: essayShown && essayByAi,
    essay_fee_payer: essayFeePayer,
    essay_topic: essayShown && (essayByTeacher || essayByAi) ? essayTopic : null,
  };

  const keyRows = [...document.querySelectorAll("#key-questions-container .key-row")];
  if (!keyRows.length) {
    throw new Error("Avval savollar sonini kiriting");
  }
  if (body.enrollment_type === "closed" && keyRows.length > OFFLINE_MAX_QUESTIONS) {
    throw new Error(`Offline testda ko'pi bilan ${OFFLINE_MAX_QUESTIONS} ta savol bo'ladi (titulga sig'ishi uchun)`);
  }
  if (
    body.enrollment_type === "closed" &&
    keyRows.some((row) => row.dataset.kind !== "text" && Number(row.dataset.options) > OFFLINE_MAX_OPTIONS)
  ) {
    throw new Error(`Offline testda variantlar ko'pi bilan ${OFFLINE_MAX_OPTIONS} ta bo'ladi (A–F) — titulga sig'ishi uchun`);
  }

  // Har qanday testni kalitsiz ham saqlash mumkin (kalit keyin kiritiladi, test sahifasida eslatma turadi)
  const missingKeys = keyRows.filter((row) => !row.dataset.answer).length;

  body.key_questions = keyRows.map((row, index) => {
    const answer = row.dataset.answer;
    const isText = row.dataset.kind === "text";

    return {
      // "number" — ichki tartib raqami, "label" — ekranda ko'rinadigan nomi
      // ("36a" kabi). Oddiy savollarda label bo'sh qoladi.
      number: index + 1,
      label: row.dataset.label === String(index + 1) ? null : row.dataset.label,
      // Savol turi javobning o'zidan aniqlanadi: bitta harf — "single",
      // vergul bilan bir nechta harf — "multi", yozma katak — "text".
      question_type: isText ? "text" : answer.includes(",") ? "multi" : "single",
      option_count: isText ? 4 : Number(row.dataset.options) || 4,
      correct: answer,
    };
  });

  const result = await api("/api/teacher/tests", { method: "POST", body });
  // Bo'sh matn ("Bo'limsiz") ham yuboriladi — aks holda 45 savolli matematikada shablon qo'llanardi
  if (newTestSections.text || newTestSections.cleared) {
    try {
      await api(`/api/teacher/tests/${result.id}/sections`, { method: "PUT", body: { text: newTestSections.text } });
    } catch (_) {
      showToast("Bo'limlarni saqlab bo'lmadi — natijalar sahifasida qayta belgilang");
    }
  }
  showToast(
    missingKeys
      ? `✅ Test yaratildi! Kodi: ${result.code}. 🔑 ${missingKeys} ta savolning javobi kiritilmagan — keyin kiriting`
      : `✅ Test yaratildi! Kodi: ${result.code}`
  );

  // Sinf ichidan boshlangan imtihon — o'sha sinfga darhol biriktiriladi
  const forClass = testForClass;
  testForClass = null;
  if (forClass && body.enrollment_type === "closed") {
    try {
      const { added } = await api(`/api/teacher/tests/${result.id}/classes`, { method: "POST", body: { class_ids: [forClass.id] } });
      showToast(`✅ Test yaratildi va «${forClass.name}» sinfiga biriktirildi (${added} ta o'quvchi)`);
    } catch (error) {
      showToast(`Sinfga biriktirib bo'lmadi: ${error.message}`);
    }
  }

  // Test yaratilgach, darhol shu testning sahifasi ochiladi — o'quvchi qo'shish,
  // javoblar varaqasini olish va yakunlash shu yerdan qilinadi.
  teacherTestsTab = "active";
  await renderTestDetail(result.id);
}

/* ---------- 4.1) Test sahifasi (yaratilgandan keyin ochiladi) ---------- */

/*
  Testni tahrirlash: nomi, davomiyligi, boshlanish/tugash vaqti.
  "+15 daq / +30 daq / +1 soat" — tugash vaqtini bir bosishda cho'zish
  (vaqt belgilanmagan bo'lsa — hozirdan boshlab). O'quvchilar ishlay
  boshlagan bo'lsa, davomiylikni faqat uzaytirish mumkin (server ham tekshiradi).
*/
function openTestEditSheet(test, reopenHint = false) {
  // Oflayn test sinfda, titul bilan o'tadi — davomiylik va boshlanish/tugash vaqti kerak emas
  const offline = test.enrollment_type === "closed";
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 10px">${reopenHint ? "🔓 Testni qayta ochish" : "✏️ Testni tahrirlash"}</h3>
    ${
      reopenHint
        ? `<div class="notice" style="margin:0 0 10px">${
            offline
              ? "Saqlash bosilsa, test vaqt cheklovisiz qayta ochiladi."
              : "Test vaqti tugagan — qayta ochish uchun yangi tugash vaqtini tanlang (masalan «+1 soat» yoki «Cheklovsiz»)."
          }</div>`
        : ""
    }
    <label class="field-label" style="margin:0">Test nomi
      <input class="input" id="edit-test-title" maxlength="200" value="${escapeHtml(test.title)}" style="margin:4px 0 0" /></label>
    ${
      test.test_type === "dtm" || test.subject === DTM_SUBJECT
        ? "" // DTM testi — natija doim DTM bali bilan
        : `<label class="field-label">Hisoblash usuli
      <select class="input" id="edit-test-type" style="margin:4px 0 0">
        <option value="rash" ${test.test_type !== "boshlangich" ? "selected" : ""}>Rash test — Rasch balli, A+ … NC daraja</option>
        <option value="boshlangich" ${test.test_type === "boshlangich" ? "selected" : ""}>Oddiy test — to'g'ri javoblar soni va foiz</option>
      </select></label>`
    }
    ${
      offline
        ? ""
        : `<label class="field-label">Davomiyligi (daqiqa)
      <input class="input" id="edit-test-duration" type="number" min="${test.has_attempts ? test.duration : 1}" max="300"
             value="${test.duration}" style="margin:4px 0 0" /></label>
    ${test.has_attempts ? `<p class="subtitle" style="margin:-4px 0 6px;font-size:12px">O'quvchilar ishlay boshlagan — faqat uzaytirish mumkin</p>` : ""}
    <label class="field-label">Boshlanish vaqti
      <input class="input" id="edit-test-start" type="datetime-local" value="${utcIsoToLocalInput(test.start_time)}"
             ${test.has_attempts ? "disabled" : ""} style="margin:4px 0 0" /></label>
    <label class="field-label">Tugash vaqti
      <input class="input" id="edit-test-end" type="datetime-local" value="${utcIsoToLocalInput(test.end_time)}" style="margin:4px 0 0" /></label>
    <div class="contact-actions" style="margin-top:8px">
      <button type="button" class="share-pill" data-extend="15">+15 daq</button>
      <button type="button" class="share-pill" data-extend="30">+30 daq</button>
      <button type="button" class="share-pill" data-extend="60">+1 soat</button>
      <button type="button" class="share-pill" id="edit-test-no-end">Cheklovsiz</button>
    </div>`
    }
    <button class="btn" id="edit-test-save" style="margin-top:12px">💾 Saqlash</button>
    <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
  `);

  const endInput = sheet.querySelector("#edit-test-end");
  sheet.querySelectorAll("[data-extend]").forEach((button) => {
    button.addEventListener("click", () => {
      // Tugash vaqti o'tib ketgan yoki yo'q bo'lsa — hozirdan boshlab cho'ziladi
      const current = endInput.value ? new Date(endInput.value) : null;
      const base = current && current > new Date() ? current : new Date();
      base.setMinutes(base.getMinutes() + Number(button.dataset.extend));
      endInput.value = utcIsoToLocalInput(base.toISOString());
      telegram?.HapticFeedback?.selectionChanged?.();
    });
  });
  sheet.querySelector("#edit-test-no-end")?.addEventListener("click", () => {
    endInput.value = "";
  });

  sheet.querySelector("#edit-test-save").addEventListener(
    "click",
    guarded(async () => {
      const body = {
        title: sheet.querySelector("#edit-test-title").value.trim(),
        ...(sheet.querySelector("#edit-test-type") ? { test_type: sheet.querySelector("#edit-test-type").value } : {}),
      };
      if (!offline) {
        body.duration = Number(sheet.querySelector("#edit-test-duration").value) || test.duration;
        body.end_time = localTimeToUtcIso(endInput.value);
        if (!test.has_attempts) body.start_time = localTimeToUtcIso(sheet.querySelector("#edit-test-start").value);
      } else if (reopenHint) {
        body.end_time = null; // eskirgan tugash vaqti olib tashlanadi — test qayta ochiladi
      }
      const saved = await api(`/api/teacher/tests/${test.id}`, { method: "PATCH", body });
      close();
      showToast(saved.reopened ? `✅ Saqlandi — test qayta ochildi, yangi kod: ${saved.code}` : "✅ Saqlandi");
      await renderTestDetail(test.id);
    })
  );
}

/*
  Katta ro'yxatlar (bitta testda minglab o'quvchi bo'lishi mumkin) bir yo'la
  chizilmaydi — telefon qotib qolardi. Avval 50 tasi, pastda "Yana ko'rsatish".
  Qidiruv esa butun ro'yxat bo'yicha ishlaydi (faqat chizilganlar emas).
  onRender — yangi chizilgan elementlarga tugma hodisalarini ulash uchun.
*/
function mountPagedList({ container, items, renderItem, emptyHtml = "", pageSize = 50, filterInput = null, matches = null, onRender = null }) {
  let filtered = items;
  let shown = 0;
  const more = document.createElement("button");
  more.type = "button";
  more.className = "btn btn-ghost";
  more.style.marginTop = "10px";
  (container.closest("table")?.parentElement || container).after(more);

  const renderNext = () => {
    const chunk = filtered.slice(shown, shown + pageSize);
    if (chunk.length) {
      const before = container.children.length;
      container.insertAdjacentHTML("beforeend", chunk.map(renderItem).join(""));
      onRender?.([...container.children].slice(before));
      shown += chunk.length;
    }
    const left = filtered.length - shown;
    more.hidden = left <= 0;
    more.textContent = `⬇️ Yana ${Math.min(left, pageSize)} ta ko'rsatish (jami ${filtered.length})`;
  };
  const reset = () => {
    container.innerHTML = filtered.length ? "" : emptyHtml;
    shown = 0;
    renderNext();
  };

  more.addEventListener("click", renderNext);
  filterInput?.addEventListener("input", () => {
    const query = filterInput.value.trim().toLowerCase();
    filtered = query ? items.filter((item) => matches(item, query)) : items;
    reset();
  });
  reset();
}

// Elementlar ichidan (o'zi ham) selector'ga mos keladiganlarni topadi
function findWithin(elements, selector) {
  return elements.flatMap((element) => [element, ...element.querySelectorAll(selector)].filter((node) => node.matches(selector)));
}

/* ---------- Javoblar varaqasini skanerlash ---------- */

/*
  O'qituvchi o'quvchi bo'yagan varaqni suratga oladi → server doirachalarni
  o'qiydi → bu yerda ism va javoblar tekshiriladi (kerak bo'lsa tuzatiladi) →
  saqlanadi va keyingi varaqqa o'tiladi. Natijalar (mandat) — "Natijalarni
  ko'rish" va "Yakunlash" orqali, odatdagidek.
*/

// Kamera yoki galereyadan surat tanlash (bosish paytida chaqirilishi shart)
function pickSheetPhoto() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "environment");
    input.style.display = "none";
    input.addEventListener("change", () => {
      resolve(input.files?.[0] || null);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}

// Telefon surati 5–10 MB bo'ladi — yuborishdan oldin kichraytiriladi (skanerga 2000 px yetadi)
async function shrinkPhoto(file, maxSide = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Suratni ochib bo'lmadi"));
      element.src = url;
    });
    const factor = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * factor);
    canvas.height = Math.round(image.naturalHeight * factor);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function scanSheetPage(testId, test, page = 1, collected = null) {
  // Har safar jonli skaner (ilova ichidagi kamera) ochiladi; ochilmasa — sababi va oddiy surat tugmasi ko'rsatiladi
  await startLiveScan(testId, test, page, collected);
}

async function scanSheetFromPhoto(testId, test, page = 1, collected = null) {
  const file = await pickSheetPhoto();
  if (!file) return;
  showToast("⏳ Varaq o'qilmoqda…");
  const image = await shrinkPhoto(file);
  try {
    const raw = await api(`/api/teacher/tests/${testId}/scan`, { method: "POST", body: { image_base64: image, page } });
    const { merged, complete, label } = collectScanPage(testId, raw, collected);
    if (!complete) {
      // Ko'p betli titul: o'quvchining boshqa betlari hali yo'q — keyingi varaq skanerlanadi
      showToast(`🧾 ${label} — ${merged.pagesDone.length}/${merged.pageCount} bet olindi`);
      await scanSheetPage(testId, test);
      return;
    }
    renderScanReview(testId, test, merged);
  } catch (error) {
    if (!isOfflineError(error) || page !== 1) throw error;
    await queueSheet(testId, image);
  }
}

// Rasm serverda o'qiladi; ko'p sahifali varaqda sahifalar javoblari bitta o'quvchiga yig'iladi
async function readSheetImage(testId, image, page, collected) {
  const scan = await api(`/api/teacher/tests/${testId}/scan`, { method: "POST", body: { image_base64: image, page } });
  return mergeScan(scan, collected);
}

// DTM titulidagi sertifikat bo'limi:
//   majburiy fan ("yesno"): "yes" / "no" / "both" (ikkalasi) / null;
//   asosiy fan ("ms"): "ms:61.11" / "unclear" (ustunda bir nechta raqam, o'nlar-birlar bo'sh, 75 dan katta) / null;
//   chet tili ("lang"): "lang:B2" / "unclear" / null.
const CERT_BALL_MAX = 75;

function readSheetCertificates(certRows, certBalls, certLevels) {
  const filledOf = (ratios) => Object.entries(ratios).filter(([, ratio]) => ratio >= FILLED_RATIO).map(([letter]) => letter);
  const list = [];
  for (const [ref, row] of certRows) {
    const filled = filledOf(row.ratios);
    list.push({ index: ref.replace(/^cert/, ""), label: row.label, kind: "yesno", value: filled.length === 1 ? filled[0] : filled.length ? "both" : null });
  }
  for (const [key, group] of certBalls) {
    const columns = Object.keys(group.columns).map(Number).sort((a, b) => a - b);
    let value = null;
    const digits = columns.map((column) => {
      const filled = filledOf(group.columns[column]);
      if (filled.length > 1) value = "unclear";
      return filled.length === 1 ? filled[0] : null;
    });
    if (value === null && digits.some((digit) => digit !== null)) {
      if (digits.length !== 4 || digits[0] === null || digits[1] === null) value = "unclear";
      else {
        const ball = Number(`${digits[0]}${digits[1]}.${digits[2] ?? "0"}${digits[3] ?? "0"}`);
        value = ball <= CERT_BALL_MAX ? `ms:${ball.toFixed(2)}` : "unclear";
      }
    }
    list.push({ index: key, label: group.label, kind: "ms", value });
  }
  for (const [key, group] of certLevels) {
    const filled = filledOf(group.ratios);
    list.push({ index: key, label: group.label, kind: "lang", value: filled.length === 1 ? `lang:${filled[0]}` : filled.length ? "unclear" : null });
  }
  return list.sort((a, b) => Number(a.index.split("-")[0]) - Number(b.index.split("-")[0]));
}

// Serverga {bloklar: qiymat} — qarang readSheetCertificates
function sheetCertificateMarks(certificates) {
  return certificates?.length ? Object.fromEntries(certificates.map((item) => [item.index, item.value])) : null;
}

function scanCertificatesHtml(certificates) {
  if (!certificates?.length) return "";
  const text = (item) => {
    const value = item.value;
    if (value === "yes") return "<b>Ha</b>";
    if (value === "both") return "⚠️ ikkalasi bo'yalgan — «Yo'q» deb olinadi";
    if (value === "unclear") return "⚠️ aniq o'qilmadi — sertifikatsiz hisoblanadi (natijada kiriting)";
    if (value?.startsWith("ms:")) return `<b>${escapeHtml(value.slice(3).replace(".", ","))} ball</b>`;
    if (value?.startsWith("lang:")) return `<b>${escapeHtml(value.slice(5))}</b>`;
    return item.kind === "yesno" || value === "no" ? "Yo'q" : "—";
  };
  return `
    <div class="card" style="cursor:default;display:block;margin-top:8px">
      <p class="subtitle" style="margin:0 0 6px">🎓 Sertifikat (titulda):</p>
      ${certificates.map((item) => `<p style="margin:2px 0">${escapeHtml(item.label)}: ${text(item)}</p>`).join("")}
      <p class="subtitle" style="margin:6px 0 0;font-size:12px">Belgilangan fan sertifikat bo'yicha hisoblanadi (majburiyda 10 dan 10,
        asosiy fanda — titulda bo'yalgan ball yoki daraja). Bo'yalmagan fan javoblar bo'yicha hisoblanadi.
        O'zgartirish — natijadagi «🎓 Sertifikatlar» panelida.</p>
    </div>`;
}

function mergeScan(scan, collected) {
  const merged = collected || { questions: [], nameImage: null, pending: scan.pending_students };
  merged.questions = merged.questions.filter((question) => !scan.questions.some((item) => item.ref === question.ref));
  merged.questions.push(...scan.questions);
  // Yozma javob kataklari rasmi (titulda bo'lsa): {savol: {label, image}}
  merged.written = { ...(merged.written || {}) };
  for (const item of scan.written || []) merged.written[String(item.ref)] = { label: item.label, image: item.image };
  // Butun bet rasmlari (Ona tili essesi, Kimyo/Biologiya yechimi): {"essay:1": {ref, page, label, image}}
  merged.pageImages = { ...(merged.pageImages || {}) };
  for (const item of scan.page_images || []) merged.pageImages[`${item.ref}:${item.page}`] = item;
  if (scan.name_image) merged.nameImage = scan.name_image;
  if (scan.page === 1) {
    merged.certificates = scan.certificates?.length ? scan.certificates : null;
    merged.variants = scan.variants || [];
    merged.variant = scan.variant || scan.match?.variant || merged.match?.variant || null;
    // Aralash skanerlashda 1-bet keyin kelishi mumkin — oldingi betlardan olingan ID/o'quvchi yo'qolmasin
    merged.match = scan.match || merged.match || null;
    merged.sheetNumber = scan.sheet_number || merged.sheetNumber || null;
    merged.numberStatus = scan.sheet_number ? scan.sheet_number_status : merged.numberStatus || scan.sheet_number_status;
    merged.pageMismatch = null;
  } else if (scan.sheet_number) {
    // Ismli titulning keyingi betlarida ID shtrix-koddan keladi — betlar aralashmasin (boshqa o'quvchining beti)
    if (!merged.sheetNumber) {
      merged.sheetNumber = scan.sheet_number; // 1-betdagi ID o'qilmagan bo'lsa — 2-betdagisi olinadi
      merged.numberStatus = scan.sheet_number_status;
      merged.match = merged.match || scan.match;
    } else if (merged.sheetNumber !== scan.sheet_number) {
      merged.pageMismatch = { page: scan.page, number: scan.sheet_number };
    } else {
      merged.pageMismatch = null;
    }
  }
  if (!merged.variants && scan.variants) merged.variants = scan.variants;
  merged.page = scan.page;
  merged.pageCount = scan.page_count;
  merged.pagesDone = [...new Set([...(merged.pagesDone || []), scan.page])].sort((a, b) => a - b);
  return merged;
}

/*
  Aralash skanerlash (shtrix-kodli ko'p betli titul — Milliy sertifikat): betlar istalgan tartibda keladi.
  Har bet o'quvchisi (ID) bo'yicha yig'iladi; hamma betlari to'lganda tekshiruv ekrani ochiladi.
  To'lmaganlar shu yerda kutadi: { testId, sheets: Map(ID → yig'ilgan natija), last: oxirgi ID }.
*/
let scanPile = null;

function scanPileOf(testId) {
  if (!scanPile || scanPile.testId !== testId) scanPile = { testId, sheets: new Map(), last: null };
  return scanPile;
}

// Kutayotgan (to'liq bo'lmagan) o'quvchilar — skaner ekranida ko'rsatiladi
function scanPileHtml(testId) {
  if (!scanPile || scanPile.testId !== testId || !scanPile.sheets.size) return "";
  const items = [...scanPile.sheets.entries()]
    .map(([key, merged]) => `${scanPileLabel(key, merged)} — ${merged.pagesDone.length}/${merged.pageCount}`)
    .join(" · ");
  return `<p class="subtitle" id="scan-pile" style="text-align:center;margin:0 0 8px">⏳ Betlari to'planmoqda: ${escapeHtml(items)}</p>`;
}

// Skanerlangan bet: shtrix-kodli ko'p betli titulda — o'quvchisi bo'yicha yig'iladi; aks holda avvalgidek
// (ketma-ket: 1-bet, keyin 2-bet …). Natija: { merged, complete } — complete bo'lsa tekshiruv ekrani ochiladi
// Kutayotgan titul nomi: ID (ma'lum bo'lsa) yoki raqamli bo'sh titulning nusxa raqami
function scanPileLabel(key, merged) {
  const number = merged?.sheetNumber || (typeof key === "number" ? key : null);
  return number ? `ID ${String(number).padStart(4, "0")}` : `№ ${String(merged?.serial || "").padStart(4, "0")}`;
}

function collectScanPage(testId, scan, collected) {
  if ((scan.page_count || 1) <= 1 || !scan.barcode) return { merged: mergeScan(scan, collected), complete: true };
  const pile = scanPileOf(testId);
  // Raqamli bo'sh titul: betlar nusxa raqami bo'yicha yig'iladi (ID — 1-betda o'quvchi bo'yagani)
  const serial = scan.barcode.serial || 0;
  // Raqamsiz bo'sh titulning ID'siz beti (esse, yechim) — hozirgina skanerlangan o'quvchiniki deb olinadi
  const key = serial
    ? `s${serial}`
    : scan.sheet_number || (pile.last && !pile.sheets.get(pile.last)?.pagesDone.includes(scan.page) ? pile.last : null);
  if (!key) return { merged: mergeScan(scan, collected), complete: true };
  const own = serial ? collected?.serial === serial : collected?.sheetNumber === key;
  const base = pile.sheets.get(key) || (own ? collected : null);
  const merged = mergeScan(scan, base);
  if (serial) merged.serial = serial;
  else if (!merged.sheetNumber) merged.sheetNumber = key;
  const complete = merged.pagesDone.length >= (merged.pageCount || 1);
  if (complete) {
    pile.sheets.delete(key);
    if (pile.last === key) pile.last = null;
  } else {
    // Xotira tejaladi: bet ko'rinishlari (tekislangan rasm) kutayotganlarda saqlanmaydi
    delete merged.sheetViews;
    pile.sheets.set(key, merged);
    if (!serial) pile.last = key; // raqamli titulning betlari o'z raqami bilan keladi — "oxirgi" kerak emas
  }
  return { merged, complete, number: key, label: scanPileLabel(key, merged) };
}

/* ---------- Jonli skaner: kamerani varaqqa tutish kifoya ---------- */

/*
  Kamera kadrlari telefonning o'zida ko'riladi: burchaklar va chet belgilari topilishi
  bilan varaq shu kadrning o'zida o'qiladi (titul tuzilishi serverdan bir marta olinadi);
  ketma-ket ikki kadr bir xil natija bersa — serverga faqat javoblar boradi. Titul
  tuzilishi olinmasa (internet yo'q) yoki "Hozir suratga olish" bosilsa — eski yo'l:
  surat serverda o'qiladi. O'quvchi raqamdan tanilsa va shubhali savol bo'lmasa —
  natija o'zi saqlanadi va kamera keyingi varaqni kutadi.
*/
let liveStream = null;
let liveTimer = null;
let liveWorker = null; // kadrlarni alohida oqimda o'qiydigan Web Worker
const LIVE_FRAME_GAP = 150; // kadrlar orasi (ms): 30 kadr/s da har 5-kadr — telefon qizib ketmasin
let liveSession = null; // { count, lastSignature } — ketma-ket skanerlanganlar soni va oxirgi varaq

// Varaqni tanish uchun "iz": raqami bo'lsa — raqam, bo'lmasa — o'qilgan javoblar
function sheetSignature(scan) {
  return scan.sheetNumber ? `#${scan.sheetNumber}` : scan.questions.map((question) => question.chosen || "-").join("");
}

function stopLiveScan() {
  clearInterval(liveTimer);
  liveTimer = null;
  if (liveWorker) {
    liveWorker.terminate();
    URL.revokeObjectURL(liveWorker.url);
    liveWorker = null;
  }
  liveStream?.getTracks().forEach((track) => track.stop());
  liveStream = null;
}

// Varaq o'lchamlari (punktlarda) — backend/omr.py va titul chizilishi bilan bir xil
const A4_SHEET_PAGE = {
  width: 595.28,
  height: 841.89,
  corner: 32,
  cornerSize: 14,
  edgeMarks: 10,
  edgeMarkSize: 8,
  nameBox: true,
  readScale: 2,
};
// Skanerlanayotgan titul o'lchami: ixcham titul (6-versiya) A4 ning 1/3, 1/2 qismi yoki to'liq A4 —
// /scan/layout dagi sheet_page bo'yicha; eski titullar — A4
let SHEET_PAGE = A4_SHEET_PAGE;

function sheetPageOf(layout) {
  const page = layout?.sheet_page;
  if (!page) return A4_SHEET_PAGE;
  return {
    ...A4_SHEET_PAGE,
    width: page.width,
    height: page.height,
    edgeMarks: page.edge_marks,
    nameBox: page.name_box,
    nameArea: page.name_area || NAME_BOX,
    readScale: page.height > 600 ? 1.5 : 2, // to'liq A4 (EvalBee uslubi) — kichikroq masshtab, tezroq
  };
}

// 4 nuqtadan 4 nuqtaga perspektiv moslik (varaqdagi punkt → kadr pikseli)
function perspectiveMap(from, to) {
  const h = perspectiveMatrix(from, to);
  if (!h) return null;
  return (x, y) => {
    const w = h[6] * x + h[7] * y + 1;
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  };
}

function perspectiveMatrix(from, to) {
  const rows = [];
  from.forEach(([x, y], index) => {
    const [u, v] = to[index];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let column = 0; column < 8; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < 8; row += 1) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
    [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
    if (Math.abs(rows[column][column]) < 1e-9) return null;
    for (let row = 0; row < 8; row += 1) {
      if (row === column) continue;
      const factor = rows[row][column] / rows[column][column];
      for (let k = column; k < 9; k += 1) rows[row][k] -= factor * rows[column][k];
    }
  }
  return rows.map((row, index) => row[8] / row[index]);
}

// Kichraytirilgan kadrda burchak kvadratlarini topish. Titulda chet belgilari bo'lsa (3-versiyadan),
// ular joyida turgan to'rtlik olinadi — varaq atrofidagi qora narsalar (stol, qo'l) adashtirmaydi.
function findSheetCorners(pixels, width, height, edgeMarks = false) {
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = pixels[p] * 0.299 + pixels[p + 1] * 0.587 + pixels[p + 2] * 0.114;
  }
  // Yorug'lik tekislanadi: har nuqta atrofidagi eng yorug' joyga (qog'ozga) nisbatan. Soya tushgan
  // qog'oz ham oq bo'lib qoladi — soyada burchak va chet belgilari adashmaydi
  const light = slidingMax2D(gray, width, height, Math.max(4, Math.round(width / 36)));
  for (let i = 0; i < gray.length; i += 1) gray[i] = Math.min(255, (gray[i] * 255) / Math.max(light[i], 40));
  // Mahalliy o'rtacha (integral rasm) — soya va notekis yorug'likka chidamli
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < width; x += 1) {
      rowSum += gray[y * width + x];
      integral[(y + 1) * (width + 1) + x + 1] = integral[y * (width + 1) + x + 1] + rowSum;
    }
  }
  const radius = Math.max(6, Math.round(width / 40));
  const dark = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const sum =
        integral[y1 * (width + 1) + x1] - integral[y0 * (width + 1) + x1] - integral[y1 * (width + 1) + x0] + integral[y0 * (width + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const value = gray[y * width + x];
      dark[y * width + x] = value < mean * 0.7 && value < 120 ? 1 : 0;
    }
  }

  const blobs = [];
  const stack = [];
  const minArea = Math.max(6, (width / 640) ** 2 * 12);
  const maxArea = (width * 0.045) ** 2;
  for (let start = 0; start < dark.length; start += 1) {
    if (!dark[start]) continue;
    dark[start] = 0;
    stack.push(start);
    let area = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    while (stack.length) {
      const index = stack.pop();
      const x = index % width;
      const y = (index - x) / width;
      area += 1;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && dark[index - 1]) { dark[index - 1] = 0; stack.push(index - 1); }
      if (x < width - 1 && dark[index + 1]) { dark[index + 1] = 0; stack.push(index + 1); }
      if (y > 0 && dark[index - width]) { dark[index - width] = 0; stack.push(index - width); }
      if (y < height - 1 && dark[index + width]) { dark[index + width] = 0; stack.push(index + width); }
    }
    const boxWidth = maxX - minX + 1;
    const boxHeight = maxY - minY + 1;
    const fill = area / (boxWidth * boxHeight);
    const aspect = boxWidth / boxHeight;
    if (area >= minArea && area <= maxArea && fill > 0.55 && aspect > 0.6 && aspect < 1.6) {
      blobs.push({ x: sumX / area, y: sumY / area, size: Math.sqrt(area) });
    }
  }
  if (blobs.length < 4) return null;
  if (edgeMarks) return cornersFromEdgeMarks(gray, integral, width, height, blobs);

  // Eski titul (chet belgilarisiz): har burchakka eng chekkadagi dog'
  const pick = (score) => blobs.reduce((best, blob) => (score(blob) > score(best) ? blob : best));
  const corners = [
    pick((b) => -(b.x + b.y)),
    pick((b) => b.x - b.y),
    pick((b) => b.x + b.y),
    pick((b) => b.y - b.x),
  ];
  if (new Set(corners).size < 4) return null;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const top = distance(corners[0], corners[1]);
  const bottom = distance(corners[3], corners[2]);
  const left = distance(corners[0], corners[3]);
  const right = distance(corners[1], corners[2]);
  if (Math.min(top, bottom, left, right) < Math.min(width, height) * 0.3) return null;
  const ratio = (top + bottom) / (left + right);
  if (Math.abs(ratio - 0.684) / 0.684 > 0.3) return null;
  const sizes = corners.map((corner) => corner.size);
  if (Math.max(...sizes) > Math.min(...sizes) * 2.2) return null;
  return corners;
}

// Serverdagi usul bilan bir xil (backend/omr.py: _marked_edges, _corners_from_edges, _edge_marks_score)
function cornersFromEdgeMarks(gray, integral, width, height, blobs) {
  const page = SHEET_PAGE;
  const span = page.height - 2 * page.corner;
  const shape = (page.width - 2 * page.corner) / span; // titul eni / bo'yi (burchaklar orasi)
  const steps = page.edgeMarks + 1;
  if (blobs.length > 300) return null;
  const at = (x, y) =>
    gray[Math.min(height - 1, Math.max(0, Math.round(y))) * width + Math.min(width - 1, Math.max(0, Math.round(x)))];
  // Kvadrat oyna ichidagi o'rtacha yorqinlik — integral rasmdan bir zumda
  const mean = (x, y, r) => {
    const x0 = Math.min(width, Math.max(0, Math.round(x) - r));
    const x1 = Math.min(width, Math.max(0, Math.round(x) + r + 1));
    const y0 = Math.min(height, Math.max(0, Math.round(y) - r));
    const y1 = Math.min(height, Math.max(0, Math.round(y) + r + 1));
    const count = (x1 - x0) * (y1 - y0);
    if (!count) return 255;
    const row = width + 1;
    return (integral[y1 * row + x1] - integral[y0 * row + x1] - integral[y1 * row + x0] + integral[y0 * row + x0]) / count;
  };
  // Oyna ichidagi eng qora nuqta — kichik belgi biroz siljigan bo'lsa ham topilsin
  const darkest = (x, y, r) => {
    const cx = Math.round(x);
    const cy = Math.round(y);
    let low = 255;
    for (let dy = -r; dy <= r; dy += 1) for (let dx = -r; dx <= r; dx += 1) low = Math.min(low, at(cx + dx, cy + dy));
    return low;
  };
  const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

  // 1) Chet bo'lishi mumkin bo'lgan juftlar: orasida 10 ta belgi teng oraliqda qatorlashgan
  let edges = [];
  for (let i = 0; i < blobs.length; i += 1) {
    for (let j = i + 1; j < blobs.length; j += 1) {
      const [a, b] = blobs[i].y <= blobs[j].y ? [blobs[i], blobs[j]] : [blobs[j], blobs[i]];
      if (Math.abs(a.size - b.size) / Math.max(a.size, b.size) > 0.45) continue;
      const length = distance(a, b);
      const expected = (((a.size + b.size) / 2) * span) / page.cornerSize;
      if (length < expected * 0.45 || length > expected * 2.2) continue;
      const near = Math.sqrt(a.size / b.size); // perspektiva: yaqinroq uchi kattaroq ko'rinadi
      const point = (u) => {
        const t = (u * near) / (1 - u + u * near);
        return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
      };
      const r = Math.max(1, Math.round((a.size + b.size) * 0.14));
      const ends = Math.min(mean(a.x, a.y, r), mean(b.x, b.y, r));
      // Qog'oz yorqinligi — belgilar orasining o'rtalaridan
      const middles = [];
      for (let k = 0; k < steps; k += 1) middles.push(mean(...point((k + 0.5) / steps), r));
      const paper = median(middles);
      if (paper - ends < 30) continue;
      const threshold = (paper + ends) / 2;
      const total = page.edgeMarks + steps * 3;
      const allowed = total * 0.2;
      let misses = middles.filter((value) => value <= threshold).length;
      // Juft yaroqsizligi aniq bo'lishi bilan to'xtatiladi (kadr tez tekshirilsin)
      for (let k = 0; k < steps && misses <= allowed; k += 1) {
        for (const part of [0.35, 0.65]) if (mean(...point((k + part) / steps), r) <= threshold) misses += 1;
        if (k === 0) continue;
        let found = false;
        for (const shift of [0, -0.075, 0.075, -0.15, 0.15]) {
          // Belgi kengroq oynada qidiriladi: bukilgan qog'ozda u to'g'ri chiziqdan chetga suriladi
          if (darkest(...point((k + shift) / steps), Math.max(r, Math.round((a.size + b.size) * 0.3))) < threshold) {
            found = true;
            break;
          }
        }
        if (!found) misses += 1;
      }
      const score = 1 - misses / total;
      if (score >= 0.8) edges.push({ score, a, b, length });
    }
  }
  // Haqiqiy chet: uchlarida katta burchak kvadratlari (14 pt — doirachadan ~1,5 baravar katta), so'ng eng
  // uzuni. Bo'yalgan doirachalar ustuni ham "chet"ga o'xshaydi — ular ro'yxatdan haqiqiy chetni siqib chiqarmasin
  const endSize = (edge) => Math.round(((edge.a.size + edge.b.size) / 2) * 2);
  edges.sort(
    (p, q) => Math.round(q.score * 10) - Math.round(p.score * 10) || endSize(q) - endSize(p) || q.length - p.length
  );
  edges = edges.slice(0, 200); // soxta chetlar ko'p bo'lsa ham haqiqiysi ro'yxatda qolsin (qiya tutilganda)

  // 2) Ikki chetdan to'rtburchak: A4 shakli, qarama-qarshi tomonlari deyarli teng, burchaklari 90° ga yaqin
  const shapes = [];
  for (let i = 0; i < edges.length; i += 1) {
    for (let j = i + 1; j < edges.length; j += 1) {
      let [left, right] = [edges[i], edges[j]];
      if (new Set([left.a, left.b, right.a, right.b]).size < 4) continue;
      if (left.a.x + left.b.x > right.a.x + right.b.x) [left, right] = [right, left];
      const corners = [left.a, right.a, right.b, left.b];
      const top = distance(corners[0], corners[1]);
      const bottom = distance(corners[3], corners[2]);
      const leftSide = distance(corners[0], corners[3]);
      const rightSide = distance(corners[1], corners[2]);
      if (Math.abs((top + bottom) / (leftSide + rightSide) - shape) / shape > 0.3) continue;
      const sizes = corners.map((corner) => corner.size);
      if ((Math.max(...sizes) - Math.min(...sizes)) / Math.max(...sizes) > 0.45) continue;
      if (Math.max(top, bottom) > 1.5 * Math.min(top, bottom)) continue;
      if (Math.max(leftSide, rightSide) > 1.5 * Math.min(leftSide, rightSide)) continue;
      let area = 0;
      let turns = 0;
      let rectangular = true;
      for (let k = 0; k < 4; k += 1) {
        const p = corners[(k + 3) % 4];
        const q = corners[k];
        const s = corners[(k + 1) % 4];
        const ax = p.x - q.x;
        const ay = p.y - q.y;
        const bx = s.x - q.x;
        const by = s.y - q.y;
        if (Math.abs(ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by)) > Math.cos((55 * Math.PI) / 180)) {
          rectangular = false;
        }
        turns += Math.sign(ax * by - ay * bx);
        area += q.x * s.y - s.x * q.y;
      }
      area = Math.abs(area) / 2;
      if (!rectangular || Math.abs(turns) !== 4) continue;
      if (area < 0.6 * ((top + bottom) / 2) * ((leftSide + rightSide) / 2)) continue;
      shapes.push({ area, corners });
    }
  }
  shapes.sort((p, q) => q.area - p.area);

  // 3) Aniq tekshiruv: har bir chet belgisi o'z joyida qora, oralari va tepa cheti oq qog'oz
  const sides = [page.corner, page.width - page.corner];
  const marks = [];
  const blanks = [];
  for (let k = 1; k <= page.edgeMarks; k += 1) for (const x of sides) marks.push([x, page.corner + (k * span) / steps]);
  for (let k = 0; k < steps; k += 1) {
    for (const part of [0.3, 0.5, 0.7]) for (const x of sides) blanks.push([x, page.corner + ((k + part) * span) / steps]);
  }
  for (let k = 0; k < 12; k += 1) blanks.push([page.corner + 30 + (k * (page.width - 2 * page.corner - 60)) / 11, page.corner]);
  const pageCorners = [
    [page.corner, page.corner],
    [page.width - page.corner, page.corner],
    [page.width - page.corner, page.height - page.corner],
    [page.corner, page.height - page.corner],
  ];
  let best = null;
  let bestScore = 0;
  for (const { corners } of shapes) {
    const map = perspectiveMap(pageCorners, corners.map((corner) => [corner.x, corner.y]));
    if (!map) continue;
    const sidePx = (distance(corners[0], corners[3]) + distance(corners[1], corners[2])) / 2;
    const r = Math.max(1, Math.round(((page.edgeMarkSize / 2) * 0.6 * sidePx) / span));
    const sample = ([x, y]) => mean(...map(x, y), r);
    // Belgi (qora kvadrat) — kutilgan joy atrofida eng qora joy: bukilgan qog'ozda u biroz suriladi
    const reach = r * 2;
    const markSample = ([x, y]) => {
      const [u, v] = map(x, y);
      let low = 255;
      for (const dx of [-reach, -reach / 2, 0, reach / 2, reach]) {
        for (const dy of [-reach, -reach / 2, 0, reach / 2, reach]) low = Math.min(low, mean(u + dx, v + dy, r));
      }
      return low;
    };
    const blankValues = blanks.map(sample);
    const paper = median(blankValues);
    const darkness = median(pageCorners.map(markSample));
    if (paper - darkness < 30) continue;
    const threshold = (paper + darkness) / 2;
    const hits = marks.filter((mark) => markSample(mark) < threshold).length + blankValues.filter((value) => value > threshold).length;
    const score = hits / (marks.length + blanks.length);
    if (score > bestScore) {
      bestScore = score;
      best = corners;
    }
    if (score >= 0.95) break;
  }
  return bestScore >= 0.9 ? best : null;
}

/* ---------- Varaqni telefonning o'zida o'qish (ilovadagi skaner) ---------- */

/*
  backend/omr.py dagi scan_answer_sheet bilan bir xil usul, faqat kamera kadrining o'zida:
  burchaklar topilgach varaq tekislanadi, qora-oqqa ajratiladi, chet belgilari bo'yicha
  egilish tuzatiladi, har savol qatori chop etilgan halqalarga moslanadi va doirachalar
  ichining qoraygani o'lchanadi. Surat serverga yuborilmaydi — natija bir zumda.
*/
// Tekislangan varaqda 1 punkt = 2 piksel; to'liq A4 dagi EvalBee uslubidagi titulda 1,5 (doirachalar
// kattaroq — aniqlik o'sha, o'qish ~25% tez). Titul tuzilishi kelganda SHEET_PAGE bilan birga o'rnatiladi
let READ_SCALE = 2;
const FILLED_RATIO = 0.5;
const UNSURE_RATIO = 0.25;
const NAME_BOX = [120, 80, 420, 100];

// Burchak kvadratining aniq markazi (kichik kadrda topilgani taxminiy) — atrofidagi qora dog' markazi
function refineCorner(gray, width, height, x, y, radius) {
  const r = Math.max(3, Math.round(radius));
  let low = 255;
  let high = 0;
  for (let dy = -r; dy <= r; dy += 1) {
    for (let dx = -r; dx <= r; dx += 1) {
      const px = Math.round(x) + dx;
      const py = Math.round(y) + dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const value = gray[py * width + px];
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  if (high - low < 30) return { x, y };
  const threshold = (low + high) / 2;
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let dy = -r; dy <= r; dy += 1) {
    for (let dx = -r; dx <= r; dx += 1) {
      const px = Math.round(x) + dx;
      const py = Math.round(y) + dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      if (gray[py * width + px] < threshold) {
        sumX += px;
        sumY += py;
        count += 1;
      }
    }
  }
  return count ? { x: sumX / count, y: sumY / count } : { x, y };
}

// Tekislangan varaq: qora-oq (1 — qora) va kulrang nusxa; bir kadr uchun bir marta tayyorlanadi
function prepareSheetFrame(gray, width, height, corners) {
  const page = SHEET_PAGE;
  const W = Math.round(page.width * READ_SCALE);
  const H = Math.round(page.height * READ_SCALE);
  const pageCorners = [
    [page.corner, page.corner],
    [page.width - page.corner, page.corner],
    [page.width - page.corner, page.height - page.corner],
    [page.corner, page.height - page.corner],
  ].map(([x, y]) => [x * READ_SCALE, y * READ_SCALE]);
  const h = perspectiveMatrix(pageCorners, corners.map((corner) => [corner.x, corner.y]));
  if (!h) return null;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h;

  // Perspektivani to'g'rilash (bilinear) — chetdan tashqarisi oq. Har piksel uchun massiv
  // yaratilmaydi (2 mln piksel — telefonda eng sekin joyi shu edi)
  const warped = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const w = h6 * x + h7 * y + 1;
      const u = (h0 * x + h1 * y + h2) / w;
      const v = (h3 * x + h4 * y + h5) / w;
      const x0 = Math.floor(u);
      const y0 = Math.floor(v);
      if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) {
        warped[y * W + x] = 255;
        continue;
      }
      const fx = u - x0;
      const fy = v - y0;
      const i = y0 * width + x0;
      const top = gray[i] + (gray[i + 1] - gray[i]) * fx;
      const bottom = gray[i + width] + (gray[i + width + 1] - gray[i + width]) * fx;
      warped[y * W + x] = top + (bottom - top) * fy;
    }
  }

  // Yengil xiralash (3×3, [1 2 1]×[1 2 1]) — ikki o'tishda: avval gorizontal, keyin vertikal.
  // So'ng mahalliy o'rtacha bo'yicha qora-oq (serverdagi adaptiveThreshold kabi)
  const across = new Uint16Array(W * H);
  for (let y = 0; y < H; y += 1) {
    const start = y * W;
    for (let x = 0; x < W; x += 1) {
      const left = warped[start + (x > 0 ? x - 1 : 0)];
      const right = warped[start + (x < W - 1 ? x + 1 : W - 1)];
      across[start + x] = left + 2 * warped[start + x] + right;
    }
  }
  const blurred = new Float32Array(W * H);
  for (let y = 0; y < H; y += 1) {
    const up = (y > 0 ? y - 1 : 0) * W;
    const down = (y < H - 1 ? y + 1 : H - 1) * W;
    const start = y * W;
    for (let x = 0; x < W; x += 1) blurred[start + x] = (across[up + x] + 2 * across[start + x] + across[down + x]) / 16;
  }
  const row = W + 1;
  const integral = new Float64Array(row * (H + 1));
  for (let y = 0; y < H; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < W; x += 1) {
      rowSum += blurred[y * W + x];
      integral[(y + 1) * row + x + 1] = integral[y * row + x + 1] + rowSum;
    }
  }
  const half = Math.round(40 * READ_SCALE) >> 1;
  // Qog'oz yorqinligi: atrofdagi (~9 pt) eng yorug' nuqta. Soya chegarasida o'rtacha yorqinlik aralashib
  // ketadi — soyadagi oq qog'oz "qora" bo'lib qolmasligi uchun nuqta qog'ozdan sezilarli qora bo'lishi ham
  // shart (aks holda soyada imtihon kodi kataklari noto'g'ri o'qilib, titul "boshqa imtihonniki" bo'lib qolardi)
  const paper = paperBrightness(blurred, W, H, Math.max(2, Math.round(9 * READ_SCALE)));
  const binary = new Uint8Array(W * H);
  // Qora piksellar soni uchun integral — kvadrat ichidagi ulush bir zumda (qora-oq bilan bir o'tishda)
  const binaryIntegral = new Int32Array(row * (H + 1));
  const left = new Int32Array(W);
  const right = new Int32Array(W);
  for (let x = 0; x < W; x += 1) {
    left[x] = Math.max(0, x - half);
    right[x] = Math.min(W, x + half + 1);
  }
  for (let y = 0; y < H; y += 1) {
    const top = Math.max(0, y - half) * row;
    const bottom = Math.min(H, y + half + 1) * row;
    const rows = (bottom - top) / row;
    const start = y * W;
    let rowSum = 0;
    for (let x = 0; x < W; x += 1) {
      const x0 = left[x];
      const x1 = right[x];
      const mean = (integral[bottom + x1] - integral[top + x1] - integral[bottom + x0] + integral[top + x0]) / ((x1 - x0) * rows);
      const value = blurred[start + x];
      const dark = value <= mean - 18 && value <= paper[start + x] * 0.8 ? 1 : 0;
      binary[start + x] = dark;
      rowSum += dark;
      binaryIntegral[(y + 1) * row + x + 1] = binaryIntegral[y * row + x + 1] + rowSum;
    }
  }
  return { W, H, warped, binary, binaryIntegral, masks: new Map() };
}

// Har nuqta atrofidagi to'rtburchakdagi eng katta qiymat: x bo'yicha [−left, +right], y bo'yicha [−up, +down]
// piksel. Ikki o'tishda, har biri O(n) (van Herk)
function slidingMaxBox(source, width, height, left, right, up, down) {
  const longest = Math.max(width + left + right, height + up + down);
  const line = new Float32Array(longest);
  const ahead = new Float32Array(longest);
  const behind = new Float32Array(longest);
  const pass = (input, output, count, length, stride, step, before, after) => {
    const size = before + after + 1;
    const total = length + before + after;
    for (let index = 0; index < count; index += 1) {
      const base = index * stride;
      line.fill(-1, 0, total);
      for (let i = 0; i < length; i += 1) line[before + i] = input[base + i * step];
      for (let i = 0; i < total; i += 1) ahead[i] = i % size === 0 ? line[i] : Math.max(ahead[i - 1], line[i]);
      for (let i = total - 1; i >= 0; i -= 1) {
        behind[i] = i === total - 1 || (i + 1) % size === 0 ? line[i] : Math.max(behind[i + 1], line[i]);
      }
      for (let i = 0; i < length; i += 1) output[base + i * step] = Math.max(behind[i], ahead[i + before + after]);
    }
  };
  const across = new Float32Array(width * height);
  const result = new Float32Array(width * height);
  pass(source, across, height, width, width, 1, left, right); // qatorlar bo'ylab
  pass(across, result, width, height, 1, width, up, down); // ustunlar bo'ylab
  return result;
}

// Har nuqta atrofidagi (±reach piksel kvadrat) eng katta qiymat
function slidingMax2D(source, width, height, reach) {
  return slidingMaxBox(source, width, height, reach, reach, reach, reach);
}

// Qog'oz yorqinligi soya chegarasida ham to'g'ri: chap / o'ng / yuqori / past yarim-oynalardagi eng yorug'
// joyning eng xirasi. Soya chegarasi yonida chegaradan o'tmaydigan tomon soyadagi qog'ozni beradi;
// bo'yalgan doiracha esa har tomondan oq qog'oz bilan o'ralgan — u qoraligicha qoladi
function paperBrightness(source, width, height, reach) {
  const sides = [
    slidingMaxBox(source, width, height, reach, 0, reach, reach),
    slidingMaxBox(source, width, height, 0, reach, reach, reach),
    slidingMaxBox(source, width, height, reach, reach, reach, 0),
    slidingMaxBox(source, width, height, reach, reach, 0, reach),
  ];
  const result = sides[0];
  for (let i = 0; i < result.length; i += 1) {
    result[i] = Math.min(result[i], sides[1][i], sides[2][i], sides[3][i]);
  }
  return result;
}

// Doiracha atrofidagi halqa (chop etilgan chegara) va ichki doira — nuqtalar ro'yxati
function bubbleMasks(sheet, radius) {
  const key = Math.round(radius * 100);
  if (!sheet.masks.has(key)) {
    const size = Math.round(radius * READ_SCALE * 1.4);
    const unit = Math.max(1, size / 1.4);
    const ring = [];
    const inner = [];
    for (let dy = -size; dy <= size; dy += 1) {
      for (let dx = -size; dx <= size; dx += 1) {
        const distance = Math.sqrt(dx * dx + dy * dy) / unit;
        if (distance >= 0.82 && distance <= 1.18) ring.push(dy * sheet.W + dx, dx, dy);
        if (distance <= 0.55) inner.push(dy * sheet.W + dx, dx, dy);
      }
    }
    sheet.masks.set(key, { ring, inner });
  }
  return sheet.masks.get(key);
}

// Niqob ostidagi qora ulush (punktlardagi nuqta atrofida); varaqdan tashqarisi oq hisoblanadi
function maskFill(sheet, mask, x, y) {
  const cx = Math.round(x * READ_SCALE);
  const cy = Math.round(y * READ_SCALE);
  const { W, H, binary } = sheet;
  if (cx < 0 || cy < 0 || cx >= W || cy >= H) return 0;
  const base = cy * W + cx;
  let dark = 0;
  for (let i = 0; i < mask.length; i += 3) {
    const px = cx + mask[i + 1];
    const py = cy + mask[i + 2];
    if (px >= 0 && py >= 0 && px < W && py < H) dark += binary[base + mask[i]];
  }
  return dark / (mask.length / 3);
}

function boxFill(sheet, x, y, r) {
  const { W, H, binaryIntegral } = sheet;
  const row = W + 1;
  const x0 = Math.max(0, Math.round(x * READ_SCALE) - r);
  const x1 = Math.min(W, Math.round(x * READ_SCALE) + r + 1);
  const y0 = Math.max(0, Math.round(y * READ_SCALE) - r);
  const y1 = Math.min(H, Math.round(y * READ_SCALE) + r + 1);
  if (x1 <= x0 || y1 <= y0) return 0;
  return (
    (binaryIntegral[y1 * row + x1] - binaryIntegral[y0 * row + x1] - binaryIntegral[y1 * row + x0] + binaryIntegral[y0 * row + x0]) /
    ((x1 - x0) * (y1 - y0))
  );
}

// Chetdagi tekislash belgilarining haqiqiy joyi (kutilgan joy atrofida qora kvadrat)
function edgeMarkOffsets(sheet, marks) {
  const offsets = { left: [], right: [] };
  for (const mark of marks) {
    const y = SHEET_PAGE.height - mark.y;
    const found = locateMark(sheet, mark.x, y, mark.r, 9);
    if (found) offsets[mark.ref].push([y, found[0], found[1]]);
  }
  offsets.left.sort((a, b) => a[0] - b[0]);
  offsets.right.sort((a, b) => a[0] - b[0]);
  return offsets;
}

// Kutilgan joy (x, y — punktlarda) atrofidagi (±window) qora kvadrat: haqiqiy joyi farqi [dx, dy] yoki null
function locateMark(sheet, x, y, half, window) {
  const { W, H, binary } = sheet;
  const x0 = Math.max(0, Math.round((x - window) * READ_SCALE));
  const y0 = Math.max(0, Math.round((y - window) * READ_SCALE));
  const x1 = Math.min(W, Math.round((x + window) * READ_SCALE));
  const y1 = Math.min(H, Math.round((y + window) * READ_SCALE));
  if (x1 <= x0 || y1 <= y0) return null;
  const pw = x1 - x0;
  const seen = new Uint8Array(pw * (y1 - y0));
  const expected = (2 * half * READ_SCALE) ** 2;
  let best = null;
  for (let start = 0; start < seen.length; start += 1) {
    const sx = start % pw;
    const sy = (start - sx) / pw;
    if (seen[start] || !binary[(y0 + sy) * W + x0 + sx]) continue;
    const stack = [start];
    seen[start] = 1;
    let area = 0;
    let sumX = 0;
    let sumY = 0;
    while (stack.length) {
      const index = stack.pop();
      const px = index % pw;
      const py = (index - px) / pw;
      area += 1;
      sumX += px;
      sumY += py;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= pw || ny >= y1 - y0) continue;
          const next = ny * pw + nx;
          if (seen[next] || !binary[(y0 + ny) * W + x0 + nx]) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    if (area < 0.4 * expected || area > 2.2 * expected) continue;
    const cx = sumX / area / READ_SCALE + x0 / READ_SCALE;
    const cy = sumY / area / READ_SCALE + y0 / READ_SCALE;
    const distance = (cx - x) ** 2 + (cy - y) ** 2;
    if (!best || distance < best[0]) best = [distance, cx - x, cy - y];
  }
  return best ? [best[1], best[2]] : null;
}

function interpolateOffset(points, y) {
  if (!points.length) return [0, 0];
  if (y <= points[0][0]) return [points[0][1], points[0][2]];
  const last = points[points.length - 1];
  if (y >= last[0]) return [last[1], last[2]];
  for (let i = 1; i < points.length; i += 1) {
    const [y1, dx1, dy1] = points[i - 1];
    const [y2, dx2, dy2] = points[i];
    if (y1 <= y && y <= y2) {
      const t = y2 > y1 ? (y - y1) / (y2 - y1) : 0;
      return [dx1 + (dx2 - dx1) * t, dy1 + (dy2 - dy1) * t];
    }
  }
  return [0, 0];
}

/*
  Milliy sertifikat titulining shtrix-kodi (EAN-13, sarlavhada): "2" + o'quvchi ID (4) + bet (2) + test (5) + nazorat.
  Joyi va modul eni titul tuzilishidan ma'lum — bir necha gorizontal chiziqda har modul o'rtasi o'lchanadi, ozgina
  siljish va cho'zilish bilan qidiriladi (serverdagi omr.read_sheet_barcode bilan bir xil). Worker ichida ham
  ishlaydi — hamma jadval shu funksiya ichida. Natija: { number, serial, page, test } yoki null.
*/
function readSheetBarcode(sheet, bubbles) {
  const box = bubbles.find((bubble) => bubble.kind === "barcode");
  if (!box) return null;
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const R = L.map((code) => [...code].map((bit) => (bit === "0" ? "1" : "0")).join(""));
  const G = R.map((code) => [...code].reverse().join(""));
  const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const checkDigit = (digits) => {
    let total = 0;
    for (let i = 0; i < 12; i += 1) total += Number(digits[i]) * (i % 2 ? 3 : 1);
    return (10 - (total % 10)) % 10;
  };
  const decode = (bits) => {
    if (bits.slice(0, 3) !== "101" || bits.slice(45, 50) !== "01010" || bits.slice(92) !== "101") return null;
    let digits = "";
    let parity = "";
    for (let i = 0; i < 6; i += 1) {
      const chunk = bits.slice(3 + i * 7, 10 + i * 7);
      if (L.includes(chunk)) {
        digits += L.indexOf(chunk);
        parity += "L";
      } else if (G.includes(chunk)) {
        digits += G.indexOf(chunk);
        parity += "G";
      } else return null;
    }
    if (!PARITY.includes(parity)) return null;
    for (let i = 0; i < 6; i += 1) {
      const chunk = bits.slice(50 + i * 7, 57 + i * 7);
      if (!R.includes(chunk)) return null;
      digits += R.indexOf(chunk);
    }
    const value = PARITY.indexOf(parity) + digits;
    if (checkDigit(value) !== Number(value[12]) || !"23".includes(value[0]) || !Number(value.slice(5, 7))) return null;
    // "3…" — raqamli bo'sh titul: ID o'rnida nusxa raqami
    const named = value[0] === "2";
    const id = Number(value.slice(1, 5));
    return { number: named ? id : 0, serial: named ? 0 : id, page: Number(value.slice(5, 7)), test: Number(value.slice(7, 12)) };
  };

  const MODULES = 95;
  const module = box.w / MODULES;
  const left = box.x;
  const middle = SHEET_PAGE.height - box.y;
  const margin = 6;
  const x1 = Math.max(0, Math.round((left - margin) * READ_SCALE));
  const x2 = Math.min(sheet.W, Math.round((left + box.w + margin) * READ_SCALE));
  for (const dy of [0, -0.22, 0.22]) {
    const top = Math.round((middle + dy * box.h - 0.18 * box.h) * READ_SCALE);
    const bottom = Math.round((middle + dy * box.h + 0.18 * box.h) * READ_SCALE);
    if (top < 0 || bottom > sheet.H || bottom - top < 2 || x2 - x1 < 10) continue;
    // Ustunlar bo'yicha o'rtacha yorqinlik (profil)
    const profile = new Float32Array(x2 - x1);
    for (let x = x1; x < x2; x += 1) {
      let sum = 0;
      for (let y = top; y < bottom; y += 1) sum += sheet.warped[y * sheet.W + x];
      profile[x - x1] = sum / (bottom - top);
    }
    const at = (pt) => {
      const position = pt * READ_SCALE - x1;
      const index = Math.floor(position);
      if (index < 0) return profile[0];
      if (index >= profile.length - 1) return profile[profile.length - 1];
      const t = position - index;
      return profile[index] * (1 - t) + profile[index + 1] * t;
    };
    for (const stretch of [1, 0.985, 1.015, 0.97, 1.03]) {
      for (let shift = -margin; shift <= margin + 0.01; shift += 0.25) {
        const values = [];
        let low = Infinity;
        let high = -Infinity;
        for (let i = 0; i < MODULES; i += 1) {
          const value = at(left + shift + (i + 0.5) * module * stretch);
          values.push(value);
          low = Math.min(low, value);
          high = Math.max(high, value);
        }
        if (high - low < 40) break;
        const threshold = (low + high) / 2;
        const found = decode(values.map((value) => (value < threshold ? "1" : "0")).join(""));
        if (found) return found;
      }
    }
  }
  return null;
}

// Tayyorlangan varaqdan javoblarni o'qish (doirachalar joyi — serverdan olingan titul tuzilishi)
function readSheetAnswers(sheet, bubbles, page = 1) {
  const pageBubbles = bubbles.filter((bubble) => bubble.page === page);
  const offsets = edgeMarkOffsets(sheet, pageBubbles.filter((bubble) => bubble.kind === "mark"));
  const leftX = SHEET_PAGE.corner;
  const rightX = SHEET_PAGE.width - SHEET_PAGE.corner;
  const corrected = (x, y) => {
    const [ldx, ldy] = interpolateOffset(offsets.left, y);
    const [rdx, rdy] = interpolateOffset(offsets.right, y);
    const t = Math.min(1, Math.max(0, (x - leftX) / (rightX - leftX)));
    return [x + ldx + (rdx - ldx) * t, y + ldy + (rdy - ldy) * t];
  };

  // 7-versiya: har 5 savollik blok burchagidagi kvadratlar — doiracha joyi o'z blokining 4 kvadrati
  // orasida (bilinear) aniqlanadi; topilmagan kvadrat o'rniga chet belgilari bo'yicha joy
  const anchorShift = new Map();
  for (const anchor of pageBubbles) {
    if (anchor.kind !== "anchor") continue;
    const x = anchor.x;
    const y = SHEET_PAGE.height - anchor.y;
    const [cx, cy] = corrected(x, y);
    const [fx, fy] = locateMark(sheet, cx, cy, anchor.r, 5) || [0, 0];
    anchorShift.set(anchor.letter, [x, y, cx + fx - x, cy + fy - y]);
  }
  const placed = (bubble) => {
    const x = bubble.x;
    const y = SHEET_PAGE.height - bubble.y;
    const block = bubble.block;
    if (!block || block.some((corner) => !anchorShift.has(corner))) return corrected(x, y);
    const [topLeft, topRight, bottomRight, bottomLeft] = block.map((corner) => anchorShift.get(corner));
    const u = (x - topLeft[0]) / (topRight[0] - topLeft[0]);
    const v = (y - topLeft[1]) / (bottomLeft[1] - topLeft[1]);
    const weights = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];
    const shifts = [topLeft, topRight, bottomRight, bottomLeft];
    let dx = 0;
    let dy = 0;
    weights.forEach((weight, index) => {
      dx += weight * shifts[index][2];
      dy += weight * shifts[index][3];
    });
    return [x + dx, y + dy];
  };

  // Har savol qatori chop etilgan halqalari ustiga moslanadi (ustun bo'yicha tepadan pastga)
  const rows = new Map();
  for (const bubble of pageBubbles) {
    if (["mark", "code", "anchor", "write", "page_image", "barcode"].includes(bubble.kind)) continue;
    if (!rows.has(bubble.ref)) rows.set(bubble.ref, []);
    rows.get(bubble.ref).push(bubble);
  }
  const ordered = [...rows.entries()].sort(
    ([, a], [, b]) => Math.round(a[0].x / 40) - Math.round(b[0].x / 40) || b[0].y - a[0].y
  );
  const rowShift = new Map();
  const aligned = [];
  for (const [ref, row] of ordered) {
    const centers = row.map(placed);
    const [x0, y0] = centers[0];
    let nearest = null;
    for (const item of aligned) {
      const distance = (item[0] - x0) ** 2 + (item[1] - y0) ** 2;
      if (!nearest || distance < nearest[0]) nearest = [distance, item];
    }
    const start = nearest ? nearest[1][2] : [0, 0];
    const far = !nearest || Math.abs(nearest[1][0] - x0) >= 40 || Math.abs(nearest[1][1] - y0) >= 60;
    const reach = far ? 8 : 5;
    const radius = row[0].r;
    const { ring } = bubbleMasks(sheet, radius);
    let best = null;
    for (let gy = -reach; gy <= reach; gy += 1) {
      for (let gx = -reach; gx <= reach; gx += 1) {
        const dx = start[0] + gx * radius * 0.16;
        const dy = start[1] + gy * radius * 0.16;
        let score = 0;
        for (const [cx, cy] of centers) score += maskFill(sheet, ring, cx + dx, cy + dy);
        if (!best || score > best[0]) best = [score, dx, dy];
      }
    }
    rowShift.set(ref, [best[1], best[2]]);
    aligned.push([x0, y0, [best[1], best[2]]]);
  }

  const codeBits = new Map();
  const questions = new Map();
  const positions = {}; // {savol: {harf: [x, y, r]}} — qatorga moslangan joyi (punktlarda)
  const highlights = []; // bo'yalgan ID va variant doirachalari — natija rasmida sariq halqa
  const idRows = new Map();
  const variantRatios = new Map();
  const certRows = new Map(); // DTM: majburiy fan sertifikati — Ha / Yo'q
  const certBalls = new Map(); // 14-versiya: asosiy fan — Milliy sertifikat bali (4 ustun × 0–9)
  const certLevels = new Map(); // 14-versiya: chet tili — CEFR darajasi
  const written = []; // yozma javob kataklari: varaqdagi joyi (punktlarda) — rasm qilib qirqiladi
  const pageImages = []; // Milliy sertifikat tituli: esse / yechim beti — butunligicha rasm
  for (const bubble of pageBubbles) {
    if (bubble.kind === "mark" || bubble.kind === "anchor" || bubble.kind === "barcode") continue;
    const [x, y] = placed(bubble);
    if (bubble.kind === "page_image") {
      pageImages.push({ ref: bubble.ref, label: bubble.label, page: Number(bubble.letter), x, y, w: bubble.w, h: bubble.h });
      continue;
    }
    if (bubble.kind === "write") {
      written.push({ ref: bubble.ref, label: bubble.label, x, y, w: bubble.w, h: bubble.h });
      continue;
    }
    if (bubble.kind === "code") {
      // Kod katagi: atrofidagi bir necha joydan eng qorasi (serverdagi _fill_ratio square). Kataklar
      // orasi keng (≈40 pt) — qog'oz bukilib siljigan katak ham topilsin
      const inner = Math.max(2, Math.round(bubble.r * READ_SCALE * 0.55));
      const shift = bubble.r * 1.6;
      let ratio = 0;
      for (const dx of [-shift, -shift / 2, 0, shift / 2, shift]) {
        for (const dy of [-shift, -shift / 2, 0, shift / 2, shift]) ratio = Math.max(ratio, boxFill(sheet, x + dx, y + dy, inner));
      }
      codeBits.set(Number(bubble.letter), ratio);
      continue;
    }
    const [dx, dy] = rowShift.get(bubble.ref);
    const { inner } = bubbleMasks(sheet, bubble.r);
    let ratio = 0;
    for (const ox of [-0.1, 0, 0.1]) {
      for (const oy of [-0.1, 0, 0.1]) ratio = Math.max(ratio, maskFill(sheet, inner, x + dx + ox * bubble.r, y + dy + oy * bubble.r));
    }
    if (bubble.kind === "cert" || bubble.kind === "certball" || bubble.kind === "certlevel") {
      if (ratio >= FILLED_RATIO) highlights.push([x + dx, y + dy, bubble.r]);
      if (bubble.kind === "cert") {
        if (!certRows.has(bubble.ref)) certRows.set(bubble.ref, { label: bubble.label, ratios: {} });
        certRows.get(bubble.ref).ratios[bubble.letter] = ratio;
      } else if (bubble.kind === "certball") {
        const [key, column] = bubble.ref.replace(/^certball/, "").split("#");
        if (!certBalls.has(key)) certBalls.set(key, { label: bubble.label, columns: {} });
        const columns = certBalls.get(key).columns;
        if (!columns[column]) columns[column] = {};
        columns[column][bubble.letter] = ratio;
      } else {
        const key = bubble.ref.replace(/^certlevel/, "");
        if (!certLevels.has(key)) certLevels.set(key, { label: bubble.label, ratios: {} });
        certLevels.get(key).ratios[bubble.letter] = ratio;
      }
      continue;
    }
    if (bubble.kind === "id" || bubble.kind === "variant") {
      if (ratio >= FILLED_RATIO) highlights.push([x + dx, y + dy, bubble.r]);
      if (bubble.kind === "variant") {
        variantRatios.set(bubble.letter, ratio);
        continue;
      }
      if (!idRows.has(bubble.ref)) idRows.set(bubble.ref, new Map());
      idRows.get(bubble.ref).set(bubble.letter, ratio);
      continue;
    }
    if (!questions.has(bubble.ref)) {
      questions.set(bubble.ref, { ref: bubble.ref, label: bubble.label, kind: bubble.kind, options: [], ratios: {} });
    }
    if (!positions[bubble.ref]) positions[bubble.ref] = {};
    positions[bubble.ref][bubble.letter] = [x + dx, y + dy, bubble.r];
    const entry = questions.get(bubble.ref);
    entry.options.push(bubble.letter);
    entry.ratios[bubble.letter] = ratio;
  }

  const answers = {};
  const result = [];
  for (const entry of questions.values()) {
    const filled = entry.options.filter((letter) => entry.ratios[letter] >= FILLED_RATIO);
    const unsure = entry.options.filter((letter) => entry.ratios[letter] >= UNSURE_RATIO && entry.ratios[letter] < FILLED_RATIO);
    let status;
    if (entry.kind === "multi") status = unsure.length ? "unsure" : filled.length ? "ok" : "empty";
    else if (filled.length > 1) status = "multiple";
    else if (filled.length) status = unsure.length ? "unsure" : "ok";
    else status = unsure.length ? "unsure" : "empty";
    const chosen = entry.kind === "multi" || filled.length === 1 ? filled.join(",") : "";
    if (chosen) answers[String(entry.ref)] = chosen;
    result.push({ ...entry, chosen, status });
  }

  let sheetNumber = null;
  let numberStatus = "none";
  if (idRows.size) {
    const digits = [...idRows.keys()].sort().map((ref) => {
      const filled = [...idRows.get(ref).entries()].filter(([, ratio]) => ratio >= FILLED_RATIO).map(([digit]) => digit);
      return filled.length === 1 ? filled[0] : null;
    });
    if (digits.every((digit) => digit === null)) numberStatus = "empty";
    else if (digits.some((digit) => digit === null) || Number(digits.join("")) === 0) numberStatus = "unclear";
    else {
      sheetNumber = Number(digits.join(""));
      numberStatus = "ok";
    }
  }

  const markedVariants = [...variantRatios.entries()].filter(([, ratio]) => ratio >= FILLED_RATIO).map(([name]) => name);
  const variant = markedVariants.length === 1 ? markedVariants[0] : null;

  const certificates = readSheetCertificates(certRows, certBalls, certLevels);

  let sheetCode = null;
  if (codeBits.size && [...codeBits.values()].every((ratio) => ratio >= FILLED_RATIO || ratio < UNSURE_RATIO)) {
    sheetCode = 0;
    for (const [bit, ratio] of codeBits) if (ratio >= FILLED_RATIO) sheetCode += 2 ** bit;
  }

  return {
    answers,
    questions: result,
    sheet_number: sheetNumber,
    sheet_number_status: numberStatus,
    variant,
    certificates,
    sheet_code: sheetCode,
    positions,
    highlights,
    written,
    page_images: pageImages,
  };
}

// Bitta kamera kadri: kichraytirilgan kadrda burchaklar; topilsa va titul tuzilishi bo'lsa — to'liq
// o'lchamli kadrda varaq o'qiladi. Web Worker ichida ham, asosiy oqimda ham bir xil ishlaydi
// (source — video yoki ImageBitmap)
function analyzeFrame(source, sourceWidth, sourceHeight, options) {
  const pool = analyzeFrame.pool || (analyzeFrame.pool = {});
  // crop — kadrning faqat shu qismi (manba pikselida): [x, y, eni, bo'yi]
  const context = (name, width, height, crop = [0, 0, sourceWidth, sourceHeight]) => {
    if (!pool[name]) {
      const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
      pool[name] = canvas.getContext("2d", { willReadFrequently: true });
    }
    const draw = pool[name];
    if (draw.canvas.width !== width) draw.canvas.width = width;
    if (draw.canvas.height !== height) draw.canvas.height = height;
    draw.drawImage(source, ...crop, 0, 0, width, height);
    return draw.getImageData(0, 0, width, height).data;
  };

  // Kadr kichraytiriladi (uzun tomoni 720 px) — chet belgilari ko'rinadigan darajada
  const factor = 720 / Math.max(sourceWidth, sourceHeight);
  const width = Math.round(sourceWidth * factor);
  const height = Math.round(sourceHeight * factor);
  const corners = findSheetCorners(context("probe", width, height), width, height, options.edgeMarks);
  const answer = { width, height, corners, read: null };
  if (!corners || !options.layout || options.skipRead) return answer;

  // To'liq o'lchamda faqat titul turgan qism olinadi (burchaklar atrofi) — kadrning qolgani
  // (stol, boshqa titullar) o'qilmaydi; ixcham titulda bu kadrning uchdan biri
  const scale = Math.min(1, 1600 / Math.max(sourceWidth, sourceHeight));
  const k = (sourceWidth * scale) / width; // kichik kadr pikseli → to'liq o'lcham pikseli
  const margin = Math.max(...corners.map((corner) => corner.size)) * k * 1.5 + 4;
  const xs = corners.map((corner) => corner.x * k);
  const ys = corners.map((corner) => corner.y * k);
  const left = Math.max(0, Math.floor(Math.min(...xs) - margin));
  const top = Math.max(0, Math.floor(Math.min(...ys) - margin));
  const fullWidth = Math.min(Math.round(sourceWidth * scale), Math.ceil(Math.max(...xs) + margin)) - left;
  const fullHeight = Math.min(Math.round(sourceHeight * scale), Math.ceil(Math.max(...ys) + margin)) - top;
  const pixels = context("full", fullWidth, fullHeight, [left / scale, top / scale, fullWidth / scale, fullHeight / scale]);
  const gray = new Float32Array(fullWidth * fullHeight);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = pixels[p] * 0.299 + pixels[p + 1] * 0.587 + pixels[p + 2] * 0.114;
  }
  const full = corners.map((corner) =>
    refineCorner(gray, fullWidth, fullHeight, corner.x * k - left, corner.y * k - top, corner.size * k)
  );
  const sheet = prepareSheetFrame(gray, fullWidth, fullHeight, full);
  if (!sheet) return answer;
  // Shtrix-kodli titul (Milliy sertifikat): qaysi bet ekani va (ismli titulda) kimniki ekani koddan bilinadi —
  // betlar istalgan tartibda skanerlanadi. Boshqa testning varag'i — o'qilmaydi
  const code = readSheetBarcode(sheet, options.layout.bubbles);
  if (code && options.layout.test_code !== undefined && code.test !== options.layout.test_code) {
    answer.wrongTest = true;
    return answer;
  }
  const page = code && code.page >= 1 && code.page <= (options.layout.page_count || 1) ? code.page : options.page;
  let result = readSheetAnswers(sheet, options.layout.bubbles, page);
  if (page === 1 && options.layout.old_bubbles && result.sheet_number_status !== "ok") {
    // Oldin chop etilgan 3 xonali ID'li titul
    const old = readSheetAnswers(sheet, options.layout.old_bubbles, 1);
    if (old.sheet_number_status === "ok") result = old;
  }
  result.page = page;
  result.barcode = code;
  if (code?.number) {
    // Ismli titul: ID oldindan bosilgan — bo'yalgan doirachalardan ustun
    result.sheet_number = code.number;
    result.sheet_number_status = "ok";
  }
  // Natija ekraniga faqat tekislangan kulrang varaq kerak
  answer.read = { result, sheet: { W: sheet.W, H: sheet.H, warped: sheet.warped } };
  return answer;
}

// Kadrlar alohida oqimda (Web Worker) o'qiladi — ekran va kamera qotmaydi. Worker shu fayldagi
// funksiyalarning o'zidan yig'iladi; ishlamasa (eski WebView) — null, kadr asosiy oqimda o'qiladi
function createScanWorker() {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") {
    return null;
  }
  const source = [
    `let SHEET_PAGE = ${JSON.stringify(A4_SHEET_PAGE)};`,
    `let READ_SCALE = 2;`,
    `const FILLED_RATIO = ${FILLED_RATIO};`,
    `const UNSURE_RATIO = ${UNSURE_RATIO};`,
    `const CERT_BALL_MAX = ${CERT_BALL_MAX};`,
    ...[
      perspectiveMatrix,
      perspectiveMap,
      findSheetCorners,
      cornersFromEdgeMarks,
      refineCorner,
      prepareSheetFrame,
      slidingMaxBox,
      slidingMax2D,
      paperBrightness,
      bubbleMasks,
      maskFill,
      boxFill,
      edgeMarkOffsets,
      locateMark,
      interpolateOffset,
      readSheetBarcode,
      readSheetAnswers,
      readSheetCertificates,
      analyzeFrame,
    ].map(String),
    `let layout = null;
    let page = 1;
    onmessage = ({ data }) => {
      if ("layout" in data) {
        layout = data.layout;
        page = data.page;
        SHEET_PAGE = data.sheetPage;
        READ_SCALE = SHEET_PAGE.readScale || 2;
        return;
      }
      const { bitmap, edgeMarks, skipRead } = data;
      let answer;
      try {
        answer = analyzeFrame(bitmap, bitmap.width, bitmap.height, { edgeMarks, skipRead, layout, page });
      } catch (error) {
        answer = { error: String(error) };
      }
      bitmap.close();
      postMessage(answer, answer.read ? [answer.read.sheet.warped.buffer] : []);
    };`,
  ].join("\n");
  try {
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    const worker = new Worker(url);
    worker.url = url;
    return worker;
  } catch {
    return null;
  }
}

// Titul tuzilishi: doirachalar joyi, javob kalitlari, o'quvchilar ro'yxati (ID → ism). Telefonda
// saqlanadi — varaq internetsiz ham shu yerda tekshiriladi. Internet bo'lsa yangilanib turadi
const scanLayouts = new Map();
const scanLayoutKey = (testId) => `testway-scan-layout-${testId}`;

function cachedScanLayout(testId) {
  if (!scanLayouts.has(testId)) {
    try {
      const saved = JSON.parse(localStorage.getItem(scanLayoutKey(testId)) || "null");
      if (saved) scanLayouts.set(testId, saved);
    } catch (_) {
      /* xotira yopiq */
    }
  }
  return scanLayouts.get(testId) || null;
}

function storeScanLayout(testId, layout) {
  scanLayouts.set(testId, layout);
  try {
    localStorage.setItem(scanLayoutKey(testId), JSON.stringify(layout));
  } catch (_) {
    /* xotira to'la yoki yopiq — shu sessiyada xotirada qoladi */
  }
}

async function loadScanLayout(testId, { fresh = false } = {}) {
  if (!fresh && cachedScanLayout(testId)) return cachedScanLayout(testId);
  try {
    const layout = await api(`/api/teacher/tests/${testId}/scan/layout`);
    storeScanLayout(testId, layout);
    return layout;
  } catch (error) {
    // Internet yo'q — oldin saqlangani bilan ishlanadi
    const saved = cachedScanLayout(testId);
    if (!saved) throw error;
    return saved;
  }
}

// Varaqdagi ID bo'yicha o'quvchi — saqlangan ro'yxatdan (imtihon ro'yxati, bo'lmasa maktab o'quvchisi)
function localSheetMatch(layout, number) {
  if (!number) return null;
  const student = (layout.students || []).find((item) => item.number === number);
  if (student) return { id: student.id, name: student.name, status: student.status, variant: student.variant };
  const pupil = (layout.school_students || []).find((item) => item.code === number);
  return pupil ? { id: null, name: pupil.name, status: "pending", variant: null, school: true } : null;
}

// Natija ekrani: tekislangan varaq, doirachalar ustida rang — yashil (to'g'ri), qizil (xato),
// sariq (to'g'ri javob, o'quvchi belgilamagan); shubhali qator — to'q sariq ramka
function paintSheetView(canvas, view, questions, key) {
  const { sheet, positions } = view;
  if (!view.base) {
    view.base = document.createElement("canvas");
    view.base.width = sheet.W;
    view.base.height = sheet.H;
    const context = view.base.getContext("2d");
    const image = context.createImageData(sheet.W, sheet.H);
    for (let i = 0; i < sheet.warped.length; i += 1) {
      image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = sheet.warped[i];
      image.data[i * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
  }
  canvas.width = sheet.W;
  canvas.height = sheet.H;
  const draw = canvas.getContext("2d");
  draw.drawImage(view.base, 0, 0);
  const colors = { right: "#16a34a", wrong: "#dc2626", missed: "#eab308" };
  // O'qilgan ID va variant doirachalari — sariq halqa
  for (const [x, y, r] of view.highlights || []) {
    draw.beginPath();
    draw.arc(x * READ_SCALE, y * READ_SCALE, r * READ_SCALE * 1.15, 0, Math.PI * 2);
    draw.lineWidth = 4;
    draw.strokeStyle = colors.missed;
    draw.stroke();
  }
  for (const question of questions) {
    const spots = positions[question.ref];
    if (!spots) continue;
    const right = new Set((key[String(question.ref)] || "").split(",").filter(Boolean));
    const chosen = new Set((question.chosen || "").split(",").filter(Boolean));
    for (const [letter, [x, y, r]] of Object.entries(spots)) {
      const color = chosen.has(letter)
        ? right.size && !right.has(letter)
          ? colors.wrong
          : colors.right
        : right.has(letter)
          ? colors.missed
          : null;
      if (!color) continue;
      draw.beginPath();
      if (color === colors.missed) {
        // To'g'ri javob, o'quvchi belgilamagan — doiracha o'rtasida kichik nuqta
        draw.arc(x * READ_SCALE, y * READ_SCALE, r * READ_SCALE * 0.38, 0, Math.PI * 2);
        draw.fillStyle = color;
        draw.fill();
        continue;
      }
      draw.arc(x * READ_SCALE, y * READ_SCALE, r * READ_SCALE * 1.1, 0, Math.PI * 2);
      draw.globalAlpha = 0.45;
      draw.fillStyle = color;
      draw.fill();
      draw.globalAlpha = 1;
      draw.lineWidth = 3;
      draw.strokeStyle = color;
      draw.stroke();
    }
    if (question.status === "multiple" || question.status === "unsure") {
      const points = Object.values(spots);
      const r = points[0][2] * READ_SCALE * 1.6;
      const xs = points.map(([x]) => x * READ_SCALE);
      const ys = points.map(([, y]) => y * READ_SCALE);
      draw.lineWidth = 3;
      draw.strokeStyle = "#f97316";
      draw.strokeRect(Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) - Math.min(...xs) + 2 * r, Math.max(...ys) - Math.min(...ys) + 2 * r);
    }
  }
}

// Varaqdagi belgilanadigan savollar bo'yicha: to'g'ri / xato / bo'sh (kalit bo'yicha)
function sheetScore(questions, key) {
  const score = { right: 0, wrong: 0, empty: 0 };
  for (const question of questions) {
    const right = key[String(question.ref)];
    if (!right) continue;
    const chosen = (question.chosen || "").split(",").filter(Boolean).sort().join(",");
    if (!chosen) score.empty += 1;
    else if (chosen === right) score.right += 1;
    else score.wrong += 1;
  }
  return score;
}

// Ism yozilgan katak (tekislangan varaqdan) — o'qituvchi ismni ko'rib yozishi uchun
function sheetNameImage(sheet) {
  const [x1, y1, x2, y2] = (SHEET_PAGE.nameArea || NAME_BOX).map((value) => Math.round(value * READ_SCALE));
  const left = Math.max(0, x1 - 4);
  const top = Math.max(0, y1 - 4);
  return sheetCropImage(sheet, left, top, Math.min(sheet.W, x2 + 4) - left, Math.min(sheet.H, y2 + 4) - top);
}

// Yozma javob kataklari (36a, 36b …) — tekislangan varaqdan JPEG rasm. Skaner ularni o'qimaydi:
// o'qituvchi keyin «Yozma javoblar» bo'limida rasmga qarab ✓ yoki ✗ qo'yadi
const WRITTEN_MARGIN = 3; // katak atrofidan qo'shib olinadigan joy (pt) — backend/omr.py bilan bir xil

function sheetWrittenImages(sheet, boxes) {
  return (boxes || [])
    .map((box) => {
      const left = Math.max(0, Math.round((box.x - box.w / 2 - WRITTEN_MARGIN) * READ_SCALE));
      const top = Math.max(0, Math.round((box.y - box.h / 2 - WRITTEN_MARGIN) * READ_SCALE));
      const right = Math.min(sheet.W, Math.round((box.x + box.w / 2 + WRITTEN_MARGIN) * READ_SCALE));
      const bottom = Math.min(sheet.H, Math.round((box.y + box.h / 2 + WRITTEN_MARGIN) * READ_SCALE));
      if (right - left < 4 || bottom - top < 4) return null;
      return {
        ref: box.ref,
        label: box.label,
        page: box.page, // butun bet rasmida (esse / yechim) — uning tartib raqami
        image: sheetCropImage(sheet, left, top, right - left, bottom - top, "image/jpeg"),
      };
    })
    .filter(Boolean);
}

function sheetCropImage(sheet, left, top, width, height, type = "image/png", quality = 0.8) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = sheet.warped[(top + y) * sheet.W + left + x];
      const i = (y * width + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return type === "image/jpeg" ? canvas.toDataURL(type, quality) : canvas.toDataURL(type);
}

// Kamera oynasidagi yo'naltiruvchi ramka: varaqning 4 ta qora burchagi tushishi kerak bo'lgan
// kvadratlar. Topilgan burchak o'z kvadratida bo'lsa — kvadrat yashil bo'lib to'ladi.
function drawScanGuide(draw, width, height, corners) {
  const ratio = (SHEET_PAGE.width - 2 * SHEET_PAGE.corner) / (SHEET_PAGE.height - 2 * SHEET_PAGE.corner);
  let guideWidth = width * 0.84;
  let guideHeight = guideWidth / ratio;
  if (guideHeight > height * 0.86) {
    guideHeight = height * 0.86;
    guideWidth = guideHeight * ratio;
  }
  const left = (width - guideWidth) / 2;
  const top = (height - guideHeight) / 2;
  const box = Math.max(30, guideWidth * 0.15);
  const targets = [
    [left, top],
    [left + guideWidth, top],
    [left + guideWidth, top + guideHeight],
    [left, top + guideHeight],
  ];
  targets.forEach(([x, y], index) => {
    const corner = corners?.[index];
    const inside = corner && Math.abs(corner.x - x) < box / 2 && Math.abs(corner.y - y) < box / 2;
    draw.fillStyle = inside ? "rgba(34, 197, 94, 0.45)" : "rgba(255, 255, 255, 0.15)";
    draw.fillRect(x - box / 2, y - box / 2, box, box);
    draw.lineWidth = 2;
    draw.strokeStyle = inside ? "#22c55e" : "rgba(255, 255, 255, 0.95)";
    draw.strokeRect(x - box / 2, y - box / 2, box, box);
  });
}

async function startLiveScan(testId, test, page = 1, collected = null) {
  stopLiveScan();
  liveWorker = createScanWorker();
  const worker = liveWorker;
  SHEET_PAGE = A4_SHEET_PAGE; // titul tuzilishi kelguncha
  READ_SCALE = SHEET_PAGE.readScale;
  // Titul tuzilishi bo'lsa varaq telefonning o'zida o'qiladi; olinmasa (internet yo'q) — eski yo'l: surat serverga
  let layout = null;
  if ((test.sheet_version || 1) >= 3) {
    const useLayout = (value) => {
      layout = value;
      SHEET_PAGE = sheetPageOf(value);
      READ_SCALE = SHEET_PAGE.readScale;
      worker?.postMessage({ layout: value, page, sheetPage: SHEET_PAGE });
    };
    // Telefonda saqlangani bilan darhol boshlanadi; internet bo'lsa yangisi (o'quvchilar ro'yxati) fonda olinadi.
    // Titul versiyasi o'zgargan bo'lsa (masalan yotiq titul tik titulga o'tgan) — eskisi ishlatilmaydi
    const saved = cachedScanLayout(testId);
    if (saved && saved.sheet_version === (test.sheet_version || 1)) useLayout(saved);
    loadScanLayout(testId, { fresh: true })
      .then(useLayout)
      .catch(() => {});
  }
  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-live" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Skaner${page > 1 ? ` · ${page}-sahifa` : ""}</h2>
    </div>
    <div class="live-scan">
      <video id="live-video" playsinline muted autoplay></video>
      <canvas id="live-overlay"></canvas>
    </div>
    <p class="live-status" id="live-status">📷 Kamera ochilmoqda…</p>
    ${liveSession?.count ? `<p class="subtitle" style="text-align:center;margin:0 0 8px">✅ Skanerlandi: <b>${liveSession.count}</b> ta varaq</p>` : ""}
    <div id="scan-pile-host">${scanPileHtml(testId)}</div>
    <button class="btn btn-ghost" id="live-photo">🖼 Galereyadan / oddiy surat</button>
  `);

  const status = document.getElementById("live-status");
  const video = document.getElementById("live-video");
  const overlay = document.getElementById("live-overlay");
  const leave = () => {
    stopLiveScan();
    liveSession = null;
  };
  document.querySelector('[data-action="back-live"]').addEventListener(
    "click",
    guarded(async () => {
      leave();
      await renderTestDetail(testId);
    })
  );
  document.getElementById("live-photo").addEventListener(
    "click",
    guarded(async () => {
      stopLiveScan();
      await scanSheetFromPhoto(testId, test, page, collected);
    })
  );

  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
    liveStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      audio: false,
    });
  } catch (error) {
    // Nega ochilmadi — o'qituvchi nima qilishini bilsin (keyingi safar yana urinib ko'riladi)
    const reason =
      error?.name === "NotAllowedError" || error?.name === "SecurityError"
        ? ON_WEB
          ? "Brauzer kameraga ruxsat bermadi. Manzil satri chetidagi 🔒 belgisini bosing → Kamera → «Ruxsat berish», so'ng sahifani yangilang."
          : "Kameraga ruxsat yo'q. Telefon sozlamalari → Ilovalar → Chittak → Ruxsatlar → Kamera → «Ruxsat berish». " +
            "Ilova eski bo'lsa (1.0), yangi versiyasini o'rnating."
        : error?.name === "NotReadableError" || error?.name === "AbortError"
          ? "Kamera boshqa ilovada band. Uni yopib, qayta urinib ko'ring."
          : error?.name === "NotFoundError" || error?.name === "OverconstrainedError"
            ? ON_WEB ? "Kamera topilmadi." : "Orqa kamera topilmadi."
            : "Bu yerda jonli skaner ishlamaydi.";
    status.textContent = `⚠️ ${reason} Hozircha «Galereyadan / oddiy surat» bilan davom etishingiz mumkin.`;
    return;
  }
  if (!video.isConnected) {
    stopLiveScan();
    return;
  }
  video.srcObject = liveStream;
  await video.play().catch(() => {});
  status.textContent = "Varaqning 4 ta qora burchagini ekrandagi kvadratlarga tushiring";

  let previous = null;
  let steady = 0;
  let busy = false;
  let analyzing = false; // kadr worker'da o'qilmoqda — keyingisi navbat kutmaydi, o'tkazib yuboriladi
  let waitForNewSheet = false; // saqlangan varaq hali kamera oldida — almashtirilishini kutamiz
  let restUntil = 0;
  let lastRead = null; // oldingi kadrda o'qilgan natija — ikkinchi kadr ham shuni bersa, qabul qilinadi
  const edgeMarks = (test.sheet_version || 1) >= 3;

  // Kameradagi kadrning surati (JPEG) — serverda o'qish yoki internet yo'q bo'lsa navbat uchun
  const snapshot = () => {
    const full = document.createElement("canvas");
    const factor = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    full.width = Math.round(video.videoWidth * factor);
    full.height = Math.round(video.videoHeight * factor);
    full.getContext("2d").drawImage(video, 0, 0, full.width, full.height);
    return full.toDataURL("image/jpeg", 0.85);
  };

  const resume = (message) => {
    if (message) status.textContent = message;
    busy = false;
    previous = null;
    steady = 0;
    lastRead = null;
    liveTimer = setInterval(tick, LIVE_FRAME_GAP);
  };

  // Telefonda o'qilgan natija: serverni kutmaydi — o'quvchi ID bo'yicha saqlangan ro'yxatdan topiladi,
  // javoblar saqlangan kalit bilan tekshiriladi. Saqlash navbat orqali (internet bo'lmasa ham)
  // Ko'p betli titulning beti o'quvchisiga yig'ildi, lekin hali hamma betlari yo'q — kamera keyingi varaqni kutadi
  const keepCollecting = (merged, label) => {
    waitForNewSheet = true;
    const pile = document.getElementById("scan-pile-host");
    if (pile) pile.innerHTML = scanPileHtml(testId);
    resume(`🧾 ${label} — ${merged.pagesDone.length}/${merged.pageCount} bet olindi. Keyingi varaqni qo'ying`);
  };

  const accept = async ({ result, sheet }) => {
    busy = true;
    clearInterval(liveTimer);
    const readPage = result.page || page; // shtrix-kodli titulda — betning o'zi aytadi
    const signature = result.sheet_number
      ? `#${result.sheet_number}`
      : result.questions.map((question) => question.chosen || "-").join("");
    if (readPage === 1 && liveSession?.lastSignature && signature === liveSession.lastSignature) {
      waitForNewSheet = true;
      resume("✅ Bu varaq saqlangan — keyingisini qo'ying");
      return;
    }
    status.textContent = "✅ O'qildi";
    const scan = {
      ...result,
      positions: undefined,
      highlights: undefined,
      written: sheetWrittenImages(sheet, result.written),
      page_images: sheetWrittenImages(sheet, result.page_images),
      name_image: readPage === 1 && SHEET_PAGE.nameBox ? sheetNameImage(sheet) : null,
      match: result.sheet_number ? localSheetMatch(layout, result.sheet_number) : null,
      variants: layout.variants || [],
      page: readPage,
      page_count: layout.page_count,
      pending_students: (layout.students || [])
        .filter((student) => student.status === "pending")
        .map(({ id, name }) => ({ id, name })),
    };
    liveSession = liveSession || { count: 0 };
    const { merged, complete, label } = collectScanPage(testId, scan, collected);
    merged.live = true;
    merged.local = true;
    if (!complete) {
      keepCollecting(merged, label);
      return;
    }
    stopLiveScan();
    merged.sheetViews = {
      ...(merged.sheetViews || {}),
      [readPage]: { sheet, positions: result.positions, highlights: result.highlights },
    };
    renderScanReview(testId, test, merged);
  };

  const capture = async () => {
    if (busy || !video.videoWidth) return;
    busy = true;
    clearInterval(liveTimer);
    status.textContent = "⏳ Varaq o'qilmoqda…";
    const image = snapshot();
    try {
      const raw = await api(`/api/teacher/tests/${testId}/scan`, { method: "POST", body: { image_base64: image, page } });
      const { merged: scan, complete, label } = collectScanPage(testId, raw, collected);
      if (!complete) {
        keepCollecting(scan, label);
        return;
      }
      if (raw.page === 1 && liveSession?.lastSignature && sheetSignature(scan) === liveSession.lastSignature) {
        // Hozirgina saqlangan varaq — qayta o'qilmaydi
        status.textContent = "✅ Bu varaq saqlangan — keyingisini qo'ying";
        waitForNewSheet = true;
        busy = false;
        previous = null;
        steady = 0;
        liveTimer = setInterval(tick, LIVE_FRAME_GAP);
        return;
      }
      stopLiveScan();
      liveSession = liveSession || { count: 0 };
      scan.live = true;
      renderScanReview(testId, test, scan);
    } catch (error) {
      if (!video.isConnected) return;
      if (isOfflineError(error) && page === 1) {
        await queueSheet(testId, image);
        liveSession = liveSession || { count: 0 };
        liveSession.count += 1;
        status.textContent = "📥 Navbatga qo'shildi (internet yo'q) — keyingisini qo'ying";
        waitForNewSheet = true;
        busy = false;
        previous = null;
        steady = 0;
        liveTimer = setInterval(tick, LIVE_FRAME_GAP);
        return;
      }
      status.textContent = `⚠️ ${error.message}`;
      busy = false;
      previous = null;
      steady = 0;
      liveTimer = setInterval(tick, LIVE_FRAME_GAP);
    }
  };

  const tick = () => {
    if (!video.isConnected) {
      stopLiveScan();
      return;
    }
    if (busy || analyzing || !video.videoWidth || performance.now() < restUntil) return;
    if (worker && liveWorker === worker) {
      // Kadr alohida oqimga beriladi; javob kelguncha yangi kadr olinmaydi
      analyzing = true;
      createImageBitmap(video)
        .then((bitmap) => {
          if (liveWorker !== worker) {
            bitmap.close();
            analyzing = false;
            return;
          }
          worker.postMessage({ bitmap, edgeMarks, skipRead: waitForNewSheet }, [bitmap]);
        })
        .catch(() => {
          // Bu WebView'da ishlamadi — kadrlar asosiy oqimda o'qiladi
          analyzing = false;
          stopWorker();
        });
      return;
    }
    const started = performance.now();
    const answer = analyzeFrame(video, video.videoWidth, video.videoHeight, { edgeMarks, layout, page, skipRead: waitForNewSheet });
    // Sekin telefonda qizib ketmasin: tekshiruv qancha vaqt olgan bo'lsa, shuncha dam olinadi
    restUntil = performance.now() + (performance.now() - started) * (answer.read ? 0.5 : 1.5);
    handle(answer);
  };

  const stopWorker = () => {
    if (liveWorker !== worker) return;
    worker.terminate();
    URL.revokeObjectURL(worker.url);
    liveWorker = null;
  };
  if (worker) {
    worker.onmessage = ({ data }) => {
      analyzing = false;
      if (liveWorker !== worker || !video.isConnected) return;
      if (data.error) {
        stopWorker();
        return;
      }
      if (!busy) handle(data);
    };
    worker.onerror = () => {
      analyzing = false;
      stopWorker();
    };
  }

  const handle = ({ width, height, corners, read, wrongTest }) => {
    if (wrongTest) {
      status.textContent = "⚠️ Bu varaq boshqa testning titulidan (shtrix-kodi mos emas) — chetga oling";
      return;
    }
    // Topilgan burchaklar videoning ustida ko'rsatiladi
    overlay.width = video.clientWidth;
    overlay.height = video.clientHeight;
    const draw = overlay.getContext("2d");
    draw.clearRect(0, 0, overlay.width, overlay.height);
    // Video "cover" bilan qirqib ko'rsatiladi — belgilar ham xuddi shunday joylashtiriladi
    const scale = Math.max(overlay.width / width, overlay.height / height);
    const offsetX = (overlay.width - width * scale) / 2;
    const offsetY = (overlay.height - height * scale) / 2;
    const shown = corners && corners.map((corner) => ({ x: corner.x * scale + offsetX, y: corner.y * scale + offsetY }));
    drawScanGuide(draw, overlay.width, overlay.height, waitForNewSheet ? null : shown);
    if (!corners) {
      previous = null;
      steady = 0;
      lastRead = null;
      waitForNewSheet = false; // varaq olib qo'yildi
      return;
    }
    if (waitForNewSheet) return;
    draw.strokeStyle = steady >= 2 || layout ? "#22c55e" : "#facc15";
    draw.lineWidth = 3;
    draw.beginPath();
    shown.forEach(({ x, y }, index) => {
      if (index) draw.lineTo(x, y);
      else draw.moveTo(x, y);
    });
    draw.closePath();
    draw.stroke();

    if (layout) {
      // Varaq shu yerning o'zida o'qiladi; ketma-ket ikki kadr bir xil natija bersa — qabul
      if (!read) return;
      const { result } = read;
      const signature = JSON.stringify([result.answers, result.sheet_number, result.variant, result.sheet_code]);
      // Ishonchli o'qilgan bo'lsa (kod kataklari o'qildi, shubhali doiracha yo'q, ID aniq) — birinchi kadrning
      // o'zi qabul qilinadi; aks holda ikkinchi kadr ham xuddi shuni berishi kutiladi. Natija baribir
      // tekshiruv ekranida ko'rsatiladi — o'qituvchi tasdiqlamaguncha saqlanmaydi
      const confident =
        result.sheet_code !== null &&
        ["ok", "none"].includes(result.sheet_number_status) &&
        result.questions.every((question) => question.status === "ok" || question.status === "empty");
      if (signature !== lastRead && !confident) {
        lastRead = signature;
        status.textContent = "🔎 O'qilmoqda…";
        return;
      }
      accept(read);
      return;
    }

    const moved = previous
      ? Math.max(...corners.map((corner, index) => Math.hypot(corner.x - previous[index].x, corner.y - previous[index].y)))
      : Infinity;
    steady = moved < width * 0.015 ? steady + 1 : 0;
    previous = corners;
    status.textContent = steady ? "✋ Qimirlatmang…" : "Varaq topildi — telefonni qimirlatmay turing";
    if (steady >= 3) capture();
  };

  liveTimer = setInterval(tick, LIVE_FRAME_GAP);
}

const SCAN_STATUS_NOTE = {
  multiple: "bir nechta bo'yalgan",
  unsure: "aniq emas",
  empty: "bo'sh",
};

function renderScanReview(testId, test, scan) {
  const needsCheck = scan.questions.filter((question) => question.status === "multiple" || question.status === "unsure");
  const empty = scan.questions.filter((question) => question.status === "empty").length;
  // Ko'p betli titul: hali skanerlanmagan betlar (aralash skanerlashda tartib boshqacha bo'lishi mumkin)
  const donePages = scan.pagesDone || Array.from({ length: scan.page || 1 }, (_, index) => index + 1);
  const missingPages = Array.from({ length: scan.pageCount || 1 }, (_, index) => index + 1).filter((page) => !donePages.includes(page));
  const morePages = missingPages.length > 0;

  const questionRow = (question) => {
    const chosen = new Set((question.chosen || "").split(",").filter(Boolean));
    const flagged = question.status === "multiple" || question.status === "unsure";
    // Kalit kiritishdagi bilan bir xil: bitta ustun, katta doirachalar
    return `
      <div class="sheet-row scan-check-row${flagged ? " is-flagged" : ""}" data-scan-ref="${question.ref}">
        <span class="sheet-number">${escapeHtml(question.label)}</span>
        <div class="sheet-options">
          ${question.options
            .map(
              (letter) =>
                `<button type="button" class="sheet-option${chosen.has(letter) ? " selected" : ""}" data-letter="${letter}">${letter}</button>`
            )
            .join("")}
        </div>
        ${flagged ? `<small class="scan-note">⚠️ ${SCAN_STATUS_NOTE[question.status]}</small>` : ""}
      </div>`;
  };

  const layout = scanLayouts.get(testId);
  const views = layout?.keys && scan.sheetViews ? Object.entries(scan.sheetViews) : [];
  const currentKey = () => layout.keys[scan.variant || "A"] || layout.keys.A || {};
  const writtenItems = Object.entries(scan.written || {});
  const pageItems = Object.values(scan.pageImages || {}).sort((a, b) => a.ref.localeCompare(b.ref) || a.page - b.page);

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-scan" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Varaq tekshiruvi</h2>
    </div>
    ${
      views.length
        ? `<p class="subtitle" id="scan-score" style="margin:0 4px 8px;font-size:15px"></p>
           ${views.map(([page]) => `<canvas class="scan-sheet-canvas" data-page="${page}" style="width:100%;display:block;border-radius:12px;margin:0 0 10px;background:#fff"></canvas>`).join("")}
           <p class="subtitle" style="margin:0 4px 12px;font-size:12px">🟢 to'g'ri · 🔴 xato · 🟡 nuqta — to'g'ri javob · 🟡 halqa — o'qilgan ID · 🟧 tekshiring</p>`
        : ""
    }
    <!-- Amallar — rasmning darhol tagida; o'quvchi ma'lumoti (ism, ID) undan pastda -->
    ${
      morePages
        ? `<button class="btn" id="scan-next-page" style="margin-top:4px">📷 ${missingPages[0]}-sahifani skanerlash</button>`
        : `<button class="btn" id="scan-save" style="margin-top:4px">✅ Qabul qilish — keyingi titul</button>`
    }
    <button class="btn btn-ghost" id="scan-retake">🔄 Qaytadan skanerlash</button>
    ${morePages ? "" : `<button class="btn btn-ghost" id="scan-reject">❌ Qabul qilinmasin</button>`}
    <div style="height:14px"></div>
    <div class="card" style="cursor:default;display:block">
      ${scanNumberHtml(scan)}
      <p class="subtitle" style="margin:0 0 8px">Varaqdagi ism:</p>
      ${scan.nameImage ? `<img class="scan-name-image" src="${scan.nameImage}" alt="Ism yozilgan katak" />` : ""}
      ${scan.match ? `<button type="button" class="btn btn-ghost" id="scan-other-student" style="margin-top:10px">✏️ Boshqa o'quvchi</button>` : ""}
      <div id="scan-student-pick" ${scan.match ? "hidden" : ""}>
        ${
          scan.pending.length
            ? `<label class="field-label" for="scan-student-select" style="margin-top:10px">Ro'yxatdagi o'quvchi</label>
               <select class="input" id="scan-student-select">
                 <option value="">— Yangi o'quvchi (ismini yozing) —</option>
                 ${scan.pending.map((student) => `<option value="${student.id}">${escapeHtml(student.name)}</option>`).join("")}
               </select>`
            : ""
        }
        <input class="input" id="scan-student-name" maxlength="200" placeholder="Ism-familiya" style="margin-top:8px" />
      </div>
    </div>
    ${variantChipsHtml(scan.variants, scan.variant || "A")}
    ${scan.variants?.length && !scan.variant ? `<div class="notice">🔀 Varaqdagi variant aniq o'qilmadi — to'g'risini tanlang.</div>` : ""}
    ${
      scan.pageMismatch
        ? `<div class="notice">⚠️ ${scan.pageMismatch.page}-sahifadagi ID — ${String(scan.pageMismatch.number).padStart(4, "0")},
             1-sahifada esa ${String(scan.sheetNumber).padStart(4, "0")}. Boshqa o'quvchining varag'i bo'lishi mumkin —
             «🔄 Qaytadan skanerlash» bilan to'g'ri sahifani skanerlang.</div>`
        : ""
    }
    ${scanCertificatesHtml(scan.certificates)}
    <p class="subtitle" style="margin:4px 4px 10px">
      ✅ O'qildi: <b>${scan.questions.length - needsCheck.length - empty}</b> ·
      ⚠️ Tekshiring: <b>${needsCheck.length}</b> · ⬜ Bo'sh: <b>${empty}</b>
      ${scan.pageCount > 1 ? ` · 📄 ${donePages.length}/${scan.pageCount} bet` : ""}
    </p>
    ${needsCheck.length ? `<div class="notice">Sariq qatorlarni varaqqa qarab tuzating: harfni bosing (qayta bosilsa — bekor).</div>` : ""}
    ${needsCheck.length ? `<div class="panel answer-sheet">${needsCheck.map(questionRow).join("")}</div>` : ""}
    <!-- Hamma javoblar yopiq turadi — bosilganda ochiladi (85 ta savol bir ekranda turmasin) -->
    <button type="button" class="btn btn-ghost" id="scan-toggle-all" style="margin-top:10px">
      📋 Barcha javoblar (${scan.questions.length}) — ko'rish
    </button>
    <div class="panel answer-sheet" id="scan-all" hidden>
      ${scan.questions.filter((question) => !needsCheck.includes(question)).map(questionRow).join("")}
    </div>
    ${
      writtenItems.length
        ? `<button type="button" class="btn btn-ghost" id="scan-toggle-written" style="margin-top:10px">
             📝 Yozma javoblar (${writtenItems.length}) — ko'rish
           </button>
           <div class="panel written-scan-grid" id="scan-written" hidden>
             ${writtenItems
               .map(
                 ([, item]) => `<figure class="written-scan-item"><figcaption>${escapeHtml(item.label)}</figcaption>
                   <img src="${item.image}" alt="${escapeHtml(item.label)} javobi" /></figure>`
               )
               .join("")}
           </div>
           <p class="subtitle" style="margin:8px 4px 0">Yozma javoblar rasm bo'lib saqlanadi — keyin test sahifasidagi
             «📝 Yozma javoblar» bo'limida ✓ yoki ✗ qo'yasiz.</p>`
        : `<p class="subtitle" style="margin:8px 4px 0">Yozma savollar javobini saqlagandan keyin o'quvchilar ro'yxatidan (✏️) kiriting.</p>`
    }
    ${
      pageItems.length
        ? `<button type="button" class="btn btn-ghost" id="scan-toggle-pages" style="margin-top:10px">
             📄 Esse / yechim betlari (${pageItems.length}) — ko'rish
           </button>
           <div class="panel" id="scan-pages" hidden>
             ${pageItems
               .map(
                 (item) => `<figure class="written-scan-item"><figcaption>${escapeHtml(item.label)}</figcaption>
                   <img src="${item.image}" alt="${escapeHtml(item.label)}" style="width:100%" /></figure>`
               )
               .join("")}
           </div>`
        : ""
    }
  `);
  markUnsaved();
  document.getElementById("scan-toggle-written")?.addEventListener("click", (event) => {
    const list = document.getElementById("scan-written");
    list.hidden = !list.hidden;
    event.currentTarget.textContent = list.hidden ? `📝 Yozma javoblar (${writtenItems.length}) — ko'rish` : "📝 Yozma javoblarni yopish";
  });
  document.getElementById("scan-toggle-pages")?.addEventListener("click", (event) => {
    const list = document.getElementById("scan-pages");
    list.hidden = !list.hidden;
    event.currentTarget.textContent = list.hidden ? `📄 Esse / yechim betlari (${pageItems.length}) — ko'rish` : "📄 Betlarni yopish";
  });

  // Rangli varaq va hisob — javob yoki variant tuzatilganda qayta chiziladi
  const paintViews = () => {
    if (!views.length) return;
    const key = currentKey();
    document.querySelectorAll(".scan-sheet-canvas").forEach((canvas) => {
      paintSheetView(canvas, scan.sheetViews[canvas.dataset.page], scan.questions, key);
    });
    const score = sheetScore(scan.questions, key);
    const total = score.right + score.wrong + score.empty;
    document.getElementById("scan-score").innerHTML =
      `🎯 <b>${score.right} / ${total}</b> to'g'ri · ❌ ${score.wrong} xato · ⬜ ${score.empty} bo'sh`;
  };
  paintViews();

  const select = document.getElementById("scan-student-select");
  const nameInput = document.getElementById("scan-student-name");
  select?.addEventListener("change", () => {
    nameInput.hidden = Boolean(select.value);
  });
  wireVariantChips((name) => {
    scan.variant = name;
    paintViews();
  });
  // Raqam bo'yicha topilgan o'quvchi emas — boshqasini tanlash
  document.getElementById("scan-other-student")?.addEventListener("click", (event) => {
    scan.match = null;
    event.currentTarget.remove();
    document.getElementById("scan-student-pick").hidden = false;
  });

  document.querySelectorAll("[data-scan-ref]").forEach((row) => {
    const question = scan.questions.find((item) => String(item.ref) === row.dataset.scanRef);
    row.addEventListener("click", (event) => {
      const button = event.target.closest(".sheet-option");
      if (!button) return;
      const letter = button.dataset.letter;
      const chosen = new Set((question.chosen || "").split(",").filter(Boolean));
      if (question.kind === "multi") {
        if (chosen.has(letter)) chosen.delete(letter);
        else chosen.add(letter);
      } else {
        const wasChosen = chosen.has(letter);
        chosen.clear();
        if (!wasChosen) chosen.add(letter);
      }
      question.chosen = question.options.filter((item) => chosen.has(item)).join(",");
      question.status = question.chosen ? "ok" : "empty";
      row.classList.remove("is-flagged");
      row.querySelector(".scan-note")?.remove();
      row.querySelectorAll(".sheet-option").forEach((item) => item.classList.toggle("selected", chosen.has(item.dataset.letter)));
      paintViews();
    });
  });

  document.querySelector('[data-action="back-scan"]').addEventListener(
    "click",
    guarded(async () => {
      if (await confirmLeave()) await renderTestDetail(testId);
    })
  );
  document
    .getElementById("scan-retake")
    .addEventListener("click", guarded(() => scanSheetPage(testId, test, scan.page, scan.page > 1 ? scan : null)));
  document.getElementById("scan-toggle-all").addEventListener("click", (event) => {
    const list = document.getElementById("scan-all");
    list.hidden = !list.hidden;
    event.currentTarget.textContent = list.hidden
      ? `📋 Barcha javoblar (${scan.questions.length}) — ko'rish`
      : "📋 Javoblarni yopish";
  });
  // Bu varaq saqlanmaydi — keyingi titulga o'tiladi (navbatdagi varaq navbatda qoladi)
  document.getElementById("scan-reject")?.addEventListener(
    "click",
    guarded(async () => {
      unsavedChanges = false;
      showToast("❌ Varaq qabul qilinmadi");
      if (scan.queueId) {
        await renderScanQueue(testId, test);
        return;
      }
      await scanSheetPage(testId, test);
    })
  );
  document.getElementById("scan-next-page")?.addEventListener("click", guarded(() => scanSheetPage(testId, test, missingPages[0], scan)));
  // next — o'qituvchi «Qabul qilish» ni bosdi: saqlanib, darhol keyingi titulga o'tiladi
  const save = async (next = false) => {
    // Ro'yxatdan tanlangan yoki raqam bo'yicha topilgan (natijasi bor bo'lsa ham) o'quvchi
    const attemptId = scan.match?.id || Number(select?.value) || null;
    const name = nameInput.value.trim();
    // Maktab o'quvchisi (ID bo'yicha topilgan, imtihon ro'yxatida hali yo'q) — server ID bo'yicha qo'shadi
    const bySchoolId = Boolean(scan.match?.school && scan.sheetNumber);
    if (!attemptId && !bySchoolId && name.length < 2) {
      document.getElementById("scan-student-pick").hidden = false;
      nameInput.hidden = false;
      nameInput.focus();
      throw new Error("O'quvchining ism-familiyasini yozing yoki ro'yxatdan tanlang");
    }
    const answers = Object.fromEntries(
      scan.questions.filter((question) => question.chosen).map((question) => [String(question.ref), question.chosen])
    );
    const body = {
      attempt_id: attemptId,
      name: attemptId || bySchoolId ? "" : name,
      answers,
      sheet_number: scan.sheetNumber || null,
      variant: scan.variants?.length ? scan.variant || "A" : null,
      written: Object.fromEntries(writtenItems.map(([ref, item]) => [ref, item.image])),
      page_images: pageItems.map(({ ref, page, image }) => ({ ref, page, image })),
      certificates: sheetCertificateMarks(scan.certificates),
    };
    const result = scan.local
      ? await saveCheckedSheet(testId, scan, body, scan.match?.name || select?.selectedOptions[0]?.textContent || name)
      : await api(`/api/teacher/tests/${testId}/scan/save`, { method: "POST", body });
    unsavedChanges = false;
    if (scan.queueId) await queueDelete(scan.queueId);
    if (scan.live && liveSession) {
      liveSession.count += 1;
      liveSession.lastSignature = sheetSignature(scan);
    }
    if (next && scan.live) {
      const number = scan.sheetNumber ? `ID ${String(scan.sheetNumber).padStart(4, "0")} · ` : "";
      showToast(`✅ ${number}${result.name} — ${result.correct}/${result.total} · ${result.percent}%`);
      await scanSheetPage(testId, test);
      return;
    }
    renderScanSaved(testId, test, result, scan.live, scan);
  };
  document.getElementById("scan-save")?.addEventListener("click", guarded(() => save(true)));

  // Ketma-ket skanerlash: o'quvchi raqamidan tanildi, shubhali savol yo'q — o'zi saqlanadi
  const variantKnown = !scan.variants?.length || Boolean(scan.variant);
  if (scan.match?.status === "pending" && !needsCheck.length && !morePages && variantKnown && !scan.pageMismatch) {
    guarded(save)();
  }
}

// Varaqdagi o'quvchi raqami: kim ekani tanildimi
function scanNumberHtml(scan) {
  if (scan.match) {
    const already = scan.match.status === "done";
    return `<p style="margin:0 0 10px">🔢 ID <b>${scan.sheetNumber}</b> → <b>${escapeHtml(scan.match.name)}</b></p>
      ${already ? `<div class="notice" style="margin:0 0 10px">Bu o'quvchining natijasi allaqachon bor — saqlansangiz yangisi bilan almashadi.</div>` : ""}`;
  }
  if (scan.sheetNumber) {
    return `<p class="subtitle" style="margin:0 0 10px">🔢 ID <b>${scan.sheetNumber}</b> — ro'yxatda ham, maktabda ham yo'q. Ismini yozing, ID shu bo'lib saqlanadi.</p>`;
  }
  if (scan.numberStatus === "unclear") {
    return `<div class="notice" style="margin:0 0 10px">🔢 O'quvchi raqami aniq o'qilmadi — ro'yxatdan tanlang yoki ismini yozing.</div>`;
  }
  return "";
}

function renderScanSaved(testId, test, result, live = false, scan = null) {
  // Ilovada o'qilgan varaq — rangli ko'rinishi ham (qaysi javob to'g'ri/xato)
  const layout = scanLayouts.get(testId);
  const views = layout?.keys && scan?.sheetViews ? Object.entries(scan.sheetViews) : [];
  // O'qituvchi o'quvchini ko'rib oladi (ID → ism-familiya, ball), so'ng o'zi «Keyingi titul» ni bosadi
  const number = scan?.sheetNumber ? String(scan.sheetNumber).padStart(4, "0") : null;
  showPage(`
    <div style="text-align:center;padding-top:${views.length ? 8 : 30}px">
      <div class="result-number">✅</div>
      ${number ? `<p style="margin:4px 0 0;font-size:18px;font-weight:700">🔢 ID ${number}</p>` : ""}
      <h2 style="margin:4px 0 6px;font-size:26px">${escapeHtml(result.name)}</h2>
      <p style="margin:0;font-size:18px">${result.correct} / ${result.total} to'g'ri · <b>${result.percent}%</b></p>
      ${liveSession?.count ? `<p class="subtitle" style="margin:8px 0 0">📚 Shu safar tekshirildi: <b>${liveSession.count}</b> ta titul</p>` : ""}
    </div>
    ${views.map(([page]) => `<canvas class="scan-sheet-canvas" data-page="${page}" style="width:100%;display:block;border-radius:12px;margin:0 0 10px;background:#fff"></canvas>`).join("")}
    <button class="btn" id="scan-next-sheet" style="margin-top:20px;font-size:18px">➡️ Keyingi titul</button>
    <button class="btn btn-ghost" id="scan-finish">🏁 Yakunlash — natijalarni botga yuborish</button>
    <button class="btn btn-ghost" id="scan-done">⬅️ Testga qaytish</button>
  `);
  document.getElementById("scan-next-sheet").addEventListener("click", guarded(() => scanSheetPage(testId, test)));
  document.getElementById("scan-finish").addEventListener("click", guarded(() => finishScanning(testId)));
  document.getElementById("scan-done").addEventListener(
    "click",
    guarded(() => {
      liveSession = null;
      return renderTestDetail(testId);
    })
  );
  if (views.length) {
    const key = layout.keys[scan.variant || "A"] || layout.keys.A || {};
    document.querySelectorAll(".scan-sheet-canvas").forEach((canvas) => {
      paintSheetView(canvas, scan.sheetViews[canvas.dataset.page], scan.questions, key);
    });
  }
}

// Skanerlash tugadi: telefonda navbatda turgan natijalar avval serverga yetkaziladi, so'ng ro'yxat
// (ism, ID, ball) va PDF hisobot bot orqali o'qituvchining Telegram chatiga yuboriladi
async function finishScanning(testId) {
  const waiting = async () => (await queueAll()).filter((item) => item.testId === testId);
  for (let attempt = 0; attempt < 20 && navigator.onLine; attempt += 1) {
    if (!(await waiting()).some((item) => item.status === "new")) break;
    await processScanQueue();
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const left = await waiting();
  const unsent = left.filter((item) => item.status === "new").length;
  if (unsent) {
    throw new Error(
      `📶 ${unsent} ta natija hali serverga yetmagan (internet yo'q) — ular telefonda saqlangan. ` +
        "Internet bo'lganda «Yakunlash» ni qayta bosing."
    );
  }
  const failed = left.length;
  const result = await api(`/api/teacher/tests/${testId}/scan/finish`, { method: "POST", body: {} });
  liveSession = null;
  showToast(
    `📨 Botga yuborildi: ${result.checked} / ${result.total} ta o'quvchi natijasi` +
      (failed ? ` · ⚠️ ${failed} ta varaq navbatda (tekshiring)` : "")
  );
  await renderTestDetail(testId);
}

/* ---------- Variantlar (A/B/C/D) ---------- */

/*
  Ko'chirishga qarshi: savollar aralashtirilgan bir nechta variant. A — asosiy
  kalit, B/C/D uchun o'qituvchi to'g'ri javoblarni shu yerda kiritadi. Har o'quvchi
  o'z varianti kaliti bilan tekshiriladi; ismli varaqlarda variant navbatma-navbat beriladi.
*/
async function renderVariantsPage(testId, test) {
  const { variants } = await api(`/api/teacher/tests/${testId}/variants`);
  const nextName = ["B", "C", "D"].find((name) => !variants.some((variant) => variant.name === name));

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-variants" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Variantlar</h2>
    </div>
    <p class="subtitle">Savollari aralashtirilgan variantlar — yonma-yon o'tirganlar bir-biridan ko'chira olmaydi.
      Har variantning to'g'ri javoblarini kiriting; varaqda o'quvchi o'z variantini belgilaydi.</p>
    ${variants
      .map(
        (variant) => `
          <div class="card" style="cursor:default">
            <div class="variant-letter">${variant.name}</div>
            <div class="card-body" style="flex:1">
              <b>${variant.main ? "Asosiy kalit" : `${variant.name} variant`}</b>
              <p>${variant.students ? `👥 ${variant.students} ta o'quvchi` : "Hali o'quvchi yo'q"}</p>
            </div>
            <div style="display:flex;gap:8px;flex-shrink:0">
              <button class="icon-button" data-variant-key="${variant.name}" title="Kalitni yuklab olish">🔑</button>
              <button class="icon-button" data-variant-edit="${variant.name}" title="Tahrirlash">✏️</button>
              ${variant.main || variant.students ? "" : deleteButton("data-variant-delete", variant.name)}
            </div>
          </div>`
      )
      .join("")}
    ${nextName ? `<button class="btn" id="add-variant-button">+ ${nextName} variant qo'shish</button>` : ""}
  `);

  document.querySelector('[data-action="back-variants"]').addEventListener("click", guarded(() => renderTestDetail(testId)));
  document.getElementById("add-variant-button")?.addEventListener("click", guarded(() => renderVariantEditor(testId, test, nextName, {})));
  document.querySelectorAll("[data-variant-edit]").forEach((button) => {
    const variant = variants.find((item) => item.name === button.dataset.variantEdit);
    button.addEventListener(
      "click",
      guarded(() =>
        variant.main
          ? renderMainKeyEditor(testId, test, () => renderVariantsPage(testId, test))
          : renderVariantEditor(testId, test, variant.name, variant.answers)
      )
    );
  });
  document.querySelectorAll("[data-variant-key]").forEach((button) => {
    button.addEventListener("click", () => openAnswerKeyDownload(testId, test, button.dataset.variantKey));
  });
  document.querySelectorAll("[data-variant-delete]").forEach((button) => {
    button.addEventListener(
      "click",
      guarded(async () => {
        const name = button.dataset.variantDelete;
        if (!(await askConfirm(`${name} variant o'chirilsinmi?`))) return;
        await api(`/api/teacher/tests/${testId}/variants/${name}`, { method: "DELETE" });
        showToast(`🗑 ${name} variant o'chirildi`);
        await renderVariantsPage(testId, test);
      })
    );
  });
}

async function renderVariantEditor(testId, test, name, saved) {
  const structure = await api(`/api/teacher/tests/${testId}/questions`);
  const answers = { ...saved };

  const row = (question) => {
    if (question.question_type === "text") {
      return `
        <div class="sheet-row">
          <span class="sheet-number">${escapeHtml(question.label.replace(/-savol$/, ""))}</span>
          <input class="input" data-variant-text="${question.ref}" value="${escapeHtml(answers[question.ref] || "")}"
            placeholder="To'g'ri javob" style="margin:0;flex:1;min-width:0" />
        </div>`;
    }
    return keyLetterRowHtml(question, answers[question.ref], `data-variant-ref="${question.ref}"`);
  };

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-variant-editor" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">${name} variant kaliti</h2>
    </div>
    <p class="subtitle">Har savolning to'g'ri javobini belgilang (savollar tartibi ${name} variantdagi kabi).</p>
    <div class="panel answer-sheet">${structure.questions.map(row).join("")}</div>
    <button class="btn" id="save-variant-button" style="margin-top:14px">💾 Saqlash</button>
  `);
  markUnsaved();

  document.querySelectorAll("[data-variant-ref]").forEach((rowElement) => {
    const question = structure.questions.find((item) => item.ref === rowElement.dataset.variantRef);
    rowElement.addEventListener("click", (event) => {
      const button = event.target.closest(".sheet-option");
      if (!button) return;
      const chosen = new Set((answers[question.ref] || "").split(",").filter(Boolean));
      const letter = button.dataset.letter;
      if (question.question_type === "multi") {
        if (chosen.has(letter)) chosen.delete(letter);
        else chosen.add(letter);
      } else {
        chosen.clear();
        chosen.add(letter);
      }
      answers[question.ref] = [...chosen].sort().join(",");
      rowElement.querySelectorAll(".sheet-option").forEach((item) => item.classList.toggle("selected", chosen.has(item.dataset.letter)));
    });
  });
  document.querySelectorAll("[data-variant-text]").forEach((input) => {
    input.addEventListener("input", () => {
      answers[input.dataset.variantText] = input.value;
    });
  });

  document.querySelector('[data-action="back-variant-editor"]').addEventListener(
    "click",
    guarded(async () => {
      if (await confirmLeave()) await renderVariantsPage(testId, test);
    })
  );
  document.getElementById("save-variant-button").addEventListener(
    "click",
    guarded(async () => {
      const missing = structure.questions.find((question) => !(answers[question.ref] || "").trim());
      if (missing) throw new Error(`${missing.label}: to'g'ri javobni belgilang`);
      const result = await api(`/api/teacher/tests/${testId}/variants/${name}`, { method: "PUT", body: { answers } });
      unsavedChanges = false;
      showToast(result.regraded ? `✅ Saqlandi, ${result.regraded} ta natija qayta hisoblandi` : `✅ ${name} variant saqlandi`);
      await renderVariantsPage(testId, test);
    })
  );
}

/*
  Asosiy kalitni (A) tahrirlash — test yaratilgandan keyin ham to'g'ri javoblarni tuzatish mumkin.
  Savollar soni va turi o'zgarmaydi. Saqlanganda tayyor natijalar yangi kalit bilan qayta hisoblanadi.
*/
// Kalit qatori — test yaratishdagi kalit kiritish bilan bir xil: bitta ustun, ketma-ket, katta doirachalar
function keyLetterRowHtml(question, value, dataAttribute) {
  const chosen = new Set(String(value || "").split(",").filter(Boolean));
  return `
      <div class="sheet-row" ${dataAttribute}>
        <span class="sheet-number">${escapeHtml(question.label.replace(/-savol$/, ""))}</span>
        <div class="sheet-options">
          ${Array.from({ length: question.option_count }, (_, index) => String.fromCharCode(65 + index))
            .map((letter) => `<button type="button" class="sheet-option${chosen.has(letter) ? " selected" : ""}" data-letter="${letter}">${letter}</button>`)
            .join("")}
        </div>
      </div>`;
}

async function renderMainKeyEditor(testId, test, back) {
  const structure = await api(`/api/teacher/tests/${testId}/questions`);
  answerKeyboard = structure.keyboard || "math";
  const answers = Object.fromEntries(structure.questions.map((question) => [question.ref, question.correct || ""]));

  const letterRow = (question) => keyLetterRowHtml(question, answers[question.ref], `data-key-ref="${question.ref}"`);
  const textRow = (question) => `
      <div class="written-row">
        <span class="written-number">${escapeHtml(question.label.replace(/-savol$/, ""))}</span>
        <div class="written-cell key-row" data-key-text="${question.ref}">
          ${answers[question.ref].split("|").map((variant) => mathFieldHtml(variant, 'placeholder="javob"')).join("")}
        </div>
      </div>`;

  const letterQuestions = structure.questions.filter((question) => question.question_type !== "text");
  const textQuestions = structure.questions.filter((question) => question.question_type === "text");

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-key-editor" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">🔑 Javoblar kaliti</h2>
    </div>
    <p class="subtitle">To'g'ri javobni o'zgartirish uchun kerakli harfni bosing.${
      test.variants?.length ? " Bu — asosiy (A) variant kaliti." : ""
    }</p>
    ${letterQuestions.length ? `<div class="panel answer-sheet">${letterQuestions.map(letterRow).join("")}</div>` : ""}
    ${
      textQuestions.length
        ? `<p class="section-label">YOZMA JAVOBLAR</p>
           <div class="panel" id="key-text-panel">
             ${textQuestions.map(textRow).join("")}
             <p class="subtitle answer-hint">${answerInputHint()}</p>
             <p class="subtitle" style="margin:4px 0 0">Bir nechta to'g'ri javob bo'lsa, | belgisi bilan ajrating: <b>0,5|1/2</b></p>
           </div>`
        : ""
    }
    <div class="notice is-info" style="margin:12px 0 0">Saqlanganda tayyor natijalar yangi kalit bilan qayta hisoblanadi — o'quvchilar javoblari o'zgarmaydi.</div>
    <button class="btn" id="save-key-button" style="margin-top:14px">💾 Saqlash</button>
  `);

  document.querySelectorAll("[data-key-ref]").forEach((rowElement) => {
    const question = structure.questions.find((item) => item.ref === rowElement.dataset.keyRef);
    rowElement.addEventListener("click", (event) => {
      const button = event.target.closest(".sheet-option");
      if (!button) return;
      const chosen = new Set(answers[question.ref].split(",").filter(Boolean));
      const letter = button.dataset.letter;
      if (question.question_type === "multi") {
        if (chosen.has(letter)) chosen.delete(letter);
        else chosen.add(letter);
      } else {
        chosen.clear();
        chosen.add(letter);
      }
      answers[question.ref] = [...chosen].sort().join(",");
      rowElement.querySelectorAll(".sheet-option").forEach((item) => item.classList.toggle("selected", chosen.has(item.dataset.letter)));
      markUnsaved();
      telegram?.HapticFeedback?.selectionChanged?.();
    });
  });
  const textPanel = document.getElementById("key-text-panel");
  if (textPanel) {
    setupMathFields(textPanel, (field) => {
      const cell = field.closest("[data-key-text]");
      answers[cell.dataset.keyText] = [...cell.querySelectorAll(".math-input")].map(readMathValue).filter(Boolean).join("|");
      markUnsaved();
    });
  }

  document.querySelector('[data-action="back-key-editor"]').addEventListener(
    "click",
    guarded(async () => {
      if (await confirmLeave()) await back();
    })
  );
  document.getElementById("save-key-button").addEventListener(
    "click",
    guarded(async () => {
      // Kalitni qisman ham saqlasa bo'ladi — qolganlari keyin kiritiladi (test sahifasida eslatma turadi)
      const missing = structure.questions.filter((question) => !answers[question.ref].trim()).length;
      const result = await api(`/api/teacher/tests/${testId}/key`, { method: "PUT", body: { answers } });
      unsavedChanges = false;
      showToast(
        (!result.changed
          ? "Kalit o'zgarmadi"
          : result.regraded
            ? `✅ Kalit saqlandi, ${result.regraded} ta natija qayta hisoblandi`
            : "✅ Kalit saqlandi") + (missing ? ` · 🔑 yana ${missing} ta savol javobsiz` : "")
      );
      await back();
    })
  );
}

// Variant tanlash tugmalari (skaner va qo'lda kiritishda)
function variantChipsHtml(variants, selected) {
  if (!variants?.length) return "";
  return `
    <div class="variant-chips" role="group" aria-label="Variant">
      <span class="subtitle" style="margin:0">🔀 Variant:</span>
      ${variants
        .map((name) => `<button type="button" class="scan-option${name === selected ? " selected" : ""}" data-variant-chip="${name}">${name}</button>`)
        .join("")}
    </div>`;
}

function wireVariantChips(onChange) {
  document.querySelectorAll("[data-variant-chip]").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll("[data-variant-chip]").forEach((item) => item.classList.toggle("selected", item === chip));
      onChange(chip.dataset.variantChip);
    });
  });
}

/* ---------- Internetsiz skanerlash: varaqlar navbati ---------- */

/*
  Internet yo'q paytda olingan varaq surati telefonda (IndexedDB) saqlanadi va
  internet kelganda o'zi yuboriladi. O'quvchi raqamdan tanilib, shubhali savol
  bo'lmasa — natija o'zi saqlanadi; qolganlari "tekshirish kerak" bo'lib qoladi.
  Surat navbatdan faqat natija saqlangandan keyin o'chadi — hech narsa yo'qolmaydi.
*/
const SCAN_QUEUE_DB = "testway";
const SCAN_QUEUE_STORE = "scan-queue";

function openScanQueue() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SCAN_QUEUE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(SCAN_QUEUE_STORE, { keyPath: "id", autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function scanQueue(mode, action) {
  const db = await openScanQueue();
  return new Promise((resolve, reject) => {
    const store = db.transaction(SCAN_QUEUE_STORE, mode).objectStore(SCAN_QUEUE_STORE);
    const request = action(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const queueAll = () => scanQueue("readonly", (store) => store.getAll()).catch(() => []);
const queuePut = (item) => scanQueue("readwrite", (store) => store.put(item));
const queueDelete = (id) => scanQueue("readwrite", (store) => store.delete(id));

// Internet yo'qligi tufayli so'rov umuman ketmadi (server javob bergan xato emas)
function isOfflineError(error) {
  return !error?.status && (error instanceof TypeError || !navigator.onLine);
}

// Telefonda tekshirilgan varaq: natija saqlangan kalit bo'yicha darhol hisoblanadi, javoblar esa
// navbatga yoziladi (telefon xotirasida — ilova yopilsa ham yo'qolmaydi) va internet bo'lishi bilan
// serverga yuboriladi. O'quvchi ro'yxatda "natijasi bor" bo'lib belgilanadi
async function saveCheckedSheet(testId, scan, body, studentName) {
  const layout = cachedScanLayout(testId);
  const key = layout?.keys?.[body.variant || "A"] || layout?.keys?.A || {};
  const score = sheetScore(scan.questions, key);
  const total = score.right + score.wrong + score.empty;
  const result = {
    name: studentName || "O'quvchi",
    correct: score.right,
    total,
    percent: total ? Math.round((score.right * 100) / total) : 0,
  };
  try {
    await queuePut({ kind: "answers", testId, body, name: result.name, status: "new", createdAt: Date.now() });
  } catch (_) {
    // Telefon xotirasiga yozib bo'lmadi — to'g'ridan-to'g'ri serverga
    return api(`/api/teacher/tests/${testId}/scan/save`, { method: "POST", body });
  }
  if (layout) {
    const student = layout.students?.find((item) => item.id === body.attempt_id || (body.sheet_number && item.number === body.sheet_number));
    if (student) student.status = "done";
    storeScanLayout(testId, layout);
  }
  processScanQueue();
  return result;
}

async function queueSheet(testId, image) {
  await queuePut({ testId, image, status: "new", createdAt: Date.now() });
  showToast("📥 Internet yo'q — varaq navbatga qo'shildi, internet kelganda yuboriladi");
}

let queueRunning = false;
let queueAgain = false; // yuborish paytida yangi varaq qo'shildi — tugagach yana aylanadi

async function processScanQueue() {
  if (queueRunning) {
    queueAgain = true;
    return;
  }
  if (!navigator.onLine) return;
  queueRunning = true;
  queueAgain = false;
  let saved = 0;
  let failed = 0;
  try {
    for (const item of await queueAll()) {
      if (item.status !== "new") continue;
      try {
        if (item.kind === "answers") {
          // Telefonda tekshirilgan varaq — faqat javoblar
          await api(`/api/teacher/tests/${item.testId}/scan/save`, { method: "POST", body: item.body });
          await queueDelete(item.id);
          continue;
        }
        const scan = await readSheetImage(item.testId, item.image, 1, null);
        const flagged =
          scan.questions.some((question) => question.status === "multiple" || question.status === "unsure") ||
          Boolean(scan.certificates?.some((item) => item.value === "both" || item.value === "unclear"));
        const variantKnown = !scan.variants?.length || Boolean(scan.variant);
        if (scan.match?.status === "pending" && !flagged && variantKnown && scan.pageCount === 1) {
          const answers = Object.fromEntries(
            scan.questions.filter((question) => question.chosen).map((question) => [String(question.ref), question.chosen])
          );
          const written = Object.fromEntries(Object.entries(scan.written || {}).map(([ref, box]) => [ref, box.image]));
          await api(`/api/teacher/tests/${item.testId}/scan/save`, {
            method: "POST",
            body: {
              attempt_id: scan.match.id,
              answers,
              variant: scan.variants?.length ? scan.variant : null,
              written,
              certificates: sheetCertificateMarks(scan.certificates),
            },
          });
          await queueDelete(item.id);
          saved += 1;
        } else {
          await queuePut({ ...item, status: "review", scan });
        }
      } catch (error) {
        if (isOfflineError(error)) break;
        await queuePut({ ...item, status: "error", error: error.message });
        failed += 1;
      }
    }
  } finally {
    queueRunning = false;
  }
  if (queueAgain) setTimeout(processScanQueue, 0);
  if (saved) showToast(`📤 Navbatdagi ${saved} ta varaq tekshirildi va saqlandi`);
  if (failed) showToast(`⚠️ ${failed} ta varaq saqlanmadi — test sahifasidagi navbatni oching`);
}

window.addEventListener("online", () => processScanQueue());

async function renderScanQueue(testId, test) {
  const items = (await queueAll()).filter((item) => item.testId === testId);
  const statusText = {
    new: "⏳ Yuborilishini kutmoqda",
    review: "⚠️ Tekshirish kerak",
    error: "❌ O'qib bo'lmadi",
  };

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-queue" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Navbatdagi varaqlar</h2>
    </div>
    <p class="subtitle">Internet yo'q paytda skanerlangan varaqlar. Internet kelganda o'zi yuboriladi;
      o'quvchi tanilmagan yoki shubhali savoli borlarni bu yerda tekshirasiz.</p>
    ${
      items.length
        ? items
            .map(
              (item) => `
                <div class="card" ${item.status === "review" ? `data-queue-review="${item.id}"` : 'style="cursor:default"'}>
                  <div class="card-body" style="flex:1">
                    <b>${item.name ? escapeHtml(item.name) : item.scan?.match ? escapeHtml(item.scan.match.name) : `Varaq #${item.id}`}</b>
                    <p>${statusText[item.status]}${item.error ? ` — ${escapeHtml(item.error)}` : ""} · ${formatDateTime(new Date(item.createdAt).toISOString())}</p>
                  </div>
                  ${item.status === "review" ? "<span>›</span>" : deleteButton("data-queue-delete", item.id)}
                </div>`
            )
            .join("")
        : `<p class="subtitle">Navbat bo'sh ✅</p>`
    }
    ${items.some((item) => item.status === "new") ? `<button class="btn" id="queue-send">📤 Hozir yuborish</button>` : ""}
  `);

  document.querySelector('[data-action="back-queue"]').addEventListener("click", guarded(() => renderTestDetail(testId)));
  document.getElementById("queue-send")?.addEventListener(
    "click",
    guarded(async () => {
      if (!navigator.onLine) throw new Error("Internet hali yo'q");
      await processScanQueue();
      await renderScanQueue(testId, test);
    })
  );
  document.querySelectorAll("[data-queue-review]").forEach((card) => {
    const item = items.find((entry) => entry.id === Number(card.dataset.queueReview));
    card.addEventListener("click", () => renderScanReview(testId, test, { ...item.scan, queueId: item.id }));
  });
  document.querySelectorAll("[data-queue-delete]").forEach((button) => {
    button.addEventListener(
      "click",
      guarded(async (event) => {
        event.stopPropagation();
        if (!(await askConfirm("Bu varaq navbatdan o'chirilsinmi? Surati ham o'chadi."))) return;
        await queueDelete(Number(button.dataset.queueDelete));
        await renderScanQueue(testId, test);
      })
    );
  });
}

/*
  Offline imtihonga maktab sinflarini biriktirish: sinf o'quvchilari o'z 4 xonali ID'si
  bilan imtihon ro'yxatiga tushadi; skanerlangan natija ularning sinfidagi
  "Natijalar" bo'limiga ham yoziladi.
*/
async function renderAttachClasses(testId) {
  const { available, classes } = await api(`/api/teacher/tests/${testId}/classes`);
  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-attach" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Sinf / guruhni biriktirish</h2>
    </div>
    ${
      !available
        ? `<p class="subtitle">Siz hech qaysi ta'lim muassasasiga a'zo emassiz. «Ta'lim muassasalari» bo'limida maktab, o'quv markazi yoki to'garakka qo'shiling.</p>`
        : `<p class="subtitle">Tanlangan sinflarning o'quvchilari o'z ID raqami bilan imtihonga qo'shiladi.
             Skanerlangan natija o'quvchining sinfidagi «📊 Natijalar» bo'limiga ham yoziladi.</p>
           ${
             classes.length
               ? classes
                   .map(
                     (item) => `
                       <label class="card attach-class${item.attached ? " is-attached" : ""}">
                         <input type="checkbox" value="${item.id}" ${item.attached ? "checked disabled" : ""} />
                         <div class="card-body" style="flex:1">
                           <b>${escapeHtml(item.name)}</b>
                           <p>👥 ${item.students} ta o'quvchi${item.school ? ` · ${escapeHtml(item.school)}` : ""}${
                             item.attached ? " · ✅ biriktirilgan" : ""
                           }</p>
                         </div>
                       </label>`
                   )
                   .join("")
               : `<p class="subtitle">Hali sinf yoki guruh yo'q.</p>`
           }
           ${classes.some((item) => !item.attached) ? `<button class="btn" id="attach-classes-button">🏫 Biriktirish</button>` : ""}`
    }
  `);
  document.querySelector('[data-action="back-attach"]').addEventListener("click", guarded(() => renderTestDetail(testId)));
  document.getElementById("attach-classes-button")?.addEventListener(
    "click",
    guarded(async () => {
      const classIds = [...document.querySelectorAll(".attach-class input:checked:not(:disabled)")].map((input) => Number(input.value));
      if (!classIds.length) throw new Error("Kamida bitta sinfni tanlang");
      const { added } = await api(`/api/teacher/tests/${testId}/classes`, { method: "POST", body: { class_ids: classIds } });
      showToast(`✅ ${added} ta o'quvchi imtihonga qo'shildi`);
      await renderTestDetail(testId);
    })
  );
}

// Skanerlashdan oldin: javoblar kaliti to'liq kiritilmagan — eslatma va kalitni kiritishga yo'l
function openKeyMissingSheet(test, openEditor) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 8px">🔑 Hali javoblarni kiritmagansiz</h3>
    <p class="subtitle" style="margin:0 0 14px">
      ${test.key_missing} ta savolning to'g'ri javobi kiritilmagan. Varaqlarni skanerlashdan oldin javoblar kalitini
      to'liq kiriting — aks holda natijalar noto'g'ri hisoblanadi.
    </p>
    <button class="btn" data-key-open style="margin:0 0 8px">🔑 Javoblar kalitini kiritish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin:0">Yopish</button>
  `);
  sheet.querySelector("[data-key-open]").addEventListener(
    "click",
    guarded(async () => {
      close();
      await openEditor();
    })
  );
}

/* ---------- Yozma javoblar: titulda qo'lda yozilgan javoblarni baholash ---------- */

/*
  Skaner yozma katakni (36a, 36b …) o'qimaydi — rasm qilib saqlaydi. O'qituvchi savolni tanlaydi va
  hamma o'quvchilarning shu katagini ketma-ket ko'rib ✓ yoki ✗ qo'yadi (bo'sh katak o'zi ✗ bo'ladi).
  Baho darhol o'quvchi natijasiga (va Rasch'ga) o'tadi.
*/
let writtenRefreshTimer = null; // AI o'qiyotganda ro'yxat o'zi yangilanib turadi
const writtenAutoTried = new Set(); // sahifa ochilganda AI o'zi ishga tushirilgan testlar (qayta-qayta emas)

async function renderWrittenOverview(testId) {
  clearTimeout(writtenRefreshTimer);
  const data = await api(`/api/teacher/tests/${testId}/written`);
  const total = data.questions.reduce((sum, question) => sum + question.total, 0);
  const left = data.questions.reduce((sum, question) => sum + question.total - question.checked, 0);
  const ai = data.ai || {};
  const providerName = { gemini: "Gemini", anthropic: "Claude" }[ai.provider] || "AI";
  // AI holati doim ko'rinadi: ulanganmi, nechtasini o'zi tekshirdi, hozir o'qiyaptimi, xato bo'ldimi
  const aiHtml = !total
    ? ""
    : !ai.enabled
      ? `<p class="subtitle" style="margin:0 4px 10px">🤖 AI ulanmagan — yozma javoblarni o'zingiz baholaysiz.</p>`
      : `<p class="subtitle" style="margin:0 4px 10px">🤖 AI (<b>${providerName}</b>) aniq o'qigan javoblarni o'zi tekshiradi${
          ai.auto ? ` — <b>${ai.auto}</b> tasini tekshirdi` : ""
        }. «Aniq emas» deganlari sizga qoladi.</p>
        ${
          ai.queued
            ? `<div class="notice is-info">🤖 AI javoblarni o'qimoqda — <b>${ai.queued}</b> ta katak qoldi…</div>`
            : ai.unread
              ? `${ai.error ? `<div class="notice">🤖 AI o'qiy olmadi: ${escapeHtml(ai.error)}</div>` : ""}
                 <button class="btn" id="written-ai-button" style="margin:0 0 10px">🤖 AI bilan o'qish (${ai.unread} ta javob)</button>`
              : ""
        }`;
  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-written" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Yozma javoblar</h2>
    </div>
    <p class="subtitle" style="margin:0 4px 12px">
      Savolni tanlang — hamma o'quvchilarning shu katagi rasmda chiqadi. Har biriga ✓ yoki ✗ qo'ying,
      natija darhol yangilanadi. Bo'sh katak o'zi ✗ bo'ladi.
    </p>
    ${aiHtml}
    ${
      total
        ? `<p class="subtitle" style="margin:0 4px 10px">${left ? `⚠️ Baholanmagan: <b>${left}</b> ta` : "✅ Hammasi baholangan"}</p>`
        : `<div class="notice">Hali yozma javob yo'q — avval varaqlarni skanerlang.</div>`
    }
    <div class="written-questions">
      ${data.questions
        .map((question) => {
          const rest = question.total - question.checked;
          const state = rest ? " has-pending" : question.total ? " is-done" : "";
          const note = !question.total ? "—" : rest ? `${rest} ta qoldi` : `✓ ${question.correct}/${question.total}`;
          return `<button type="button" class="written-question${state}" data-written-ref="${question.ref}">
            <b>${escapeHtml(question.label)}</b><small>${note}</small>
          </button>`;
        })
        .join("")}
    </div>
  `);
  document.querySelector('[data-action="back-written"]').addEventListener("click", guarded(() => renderTestDetail(testId)));
  document.querySelectorAll("[data-written-ref]").forEach((button) =>
    button.addEventListener("click", guarded(() => renderWrittenQuestion(testId, Number(button.dataset.writtenRef))))
  );
  const runAi = async (quiet = false) => {
    const { queued, graded } = await api(`/api/teacher/tests/${testId}/written/ai`, { method: "POST" });
    if (!quiet || queued || graded) {
      showToast(queued ? `🤖 ${queued} ta javob AI'ga yuborildi` : graded ? `🤖 ${graded} ta javob tekshirildi` : "O'qiladigan javob qolmagan");
    }
    await renderWrittenOverview(testId);
  };
  document.getElementById("written-ai-button")?.addEventListener("click", guarded(() => runAi()));
  // O'qilmagan javob bo'lsa — AI o'zi boshlaydi (xato bo'lmagan bo'lsa; shu sessiyada bir marta)
  if (ai.enabled && ai.unread && !ai.queued && !ai.error && !writtenAutoTried.has(testId)) {
    writtenAutoTried.add(testId);
    runAi(true).catch(() => {});
  }
  // AI o'qiyotgan bo'lsa — 4 soniyada bir yangilanadi (shu sahifada turgan paytda)
  if (ai.queued) {
    const page = appElement.querySelector(".page");
    writtenRefreshTimer = setTimeout(() => {
      if (page.isConnected) renderWrittenOverview(testId).catch(() => {});
    }, 4000);
  }
}

async function renderWrittenQuestion(testId, ref) {
  const data = await api(`/api/teacher/tests/${testId}/written/${ref}`);
  const keyText = (value) => escapeHtml(String(value || "").split("|").filter(Boolean).join(" yoki "));
  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-written-question" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">${escapeHtml(data.label)}-savol</h2>
    </div>
    <div class="written-key">🔑 To'g'ri javob: <b>${keyText(data.key)}</b></div>
    <p class="subtitle" id="written-progress" style="margin:0 4px 10px"></p>
    ${data.items.length ? "" : `<div class="notice">Bu savolga hali javob yo'q — varaqlarni skanerlang.</div>`}
    <div id="written-items">
      ${data.items
        .map(
          (item) => `
        <div class="written-item" data-attempt="${item.attempt_id}">
          <div class="written-item-head">
            <b>${item.number ? `<span class="student-number">#${item.number}</span> ` : ""}${escapeHtml(item.name)}</b>
            ${item.variant ? `<span class="badge badge-purple">${item.variant}: ${keyText(item.key)}</span>` : ""}
            ${item.blank ? `<span class="badge badge-gray">bo'sh</span>` : ""}
            <span class="badge" data-auto-badge hidden></span>
          </div>
          <img class="written-item-image" src="${item.image}" alt="${escapeHtml(item.name)} javobi" />
          ${
            // AI o'qigan matn: o'qituvchi rasm bilan solishtirib tez qaror qiladi
            item.ai_status === "done"
              ? `<p class="written-ai">🤖 AI o'qidi: <b>${item.ai_text ? escapeHtml(item.ai_text) : "(bo'sh)"}</b>${
                  item.ai_sure ? "" : ` <span class="written-ai-unsure">· aniq emas — o'zingiz tekshiring</span>`
                }</p>`
              : item.ai_status === "queued"
                ? `<p class="written-ai">🤖 AI o'qimoqda…</p>`
                : item.ai_status === "error"
                  ? `<p class="written-ai written-ai-unsure">🤖 AI o'qiy olmadi — o'zingiz tekshiring</p>`
                  : ""
          }
          <div class="written-verdict">
            <button type="button" class="verdict-button is-right" data-verdict="true">✓ To'g'ri</button>
            ${
              // Yozma ish bandi (Kimyo, Biologiya 41–43): yechim qisman to'g'ri — ½ ball (Rasch'da 0,5)
              data.half_allowed
                ? `<button type="button" class="verdict-button is-half" data-verdict="half" title="Yechim qisman to'g'ri">½</button>`
                : ""
            }
            <button type="button" class="verdict-button is-wrong" data-verdict="false">✗ Xato</button>
          </div>
        </div>`
        )
        .join("")}
    </div>
    <button class="btn btn-ghost" id="written-rest" hidden>✗ Qolganlarining hammasi — xato</button>
    <div class="row-between" style="gap:8px;margin-top:10px">
      <button class="btn btn-ghost" id="written-prev" style="flex:1;margin:0" ${data.prev ? "" : "disabled"}>‹ Oldingi savol</button>
      <button class="btn" id="written-next" style="flex:1;margin:0" ${data.next ? "" : "disabled"}>Keyingi savol ›</button>
    </div>
  `);

  const paint = () => {
    for (const item of data.items) {
      const row = document.querySelector(`.written-item[data-attempt="${item.attempt_id}"]`);
      row.classList.toggle("is-right", item.verdict === true);
      row.classList.toggle("is-wrong", item.verdict === false && !item.half);
      row.classList.toggle("is-half", Boolean(item.half));
      // AI qo'ygan baho: 🤖 AI ✓ (yashil) yoki 🤖 AI ✗ (qizil); o'qituvchi o'zgartirsa — yo'qoladi
      const badge = row.querySelector("[data-auto-badge]");
      badge.hidden = !item.auto || item.verdict === null;
      badge.textContent = item.verdict ? "🤖 AI ✓" : "🤖 AI ✗";
      badge.className = `badge ${item.verdict ? "badge-green" : "badge-red"}`;
      row.querySelectorAll(".verdict-button").forEach((button) =>
        button.classList.toggle("selected", item.half ? button.dataset.verdict === "half" : String(item.verdict) === button.dataset.verdict)
      );
    }
    const rest = data.items.filter((item) => item.verdict === null).length;
    const right = data.items.filter((item) => item.verdict === true).length;
    document.getElementById("written-progress").innerHTML = data.items.length
      ? rest
        ? `⏳ Baholanmagan: <b>${rest}</b> / ${data.items.length}`
        : `✅ Hammasi baholandi · to'g'ri: <b>${right}</b> / ${data.items.length}`
      : "";
    const restButton = document.getElementById("written-rest");
    restButton.hidden = !rest;
    restButton.textContent = `✗ Qolgan ${rest} tasi — xato`;
  };
  paint();

  document.querySelectorAll(".written-item").forEach((row) => {
    const item = data.items.find((entry) => String(entry.attempt_id) === row.dataset.attempt);
    row.querySelectorAll(".verdict-button").forEach((button) =>
      button.addEventListener(
        "click",
        guarded(async () => {
          // Tanlangan bahoni qayta bosish — bekor qilish. ½ — verdict false, half true
          const choice = button.dataset.verdict;
          const selected = item.half ? choice === "half" : String(item.verdict) === choice;
          const half = !selected && choice === "half";
          const verdict = selected ? null : half ? false : choice === "true";
          const before = [item.verdict, item.half, item.auto];
          item.verdict = verdict;
          item.half = half;
          item.auto = false; // endi o'qituvchi bahosi
          paint();
          try {
            await api(`/api/teacher/tests/${testId}/written/${ref}/${item.attempt_id}`, { method: "POST", body: { verdict, half } });
          } catch (error) {
            [item.verdict, item.half, item.auto] = before;
            paint();
            throw error;
          }
        })
      )
    );
  });
  document.getElementById("written-rest").addEventListener(
    "click",
    guarded(async () => {
      const rest = data.items.filter((item) => item.verdict === null).length;
      if (!(await askConfirm(`Qolgan ${rest} ta javobga ✗ qo'yilsinmi? Keyin har birini alohida o'zgartirish mumkin.`))) return;
      await api(`/api/teacher/tests/${testId}/written/${ref}/rest`, { method: "POST", body: { verdict: false } });
      data.items.forEach((item) => {
        if (item.verdict === null) item.verdict = false;
      });
      paint();
    })
  );
  document.querySelector('[data-action="back-written-question"]').addEventListener("click", guarded(() => renderWrittenOverview(testId)));
  document.getElementById("written-prev").addEventListener("click", guarded(() => data.prev && renderWrittenQuestion(testId, data.prev)));
  document.getElementById("written-next").addEventListener("click", guarded(() => data.next && renderWrittenQuestion(testId, data.next)));
}

// Test sahifasidagi ixcham amal tugmasi: ikonka va ostida qisqa nom; to'liq nomi — title va aria-label'da
/*
  Test sahifasi menyusi — ixcham, ikki ustunda: Natijalar, Sozlamalar, Titul, Kalit, O'quvchilar, Yakunlash.
  Guruh tugmasi (Titul, Kalit, O'quvchilar) pastdan oyna ochadi; guruhda bitta amal bo'lsa — darhol o'sha
  (Sozlamalar — darhol "Nomi, vaqti").
  Har bir amalning o'z tugmasi (id bilan) sahifada yashirin turadi va eski ulanishlari bilan ishlaydi —
  oynadagi band shu tugmani bosadi. Shunday qilib amallar kodi o'zgarmaydi.
*/
function testMenuGroups(test, isClosedTest, isFinished) {
  const groups = {
    // Bitta amal — tugma bosilishi bilan o'sha ochiladi
    settings: {
      icon: "⚙️",
      label: "Sozlamalar",
      items: [
        ["edit-test-button", "⚙️", "Nomi, vaqti", "Test nomi, davomiyligi, boshlanish va tugash vaqti"],
        // Kalit bilan tuzilgan onlayn test: savollarni PDF qilib yuklash — o'quvchi test ichida o'qiydi
        test.mode === "key" &&
          !isClosedTest && [
            "questions-pdf-button",
            "📄",
            "Savollar (PDF)",
            test.questions_pdf ? `Yuklangan: ${test.questions_pdf.pages} sahifa` : "Savollarni PDF qilib yuklash",
          ],
      ],
    },
    // Titul (javoblar varaqasi) faqat oflayn (yopiq) testda — onlayn testda o'quvchi ilovada belgilaydi
    sheets: isClosedTest && {
      icon: "📄",
      label: "Titul",
      items: [
        ["answer-sheet-button", "📄", "Oddiy titul", "Bo'sh javoblar varaqasi (PDF)"],
        test.sheet_version >= 2 && ["personal-sheets-button", "🧾", "Ismli titul", "Har o'quvchiga — ismi va ID yozilgan"],
        test.sheet_version >= 2 && ["named-sheets-button", "🆔", "O'quvchilar ro'yxati", "Ism va ID raqamlari"],
      ],
    },
    // Kalit: chop etish uchun PDF (oflayn testda) va kalitni tuzatish (faqat kalit bilan tuzilgan testda)
    key: {
      icon: "🔑",
      label: "Kalit",
      items: [
        isClosedTest && ["answer-key-button", "🔑", "Kalitlarni yuklab olish", "To'g'ri javoblar — PDF yoki rasm"],
        test.mode === "key" && ["edit-key-button", "📝", "Kalitni tuzatish", "Javoblar kalitini tahrirlash"],
      ],
    },
    students: isClosedTest && !isFinished && {
      icon: "👥",
      label: "O'quvchilar",
      items: [
        ["add-students-button", "👥", "O'quvchi qo'shish", "Ro'yxatga o'quvchi qo'shish"],
        ["attach-classes-button-open", "🏫", "Sinf biriktirish", "Imtihonni sinf yoki guruhga biriktirish"],
      ],
    },
  };
  for (const [key, group] of Object.entries(groups)) {
    if (group) group.items = group.items.filter(Boolean);
    if (!group || !group.items.length) delete groups[key];
  }
  return groups;
}

function testMenuButton(attrs, emoji, label) {
  return `<button type="button" class="test-menu-button" ${attrs}><span class="test-menu-icon">${emoji}</span><span>${escapeHtml(label)}</span></button>`;
}

function testMenuHtml(test, groups, isClosedTest, isFinished) {
  const group = (key) => (groups[key] ? testMenuButton(`data-menu-group="${key}"`, groups[key].icon, groups[key].label) : "");
  const buttons = [
    testMenuButton('id="results-button"', "📊", "Natijalar"),
    group("settings"),
    group("sheets"),
    group("key"),
    group("students"),
    !isFinished && !isClosedTest && !test.broadcast_at
      ? testMenuButton('id="broadcast-button"', "📢", "E'lon qilish") // narxi — bosilgach oynada
      : "",
    isFinished ? testMenuButton('id="reopen-button"', "🔓", "Qayta ochish") : testMenuButton('id="finish-button"', "🏁", "Yakunlash"),
  ].filter(Boolean);
  // Guruh ichidagi amallarning o'z tugmalari — ko'rinmaydi, oynadagi band ularni bosadi
  const hidden = Object.values(groups)
    .flatMap((item) => item.items)
    .map(([id, , label]) => `<button type="button" id="${id}" hidden>${escapeHtml(label)}</button>`)
    .join("");
  return `<div class="test-menu">${buttons.join("")}</div><div hidden>${hidden}</div>`;
}

function wireTestMenu(groups) {
  document.querySelectorAll("[data-menu-group]").forEach((button) => {
    button.addEventListener("click", () => {
      const group = groups[button.dataset.menuGroup];
      if (group.items.length === 1) {
        document.getElementById(group.items[0][0])?.click();
        return;
      }
      const { sheet, close } = openSheet(`
        <h3 style="margin:0 0 14px">${group.icon} ${escapeHtml(group.label)}</h3>
        ${group.items
          .map(
            ([id, icon, label, note]) => `
              <button type="button" class="menu-sheet-item" data-menu-proxy="${id}">
                <span class="menu-sheet-icon">${icon}</span>
                <span class="menu-sheet-text"><b>${escapeHtml(label)}</b><small>${escapeHtml(note)}</small></span>
              </button>`
          )
          .join("")}
        <button class="btn btn-ghost" data-sheet-close style="margin-top:4px">Yopish</button>
      `);
      sheet.querySelectorAll("[data-menu-proxy]").forEach((item) =>
        item.addEventListener("click", () => {
          close();
          document.getElementById(item.dataset.menuProxy)?.click();
        })
      );
    });
  });
}

// Testni e'lon qilish oynasi: nima yuboriladi va narxi (alohida, katta). Natija: true — davom etish
function askBroadcast(test) {
  const price = test.broadcast_price || 0;
  return new Promise((resolve) => {
    let answer = false;
    const { sheet, close } = openSheet(
      `
      <div class="broadcast-sheet">
        <div class="broadcast-icon">📢</div>
        <h3>Testni e'lon qilish</h3>
        <p class="subtitle">Test botning barcha foydalanuvchilariga yuboriladi</p>
        <ul class="broadcast-points">
          <li>Test nomi, kodi va ${test.price ? "narxi" : "bepul ekani"}</li>
          <li>Sizning profilingiz</li>
          <li>Har bir test uchun faqat bir marta</li>
        </ul>
        ${
          price
            ? `<div class="broadcast-price">
                 <small>E'lon narxi</small>
                 <b>${formatNumber(price)}<span>so'm</span></b>
                 <small>Payme orqali · to'lov o'tishi bilan e'lon o'zi yuboriladi</small>
               </div>`
            : `<div class="broadcast-price is-free"><small>E'lon narxi</small><b>Bepul</b></div>`
        }
        <button class="btn" id="broadcast-go">${price ? "💳 Payme orqali to'lash" : "📢 Yuborish"}</button>
        <button class="btn btn-ghost" data-sheet-close>Bekor qilish</button>
      </div>`,
      { onClose: () => resolve(answer) }
    );
    sheet.querySelector("#broadcast-go").addEventListener("click", () => {
      answer = true;
      close();
    });
  });
}

// Titulli testda natijasi yo'q o'quvchining belgisi
const OFFLINE_MARK_LABELS = { absent: "🚫 Qatnashmadi", expelled: "⛔ Chetlatildi" };

const QUESTIONS_PDF_MAX_BYTES = 10 * 1024 * 1024;

// 📄 Savollar PDF'i ("faqat kalit" testi): o'quvchi test kodi bilan kirib, savollarni shu PDF'dan o'qiydi
function openQuestionsPdfSheet(testId, test, onChange) {
  const info = test.questions_pdf;
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 8px">📄 Savollar (PDF)</h3>
    <p class="subtitle" style="margin-top:0">O'quvchi test kodi bilan kirganda savollarni shu fayldan o'qiydi va pastdagi
      javoblar varaqasida belgilaydi. To'g'ri javoblar — «🔑 Kalit»da.</p>
    ${
      info
        ? `<div class="notice is-info" style="margin:0 0 12px">✅ <b>${escapeHtml(info.file_name)}</b> — ${info.pages} sahifa</div>
           <img id="questions-pdf-preview" class="questions-pdf-page" alt="1-sahifa" hidden />`
        : `<div class="notice" style="margin:0 0 12px">Hali yuklanmagan — o'quvchi faqat javoblar varaqasini ko'radi.</div>`
    }
    <input type="file" id="questions-pdf-input" accept="application/pdf,.pdf" hidden />
    <button type="button" class="btn" id="questions-pdf-upload" style="margin:12px 0 0">${info ? "🔄 Boshqa PDF yuklash" : "📤 PDF yuklash"}</button>
    ${info ? `<button type="button" class="btn btn-ghost" id="questions-pdf-delete" style="margin:8px 0 0">🗑 O'chirish</button>` : ""}
    <p class="subtitle" style="text-align:center;font-size:13px">PDF — ko'pi bilan 10 MB va 40 sahifa.</p>
  `);

  if (info) {
    api(`/api/teacher/tests/${testId}/questions-pdf/1`)
      .then(({ image }) => {
        const preview = sheet.querySelector("#questions-pdf-preview");
        if (!preview) return;
        preview.src = image;
        preview.hidden = false;
      })
      .catch(() => {});
  }

  const input = sheet.querySelector("#questions-pdf-input");
  const uploadButton = sheet.querySelector("#questions-pdf-upload");
  uploadButton.addEventListener("click", () => input.click());
  input.addEventListener(
    "change",
    guarded(async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > QUESTIONS_PDF_MAX_BYTES) throw new Error("PDF 10 MB dan katta bo'lmasin");
      if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") throw new Error("Faqat PDF fayl yuklang");
      uploadButton.disabled = true;
      uploadButton.textContent = "⏳ Yuklanmoqda…";
      try {
        const data = `data:application/pdf;base64,${await readFileAsBase64(file)}`;
        const result = await api(`/api/teacher/tests/${testId}/questions-pdf`, {
          method: "PUT",
          body: { file_name: file.name, data },
        });
        showToast(`✅ Savollar yuklandi: ${result.questions_pdf.pages} sahifa`);
        close();
        await onChange();
      } finally {
        uploadButton.disabled = false;
      }
    })
  );
  sheet.querySelector("#questions-pdf-delete")?.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm("Savollar PDF'ini o'chirasizmi?"))) return;
      await api(`/api/teacher/tests/${testId}/questions-pdf`, { method: "DELETE" });
      showToast("PDF o'chirildi");
      close();
      await onChange();
    })
  );
}

async function renderTestDetail(testId) {
  const test = await api(`/api/teacher/tests/${testId}`);
  const isClosedTest = test.enrollment_type === "closed";
  if (isClosedTest && test.status !== "closed" && (test.sheet_version || 1) >= 3) {
    // Javob kaliti va o'quvchilar ro'yxati telefonda saqlanadi — skaner internetsiz ham tekshiradi
    loadScanLayout(testId, { fresh: true }).catch(() => {});
    processScanQueue(); // telefonda tekshirilib, hali yuborilmagan natijalar bo'lsa
  }
  const isFinished = test.status === "closed";
  const menuGroups = testMenuGroups(test, isClosedTest, isFinished);

  const studentRow = (student) => `
          <div class="list-row" data-student-id="${student.id}">
            <div ${student.has_answers || student.editable ? `class="student-summary" data-detail="${student.id}"` : ""}>
              <b>${student.number ? `<span class="student-number">#${student.number}</span> ` : ""}${escapeHtml(student.name)}${
                test.variants.length && student.editable ? ` <span class="badge badge-purple">${student.variant || "A"}</span>` : ""
              }</b>
              <p class="subtitle" style="margin:2px 0 0">
                ${student.has_answers
            ? `✅ ${student.correct}/${test.count} • ${student.percent}% — batafsil ›`
            : student.mark
              ? `${OFFLINE_MARK_LABELS[student.mark] || ""} — o'zgartirish ›`
              : student.editable ? "⏳ Javoblar kiritilmagan — kiritish ›" : "⏳ Javoblar kiritilmagan"
          }
              </p>
            </div>
            <div style="display:flex;align-items:center;gap:10px;flex-shrink:0">
              ${student.editable ? deleteButton("data-delete-student", student.id) : ""}
            </div>
          </div>`;

  showPage(`
    <div class="page-header">
      <button class="back-button" data-action="dashboard" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Test</h2>
    </div>
    <section class="hero-card">
      <div class="hero-who">
        <div class="hero-hello">${escapeHtml(test.title)}</div>
        <div class="hero-chips">${testBadges(test)}${
          test.enrollment_type === "closed" ? "" : `<span class="hero-chip">⏱ ${test.duration} daqiqa</span>`
        }</div>
      </div>
      <div class="hero-code-row">
        <span>Test kodi</span>
        ${copyCodeChip(test.code)}
      </div>
      ${
        test.start_time || test.end_time || testChannels(test).length
          ? `<div class="hero-meta">
               ${test.start_time ? `<span>🕒 Boshlanish: ${formatDateTime(test.start_time)}</span>` : ""}
               ${test.end_time ? `<span>⏳ Tugash: <b>${formatDateTime(test.end_time)}</b></span>` : ""}
               ${testChannels(test).length ? `<span>📢 Obuna: <b>${testChannels(test).map(escapeHtml).join(", ")}</b></span>` : ""}
             </div>`
          : ""
      }
    </section>
    ${
      // Skaner — asosiy amal: katta yashil tugma
      isClosedTest && !isFinished ? `<button class="btn scan-main-button" id="scan-sheet-button">📷 Varaqni skanerlash</button>` : ""
    }
    ${isClosedTest ? `<div id="scan-queue-slot"></div>` : ""}
    ${
      // Avtomatik tozalash: test yaratilganidan 10 kun o'tib yopiladi va o'chadi (ma'lumotlari ZIP bo'lib Telegram'ga keladi)
      isFinished && test.auto_delete_at
        ? `<div class="notice">🗂 Bu test <b>${formatDateTime(test.auto_delete_at).split(" - ")[0]}</b> kuni avtomatik o'chiriladi.
             O'sha kuni natijalar (Excel, PDF) va titullar Telegram'ingizga bitta ZIP faylda yuboriladi.
             Test hali kerak bo'lsa — «Qayta ochish»ni bosing.</div>`
        : !isFinished && test.auto_close_at
          ? `<p class="subtitle" style="margin:4px 4px 10px">🔒 Test <b>${formatDateTime(test.auto_close_at).split(" - ")[0]}</b> kuni avtomatik yopiladi va o'chiriladi (natijalar Telegram'ingizga ZIP bo'lib keladi).</p>`
          : ""
    }
    ${
      // Test kalitsiz saqlangan — o'qituvchiga eslatma (kalit kiritilmaguncha natija to'g'ri hisoblanmaydi)
      test.key_missing
        ? `<div class="notice key-missing-notice">
             🔑 <b>Javoblarni kiriting:</b> ${test.key_missing} ta savolning to'g'ri javobi hali kiritilmagan —
             ${
               isClosedTest
                 ? "kiritilmaguncha varaqlarni skanerlab va testni yakunlab bo'lmaydi."
                 : "kiritilmaguncha o'quvchilar testni boshlay olmaydi va testni yakunlab bo'lmaydi."
             }
             ${test.mode === "key" ? `<button type="button" class="btn" id="key-missing-button" style="margin:10px 0 0">🔑 Javoblar kalitini kiritish</button>` : ""}
           </div>`
        : ""
    }
    ${
      // Titulda qo'lda yozilgan javoblar (36–45): o'qituvchi rasmga qarab ✓ / ✗ qo'yadi
      test.written
        ? homeCard(
            "📝",
            "Yozma javoblar",
            test.written.unchecked
              ? `⚠️ <b>${test.written.unchecked}</b> ta javob baholanmagan — ✓ yoki ✗ qo'ying`
              : test.written.total
                ? "✅ Hammasi baholangan"
                : "Skanerlangan varaqlardagi qo'lda yozilgan javoblar shu yerda baholanadi",
            'id="written-review-button" role="button" tabindex="0"'
          )
        : ""
    }
    ${testMenuHtml(test, menuGroups, isClosedTest, isFinished)}
    ${test.broadcast_at ? `<p class="subtitle" style="margin:4px 4px 10px">📢 E'lon qilingan: ${formatDateTime(test.broadcast_at)}</p>` : ""}

    ${test.missing > 0 && !isFinished
      ? `<div class="notice">${test.missing} ta o'quvchi uchun javoblar kiritilmagan.
             Baribir yakunlasangiz, ular natijalarga kirmaydi.</div>`
      : ""
    }

    <input class="input is-search" id="student-filter-input" placeholder="O'quvchi ismi bo'yicha qidirish" />
    <h3>O'quvchilar (${test.students.length} ta)</h3>
    <div class="row-between subtitle" style="margin-bottom:10px">
      <span style="color:var(--color-primary)">Javoblari kiritilgan — ${test.filled} ta</span>
      <span style="color:#d97706">Kiritilmagan — ${test.missing} ta</span>
    </div>
    <div id="students-list"></div>
  `);
  maybeGuide("test-page");

  document.querySelector('[data-action="dashboard"]').addEventListener("click", guarded(renderTeacherTests));
  document.getElementById("written-review-button")?.addEventListener("click", guarded(() => renderWrittenOverview(testId)));
  document
    .getElementById("key-missing-button")
    ?.addEventListener("click", guarded(() => renderMainKeyEditor(testId, test, () => renderTestDetail(testId))));
  wireTestMenu(menuGroups);
  document.getElementById("edit-test-button").addEventListener("click", () => openTestEditSheet(test));
  document
    .getElementById("questions-pdf-button")
    ?.addEventListener("click", () => openQuestionsPdfSheet(testId, test, () => renderTestDetail(testId)));
  document
    .getElementById("edit-key-button")
    ?.addEventListener("click", guarded(() => renderMainKeyEditor(testId, test, () => renderTestDetail(testId))));

  document.getElementById("answer-sheet-button")?.addEventListener(
    "click",
    guarded(() =>
      (test.sheet_pages || 1) >= 2
        ? openBlankCopiesSheet(testId, test)
        : deliverPdf(
            `/api/teacher/tests/${testId}/answer-sheet`,
            `${test.code}_javoblar_varaqasi.pdf`,
            "📄 Javoblar varaqasi Telegramga yuborildi"
          )
    )
  );

  document
    .getElementById("answer-key-button")
    ?.addEventListener("click", () => openAnswerKeyDownload(testId, test));

  // Skaner Android ilovada (APK) va web saytda (brauzer kamerasi yoki surat); Telegram botida — ilovani yuklab olish taklifi
  document
    .getElementById("scan-sheet-button")
    ?.addEventListener(
      "click",
      guarded(() => {
        // Javoblar kaliti to'liq emas — skaner ochilmaydi (varaqlar noto'g'ri baholanmasin)
        if (test.key_missing) {
          openKeyMissingSheet(test, () => renderMainKeyEditor(testId, test, () => renderTestDetail(testId)));
          return;
        }
        return IN_APP || ON_WEB ? scanSheetPage(testId, test) : showScannerAppOffer();
      })
    );
  document.getElementById("attach-classes-button-open")?.addEventListener("click", guarded(() => renderAttachClasses(testId)));
  document.getElementById("variants-button")?.addEventListener("click", guarded(() => renderVariantsPage(testId, test)));
  queueAll().then((items) => {
    const mine = items.filter((item) => item.testId === testId);
    const slot = document.getElementById("scan-queue-slot");
    if (!mine.length || !slot) return;
    const review = mine.filter((item) => item.status !== "new").length;
    slot.innerHTML = `<button class="btn btn-ghost" id="scan-queue-button">📥 Navbatdagi varaqlar: ${mine.length}${review ? ` (${review} tasi tekshirish kerak)` : ""}</button>`;
    document.getElementById("scan-queue-button").addEventListener("click", guarded(() => renderScanQueue(testId, test)));
  });
  // Har o'quvchiga alohida titul: ism-familiyasi yozilgan, ID raqami bo'yalgan — hammasi bitta PDF'da
  document.getElementById("personal-sheets-button")?.addEventListener(
    "click",
    guarded(async () => {
      if (!test.students.some((student) => student.editable)) {
        throw new Error("O'quvchi yo'q — sinfni biriktiring yoki «O'quvchilarni qo'shish» orqali qo'shing");
      }
      openPersonalSheetsChoice(testId, test, await api(`/api/teacher/tests/${testId}/sheet-students`));
    })
  );

  document.getElementById("named-sheets-button")?.addEventListener(
    "click",
    guarded(() => {
      // O'quvchilar ro'yxati (ism va ID) — avval o'quvchilar qo'shilgan bo'lishi kerak
      if (!test.students.some((student) => student.editable)) {
        throw new Error("O'quvchi qo'shilmagan — avval «O'quvchilarni qo'shish» orqali o'quvchilarni qo'shing");
      }
      return deliverPdf(
        `/api/teacher/tests/${testId}/answer-sheet?named=true`,
        `${test.code}_ismli_varaqlar.pdf`,
        "👥 O'quvchilar ro'yxati Telegramga yuborildi"
      );
    })
  );

  document
    .getElementById("add-students-button")
    ?.addEventListener("click", guarded(() => renderAddStudentsForm(testId, test.title)));

  document.getElementById("results-button").addEventListener("click", guarded(() => renderTestResults(testId)));

  document.getElementById("broadcast-button")?.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askBroadcast(test))) return;
      const sent = await api(`/api/teacher/tests/${testId}/broadcast`, { method: "POST", body: {} });
      if (sent.payment_required) {
        openExternalLink(sent.checkout_url);
        showToast("💳 Payme sahifasi ochildi — to'lov o'tgach e'lon o'zi yuboriladi va botga hisobot keladi");
        return;
      }
      showToast(`📢 E'lon ${formatNumber(sent.recipients)} ta foydalanuvchiga yuborilmoqda`);
      await renderTestDetail(testId);
    })
  );

  document.getElementById("reopen-button")?.addEventListener(
    "click",
    guarded(async () => {
      // Tugash vaqti o'tib ketgan bo'lsa — faqat holatni o'zgartirish yetmaydi, yangi vaqt kerak
      if (test.end_time && parseUtc(test.end_time) <= new Date()) {
        openTestEditSheet(test, true);
        return;
      }
      const reopened = await api(`/api/teacher/tests/${testId}/reopen`, { method: "POST" });
      showToast(`🔓 Test qayta ochildi — yangi kod: ${reopened.code}`);
      await renderTestDetail(testId);
    })
  );

  document.getElementById("finish-button")?.addEventListener(
    "click",
    guarded(async () => {
      // Javoblari kiritilmagan o'quvchilar bo'lsa ham yakunlash mumkin — faqat ogohlantiriladi
      const missing = Number(test.missing) || 0;
      const question = missing
        ? `${missing} ta o'quvchining javoblarini kiritmagansiz. Baribir yakunlaysizmi? Ular natijalarga kirmaydi.`
        : "Test yakunlansinmi? Natijalar shundan keyin qotadi.";
      if (!(await askConfirm(question, missing ? { yes: "Baribir yakunlash", no: "Bekor qilish" } : {}))) return;
      await api(`/api/teacher/tests/${testId}/close${missing ? "?force=true" : ""}`, { method: "POST" });
      showToast("🏁 Test yakunlandi");
      await renderTestResults(testId);
    })
  );

  const wireStudentRows = (elements) => {
  findWithin(elements, "[data-detail]").forEach((element) => {
    element.addEventListener(
      "click",
      guarded(() => renderStudentDetail(testId, Number(element.dataset.detail)))
    );
  });

  findWithin(elements, "[data-edit-student]").forEach((button) => {
    button.addEventListener(
      "click",
      guarded(() => renderStudentAnswersForm(testId, Number(button.dataset.editStudent)))
    );
  });

  findWithin(elements, "[data-delete-student]").forEach((button) => {
    button.addEventListener(
      "click",
      guarded(async () => {
        if (!(await askConfirm("Bu o'quvchi ro'yxatdan o'chirilsinmi?"))) return;
        await api(`/api/teacher/tests/${testId}/students/${button.dataset.deleteStudent}`, { method: "DELETE" });
        showToast("🗑 O'quvchi o'chirildi");
        await renderTestDetail(testId);
      })
    );
  });
  };

  mountPagedList({
    container: document.getElementById("students-list"),
    items: test.students,
    renderItem: studentRow,
    emptyHtml: `<p class="subtitle">Hali o'quvchi yo'q</p>`,
    filterInput: document.getElementById("student-filter-input"),
    matches: (student, query) => student.name.toLowerCase().includes(query),
    onRender: wireStudentRows,
  });
}

/*
  O'quvchining javoblari (test sahifasida o'quvchi bosilganda): ko'rish va tahrirlash bitta ekranda.
  - 1–35: har savol bitta qatorda — o'quvchi belgilagani bo'yalgan (yashil — to'g'ri, qizil — xato),
    to'g'ri javob yashil halqa. Harf bosilsa — javob o'zgaradi va ball (foiz, Rasch) darhol qayta hisoblanadi.
  - 36–45: skanerlangan katak rasmi — har biri alohida qatorda, ostida to'g'ri javob, AI o'qigani va ✓ / ✗.
  - Javoblari hali kiritilmagan o'quvchida — belgilab, «Saqlash» bosiladi (yangi natija — 1 token).
  O'quvchi o'zi (onlayn) ishlagan bo'lsa — faqat ko'rish.
*/
async function renderStudentDetail(testId, attemptId) {
  const url = `/api/teacher/tests/${testId}/students/${attemptId}/detail`;
  let detail = await api(url);
  answerKeyboard = detail.keyboard || "math";
  const edit = detail.edit;
  const canEdit = edit.editable;
  const pending = edit.pending;
  let variant = edit.variant || "A";
  const items = edit.items;
  const closed = items.filter((item) => item.type !== "text");
  const written = items.filter((item) => item.type === "text");
  const letters = (item) => Array.from({ length: item.options || 4 }, (_, index) => String.fromCharCode(65 + index));
  const letterSet = (value) => new Set(String(value || "").toUpperCase().split(",").map((part) => part.trim()).filter(Boolean));
  const keyText = (value) => escapeHtml(String(value || "").split("|").filter(Boolean).map(latexToPlain).join(" yoki "));
  const span = (list) => (list.length ? `${list[0].label}–${list[list.length - 1].label}` : "");
  const sameSet = (a, b) => a.size === b.size && [...a].every((letter) => b.has(letter));

  // Rasch testida ikki ustun: chapda — javoblar (test, yozma, esse, foiz ko'rsatkichi), o'ngda — ballar.
  // Test va yozma javoblar bitta Rasch modelda hisoblanadi — shuning uchun o'ngda bitta "Test bali" (1–44),
  // u chapdagi ikkala katak (test savollari va yozma javoblar) ro'parasida ikki qator egallaydi.
  const raschStatsHtml = () => {
    const e = detail.edit;
    const place = (column, row, span = 1) =>
      `grid-column:${column};grid-row:${row}${span > 1 ? ` / span ${span}` : ""}`;
    const tile = (value, label, style) =>
      `<div class="stat-tile" style="${style}"><span class="stat-value">${value}</span>${label}</div>`;
    const ball = (value) => (value === null || value === undefined ? "—" : formatNumber(Math.round(value * 100) / 100));
    const grade = e.grade ? ` · ${escapeHtml(e.grade)}` : "";
    const written = Boolean(detail.written_total);
    const essay = Boolean(detail.essay);
    let row = 1;
    const html = [
      tile(`${detail.closed_correct}/${detail.closed_total}`, "Test savollari", place(1, row)),
      tile(
        ball(e.test_ball ?? e.ball),
        written ? `Test bali<small style="display:block;opacity:.7;font-size:12px">test + yozma javoblar</small>` : "Test bali",
        place(2, row, written ? 2 : 1) + (written ? ";display:flex;flex-direction:column;justify-content:center" : "")
      ),
    ];
    if (written) html.push(tile(`${detail.written_correct}/${detail.written_total}`, "Yozma javoblar", place(1, ++row)));
    if (essay) {
      row += 1;
      html.push(
        tile(`${detail.essay.score ?? "—"}/${detail.essay.max}`, "Esse", place(1, row)),
        tile(e.essay_pending ? "—" : ball(e.essay_ball), e.essay_pending ? "Esse bali · kutilmoqda" : "Esse bali", place(2, row))
      );
    }
    row += 1;
    html.push(
      tile(e.cert_percent != null ? certPercentText(e.cert_percent) : `${detail.percent}%`,
           e.cert_percent != null ? "Foiz ko'rsatkichi" : "Foiz", place(1, row)),
      tile(ball(e.ball), (essay && e.essay_pending ? "Umumiy ball · esse kutilmoqda" : "Umumiy ball") + grade, place(2, row))
    );
    return html.join("");
  };

  const statsHtml = () =>
    detail.edit.uses_rasch && !detail.edit.dtm && detail.edit.ball !== null && detail.edit.ball !== undefined
      ? raschStatsHtml()
      : `
    <div class="stat-tile"><span class="stat-value">${detail.closed_correct}/${detail.closed_total}</span>Test savollari</div>
    ${detail.written_total ? `<div class="stat-tile"><span class="stat-value">${detail.written_correct}/${detail.written_total}</span>Yozma javoblar</div>` : ""}
    <div class="stat-tile"><span class="stat-value">${detail.percent}%</span>Foiz</div>
    ${
      detail.edit.uses_rasch && detail.edit.ball !== null && detail.edit.ball !== undefined
        ? detail.essay
          ? `<div class="stat-tile"><span class="stat-value">${formatNumber(detail.edit.ball)}</span>${
              detail.edit.essay_pending ? "Test qismi · esse kutilmoqda" : "Umumiy ball"
            }${detail.edit.grade ? ` · ${escapeHtml(detail.edit.grade)}` : ""}</div>
             ${
               detail.edit.essay_pending
                 ? ""
                 : `<div class="stat-tile"><span class="stat-value">${formatNumber(detail.edit.test_ball)}</span>Test bali</div>`
             }
             ${detail.edit.cert_percent != null ? `<div class="stat-tile"><span class="stat-value">${certPercentText(detail.edit.cert_percent)}</span>Foiz ko'rsatkichi</div>` : ""}`
          : `<div class="stat-tile"><span class="stat-value">${formatNumber(detail.edit.ball)}</span>Rasch ball${detail.edit.grade ? ` · ${escapeHtml(detail.edit.grade)}` : ""}</div>
             ${detail.edit.cert_percent != null ? `<div class="stat-tile"><span class="stat-value">${certPercentText(detail.edit.cert_percent)}</span>Foiz ko'rsatkichi</div>` : ""}`
        : ""
    }
    ${detail.essay ? `<div class="stat-tile"><span class="stat-value">${detail.essay.score ?? "—"}/${detail.essay.max}</span>Esse</div>` : ""}`;

  const closedRow = (item) => `
    <div class="ans-row" data-ans-ref="${item.ref}">
      <span class="ans-num">${escapeHtml(item.label)}</span>
      <div class="ans-opts">
        ${letters(item).map((letter) => `<button type="button" class="ans-opt" data-letter="${letter}" ${canEdit ? "" : "disabled"}>${letter}</button>`).join("")}
      </div>
      <span class="ans-status"></span>
    </div>`;

  const writtenCard = (item) => {
    const hasImage = item.image !== undefined;
    const ai =
      item.ai_status === "done"
        ? `<span>🤖 AI o'qidi: <b>${item.ai_text ? escapeHtml(item.ai_text) : "(bo'sh)"}</b>${
            item.ai_sure ? "" : ` <span class="written-ai-unsure">· aniq emas</span>`
          }</span>`
        : "";
    return `
      <div class="written-item" data-ans-ref="${item.ref}">
        <div class="written-item-head"><b>${escapeHtml(item.label)}</b><span class="badge" data-ans-badge hidden></span></div>
        ${
          hasImage
            ? `<img class="written-item-image" src="${item.image}" alt="${escapeHtml(item.label)} javobi" />`
            : canEdit
              ? mathFieldHtml(item.chosen, `placeholder="O'quvchi javobi" style="margin:0"`)
              : `<p style="margin:0;font-size:16px"><b>${item.chosen ? escapeHtml(latexToPlain(item.chosen)) : "—"}</b></p>`
        }
        <div class="ans-written-info"><span>🔑 To'g'ri javob: <b>${keyText(item.key)}</b></span>${ai}</div>
        ${
          hasImage && canEdit && !pending
            ? `<div class="written-verdict">
                 <button type="button" class="verdict-button is-right" data-verdict="true">✓ To'g'ri</button>
                 <button type="button" class="verdict-button is-wrong" data-verdict="false">✗ Xato</button>
               </div>`
            : ""
        }
      </div>`;
  };

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="test" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">${edit.number ? `<span class="student-number">#${edit.number}</span> ` : ""}${escapeHtml(detail.name)}</h2>
    </div>
    <div class="stats-grid" id="ans-stats">${statsHtml()}</div>
    ${
      detail.can_mark
        ? `<div class="card" style="cursor:default;display:block;margin-bottom:10px">
             <p class="subtitle" style="margin:0 0 8px">${
               detail.mark ? `Belgi: <b>${OFFLINE_MARK_LABELS[detail.mark]}</b>` : "Varag'i yo'qmi? O'quvchini belgilang:"
             }</p>
             <div class="row-between" style="gap:8px">
               <button type="button" class="btn ${detail.mark === "absent" ? "" : "btn-ghost"}" data-offline-mark="absent" style="margin:0">🚫 Qatnashmadi</button>
               <button type="button" class="btn ${detail.mark === "expelled" ? "" : "btn-ghost"}" data-offline-mark="expelled" style="margin:0">⛔ Chetlatildi</button>
             </div>
             ${detail.mark ? `<button type="button" class="btn btn-ghost" data-offline-mark="" style="margin:8px 0 0">↩️ Belgini olib tashlash</button>` : ""}
           </div>`
        : ""
    }
    ${
      !canEdit
        ? ""
        : pending
          ? `<div class="notice">Javoblar hali kiritilmagan — belgilab, pastdagi «💾 Saqlash» ni bosing.</div>`
          : `<div class="ans-callout">Javobni o'zgartirsangiz — pastda «💾 Saqlash» chiqadi: bosganingizda ball, foiz va Rasch qayta hisoblanadi</div>`
    }
    <div class="row-between" style="gap:10px;margin:4px 0 12px;flex-wrap:wrap">
      <span></span>
      ${canEdit ? variantChipsHtml(edit.variants, variant) : edit.variants.length ? `<span class="subtitle" style="margin:0">Variant: <b>${variant}</b></span>` : ""}
    </div>
    ${edit.dtm ? dtmCertificatesHtml(edit.dtm) : ""}
    ${
      closed.length
        ? `<p class="section-label">${span(closed)}: TEST JAVOBLARI${canEdit ? " — HARFNI BOSIB O'ZGARTIRING" : ""}</p>
           <div class="ans-legend">
             <span><i class="ans-dot is-right"></i> to'g'ri belgilagan</span>
             <span><i class="ans-dot is-wrong"></i> xato belgilagan</span>
             <span><i class="ans-dot is-key"></i> to'g'ri javob</span>
           </div>
           <div class="panel ans-panel">${closed.map(closedRow).join("")}</div>`
        : ""
    }
    ${
      written.length
        ? `<p class="section-label" style="margin-top:18px">${span(written)}: YOZMA JAVOBLAR</p>${
            canEdit && written.some((item) => item.image === undefined)
              ? `<p class="subtitle answer-hint" style="margin:-4px 0 10px">${answerInputHint()}</p>`
              : ""
          }${written.map(writtenCard).join("")}`
        : ""
    }
    ${
      detail.solution_photos
        ? `<button type="button" class="btn btn-ghost" id="solution-photos-button" style="margin:0 0 8px">🧾 Yozma ish yechimi — titul rasmi (${detail.solution_photos} bet)</button>`
        : ""
    }
    ${detail.essay ? essayGradingHtml(detail.essay) : ""}
    ${
      detail.can_reset
        ? `<button type="button" class="btn btn-ghost danger-text" id="reset-result-button" style="margin-top:16px">🧹 Natijani tozalash</button>
           <p class="subtitle" style="margin:4px 4px 0;font-size:13px">O'qilgan javoblar o'chadi, o'quvchi ro'yxatda qoladi — varag'ini qayta skanerlash mumkin.</p>`
        : ""
    }
    ${
      canEdit
        ? `<div class="sticky-footer" id="ans-save-bar" ${pending ? "" : "hidden"}>
             <button class="btn" id="ans-save" style="margin:0">💾 ${pending ? "Saqlash" : "O'zgarishlarni saqlash"}</button>
           </div>`
        : ""
    }
  `);

  // Har savol holatini chizish (bo'yalgan harflar, ✅/❌, yozma baho va belgilar)
  const paint = () => {
    for (const item of closed) {
      const row = document.querySelector(`.ans-row[data-ans-ref="${item.ref}"]`);
      const chosen = letterSet(item.chosen);
      const key = letterSet(item.key);
      const right = chosen.size > 0 && sameSet(chosen, key);
      row.querySelectorAll(".ans-opt").forEach((button) => {
        const letter = button.dataset.letter;
        button.classList.toggle("chosen-right", chosen.has(letter) && key.has(letter));
        button.classList.toggle("chosen-wrong", chosen.has(letter) && !key.has(letter));
        button.classList.toggle("is-key", !right && !chosen.has(letter) && key.has(letter));
      });
      const status = row.querySelector(".ans-status");
      status.textContent = !chosen.size ? "bo'sh" : right ? "✅" : "❌";
      status.classList.toggle("is-empty", !chosen.size);
    }
    for (const item of written) {
      const card = document.querySelector(`.written-item[data-ans-ref="${item.ref}"]`);
      const verdict = item.image !== undefined ? item.verdict : item.chosen ? item.is_correct : null;
      card.classList.toggle("is-right", verdict === true);
      card.classList.toggle("is-wrong", verdict === false);
      const badge = card.querySelector("[data-ans-badge]");
      const label = item.auto && item.verdict !== null
        ? [item.verdict ? "🤖 AI ✓" : "🤖 AI ✗", item.verdict ? "badge-green" : "badge-red"]
        : item.image !== undefined && item.verdict === null
          ? ["⚠️ tekshiring", "badge-amber"]
          : item.blank
            ? ["bo'sh", "badge-gray"]
            : null;
      badge.hidden = !label;
      if (label) {
        badge.textContent = label[0];
        badge.className = `badge ${label[1]}`;
      }
      card.querySelectorAll(".verdict-button").forEach((button) =>
        button.classList.toggle("selected", String(item.verdict) === button.dataset.verdict)
      );
    }
  };
  paint();

  // Skanerlangan yozma javobga ✓/✗ — darhol, navbat bilan saqlanadi; javobdan keyin ball serverdagidek
  // yangilanadi. Mahalliy (hali saqlanmagan) javoblar (chosen) ustidan yozilmaydi
  let queue = Promise.resolve();
  const answersBody = () =>
    Object.fromEntries(items.filter((item) => item.chosen).map((item) => [String(item.ref), item.chosen]));
  const refresh = async () => {
    detail = await api(url);
    if (!document.getElementById("ans-stats")) return; // sahifadan chiqib ketilgan
    const fresh = new Map(detail.edit.items.map((item) => [item.ref, item]));
    for (const item of items) {
      const server = fresh.get(item.ref);
      if (!server) continue;
      const { chosen, ...rest } = server;
      Object.assign(item, rest);
    }
    document.getElementById("ans-stats").innerHTML = statsHtml();
    paint();
  };
  /*
    Javoblar (harflar, yozma javoblar, variant) avtomatik saqlanmaydi: o'zgarish bo'lishi bilan
    pastda «💾 Saqlash» chiqadi. Saqlamasdan chiqilsa — "O'zgarishlar saqlansinmi?" so'raladi.
    Ilgari har bosish darhol saqlanardi, yozma javob esa faqat maydondan chiqqanda yozilardi —
    Telegram yoki telefonning "orqaga" tugmasi bosilsa, tuzatilgan javob yo'qolib qolardi.
  */
  let dirty = false;
  const markDirty = () => {
    if (dirty) return;
    dirty = true;
    markUnsaved(); // pastki menyu yoki chap menyu orqali chiqilsa ham ogohlantiriladi
    const bar = document.getElementById("ans-save-bar");
    if (bar) bar.hidden = false;
  };
  const saveAnswers = async () => {
    // Yangi o'quvchida bo'sh natija yaratilmasin (token yechiladi). Saqlangan natijani tahrirlashda
    // esa hamma javob olib tashlansa ham saqlanadi — natija 0 bo'ladi
    if (pending && !Object.keys(answersBody()).length) throw new Error("Kamida bitta javobni belgilang");
    await queue; // ✓/✗ baholari avval yozib bo'linsin
    await api(`/api/teacher/tests/${testId}/students/${attemptId}/answers`, {
      method: "POST",
      body: { answers: answersBody(), variant: edit.variants.length ? variant : null },
    });
    dirty = false;
    showToast("✅ Javoblar saqlandi");
  };

  if (canEdit) {
    document.querySelectorAll(".ans-row").forEach((row) => {
      const item = closed.find((entry) => String(entry.ref) === row.dataset.ansRef);
      row.addEventListener("click", (event) => {
        const button = event.target.closest(".ans-opt");
        if (!button) return;
        const chosen = letterSet(item.chosen);
        const letter = button.dataset.letter;
        if (item.type === "multi") {
          if (chosen.has(letter)) chosen.delete(letter);
          else chosen.add(letter);
        } else {
          const had = chosen.has(letter);
          chosen.clear();
          if (!had) chosen.add(letter); // tanlangan harf qayta bosilsa — javob o'chadi
        }
        item.chosen = letters(item).filter((value) => chosen.has(value)).join(",");
        telegram?.HapticFeedback?.selectionChanged?.();
        paint();
        markDirty();
      });
    });
    /*
      Yozma javob — fanga mos klaviatura bilan (Matematika: √, kasr, daraja; Biologiya: oddiy harflar).
      Har harf darhol xotiraga yoziladi (maydondan chiqishni kutmaydi). To'g'ri/xatoligini server
      hisoblaydi — shuning uchun o'zgargan javobning rangi saqlanguncha olib turiladi.
      setupMathFields — MathLive kech yuklanib, oddiy maydon almashtirilsa ham shu funksiya o'tadi.
    */
    setupMathFields(appElement, (field, value) => {
      const item = written.find((entry) => String(entry.ref) === field.closest("[data-ans-ref]").dataset.ansRef);
      if (!item || item.chosen === value) return;
      item.chosen = value;
      item.is_correct = null;
      paint();
      markDirty();
    });
    document.querySelectorAll(".written-item .verdict-button").forEach((button) => {
      const card = button.closest("[data-ans-ref]");
      const item = written.find((entry) => String(entry.ref) === card.dataset.ansRef);
      button.addEventListener(
        "click",
        guarded(async () => {
          // Tanlangan bahoni qayta bosish — bekor qilish
          const verdict = String(item.verdict) === button.dataset.verdict ? null : button.dataset.verdict === "true";
          item.verdict = verdict;
          item.auto = false;
          paint();
          queue = queue
            .then(async () => {
              await api(`/api/teacher/tests/${testId}/written/${item.ref}/${attemptId}`, { method: "POST", body: { verdict } });
              await refresh();
            })
            .catch((error) => showToast(`⚠️ ${error.message}`));
          await queue;
        })
      );
    });
    wireVariantChips((name) => {
      variant = name;
      markDirty();
    });
    document.getElementById("ans-save")?.addEventListener(
      "click",
      guarded(async () => {
        await saveAnswers();
        await renderStudentDetail(testId, attemptId);
      })
    );
  }

  document.querySelector('[data-action="test"]').addEventListener(
    "click",
    guarded(async () => {
      if (dirty) {
        const answer = await askConfirm("O'zgarishlar saqlansinmi? Saqlamasangiz, kiritgan javoblaringiz yo'qoladi.", {
          yes: "💾 Saqlash",
          no: "Saqlamaslik",
          dismissed: null,
        });
        if (answer === null) return; // oyna yopildi — sahifada qolamiz
        if (answer) await saveAnswers();
      }
      await queue; // ✓/✗ baholari yozib bo'linsin
      await renderTestDetail(testId);
    })
  );
  if (detail.essay) bindEssayGrading(testId, attemptId, detail.essay);
  if (edit.dtm) bindDtmCertificates(testId, attemptId);
  document
    .getElementById("essay-photos-button")
    ?.addEventListener(
      "click",
      guarded(() => openSheetImages(`/api/teacher/tests/${testId}/students/${attemptId}/essay/photos`, "📄 Qo'lda yozilgan esse"))
    );
  document
    .getElementById("solution-photos-button")
    ?.addEventListener(
      "click",
      guarded(() => openSheetImages(`/api/teacher/tests/${testId}/students/${attemptId}/sheet/photos`, "🧾 Yozma ish yechimi"))
    );
  document.querySelectorAll("[data-offline-mark]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        const mark = button.dataset.offlineMark || null;
        await api(`/api/teacher/tests/${testId}/students/${attemptId}/mark`, { method: "PUT", body: { mark } });
        unsavedChanges = false;
        showToast(mark ? `${OFFLINE_MARK_LABELS[mark]} — belgilandi` : "Belgi olib tashlandi");
        await renderTestDetail(testId);
      })
    )
  );
  document.getElementById("reset-result-button")?.addEventListener(
    "click",
    guarded(async () => {
      const confirmed = await askConfirm(
        `${detail.name} natijasi tozalansinmi? O'qilgan javoblar, yozma javoblar va titul rasmlari o'chadi. ` +
          "O'quvchi ro'yxatda qoladi — varag'ini qayta skanerlaysiz (token qayta yechiladi)."
      );
      if (!confirmed) return;
      await api(`/api/teacher/tests/${testId}/students/${attemptId}/reset`, { method: "POST", body: {} });
      unsavedChanges = false;
      showToast("🧹 Natija tozalandi — varaqni qayta skanerlang");
      await renderTestDetail(testId);
    })
  );
}

// Skanerlangan titul rasmi: oynada to'liq; rasm bosilsa — kattalashadi (kichik yozuvni o'qish uchun)
async function openSheetImages(url, title = "🧾 Titul rasmi") {
  const data = await api(url);
  const { sheet } = openSheet(`
    <h3 style="margin:0 0 4px">${title}</h3>
    <p class="subtitle" style="margin:0 0 10px">${data.name ? `${escapeHtml(data.name)} · ` : ""}rasmni bosing — kattalashadi</p>
    <div class="sheet-photo-scroll">
      ${data.pages
        .map(
          (page) => `${data.pages.length > 1 ? `<p class="field-label" style="margin:6px 0">${page.page}-sahifa</p>` : ""}
            <img class="sheet-photo" src="${page.image}" alt="Titul — ${page.page}-sahifa" />`
        )
        .join("")}
    </div>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:10px">Yopish</button>
  `);
  sheet.querySelectorAll(".sheet-photo").forEach((image) => image.addEventListener("click", () => image.classList.toggle("is-zoomed")));
}

const ESSAY_PICK_STYLE ="margin:0;text-align:left;white-space:normal;padding:10px 14px;font-size:14px;font-weight:400;line-height:1.35";

// Esse bahosi: UZBMB mezoni — 12 ta mezon, har biri 0–2 ball (jami 24)
function essayGradingHtml(essay) {
  return `
    <h3>${essay.number}. Esse</h3>
    <div class="panel">
      ${essay.topic ? `<p style="margin:0 0 8px;white-space:pre-line;overflow-wrap:anywhere"><b>Mavzu:</b> ${escapeHtml(essay.topic)}</p>` : ""}
      ${
        essay.photos
          ? `<button type="button" class="btn btn-ghost" id="essay-photos-button" style="margin:0 0 8px">📄 Qo'lda yozilgan esse rasmi (${essay.photos} sahifa)</button>
             <p class="subtitle" style="margin:0 0 8px;font-size:12px">O'quvchi esseni qog'ozga yozib yuklagan${
               !essay.text
                 ? " — rasmni ochib, qo'lyozmaning o'zidan baholang"
                 : essay.ai_auto
                   ? " — quyidagi matn rasmdan AI o'qigan va o'quvchi tuzatgan bo'lishi mumkin. Rasm bilan solishtiring"
                   : " va ilovada matn ham yozgan (quyida)"
             }.</p>`
          : ""
      }
      ${
        essay.text
          ? `<p class="subtitle" style="margin:0 0 6px">${essay.words} so'z</p>
             <div style="white-space:pre-wrap;line-height:1.55;max-height:50vh;overflow:auto;padding:10px 12px;border-radius:12px;background:var(--color-bg)">${escapeHtml(essay.text)}</div>`
          : essay.photos
            ? ""
            : `<p class="subtitle" style="margin:0">Esse ilovada yozilmagan — qog'ozdagi esseni o'qib baholang.</p>`
      }
      ${essay.ai_auto && essay.text ? essayAiHtml(essay) : ""}
      <p class="field-label" style="margin-top:12px">Ball (0–${essay.max})</p>
      <div class="row-between" style="gap:8px">
        <button type="button" class="btn btn-ghost" data-essay-step="-1" style="width:56px;margin:0" aria-label="Kamaytirish">−</button>
        <input class="input" id="essay-score" type="number" inputmode="numeric" min="0" max="${essay.max}"
               value="${essay.score ?? ""}" placeholder="baholanmagan" style="margin:0;text-align:center;font-weight:700" />
        <button type="button" class="btn btn-ghost" data-essay-step="1" style="width:56px;margin:0" aria-label="Oshirish">+</button>
      </div>
      <div style="display:grid;gap:8px;margin-top:10px">
        <button type="button" class="btn btn-ghost" data-essay-set="0" style="${ESSAY_PICK_STYLE}">
          <b>0 ball</b> — yozilmagan, faqat kirish qismi yoki kirillda</button>
      </div>
      <p class="subtitle" style="margin:8px 0 0;font-size:12px">Esse 0–${essay.max} ball${
        essay.max !== 75 ? ` — natijada 0–75 ga o'giriladi (ball ÷ ${essay.max} × 75)` : ""
      }. Umumiy ball = (1–44 savollar bo'yicha Rasch balli + esse bali) ÷ 2.</p>
      <button class="btn" id="essay-save-button" style="margin-top:10px">💾 Ballni saqlash</button>
    </div>`;
}

// AI baholaydigan test: ballni AI o'zi qo'ygan — bu yerda bahosi va izohi; o'qituvchi pastda ballni o'zgartira oladi
function essayAiHtml(essay) {
  const graded = essay.ai_score !== null && essay.ai_score !== undefined;
  const changed = graded && essay.score !== null && essay.score !== essay.ai_score;
  return `
    <div style="margin-top:12px;padding:10px 12px;border-radius:12px;background:var(--color-bg)">
      ${
        graded
          ? `<p style="margin:0 0 4px"><b>🤖 AI bahosi: ${essay.ai_score}/${essay.max}</b>${
              changed ? ` <span class="subtitle">— siz ${essay.score} ga o'zgartirgansiz</span>` : ""
            }</p>
             <p class="subtitle" style="margin:0 0 8px;white-space:pre-wrap;line-height:1.45">${escapeHtml(essay.ai_comment || "")}</p>
             ${essay.pro ? `<button type="button" class="btn btn-ghost" id="essay-ai-button" style="margin:0">🔄 AI bilan qayta baholash</button>` : ""}`
          : !essay.pro
            ? `<p class="subtitle" style="margin:0 0 8px">⭐ AI tekshiruvi — Chittak Pro imkoniyati. Pro faol emas, shuning uchun
                 AI baholamadi: esseni o'zingiz baholang yoki Pro oling.</p>
               <button type="button" class="btn btn-ghost" id="essay-pro-button" style="margin:0">⭐ Chittak Pro olish</button>`
          : essay.ai_enabled
            ? `<p class="subtitle" style="margin:0 0 8px">${
                essay.ai_fee && !essay.ai_paid
                  ? `AI hali baholamagan. Balansingizda mablag' yetmagan bo'lishi mumkin — to'ldiring yoki esseni o'zingiz baholang.`
                  : "⏳ AI esseni baholamoqda — birozdan keyin sahifani yangilang. Uzoq kutilsa, quyidagi tugmani bosing."
              }</p>
               <button type="button" class="btn btn-ghost" id="essay-ai-button" style="margin:0">🤖 AI bilan baholash${
                 essay.ai_fee && !essay.ai_paid ? ` · ${formatNumber(essay.ai_fee)} so'm` : ""
               }</button>`
            : `<p class="subtitle" style="margin:0">AI ulanmagan — bu esseni o'zingiz baholang.</p>`
      }
      <p class="subtitle" style="margin:6px 0 0;font-size:12px">Ballni AI o'zi qo'yadi — kerak bo'lsa pastda o'zgartiring.${
        essay.ai_fee
          ? ` <span style="color:#d97706">💰 AI tekshiruvi — har bir esse ${formatNumber(essay.ai_fee)} so'm, pul hisobingizdan
             (qayta baholash bepul).</span>`
          : ""
      }</p>
    </div>`;
}

function bindEssayGrading(testId, attemptId, essay) {
  const input = document.getElementById("essay-score");
  const clamp = (value) => Math.min(essay.max, Math.max(0, Math.round(value)));
  const aiButton = document.getElementById("essay-ai-button");
  document.getElementById("essay-pro-button")?.addEventListener("click", guarded(() => renderCreditPurchaseForm("subscription")));
  aiButton?.addEventListener(
    "click",
    guarded(async () => {
      const graded = essay.ai_score !== null && essay.ai_score !== undefined;
      if (graded && !(await askConfirm("Esseni AI bilan qayta baholaysizmi?\nYangi AI bahosi hozirgi ball o'rniga yoziladi.", { yes: "Qayta baholash" }))) {
        return;
      }
      const label = aiButton.textContent;
      aiButton.textContent = "⏳ AI o'qiyapti...";
      try {
        await api(`/api/teacher/tests/${testId}/students/${attemptId}/essay/ai`, { method: "POST" });
      } finally {
        aiButton.textContent = label;
      }
      await renderStudentDetail(testId, attemptId);
    })
  );
  document.querySelectorAll("[data-essay-step]").forEach((button) =>
    button.addEventListener("click", () => {
      const current = input.value === "" ? 0 : Number(input.value) || 0;
      input.value = clamp(current + Number(button.dataset.essayStep));
      telegram?.HapticFeedback?.selectionChanged?.();
    })
  );
  document.querySelectorAll("[data-essay-set]").forEach((button) =>
    button.addEventListener("click", () => {
      input.value = button.dataset.essaySet;
      telegram?.HapticFeedback?.selectionChanged?.();
    })
  );
  document.getElementById("essay-save-button").addEventListener(
    "click",
    guarded(async () => {
      const raw = input.value.trim();
      const score = raw === "" ? null : Number(raw);
      if (score !== null && (!Number.isInteger(score) || score < 0 || score > essay.max)) {
        throw new Error(`Ball 0 dan ${essay.max} gacha butun son bo'lsin`);
      }
      await api(`/api/teacher/tests/${testId}/students/${attemptId}/essay`, { method: "PUT", body: { score } });
      showToast(score === null ? "Esse bahosi olib tashlandi" : `✅ Esse: ${score}/${essay.max} — umumiy ball qayta hisoblandi`);
      await renderStudentDetail(testId, attemptId);
    })
  );
}

async function renderAddStudentsForm(testId, testTitle) {
  showPage(`
    <button class="back-button" data-action="test">←</button>
    <h2>O'quvchilarni qo'shish</h2>
    <p class="subtitle">
      ${escapeHtml(testTitle)} — har bir o'quvchining ism-familiyasini alohida qatorga yozing.
      Javoblarini keyin, ro'yxatdagi ✏️ tugmasi orqali kiritasiz.
    </p>
    <label class="btn btn-ghost import-file-label" style="margin-bottom:10px">
      📊 Excel / CSV fayldan yuklash
      <input type="file" id="test-students-file" accept=".xlsx,.csv,.txt" hidden />
    </label>
    <p class="subtitle" style="margin:0 4px 8px">Fayldagi ismlar quyida chiqadi — tekshirib, keyin qo'shasiz.
      Birinchi ustunda (yoki «F.I.Sh.» ustunida) ism-familiya bo'lsa yetarli.</p>
    <p class="subtitle" id="students-file-note" style="margin:0 4px 8px" hidden></p>
    <textarea class="input" id="student-names-input" rows="8"
      placeholder="Ali Valiyev&#10;Zuhra Karimova&#10;Jasur Umarov"></textarea>
    <button class="btn" id="save-students-button">✅ Ro'yxatga qo'shish</button>
  `);

  document.querySelector('[data-action="test"]').addEventListener("click", guarded(() => renderTestDetail(testId)));

  // Excel/CSV: ismlar formaga tushadi (hali saqlanmaydi)
  document.getElementById("test-students-file").addEventListener(
    "change",
    guarded(async (event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      if (file.size > IMPORT_MAX_FILE_BYTES) throw new Error("Fayl juda katta (3 MB dan oshmasin)");
      const result = await api(`/api/teacher/tests/${testId}/students/import`, {
        method: "POST",
        body: { file_base64: await readFileAsBase64(file), file_name: file.name },
      });
      const input = document.getElementById("student-names-input");
      const current = input.value.split("\n").map((name) => name.trim()).filter(Boolean);
      const merged = [...current, ...result.names.filter((name) => !current.some((item) => item.toLowerCase() === name.toLowerCase()))];
      input.value = merged.join("\n");
      const note = document.getElementById("students-file-note");
      note.hidden = false;
      note.textContent =
        `📊 Fayldan ${result.names.length} ta ism olindi` +
        (result.already_in_test.length ? `, ${result.already_in_test.length} tasi testda allaqachon bor (qo'shilmadi)` : "") +
        ". Tekshirib, «Ro'yxatga qo'shish»ni bosing.";
      markUnsaved();
    })
  );

  document.getElementById("save-students-button").addEventListener(
    "click",
    guarded(async () => {
      const names = document
        .getElementById("student-names-input")
        .value.split("\n")
        .map((name) => name.trim())
        .filter((name) => name.length >= 2);

      if (!names.length) {
        showToast("Kamida bitta ism kiriting");
        return;
      }

      const result = await api(`/api/teacher/tests/${testId}/students`, { method: "POST", body: { names } });
      unsavedChanges = false;
      showToast(`✅ ${result.added} ta o'quvchi qo'shildi`);
      await renderTestDetail(testId);
    })
  );
}

async function renderStudentAnswersForm(testId, attemptId) {
  const [structure, saved] = await Promise.all([
    api(`/api/teacher/tests/${testId}/questions`),
    api(`/api/teacher/tests/${testId}/students/${attemptId}/answers`),
  ]);

  answerKeyboard = structure.keyboard || "math";
  // Tanlangan javoblar shu yerda yig'iladi: {savol_ref: "B"} yoki {savol_ref: "A,C"}
  const answers = { ...saved.answers };
  let selectedVariant = saved.variant || "A";

  const questionBlocks = structure.questions
    .map((question) => {
      const current = answers[question.ref] || "";

      const answerArea =
        question.question_type === "text"
          ? mathFieldHtml(current, `data-text-ref="${question.ref}" placeholder="Javobini yozing"`)
          : `<div class="answer-options" data-ref="${question.ref}"
                  style="display:grid;grid-template-columns:repeat(auto-fill,minmax(50px,1fr));gap:8px">
               ${Array.from({ length: question.option_count }, (_, index) => {
            const letter = String.fromCharCode(65 + index);
            const selected = current.split(",").includes(letter) ? "selected" : "";
            return `<div class="option ${selected}" data-letter="${letter}" style="text-align:center;margin:0;padding:12px"><b>${letter}</b></div>`;
          }).join("")}
             </div>`;

      return `
        <div class="question-block">
          <b>${escapeHtml(question.label)}</b>
          ${question.question_type === "multi" ? `<p class="subtitle" style="margin:4px 0">Bir nechta javob tanlash mumkin</p>` : ""}
          ${answerArea}
        </div>`;
    })
    .join("");

  showPage(`
    <button class="back-button" data-action="test">←</button>
    <h2>${escapeHtml(saved.name)}</h2>
    <p class="subtitle">O'quvchi varaqasida belgilangan javoblarni kiriting — bot avtomatik tekshiradi.</p>
    ${variantChipsHtml(structure.variants, selectedVariant)}
    ${structure.questions.some((question) => question.question_type === "text")
      ? `<p class="subtitle answer-hint">${answerInputHint()}</p>`
      : ""}
    ${questionBlocks}
    <button class="btn" id="save-answers-button">✅ Saqlash va tekshirish</button>
  `);

  document.querySelector('[data-action="test"]').addEventListener("click", guarded(() => renderTestDetail(testId)));
  wireVariantChips((name) => {
    selectedVariant = name;
  });

  document.querySelectorAll(".answer-options").forEach((container) => {
    const ref = container.dataset.ref;
    const isMulti = structure.questions.find((item) => item.ref === ref).question_type === "multi";

    container.querySelectorAll(".option").forEach((optionEl) => {
      optionEl.addEventListener("click", () => {
        const letter = optionEl.dataset.letter;

        if (isMulti) {
          const selected = new Set((answers[ref] || "").split(",").filter(Boolean));
          if (selected.has(letter)) {
            selected.delete(letter);
          } else {
            selected.add(letter);
          }
          answers[ref] = [...selected].sort().join(",");
          optionEl.classList.toggle("selected");
        } else {
          answers[ref] = letter;
          container.querySelectorAll(".option").forEach((el) => el.classList.remove("selected"));
          optionEl.classList.add("selected");
        }
      });
    });
  });

  setupMathFields(appElement, (field, value) => {
    answers[field.dataset.textRef] = value;
  });

  document.getElementById("save-answers-button").addEventListener(
    "click",
    guarded(async () => {
      const result = await api(`/api/teacher/tests/${testId}/students/${attemptId}/answers`, {
        method: "POST",
        body: { answers, variant: structure.variants?.length ? selectedVariant : null },
      });

      showToast(`✅ ${result.name}: ${result.correct}/${result.total} = ${result.percent}%`);
      await renderTestDetail(testId);
    })
  );
}

// Rasch balli haqiqiy imtihondagidan farq qilishi mumkin — natija ko'rinadigan joyda shu izoh turadi
// (aks holda "Chittak A+ berdi, imtihonda C oldim" degan kutilmagan holat bo'ladi)
const RASCH_SCORE_NOTE =
  "ℹ️ Ball shu testni ishlaganlar natijalariga nisbatan Rasch modeli bo'yicha hisoblangan. Haqiqiy Milliy sertifikat imtihonida natija respublika bo'yicha barcha qatnashchilarga nisbatan chiqadi — shuning uchun ball va daraja undan farq qilishi mumkin.";

// Rasch balli; natija hali yo'q bo'lsa (o'rtacha / eng yuqori — null) — chiziqcha
const ballText = (value) => (value == null ? "—" : Number(value).toFixed(2));

// Savollar bo'limlari (esseli testda bo'limlar yo'q — Milliy sertifikatdagidek test va yozma ish bali)
function testSectionNames(results) {
  return (results.section_names || []).filter((name) => name !== ESSAY_SECTION);
}

// Milliy sertifikatdagi "umumiy ballga nisbatan foiz ko'rsatkichi" (ball / 65 × 100)
function certPercentText(value) {
  return value == null ? "—" : `${Number(value).toFixed(2)}%`;
}

// Savol statistikasi — alohida sahifa. Ko'p o'quvchida eng foydalisi: qaysi savolda ko'p xato
/*
  Savollar tahlili (Rasch): har savolning qiyinligi, modelga mosligi (infit/outfit) va ajratish kuchi.
  Backend (rasch.item_analysis) savolni belgilaydi: "misfit", "weak", "all", "none" yoki null — yaxshi savol.
*/
const ITEM_FLAGS = {
  misfit: ["⚠️", "Modelga mos emas", "kuchli o'quvchilar xato qilgan yoki kuchsizlar taxmin bilan topgan — kalit va savol matnini tekshiring"],
  none: ["⛔", "Hech kim yechmagan", "kalit to'g'riligini tekshiring"],
  weak: ["〰️", "Ajratmaydi", "kuchli va kuchsiz o'quvchini farqlamaydi"],
  all: ["✅", "Hamma yechgan", "juda oson — ball qo'shmaydi"],
};
const ITEM_FLAG_ORDER = ["misfit", "none", "weak", "all"];

function itemAnalysisFlagged(items) {
  return (items || []).filter((item) => item.flag === "misfit" || item.flag === "none" || item.flag === "weak");
}

function itemDifficultyText(value) {
  if (value === null || value === undefined) return "—";
  return value <= -1 ? "oson" : value >= 1 ? "qiyin" : "o'rtacha";
}

function openItemAnalysisSheet(results) {
  const items = results.items.map((item, order) => ({ ...item, order }));
  const rank = (item) => (item.flag ? ITEM_FLAG_ORDER.indexOf(item.flag) : ITEM_FLAG_ORDER.length);
  items.sort((a, b) => rank(a) - rank(b) || a.order - b.order);
  const participants = results.summary?.participants || 0;
  const enough = participants >= (results.analysis_min || 10);
  const flagged = itemAnalysisFlagged(items).length;
  openSheet(`
    <h3 style="margin:0 0 4px">🔬 Savollar tahlili</h3>
    <p class="subtitle" style="margin:0 0 10px">${
      enough
        ? flagged
          ? `${flagged} ta savolni tekshirib ko'ring — ular ballni noto'g'ri o'lchashi mumkin.`
          : "Barcha savollar yaxshi ishlagan."
        : `To'liq tahlil uchun kamida ${results.analysis_min || 10} ta qatnashchi kerak (hozir ${participants} ta). Hozircha faqat hamma yoki hech kim yechmagan savollar belgilanadi.`
    }</p>
    <div class="results-table-wrap">
      <table class="item-analysis-table">
        <thead><tr><th>Savol</th><th>Yechgan</th><th>Qiyinlik</th>${enough ? "<th>Mosligi</th><th>Ajratish</th>" : ""}<th></th></tr></thead>
        <tbody>${items
          .map((item) => {
            const flag = ITEM_FLAGS[item.flag];
            const fit = item.infit === null || item.infit === undefined ? "—" : Math.max(item.infit, item.outfit ?? 0).toFixed(2);
            const discrimination = item.discrimination === null || item.discrimination === undefined ? "—" : item.discrimination.toFixed(2);
            return `<tr class="${flag && item.flag !== "all" ? "is-flagged" : ""}">
              <td><b>${escapeHtml(item.label)}</b></td>
              <td>${item.share}%</td>
              <td>${itemDifficultyText(item.difficulty)}</td>
              ${enough ? `<td>${fit}</td><td>${discrimination}</td>` : ""}
              <td title="${flag ? escapeHtml(flag[1]) : ""}">${flag ? flag[0] : ""}</td>
            </tr>`;
          })
          .join("")}</tbody>
      </table>
    </div>
    <p class="subtitle item-analysis-legend">${ITEM_FLAG_ORDER.map(
      (key) => `${ITEM_FLAGS[key][0]} <b>${ITEM_FLAGS[key][1]}</b> — ${ITEM_FLAGS[key][2]}`
    ).join("<br>")}${
      enough ? "<br><b>Mosligi</b> — 0,7–1,3 yaxshi (1 — ideal). <b>Ajratish</b> — 0,2 dan yuqori yaxshi." : ""
    }</p>
  `);
}

async function renderQuestionStatsPage(testId, mode, onBack) {
  const stats = await api(`/api/teacher/tests/${testId}/stats`);
  const questions = stats.questions.map((q, index) => ({
    ...q,
    label: mode === "key" ? q.text : `${index + 1}. ${q.text}`,
    order: index,
    wrongShare: q.total ? q.wrong / q.total : 0,
  }));
  let sortByWrong = false;

  const draw = () => {
    const list = [...questions].sort((a, b) => (sortByWrong ? b.wrongShare - a.wrongShare : a.order - b.order));
    document.getElementById("question-stats-list").innerHTML = list
      .map(
        (q) => `
          <div class="question-stat">
            <span class="question-stat-label">${escapeHtml(q.label)}</span>
            <span class="question-stat-count"><span class="stat-dot is-correct"></span>${q.total - q.wrong}</span>
            <span class="question-stat-count"><span class="stat-dot is-wrong"></span>${q.wrong}</span>
            <span class="question-stat-share">${Math.round(q.wrongShare * 100)}%</span>
          </div>`
      )
      .join("") || `<p class="subtitle">Hali natija yo'q</p>`;
    document.getElementById("question-stats-sort").textContent = sortByWrong ? "↕️ Raqam bo'yicha" : "🔥 Eng ko'p xato tepada";
  };

  showPage(`
    <button class="back-button" data-action="back">←</button>
    <h2>Savol statistikasi</h2>
    <div class="row-between" style="margin-bottom:10px">
      <span class="subtitle" style="margin:0">${stats.total ?? ""} ta ishtirokchi</span>
      <button class="share-pill" id="question-stats-sort"></button>
    </div>
    <div class="question-stats">
      <div class="question-stats-legend"><span class="stat-dot is-correct"></span>to'g'ri <span class="stat-dot is-wrong"></span>xato · % — xato qilganlar ulushi</div>
      <div id="question-stats-list"></div>
    </div>
  `);
  document.querySelector('[data-action="back"]').addEventListener("click", guarded(onBack));
  document.getElementById("question-stats-sort").addEventListener("click", () => {
    sortByWrong = !sortByWrong;
    draw();
  });
  draw();
}

/*
  Bo'limlar: savollarni Algebra / Geometriya kabi qismlarga ajratish.
  Natijalar, PDF va sertifikatda har bo'lim alohida ko'rsatiladi.
*/
// Raqamlar ro'yxatini qisqa yozuvga: [1,2,3,7,9,10] → "1-3, 7, 9-10"
function compressNumbers(numbers) {
  const parts = [];
  let start = null;
  numbers.forEach((number, index) => {
    if (start === null) start = number;
    if (index + 1 === numbers.length || numbers[index + 1] !== number + 1) {
      parts.push(start === number ? `${number}` : `${start}-${number}`);
      start = null;
    }
  });
  return parts.join(", ");
}

/*
  Bo'limlar — tugmachalar bilan: o'qituvchi geometriya savollarini bosib
  belgilaydi, belgilanmaganlari Algebra bo'ladi. Bu oyna test YARATISHDA ham,
  natijalar sahifasida ham ishlatiladi.
*/
function openNumberPicker({ numbers, picked: initial = [], pickedName = "Geometriya", restName = "Algebra", onSave, allowClear = true }) {
  const picked = new Set(initial);
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">🧩 Bo'limlar</h3>
    <p class="subtitle" style="margin:0 0 10px">Geometriya savollarini bosib belgilang — qolganlari o'zi Algebra bo'ladi.</p>
    <div class="two-fields">
      <label class="field-label" style="margin:0">Belgilanganlar
        <input class="input" id="picked-name" maxlength="30" value="${escapeHtml(pickedName)}" style="margin:4px 0 0" /></label>
      <label class="field-label" style="margin:0">Qolganlari
        <input class="input" id="rest-name" maxlength="30" value="${escapeHtml(restName)}" style="margin:4px 0 0" /></label>
    </div>
    ${
      numbers.length >= 44
        ? `<button type="button" class="share-pill" id="sections-preset" style="margin-top:10px">📐 Milliy sertifikat (matematika): 24–30, 33–35, 41–44</button>`
        : ""
    }
    <div class="number-grid" id="number-grid">
      ${numbers
        .map((number) => `<button type="button" class="number-chip${picked.has(number) ? " is-picked" : ""}" data-number="${number}">${number}</button>`)
        .join("")}
    </div>
    <p class="subtitle" id="sections-summary" style="margin:8px 0 0"></p>
    <button class="btn" id="sections-save" style="margin-top:10px">💾 Saqlash</button>
    <div class="contact-actions" style="margin-top:8px">
      ${allowClear ? `<button class="btn btn-ghost" id="sections-clear">Bo'limsiz</button>` : ""}
      <button class="btn btn-ghost" data-sheet-close>Yopish</button>
    </div>
  `);

  const summary = sheet.querySelector("#sections-summary");
  const pickedInput = sheet.querySelector("#picked-name");
  const restInput = sheet.querySelector("#rest-name");
  const chips = () => sheet.querySelectorAll("[data-number]");
  const updateSummary = () => {
    summary.textContent = picked.size
      ? `${pickedInput.value.trim() || "Geometriya"}: ${picked.size} ta savol · ${restInput.value.trim() || "Algebra"}: ${numbers.length - picked.size} ta`
      : "Hali hech qaysi savol belgilanmagan";
  };
  sheet.querySelector("#number-grid").addEventListener("click", (event) => {
    const chip = event.target.closest("[data-number]");
    if (!chip) return;
    const number = Number(chip.dataset.number);
    if (picked.has(number)) picked.delete(number);
    else picked.add(number);
    chip.classList.toggle("is-picked", picked.has(number));
    telegram?.HapticFeedback?.selectionChanged?.();
    updateSummary();
  });
  pickedInput.addEventListener("input", updateSummary);
  restInput.addEventListener("input", updateSummary);
  updateSummary();

  // UZBMB matematika spetsifikatsiyasi (45 savol): geometriya — 24–30, 33–35, 41–44
  sheet.querySelector("#sections-preset")?.addEventListener("click", () => {
    const geometry = [24, 25, 26, 27, 28, 29, 30, 33, 34, 35, 41, 42, 43, 44];
    picked.clear();
    geometry.filter((number) => numbers.includes(number)).forEach((number) => picked.add(number));
    chips().forEach((chip) => chip.classList.toggle("is-picked", picked.has(Number(chip.dataset.number))));
    pickedInput.value = "Geometriya";
    restInput.value = "Algebra";
    updateSummary();
  });

  sheet.querySelector("#sections-save").addEventListener(
    "click",
    guarded(async () => {
      if (!picked.size) throw new Error(allowClear ? "Kamida bitta savolni belgilang (yoki «Bo'limsiz» ni bosing)" : "Kamida bitta savolni belgilang");
      const pickedLabel = pickedInput.value.trim() || "Geometriya";
      const restLabel = restInput.value.trim() || "Algebra";
      if (pickedLabel.toLowerCase() === restLabel.toLowerCase()) throw new Error("Ikki bo'lim nomi har xil bo'lsin");
      const rest = numbers.filter((number) => !picked.has(number));
      const pickedList = numbers.filter((number) => picked.has(number));
      const lines = [];
      if (rest.length) lines.push(`${restLabel}: ${compressNumbers(rest)}`);
      lines.push(`${pickedLabel}: ${compressNumbers(pickedList)}`);
      await onSave({ text: lines.join("\n"), picked: pickedList, pickedName: pickedLabel, restName: restLabel });
      close();
    })
  );
  sheet.querySelector("#sections-clear")?.addEventListener(
    "click",
    guarded(async () => {
      await onSave({ text: "", picked: [], pickedName: pickedInput.value.trim(), restName: restInput.value.trim() });
      close();
    })
  );
}

// Natijalar sahifasidan — saqlangan testning bo'limlari
/*
  Ko'p bo'limli fanlar (Fizika — 6 ta) uchun: har qator "Nomi: 1-10, 36-38".
  Server qatorlarni tekshiradi (noto'g'ri bo'lsa — tushunarli xabar).
*/
function openSectionsTextSheet({ text, onSave, allowClear = true }) {
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">🧩 Bo'limlar</h3>
    <p class="subtitle" style="margin:0 0 10px">Har qatorda bitta bo'lim: <b>Nomi: savollar</b> (masalan, <i>Mexanika: 1-10, 36-38</i>).</p>
    <textarea class="input" id="sections-text" rows="8" style="font-family:inherit;line-height:1.5">${escapeHtml(text)}</textarea>
    <button class="btn" id="sections-text-save" style="margin-top:10px">💾 Saqlash</button>
    <div class="contact-actions" style="margin-top:8px">
      ${allowClear ? `<button class="btn btn-ghost" id="sections-text-clear">Bo'limsiz</button>` : ""}
      <button class="btn btn-ghost" data-sheet-close>Yopish</button>
    </div>
  `);
  sheet.querySelector("#sections-text-save").addEventListener(
    "click",
    guarded(async () => {
      const value = sheet.querySelector("#sections-text").value.trim();
      if (!value) throw new Error("Kamida bitta bo'lim yozing (yoki «Bo'limsiz» ni bosing)");
      await onSave(value);
      close();
    })
  );
  sheet.querySelector("#sections-text-clear")?.addEventListener(
    "click",
    guarded(async () => {
      await onSave("");
      close();
    })
  );
}

function openSectionsSheet(testId, results) {
  const saved = results.sections || [];
  const saveText = async (text) => {
    await api(`/api/teacher/tests/${testId}/sections`, { method: "PUT", body: { text } });
    showToast(text ? "✅ Bo'limlar saqlandi" : "Bo'limlar olib tashlandi");
    setTimeout(() => renderTestResults(testId), 0);
  };
  if (saved.length > 2) {
    openSectionsTextSheet({ text: results.sections_text || "", onSave: saveText });
    return;
  }
  openNumberPicker({
    numbers: results.question_numbers || [],
    picked: saved.length >= 2 ? saved[1].numbers : [],
    pickedName: saved.length >= 2 ? saved[1].name : "Geometriya",
    restName: saved.length >= 2 ? saved[0].name : "Algebra",
    onSave: async ({ text }) => {
      await api(`/api/teacher/tests/${testId}/sections`, { method: "PUT", body: { text } });
      showToast(text ? "✅ Bo'limlar saqlandi" : "Bo'limlar olib tashlandi");
      setTimeout(() => renderTestResults(testId), 0);
    },
  });
}

async function renderTestResults(testId) {
  const results = await api(`/api/teacher/tests/${testId}/results`);
  const isDtm = Boolean(results.summary.dtm_max) && results.section_names?.length > 0;
  const hasVariants = results.rows.some((row) => row.variant);

  const dtmRow = (row) =>
    row.pending
      ? `<tr class="result-row is-pending"><td>—</td><td>${escapeHtml(row.name)}</td>${hasVariants ? "<td>—</td>" : ""}${results.section_names
          .map(() => "<td>—</td>")
          .join("")}<td><small>Kiritilmagan</small></td></tr>`
      : `<tr class="result-row"><td>${row.rank}</td><td>${escapeHtml(row.name)}</td>${
          hasVariants ? `<td>${escapeHtml(row.variant || "A")}</td>` : ""
        }${results.section_names
          .map((name) => {
            const score = row.section_scores?.[name];
            return `<td style="text-align:center">${
              score ? `${dtmNumber(score.ball)}<br><small>${score.certificate ? "🎓 sertifikat" : `(${score.correct}/${score.total})`}</small>` : "—"
            }</td>`;
          })
          .join("")}<td style="text-align:center"><b>${dtmNumber(row.dtm_ball)}</b></td></tr>`;

  // Esseli test: Milliy sertifikatdagidek — test bali, esse bali, umumiy ball, foiz ko'rsatkichi, daraja
  const isEssay = Boolean(results.essay_max) && results.uses_rasch;
  const essayRow = (row) => `
        <tr class="result-row">
          <td>${row.rank}</td><td>${escapeHtml(row.name)}</td>
          <td>${formatNumber(row.test_ball)}</td>
          <td>${row.essay_pending ? "<small>⏳</small>" : formatNumber(row.essay_ball)}</td>
          <td><b>${ballText(row.ball)}</b></td><td>${certPercentText(row.cert_percent)}</td><td><b>${escapeHtml(row.grade)}</b></td>
        </tr>`;

  const tableRow = (row) => isDtm ? dtmRow(row) : isEssay ? essayRow(row) : `
        <tr class="result-row">
          <td>${row.rank}</td><td>${escapeHtml(row.name)}</td>
          <td>${row.correct}</td><td>${row.wrong}</td>${
            results.uses_rasch
              ? `<td><b>${ballText(row.ball)}</b></td><td>${certPercentText(row.cert_percent)}</td><td><b>${escapeHtml(row.grade)}</b></td>`
              : `<td>${row.percent}%</td>`
          }
        </tr>`;

  // Asosiy ko'rsatkich (laym blok) va uchta kichik ko'rsatkich — test turiga qarab
  const summary = results.summary;
  const heroMain = summary.dtm_max
    ? ["O'rtacha DTM bali", dtmNumber(summary.avg_dtm_ball), ""]
    : results.uses_rasch
    ? ["O'rtacha ball", ballText(summary.avg_ball), ""]
    : ["O'rtacha natija", summary.avg_percent, "%"];
  const heroMinis = summary.dtm_max
    ? [[dtmNumber(summary.max_dtm_ball), `eng yuqori / ${summary.dtm_max}`], [`${summary.avg_percent}%`, "o'rtacha foiz"]]
    : results.uses_rasch
    ? [[ballText(summary.max_ball), "eng yuqori"], [summary.top_count, "A+ va A"]]
    : [[`${summary.max_percent}%`, "eng yuqori"]];

  // Ballar taqsimoti: foiz oraliqlari bo'yicha nechta o'quvchi
  const buckets = [[0, 40], [40, 55], [55, 70], [70, 85], [85, 101]].map(([from, to]) => ({
    label: to > 100 ? `${from}–100` : `${from}–${to}`,
    count: results.rows.filter((row) => {
      const value = Number(row.percent ?? row.cert_percent);
      return !row.pending && Number.isFinite(value) && value >= from && value < to;
    }).length,
  }));
  const bucketMax = Math.max(...buckets.map((bucket) => bucket.count));
  const chartHtml = bucketMax
    ? `<div class="panel results-chart">
        <p class="results-chart-title">Ballar taqsimoti</p>
        <div class="results-bars">${buckets
          .map(
            (bucket) => `<div class="results-bar${bucket.count === bucketMax ? " is-top" : ""}">
              <b>${bucket.count || ""}</b><i style="height:${Math.max(6, Math.round((bucket.count / bucketMax) * 100))}%"></i><small>${bucket.label}</small>
            </div>`
          )
          .join("")}</div>
      </div>`
    : "";

  showPage(`
    <div class="page-header">
      <button class="back-button" data-action="test">←</button>
      <div class="page-title-stack">
        <small>${results.code ? `#${escapeHtml(results.code)} · ` : ""}${summary.participants} ta natija</small>
        <h2>${escapeHtml(results.title)}</h2>
      </div>
    </div>

    <section class="hero-card results-hero">
      <div class="results-hero-label">${heroMain[0]}</div>
      <div class="results-hero-value">${heroMain[1]}<small>${heroMain[2]}</small></div>
      <div class="hero-stats results-hero-stats">
        <div class="hero-stat"><b>${summary.participants}</b><small>qatnashchi</small></div>
        ${heroMinis.map(([value, label]) => `<div class="hero-stat"><b>${value}</b><small>${label}</small></div>`).join("")}
      </div>
    </section>

    ${chartHtml}

    <div class="results-actions">
      <button class="btn" id="pdf-button">📄 PDF hisobot</button>
      <button class="btn btn-ghost" id="image-button">🖼 Rasm</button>
      <button class="btn btn-ghost" id="excel-button">📊 Excel</button>
      <button class="btn btn-ghost" id="results-sections-button">🧩 Bo'limlar${testSectionNames(results).length ? ` (${testSectionNames(results).length})` : ""}</button>
      <button class="btn btn-ghost" id="results-certificates-button">🎓 Sertifikatlar</button>
    </div>
    <button class="btn btn-ghost" id="results-send-students-button" style="margin-top:8px">📨 Sertifikatlarni o'quvchilarga yuborish</button>
    ${
      results.status === "closed"
        ? ""
        : `<p class="subtitle" style="margin:6px 4px 0;font-size:12px">🔒 Test yakunlangach yuborish mumkin bo'ladi</p>`
    }
    <div class="card row-between price-row" style="cursor:default" id="price-card">
      <span>💰 Narxi: <b id="price-display">${results.price ? formatNumber(results.price) + " so'm" : "Bepul"}</b></span>
      <button class="btn btn-ghost" id="edit-price-button" style="width:auto;padding:8px 16px">✏️ Tahrirlash</button>
    </div>
    ${essayFeeCardHtml(results.essay_fee_payer)}
    <p class="section-label">O'QUVCHILAR</p>
    <input class="input is-search" id="filter-input" placeholder="O'quvchini qidirish..." />
    <div class="results-table-wrap">
      <table>
        <thead>${
          isDtm
            ? `<tr><th>№</th><th>O'quvchi ism-familiyasi</th>${hasVariants ? "<th>Var.</th>" : ""}${results.section_names
                .map((name, index) => `<th style="text-align:center">${dtmSectionTitle(name, index)}</th>`)
                .join("")}<th style="text-align:center">Jami ball</th></tr>`
            : isEssay
            ? `<tr><th>O'rin</th><th>O'quvchi</th><th>Test</th><th>Esse</th><th>Ball</th><th>%</th><th>Daraja</th></tr>`
            : `<tr><th>O'rin</th><th>O'quvchi</th><th>✅</th><th>❌</th>${results.uses_rasch ? "<th>Ball</th><th>%</th><th>Daraja</th>" : "<th>%</th>"}</tr>`
        }</thead>
        <tbody id="results-table-body"></tbody>
      </table>
    </div>
    <button class="btn btn-ghost" id="question-stats-button" style="margin-top:14px">📊 Savol statistikasi ›</button>
    ${
      results.uses_rasch && results.items?.length && results.rows.length
        ? `<button class="btn btn-ghost" id="item-analysis-button" style="margin-top:8px">🔬 Savollar tahlili (Rasch)${
            itemAnalysisFlagged(results.items).length ? ` · ⚠️ ${itemAnalysisFlagged(results.items).length}` : ""
          } ›</button>`
        : ""
    }
  `);
  document.getElementById("item-analysis-button")?.addEventListener("click", () => openItemAnalysisSheet(results));

  document.querySelector('[data-action="test"]').addEventListener("click", guarded(() => renderTestDetail(testId)));
  document.getElementById("pdf-button").addEventListener("click", guarded(() => downloadOrSendPdf(testId)));
  document.getElementById("excel-button").addEventListener("click", guarded(() => downloadOrSendExcel(testId)));
  document.getElementById("image-button").addEventListener("click", guarded(() => downloadOrSendImage(testId)));
  document.getElementById("results-certificates-button").addEventListener(
    "click",
    guarded(async () => {
      if (!results.rows.length) throw new Error("Hali natija yo'q");
      await deliverPdf(`/api/teacher/tests/${testId}/certificates`, "sertifikatlar.pdf", "🎓 Sertifikatlar Telegram chatga yuborildi");
    })
  );
  document.getElementById("results-sections-button").addEventListener("click", () => openSectionsSheet(testId, results));
  // Har bir o'quvchiga o'z sertifikati bot chatiga boradi — qaytarib bo'lmaydi, shuning uchun so'raladi
  document.getElementById("results-send-students-button").addEventListener(
    "click",
    guarded(async () => {
      if (results.status !== "closed") {
        throw new Error("Avval testni yakunlang (🏁 Yakunlash) — sertifikatlar faqat yakunlangan testdan yuboriladi");
      }
      if (!results.rows.length) throw new Error("Hali natija yo'q");
      const sure = await askConfirm(
        `${results.rows.length} ta o'quvchining har biriga o'z sertifikati (ball, foiz, daraja) bot orqali yuborilsinmi?`
      );
      if (!sure) return;
      const sent = await api(`/api/teacher/tests/${testId}/certificates/send-students`, { method: "POST" });
      showToast(
        `📨 ${sent.queued} ta o'quvchiga yuborilmoqda` +
          (sent.skipped ? ` (${sent.skipped} tasi Telegram'siz — o'tkazib yuborildi)` : "") +
          ". Tugagach, botda hisobot keladi."
      );
    })
  );

  document.getElementById("edit-price-button").addEventListener("click", () => showPriceEditor(testId, results.price));
  document.querySelectorAll("[data-essay-fee]").forEach((button) =>
    button.addEventListener("click", guarded(() => saveEssayFeePayer(testId, button.dataset.essayFee, results.essay_fee_payer)))
  );
  document.getElementById("question-stats-button").addEventListener(
    "click",
    guarded(() => renderQuestionStatsPage(testId, results.mode, () => renderTestResults(testId)))
  );
  mountPagedList({
    container: document.getElementById("results-table-body"),
    // DTM jadvalida javoblari hali kiritilmagan o'quvchilar ham pastda ("Kiritilmagan")
    items: isDtm ? [...results.rows, ...(results.pending || []).map((item) => ({ ...item, pending: true }))] : results.rows,
    renderItem: tableRow,
    filterInput: document.getElementById("filter-input"),
    matches: (row, query) => row.name.toLowerCase().includes(query),
  });
}

// Pullik test narxi: 5 000 — 100 000 so'm (serverda ham shunday tekshiriladi)
const PRICE_MIN = 5000;
const PRICE_MAX = 100000;

function checkPrice(price) {
  if (price < PRICE_MIN || price > PRICE_MAX) {
    throw new Error(`Narx ${formatNumber(PRICE_MIN)} — ${formatNumber(PRICE_MAX)} so'm oralig'ida bo'lishi kerak`);
  }
}

function showPriceEditor(testId, currentPrice) {
  document.getElementById("price-card").innerHTML = `
    <input class="input" id="new-price-input" type="number" min="0" max="${PRICE_MAX}" step="1000" value="${currentPrice}" placeholder="5 000 — 100 000 (0 = bepul)" style="margin:0" />
    <button class="btn" id="save-price-button" style="width:auto;padding:10px 16px">💾 Saqlash</button>
  `;
  document.getElementById("save-price-button").addEventListener("click", guarded(() => saveNewPrice(testId)));
}

// Bepul testda AI esse tekshiruvi pulini kim to'laydi — test yaratilgandan keyin ham o'zgartiriladi
function essayFeeCardHtml(payer) {
  if (!payer) return "";
  const option = (value, label) =>
    `<button type="button" class="btn ${payer === value ? "" : "btn-ghost"}" data-essay-fee="${value}" style="flex:1;margin:0">${label}</button>`;
  return `
    <div class="card" style="cursor:default" id="essay-fee-card">
      <div class="card-body" style="width:100%">
        <span>🤖 Esse AI tekshiruvi puli (har esse) kimdan:</span>
        <div class="row-between" style="gap:8px;margin-top:8px">${option("teacher", "Men to'layman")}${option("student", "O'quvchi to'laydi")}</div>
        <p class="subtitle" style="margin:6px 0 0;font-size:12px">${
          payer === "student"
            ? "Har bir o'quvchi testni boshlashdan oldin Payme yoki Click orqali to'laydi."
            : "Pul hisobingizdan yechiladi."
        } O'zgartirish avval to'laganlar va testni boshlab qo'yganlarga ta'sir qilmaydi.</p>
      </div>
    </div>`;
}

async function saveEssayFeePayer(testId, payer, current) {
  if (payer === current) return;
  await api(`/api/teacher/tests/${testId}/essay-fee`, { method: "PATCH", body: { payer } });
  showToast(payer === "student" ? "✅ Endi esse pulini o'quvchi to'laydi" : "✅ Endi esse pulini siz to'laysiz");
  await renderTestResults(testId);
}

async function saveNewPrice(testId) {
  const newPrice = Number(document.getElementById("new-price-input").value) || 0;
  if (newPrice) checkPrice(newPrice);
  await api(`/api/teacher/tests/${testId}/price`, { method: "PATCH", body: { price: newPrice } });
  showToast("✅ Narx yangilandi");
  await renderTestResults(testId);
}

async function downloadOrSendPdf(testId) {
  await deliverPdf(`/api/teacher/tests/${testId}/pdf`, "hisobot.pdf", "📄 PDF Telegram chatga yuborildi");
}

// Natijalar rasmlari: PDF'dagi "Umumiy natijalar" sahifalari, har sahifa — alohida rasm (guruhga yuborish uchun)
async function downloadOrSendImage(testId) {
  if (sendsViaBot()) {
    const { pages } = await api(`/api/teacher/tests/${testId}/image/send`, { method: "POST", body: {} });
    showToast(pages > 1 ? `🖼 ${pages} ta rasm Telegram chatga yuborildi` : "🖼 Rasm Telegram chatga yuborildi");
    return;
  }
  await downloadPageImages(`/api/teacher/tests/${testId}/image`, "natijalar");
}

// Javoblar kaliti: PDF yoki rasm — ikkalasi bir xil ko'rinadi (rasm PDF sahifasining o'zi). variant — variantli testda
function openAnswerKeyDownload(testId, test, variant = null) {
  const query = variant ? `variant=${encodeURIComponent(variant)}` : "";
  const suffix = variant ? `_${variant}` : "";
  const label = variant ? `${variant} variant kaliti` : "Javoblar kaliti";
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">🔑 ${escapeHtml(label)}</h3>
    <p class="subtitle" style="margin:0 0 12px">Qaysi ko'rinishda yuklab olasiz? Ikkalasi ham bir xil ko'rinadi.</p>
    <button class="btn" data-key-format="pdf">📄 PDF — chop etish uchun</button>
    <button class="btn btn-ghost" data-key-format="image" style="margin-top:8px">🖼 Rasm — guruhga yuborish uchun</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Yopish</button>
  `);
  sheet.querySelector('[data-key-format="pdf"]').addEventListener(
    "click",
    guarded(async () => {
      close();
      await deliverPdf(
        `/api/teacher/tests/${testId}/answer-sheet?answers=true${query ? `&${query}` : ""}`,
        `${test.code}_kalit${suffix}.pdf`,
        `🔑 ${label} Telegramga yuborildi`
      );
    })
  );
  sheet.querySelector('[data-key-format="image"]').addEventListener(
    "click",
    guarded(async () => {
      close();
      const url = `/api/teacher/tests/${testId}/answer-key/image`;
      if (sendsViaBot()) {
        const { pages } = await api(`${url}/send${query ? `?${query}` : ""}`, { method: "POST", body: {} });
        showToast(pages > 1 ? `🖼 ${pages} ta rasm Telegram chatga yuborildi` : "🖼 Kalit rasmi Telegram chatga yuborildi");
        return;
      }
      await downloadPageImages(`${url}${query ? `?${query}` : ""}`, `${test.code}_kalit${suffix}`);
    })
  );
}

// Oddiy brauzer: PDF sahifalari rasmlari — har sahifa alohida fayl (server X-Page-Count bilan sonini aytadi)
async function downloadPageImages(url, baseName) {
  let total = 1;
  for (let page = 1; page <= total; page += 1) {
    const response = await fetch(`${url}${url.includes("?") ? "&" : "?"}page=${page}`, { headers: authHeaders() });
    if (!response.ok) throw new Error("Rasmni yuklab bo'lmadi");
    total = Number(response.headers.get("X-Page-Count")) || 1;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await response.blob());
    link.download = `${baseName}_${page}.png`;
    link.click();
  }
}

// Excel: natijalar, har o'quvchining javoblari va savollar tahlili
async function downloadOrSendExcel(testId) {
  await deliverPdf(`/api/teacher/tests/${testId}/excel`, "natijalar.xlsx", "📊 Excel Telegram chatga yuborildi");
}

/*
  Ismli titullar kimlarga chiqarilsin: bugun darsda borlarga (davomat bo'yicha), hammaga yoki tanlab.
  Titul olmaganlar testdan o'chmaydi — keyin kelsa, unga alohida chiqarib beriladi.
*/
function openPersonalSheetsChoice(testId, test, data) {
  const students = data.students;
  const present = students.filter((student) => student.present === true);
  const send = (numbers) =>
    deliverPdf(
      `/api/teacher/tests/${testId}/answer-sheet?personal=true${numbers ? `&numbers=${numbers.join(",")}` : ""}`,
      `${test.code}_ismli_titullar.pdf`,
      `🧾 Ismli titullar (${numbers ? numbers.length : students.length} ta) Telegramga yuborildi`
    );
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">🧾 Ismli titullar — kimlarga?</h3>
    <p class="subtitle" style="margin:0 0 12px">${
      data.has_attendance ? "Bugungi davomat bo'yicha." : "Bugun bu o'quvchilardan davomat olinmagan."
    }</p>
    ${
      present.length
        ? `<button class="btn" data-sheets="present">✅ Bugun darsda borlarga (${present.length} ta)</button>`
        : ""
    }
    <button class="btn ${present.length ? "btn-ghost" : ""}" data-sheets="all" style="margin-top:8px">👥 Hammaga (${students.length} ta)</button>
    <button class="btn btn-ghost" data-sheets="pick" style="margin-top:8px">☑️ Tanlab chiqarish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  sheet.querySelector('[data-sheets="present"]')?.addEventListener(
    "click",
    guarded(async () => {
      close();
      await send(present.map((student) => student.number));
    })
  );
  sheet.querySelector('[data-sheets="all"]').addEventListener(
    "click",
    guarded(async () => {
      close();
      await send(null);
    })
  );
  sheet.querySelector('[data-sheets="pick"]').addEventListener("click", () => {
    close();
    openPersonalSheetsPicker(students, data.has_attendance, send);
  });
}

function openPersonalSheetsPicker(students, hasAttendance, send) {
  // Oldindan belgilangan: bugun darsda borlar (davomat bo'lsa), aks holda hamma
  const checked = (student) => (hasAttendance ? student.present === true : true);
  const mark = (student) =>
    student.present === true ? "" : student.present === false ? " · bugun yo'q" : "";
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 4px">☑️ Kimlarga chiqarilsin?</h3>
    <div class="row-between" style="margin:0 0 8px">
      <span class="subtitle" id="pick-count" style="margin:0"></span>
      <button type="button" class="share-pill" id="pick-toggle">Hammasi</button>
    </div>
    <div class="panel" style="padding:4px 0;max-height:50vh;overflow-y:auto">
      ${students
        .map(
          (student) => `
            <label class="att-row" style="cursor:pointer">
              <input type="checkbox" data-pick="${student.number}" ${checked(student) ? "checked" : ""} />
              <span class="att-number">${student.number}</span>
              <span class="att-name">${escapeHtml(student.name)}<small class="subtitle">${mark(student)}${
                student.done ? " · ishlagan" : ""
              }</small></span>
            </label>`
        )
        .join("")}
    </div>
    <button class="btn" id="pick-send" style="margin-top:12px">🧾 Titullarni chiqarish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  const boxes = [...sheet.querySelectorAll("[data-pick]")];
  const picked = () => boxes.filter((box) => box.checked).map((box) => Number(box.dataset.pick));
  const sync = () => {
    sheet.querySelector("#pick-count").textContent = `Tanlandi: ${picked().length} / ${boxes.length}`;
    sheet.querySelector("#pick-toggle").textContent = picked().length === boxes.length ? "Hech kim" : "Hammasi";
  };
  sync();
  boxes.forEach((box) => box.addEventListener("change", sync));
  sheet.querySelector("#pick-toggle").addEventListener("click", () => {
    const all = picked().length !== boxes.length;
    boxes.forEach((box) => (box.checked = all));
    sync();
  });
  sheet.querySelector("#pick-send").addEventListener(
    "click",
    guarded(async () => {
      const numbers = picked();
      if (!numbers.length) throw new Error("Kamida bitta o'quvchini belgilang");
      close();
      await send(numbers.length === boxes.length ? null : numbers);
    })
  );
}

// Ko'p betli (2–5) Milliy sertifikat tituli: bo'sh titul raqamli nusxalarda — 2–5-betlarda ID yo'q, skaner ularni
// shtrix-koddagi nusxa raqami bo'yicha o'z egasiga yig'adi. Shuning uchun har nusxa alohida chop etiladi
function openBlankCopiesSheet(testId, test) {
  const suggested = Math.min(300, Math.max(1, (test.students || []).length || 30));
  const { sheet, close } = openSheet(`
    <h3 style="margin:0 0 10px">📄 Bo'sh titul — ${test.sheet_pages} bet</h3>
    <p class="subtitle" style="margin:0 0 12px">Har nusxaning shtrix-kodida o'z raqami bor: betlar aralash skanerlansa ham
      o'z egasiga yig'iladi. Har nusxani alohida chop eting — <b>nusxa ko'chirmang</b>.</p>
    <label class="field-label" for="blank-copies">Nechta nusxa?</label>
    <input class="input" id="blank-copies" type="number" inputmode="numeric" min="1" max="300" value="${suggested}" />
    <button class="btn" id="blank-copies-go" style="margin-top:16px">📄 Yuklab olish</button>
    <button class="btn btn-ghost" data-sheet-close style="margin-top:8px">Bekor qilish</button>
  `);
  sheet.querySelector("#blank-copies-go").addEventListener(
    "click",
    guarded(async () => {
      const copies = Math.round(Number(sheet.querySelector("#blank-copies").value));
      if (!(copies >= 1 && copies <= 300)) {
        showToast("1 dan 300 gacha son kiriting");
        return;
      }
      close();
      await deliverPdf(
        `/api/teacher/tests/${testId}/answer-sheet?copies=${copies}`,
        `${test.code}_javoblar_varaqasi_${copies}_nusxa.pdf`,
        `📄 ${copies} ta raqamli titul Telegramga yuborildi`
      );
    })
  );
}

async function deliverPdf(basePath, fileName, sentMessage) {
  // "/.../answer-sheet?answers=true" ko'rinishida bo'lsa, "/send" manzil
  // qismidan keyin, savol belgisidan oldin turishi kerak.
  const [path, query] = basePath.split("?");
  const querySuffix = query ? `?${query}` : "";

  // Telegram ichida fayl yuklab olish cheklangan — shuning uchun PDF bot
  // orqali chatga yuboriladi. Oddiy brauzerda esa odatdagidek yuklab olinadi.
  if (sendsViaBot()) {
    await api(`${path}/send${querySuffix}`, { method: "POST", body: {} });
    showToast(sentMessage);
    return;
  }

  const response = await fetch(basePath, { headers: authHeaders() });
  if (!response.ok) throw new Error("PDF yuklab bo'lmadi");

  const blob = await response.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
}

/* ---------- 🧑‍🏫 Yordamchi «doska»: bo'limga birinchi kirganda tanishtiradi ----------
  Ekran yashil sinf doskasiga aylanadi, Chittak qushi bo'r bilan kerakli tugmani o'rab chizadi,
  strelka chizadi va qo'lyozmada tushuntiradi. Har bo'lim (GUIDES) bir marta ko'rsatiladi —
  ko'rilgani shu qurilmada va Telegram CloudStorage'da (boshqa qurilmalarda ham) eslab qolinadi.
  Akkaunt sahifasidagi «Tanishtiruvni qayta ko'rish» hammasini qaytadan yoqadi.
  Sahifada yo'q yoki ko'rinmaydigan tugma (masalan kompyuterda yashirin menyu) qadami tashlab ketiladi.
*/
const GUIDES = {
  home: [
    { hello: true, title: "Salom! Men Chittak", text: "Ilova bilan tanishtirib qo'yaman. Har bo'limga birinchi kirganingizda o'sha bo'limni ham ko'rsataman." },
    { el: '[data-action="school-folder"]', title: "Ta'lim muassasasi", text: "Maktab, o'quv markazi yoki to'garak: sinflar, davomat, jadval va to'lovlar." },
    { el: '[data-action="teacher"]', title: "O'qituvchi", text: "Test yaratish, titul chiqarish, varaqlarni skanerlash va natijalar." },
    { el: '[data-action="student"]', title: "O'quvchi", text: "O'qituvchi bergan kod bilan test ishlash va natijalarni ko'rish." },
    { el: "#home-account-button", title: "Akkaunt", text: "Token, obuna va qurilmalar. Tanishtiruvni shu yerdan qayta ko'rasiz." },
    { done: true, title: "Barakalla! Tayyor", text: "Bo'limni tanlang — u yerda ham yordam beraman." },
  ],
  "teacher-home": [
    { el: "#new-test-button", title: "Yangi test", text: "Javoblar kalitini kiritasiz — titul va natijalar o'zi tayyor bo'ladi." },
    { el: ".hero-stats", title: "Statistika", text: "Testlar, o'quvchilar va o'rtacha natija — bir qarashda." },
    { el: "#buy-credit-button", title: "Token va obuna", text: "Har bir o'quvchi natijasi — 1 token. Oylik obuna bilan tekshiruv cheksiz." },
    { el: '#bottom-nav-host [data-nav="list"]', title: "Testlaringiz", text: "Barcha testlar: jarayondagi va yopilgan. Natijalar test ichida." },
  ],
  "test-page": [
    { el: ".hero-code-row", title: "Test kodi", text: "O'quvchilar shu kod bilan kiradi. Bossangiz — nusxalanadi." },
    { el: "#scan-sheet-button", title: "Skaner", text: "Titulni kameraga tuting — javoblar o'qiladi, natija o'zi yoziladi." },
    { el: '[data-menu-group="sheets"]', title: "Titullar", text: "Oddiy va ismli titullarni shu yerdan chop etish uchun olasiz." },
    { el: "#results-button", title: "Natijalar", text: "Ball, o'rin, PDF va Excel — hammasi shu yerda." },
    { el: "#finish-button", title: "Yakunlash", text: "Hamma varaq tekshirilgach testni yakunlang." },
  ],
  "school-home": [
    { el: ".school-hero", title: "Muassasangiz", text: "Rolingiz va asosiy ko'rsatkichlar shu yerda." },
    { el: "#student-search-input", title: "Qidiruv", text: "Istalgan o'quvchini ismi yoki ID raqami bilan toping." },
    { el: "#school-quick-actions", title: "Tezkor amallar", text: "Kundalik ishlar — bir bosishda." },
    { el: '[data-school-menu="classes-mine"]', title: "Mening sinflarim", text: "O'zingiz kurator bo'lgan sinflar." },
    { el: '[data-school-menu="teachers"]', title: "Xodimlar", text: "O'qituvchilar ro'yxati va ularni qo'shish." },
    { el: '#school-nav-host [data-school-nav="profile"]', title: "Profil", text: "Fanlaringiz, telefon raqamingiz va sozlamalar." },
  ],
  class: [
    { el: "#take-attendance-button", title: "Davomat", text: "Darsda kim bor, kim yo'qligini belgilang." },
    { el: '#class-nav-host [data-class-nav="students"]', title: "O'quvchilar", text: "Ro'yxat, profillar, Excel va login-parollar." },
    { el: '#class-nav-host [data-class-nav="results"]', title: "Sinov", text: "Sinf testlari va imtihon natijalari." },
    { el: "#class-settings-button", title: "Sozlamalar", text: "Sinf nomi, kurator va boshqa sozlamalar." },
  ],
  "student-home": [
    { el: "#find-test-button", title: "Test qidirish", text: "O'qituvchi bergan kodni kiriting va testni boshlang." },
    { el: "#pupil-entry-card", title: "Maktab kabineti", text: "Maktabingiz bergan login bilan kiring: baholar va davomat." },
    { el: ".student-tabs", title: "Testlaringiz", text: "Jarayondagi va yakunlangan testlar — natijalari bilan." },
  ],
  "pupil-home": [
    { el: '[data-pupil-tab="info"]', title: "Kabinetingiz", text: "Sinfingiz va ma'lumotlaringiz." },
    { el: '[data-pupil-tab="results"]', title: "Natijalar", text: "Testlardagi ballaringiz shu yerda." },
    { el: '[data-pupil-tab="attendance"]', title: "Davomat", text: "Qaysi darsda bo'lganingiz." },
    { el: "#pupil-settings", title: "Sozlamalar", text: "Parolingizni shu yerda almashtirasiz." },
  ],
};
const GUIDE_MIN_STEP_MS = 3000; // har qadam kamida 3 soniya — tugmalar undan oldin chiqmaydi (o'qimay o'tib ketilmasin)
const GUIDE_STORE_KEY = "chittak-guides-seen";
const GUIDE_CLOUD_PREFIX = "guide_";
const GUIDE_SVG_NS = "http://www.w3.org/2000/svg";
let guideState = null; // ochiq tanishtiruv: { id, steps, index, root, ... }
let guidesReset = false; // «qayta ko'rish» bosildi — bu safar bulutdagi eski belgilar hisobga olinmaydi

function guideCloud() {
  try {
    return telegram?.isVersionAtLeast?.("6.9") ? telegram.CloudStorage : null;
  } catch (_) {
    return null;
  }
}

function guideSeenLocal() {
  try {
    return new Set(JSON.parse(localStorage.getItem(GUIDE_STORE_KEY) || "[]"));
  } catch (_) {
    return new Set();
  }
}

function guideIsSeen(id) {
  if (guideSeenLocal().has(id)) return Promise.resolve(true);
  const cloud = guidesReset ? null : guideCloud();
  if (!cloud) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      cloud.getItem(GUIDE_CLOUD_PREFIX + id, (error, value) => resolve(!error && Boolean(value)));
    } catch (_) {
      resolve(false);
    }
  });
}

function markGuideSeen(id) {
  const seen = guideSeenLocal();
  seen.add(id);
  try {
    localStorage.setItem(GUIDE_STORE_KEY, JSON.stringify([...seen]));
  } catch (_) {
    /* xotira yopiq — keyingi safar yana ko'rsatiladi */
  }
  try {
    guideCloud()?.setItem(GUIDE_CLOUD_PREFIX + id, "1");
  } catch (_) {
    /* eski Telegram */
  }
}

// Akkaunt sahifasidagi «Tanishtiruvni qayta ko'rish»
function resetGuides() {
  guidesReset = true;
  try {
    localStorage.removeItem(GUIDE_STORE_KEY);
  } catch (_) {
    /* xotira yopiq */
  }
  try {
    guideCloud()?.removeItems(Object.keys(GUIDES).map((id) => GUIDE_CLOUD_PREFIX + id));
  } catch (_) {
    /* eski Telegram */
  }
}

function guideTargetVisible(selector) {
  const node = selector ? document.querySelector(selector) : null;
  if (!node) return null;
  const box = node.getBoundingClientRect();
  return box.width > 0 && box.height > 0 ? node : null;
}

/*
  Sahifa chizilgach chaqiriladi. Biroz kutadi (sahifa animatsiyasi tugasin), sahifa hali o'shami,
  ustida oyna (sheet, tasdiq) yo'qmi — tekshiradi va bu bo'lim hali ko'rilmagan bo'lsa ochadi.
*/
function maybeGuide(id) {
  if (!GUIDES[id] || guideState) return;
  const page = appElement.firstElementChild;
  setTimeout(async () => {
    if (guideState || appElement.firstElementChild !== page || document.hidden) return;
    if (document.querySelector(".sheet-backdrop") || closeActiveConfirm) return;
    if (await guideIsSeen(id)) return;
    if (guideState || appElement.firstElementChild !== page) return;
    startGuide(id);
  }, 750);
}

function startGuide(id) {
  const steps = GUIDES[id].filter((step) => step.hello || step.done || guideTargetVisible(step.el));
  if (!steps.some((step) => step.el)) return; // ko'rsatadigan narsa yo'q
  const root = document.createElement("div");
  root.className = "guide-root";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-live", "polite");
  root.innerHTML = `
    <div class="guide-spot"></div>
    <svg class="guide-svg" aria-hidden="true"><defs><filter id="guide-chalk" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" result="noise"/>
      <feDisplacementMap in="SourceGraphic" in2="noise" scale="2.6"/></filter></defs></svg>
    <div class="guide-text"></div>
    <div class="guide-bird"><div class="guide-bird-face"><img src="/img/splash-bird.png" alt=""></div></div>`;
  document.body.appendChild(root);
  document.documentElement.classList.add("guide-open");
  guideState = {
    id,
    steps,
    index: 0,
    root,
    run: 0,
    spot: root.querySelector(".guide-spot"),
    svg: root.querySelector(".guide-svg"),
    text: root.querySelector(".guide-text"),
    bird: root.querySelector(".guide-bird"),
    birdX: window.innerWidth + 60,
  };
  guideBirdAt(window.innerWidth + 60, window.innerHeight - 120);
  root.addEventListener("click", onGuideClick);
  window.addEventListener("resize", onGuideResize);
  document.addEventListener("keydown", onGuideKey);
  telegram?.HapticFeedback?.impactOccurred?.("light");
  guideShowStep(false);
}

function closeGuide(markSeen = true) {
  if (!guideState) return;
  const { id, root } = guideState;
  guideState = null;
  if (markSeen) markGuideSeen(id);
  window.removeEventListener("resize", onGuideResize);
  document.removeEventListener("keydown", onGuideKey);
  document.documentElement.classList.remove("guide-open");
  root.classList.add("is-leaving");
  setTimeout(() => root.remove(), 280);
}

function onGuideClick(event) {
  const action = event.target.closest("[data-guide]")?.dataset.guide;
  if (!action || !guideState) return;
  if (performance.now() - guideState.stepStart < GUIDE_MIN_STEP_MS) return; // 3 soniya o'tmagan
  if (action === "next") {
    if (guideState.index >= guideState.steps.length - 1) closeGuide(true);
    else {
      guideState.index += 1;
      guideShowStep(false);
    }
  } else if (action === "back") {
    guideState.index = Math.max(0, guideState.index - 1);
    guideShowStep(false);
  } else if (action === "skip") closeGuide(true);
}

function onGuideKey(event) {
  if (event.key === "Escape") closeGuide(true);
}

let guideResizeTimer = null;
function onGuideResize() {
  clearTimeout(guideResizeTimer);
  guideResizeTimer = setTimeout(() => guideState && guideShowStep(true), 150);
}

// Sahifa fonda qayta chizilsa (yangi ma'lumot) — joriy qadam yangi joyiga darhol qayta chiziladi
function guideRelayout() {
  if (!guideState) return;
  const step = guideState.steps[guideState.index];
  if (step.el && !guideTargetVisible(step.el)) {
    closeGuide(false); // boshqa sahifaga o'tildi — keyingi safar yana ko'rsatiladi
    return;
  }
  guideShowStep(true);
}

function guideBirdAt(x, y) {
  const state = guideState;
  if (!state) return;
  if (Math.abs(x - state.birdX) > 1.5) state.bird.firstElementChild.style.transform = x < state.birdX ? "scaleX(-1)" : "";
  state.birdX = x;
  state.bird.style.left = `${x - 32}px`;
  state.bird.style.top = `${y - 76}px`;
}

function guideDust(x, y) {
  const dust = document.createElement("i");
  dust.className = "guide-dust";
  dust.style.left = `${x}px`;
  dust.style.top = `${y}px`;
  dust.style.setProperty("--dx", `${Math.random() * 16 - 8}px`);
  dust.style.setProperty("--dy", `${14 + Math.random() * 22}px`);
  guideState.root.appendChild(dust);
  setTimeout(() => dust.remove(), 950);
}

function chalkSmooth(points) {
  const f = (value) => value.toFixed(1);
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let k = 1; k < points.length - 1; k += 1) {
    d += ` Q${f(points[k][0])} ${f(points[k][1])} ${f((points[k][0] + points[k + 1][0]) / 2)} ${f((points[k][1] + points[k + 1][1]) / 2)}`;
  }
  const last = points[points.length - 1];
  return `${d} L${f(last[0])} ${f(last[1])}`;
}

// Qo'lda chizilgandek aylana: boshi va oxiri bir-birini ozgina o'tib ketadi
function chalkEllipse(cx, cy, rx, ry) {
  const points = [];
  for (let k = 0; k <= 48; k += 1) {
    const angle = -2.3 + (k / 48) * Math.PI * 2 * 1.13;
    const wobble = 1 + Math.sin(k * 1.9) * 0.025 + (k / 48) * 0.07;
    points.push([cx + Math.cos(angle) * rx * wobble, cy + Math.sin(angle) * ry * wobble]);
  }
  return chalkSmooth(points);
}

// Bo'r chizig'i: qush chiziq uchida «yozadi», bo'r changi to'kiladi. instant — darhol (oyna o'lchami o'zgarganda)
function chalkStroke(d, duration, { bird = false, lime = false, instant = false } = {}) {
  const state = guideState;
  return new Promise((resolve) => {
    const path = document.createElementNS(GUIDE_SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("class", `guide-chalk${lime ? " is-lime" : ""}`);
    state.svg.appendChild(path);
    if (instant || reducedMotion() || !duration) {
      if (bird) {
        const end = path.getPointAtLength(path.getTotalLength());
        guideBirdAt(end.x, end.y);
      }
      resolve();
      return;
    }
    const length = path.getTotalLength();
    const run = state.run;
    path.style.strokeDasharray = length;
    path.style.strokeDashoffset = length;
    if (bird) state.bird.classList.add("is-writing");
    let started = null;
    let lastDust = 0;
    const frame = (now) => {
      if (guideState !== state || state.run !== run) return resolve();
      if (started === null) started = now;
      const progress = Math.min(1, (now - started) / duration);
      const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
      path.style.strokeDashoffset = length * (1 - eased);
      const point = path.getPointAtLength(length * eased);
      if (bird) guideBirdAt(point.x, point.y);
      if (now - lastDust > 32 && progress < 1) {
        lastDust = now;
        guideDust(point.x, point.y);
      }
      if (progress < 1) requestAnimationFrame(frame);
      else {
        state.bird.classList.remove("is-writing");
        resolve();
      }
    };
    requestAnimationFrame(frame);
  });
}

function guideWait(ms) {
  return new Promise((resolve) => setTimeout(resolve, reducedMotion() ? 0 : ms));
}

// Matn qo'lda yozilayotgandek chiqadi
function guideType(node, text, instant) {
  const state = guideState;
  const run = state.run;
  if (instant || reducedMotion()) {
    node.textContent = text;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let shown = 0;
    const timer = setInterval(() => {
      if (guideState !== state || state.run !== run) {
        clearInterval(timer);
        resolve();
        return;
      }
      shown += 2;
      node.textContent = text.slice(0, shown);
      if (shown >= text.length) {
        clearInterval(timer);
        resolve();
      }
    }, 24);
  });
}

async function guideShowStep(instant) {
  const state = guideState;
  if (!state) return;
  state.run += 1;
  const run = state.run;
  const alive = () => guideState === state && state.run === run;
  if (!instant || !state.stepStart) state.stepStart = performance.now();
  // Tugmalar qadam boshlanganidan kamida 3 soniya o'tgach chiqadi
  const showFoot = async (foot) => {
    const left = GUIDE_MIN_STEP_MS - (performance.now() - state.stepStart);
    if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
    if (alive()) foot.classList.add("is-on");
  };
  const step = state.steps[state.index];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const pointSteps = state.steps.filter((item) => item.el);
  const isLast = state.index === state.steps.length - 1;

  // Doska «artiladi»: eski chizgilar so'nadi
  state.svg.querySelectorAll(".guide-chalk").forEach((path) => {
    if (instant) path.remove();
    else {
      path.classList.add("is-erased");
      setTimeout(() => path.remove(), 450);
    }
  });
  state.text.classList.remove("is-on");

  // Kerakli tugma ekranga kelsin (pastki menyu doim ko'rinadi)
  let box = null;
  if (step.el) {
    const target = guideTargetVisible(step.el);
    if (!target) {
      closeGuide(false);
      return;
    }
    const first = target.getBoundingClientRect();
    if (!instant && (first.top < 70 || first.bottom > vh - 90)) {
      target.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
      await guideWait(420);
      if (!alive()) return;
    }
    const raw = target.getBoundingClientRect();
    box = { left: raw.left - 6, top: raw.top - 6, width: raw.width + 12, height: raw.height + 12 };
    Object.assign(state.spot.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  } else {
    Object.assign(state.spot.style, { left: `${vw / 2}px`, top: `${vh / 2}px`, width: "0px", height: "0px" });
  }

  // Matn bloki: avval to'liq matn bilan o'lchanadi, keyin joyiga qo'yiladi
  const dots = step.el
    ? `<span class="guide-dots">${pointSteps.map((item) => `<i class="${item === step ? "is-on" : ""}"></i>`).join("")}</span>`
    : "";
  const backOrSkip =
    state.index > 0 && step.el && state.steps[state.index - 1].el
      ? `<button type="button" class="guide-btn is-plain" data-guide="back">‹ ortga</button>`
      : isLast
        ? ""
        : `<button type="button" class="guide-btn is-plain" data-guide="skip">${step.hello ? "keyinroq" : "o'tkazish"}</button>`;
  const nextText = step.hello ? "Boshladik →" : isLast ? (step.done ? "Ishni boshlash →" : "Tushunarli ✓") : "Keyingi →";
  // Salom oynasida sarlavha ostiga to'lqin chiziladi: unga joy qoldiriladi
  const hasWave = !step.el && !step.done;
  state.text.className = `guide-text${step.el ? "" : " is-center"}${hasWave ? " is-wave" : ""}`;
  state.text.innerHTML = `
    <div class="guide-title">${escapeHtml(step.title)}</div>
    <div class="guide-body">${escapeHtml(step.text)}</div>
    <div class="guide-foot">${dots}${backOrSkip}<button type="button" class="guide-btn is-main" data-guide="next">${nextText}</button></div>`;
  const width = Math.min(420, vw - 36);
  state.text.style.width = `${width}px`;
  const textHeight = state.text.offsetHeight;

  let plan;
  if (!box) {
    const top = Math.max(40, vh * 0.3);
    const left = (vw - width) / 2;
    const mid = vw / 2;
    plan = { left, top };
    if (step.done) {
      const y = top - 30;
      plan.main = chalkSmooth([[mid - 78, y - 60], [mid - 52, y - 30], [mid - 26, y - 4], [mid + 6, y - 48], [mid + 44, y - 96], [mid + 86, y - 142]]);
      plan.lime = true;
    } else {
      // To'lqin sarlavha bilan matn orasidagi bo'shliqqa tushadi (o'lchab olinadi)
      const titleEl = state.text.querySelector(".guide-title");
      const y = top + titleEl.offsetTop + titleEl.offsetHeight + 15;
      const wave = [];
      for (let k = 0; k <= 30; k += 1) wave.push([mid - 120 + k * 8, y + Math.sin(k * 0.7) * 7]);
      plan.main = chalkSmooth(wave);
    }
  } else {
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const rx = Math.min(vw / 2 - 6, box.width / 2 + 14);
    const ry = box.height / 2 + 14;
    const below = vh - (box.top + box.height) - 96 >= textHeight + 12 || box.top < vh / 2;
    const top = below
      ? Math.min(vh - textHeight - 12, box.top + box.height + 96)
      : Math.max(12, box.top - 96 - textHeight);
    const left = Math.max(18, Math.min(vw - width - 18, cx - width / 2));
    const fromX = left + 46;
    const fromY = below ? top - 8 : top + textHeight + 6;
    const toX = rx > 90 ? cx - rx * 0.45 : cx;
    const toY = below ? cy + ry + 2 : cy - ry - 2;
    const bendX = (fromX + toX) / 2 - 46;
    const bendY = (fromY + toY) / 2;
    const angle = Math.atan2(toY - bendY, toX - bendX);
    plan = {
      left,
      top,
      main: chalkEllipse(cx, cy, rx, ry),
      arrow: `M${fromX.toFixed(1)} ${fromY.toFixed(1)} Q${bendX.toFixed(1)} ${bendY.toFixed(1)} ${toX.toFixed(1)} ${toY.toFixed(1)}`,
      heads: [-0.5, 0.5].map(
        (turn) => `M${toX.toFixed(1)} ${toY.toFixed(1)} L${(toX - Math.cos(angle + turn) * 16).toFixed(1)} ${(toY - Math.sin(angle + turn) * 16).toFixed(1)}`
      ),
    };
  }
  Object.assign(state.text.style, { left: `${plan.left}px`, top: `${plan.top}px` });
  // Chizib bo'lgach qush matnning o'ng yuqorisiga qo'nadi — ko'rsatilgan tugmani yopib turmasin
  const rest = { x: Math.min(vw - 40, plan.left + width - 24), y: Math.max(84, plan.top + 4) };
  const body = state.text.querySelector(".guide-body");
  const title = state.text.querySelector(".guide-title");
  const foot = state.text.querySelector(".guide-foot");

  if (instant) {
    await chalkStroke(plan.main, 0, { bird: true, lime: plan.lime, instant: true });
    if (plan.arrow) await chalkStroke(plan.arrow, 0, { instant: true });
    (plan.heads || []).forEach((head) => chalkStroke(head, 0, { instant: true }));
    guideBirdAt(rest.x, rest.y);
    state.text.classList.add("is-on");
    await showFoot(foot);
    return;
  }

  // Qush chiziq boshiga uchib boradi, aylanani chizadi, keyin strelka va matn
  body.textContent = "";
  title.textContent = "";
  await guideWait(state.index === 0 ? 300 : 480);
  if (!alive()) return;
  const probe = document.createElementNS(GUIDE_SVG_NS, "path");
  probe.setAttribute("d", plan.main);
  state.svg.appendChild(probe);
  const start = probe.getPointAtLength(0);
  probe.remove();
  state.bird.classList.add("is-gliding");
  guideBirdAt(start.x, start.y);
  await guideWait(680);
  if (!alive()) return;
  state.bird.classList.remove("is-gliding");
  await chalkStroke(plan.main, 950, { bird: true, lime: plan.lime });
  if (!alive()) return;
  if (step.done) guideChalkConfetti();
  if (plan.arrow) {
    await chalkStroke(plan.arrow, 500, { bird: true });
    if (!alive()) return;
    plan.heads.forEach((head) => chalkStroke(head, 160));
  }
  state.bird.classList.add("is-gliding");
  guideBirdAt(rest.x, rest.y);
  setTimeout(() => alive() && state.bird.classList.remove("is-gliding"), 700);
  state.text.classList.add("is-on");
  await guideType(title, step.title);
  if (!alive()) return;
  await guideType(body, step.text);
  if (!alive()) return;
  await showFoot(foot);
}

function guideChalkConfetti() {
  if (reducedMotion() || !guideState) return;
  const colors = ["#f4f7ef", "#dcf7b0", "#ffffff", "#bfe6c9"];
  for (let k = 0; k < 40; k += 1) {
    const piece = document.createElement("i");
    piece.className = "guide-confetti";
    piece.style.left = `${Math.random() * window.innerWidth}px`;
    piece.style.background = colors[k % colors.length];
    piece.style.setProperty("--x", `${Math.random() * 160 - 80}px`);
    piece.style.setProperty("--r", `${Math.random() * 900 - 450}deg`);
    piece.style.animationDuration = `${1.4 + Math.random() * 1.2}s`;
    piece.style.animationDelay = `${Math.random() * 0.4}s`;
    guideState.root.appendChild(piece);
    setTimeout(() => piece.remove(), 3200);
  }
}

/* ---------- Ishga tushirish ---------- */

/*
  Guruhda ulashilgan maktab taklifidan kelgan o'qituvchi: bot Mini App'ni
  "?school_code=KOD" bilan ochadi — qo'shilish formasi kod bilan tayyor turadi.
  Allaqachon maktabga a'zo bo'lsa, o'z maktabi ochiladi.
*/
async function openPendingSchoolInvite() {
  const params = new URLSearchParams(window.location.search);

  // E'londagi "▶️ Testni ochish" (?test_code=KOD) — test qidiruvi kod bilan ochiladi (bir marta)
  const testCode = (params.get("test_code") || "").trim().toUpperCase();
  if (/^[A-Z0-9]{3,20}$/.test(testCode)) {
    params.delete("test_code");
    const rest = params.toString();
    history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
    renderTestCodeSearch();
    document.getElementById("test-code-input").value = testCode;
    try {
      renderTestFound(await api(`/api/tests/${encodeURIComponent(testCode)}`));
    } catch (error) {
      showToast(error.message || "Testni ochib bo'lmadi");
    }
    return;
  }

  // Admin yuborgan shaxsiy havola (?invite=TOKEN) — kodsiz qo'shilish
  const inviteToken = (params.get("invite") || "").trim();
  if (/^[A-Za-z0-9]{6,40}$/.test(inviteToken)) {
    params.delete("invite");
    const rest = params.toString();
    history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
    try {
      // Taklif qaysi turdagi muassasaga (maktab, o'quv markazi, to'garak) — avval shu bilinadi
      const info = await api(`/api/schools/invites/${encodeURIComponent(inviteToken)}`);
      setInstKind(info.school.kind);
      const { school } = await api("/api/schools/me");
      if (school) {
        showToast("Siz allaqachon maktabga a'zosiz");
        renderMySchool(school);
      } else {
        await renderInviteJoin(inviteToken, info);
      }
    } catch (error) {
      showToast(error.message || "Taklifni ochib bo'lmadi");
    }
    return;
  }

  const code = (params.get("school_code") || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{4,20}$/.test(code)) return;

  // Bir martalik — sahifa yangilansa qayta ochilmasin
  params.delete("school_code");
  const query = params.toString();
  history.replaceState(null, "", window.location.pathname + (query ? `?${query}` : "") + window.location.hash);

  try {
    // Kod qaysi turdagi muassasaniki — shu bo'lim ochiladi
    const found = await api("/api/schools/lookup", { method: "POST", body: { code } }).catch(() => null);
    if (found?.school?.kind) setInstKind(found.school.kind);
    const { school } = await api("/api/schools/me");
    if (school) renderMySchool(school);
    else await renderJoinSchool({ prefillCode: code, onBack: renderPrivateSchoolStart });
  } catch (error) {
    showToast(error.message || "Taklifni ochib bo'lmadi");
  }
}

/*
  Adminlar kanaliga (@sukhrobmath) obuna ro'yxatdan o'tish/kirishda EMAS, rol tanlanganda
  so'raladi: O'qituvchi, O'quvchi yoki Ta'lim muassasasi bo'limiga kirishda (va taklif
  havolasi bilan kelganda). Bir marta tasdiqlangach, shu seansda qayta so'ralmaydi.
  Tekshirib bo'lmasa (internet) — to'smaydi, testlar baribir alohida tekshiriladi.
*/
let channelGatePassed = false;

async function fetchMissingChannels() {
  try {
    const { missing } = await api("/api/me/subscription");
    if (!missing.length) channelGatePassed = true;
    return missing;
  } catch (_) {
    return [];
  }
}

// Ilova ochilganda fonda tekshirib qo'yiladi — obuna bo'lgan odam bo'limga kutmasdan kiradi
function prefetchChannelGate() {
  if (!channelGatePassed) fetchMissingChannels();
}

async function withChannelGate(next) {
  if (!channelGatePassed) {
    const missing = await fetchMissingChannels();
    if (missing.length) {
      renderChannelGate(missing, next);
      return;
    }
  }
  await next();
}

function renderChannelGate(missing, next) {
  showPage(`
    <button class="back-button" type="button" data-action="home">←</button>
    <div class="result-number">📢</div>
    <h2 style="text-align:center">Kanalimizga obuna bo'ling</h2>
    <div class="card" style="cursor:default">
      <div class="card-body">
        <p style="margin:0">Bu bo'limdan foydalanish uchun <b>${missing.map(escapeHtml).join(", ")}</b> kanaliga obuna bo'ling, so'ng «Obuna bo'ldim» tugmasini bosing.</p>
        <p class="subtitle" style="margin:8px 0 0">Kanalda yangi imkoniyatlar, qo'llanmalar va bepul testlar e'lon qilinadi.</p>
      </div>
    </div>
    ${subscribeButtonsHtml(missing)}
    <button class="btn btn-ghost" id="gate-recheck" style="margin-top:12px">✅ Obuna bo'ldim</button>
  `);
  wireSubscribeButtons();
  document.querySelector('[data-action="home"]').addEventListener("click", () => loadHome());
  document.getElementById("gate-recheck").addEventListener(
    "click",
    guarded(async () => {
      const still = await fetchMissingChannels();
      if (still.length) {
        showToast("Hali obuna ko'rinmayapti — bir oz kutib qayta urining");
        return;
      }
      showToast("✅ Rahmat! Obuna tasdiqlandi");
      await next();
    })
  );
}

/* ---------- Android ilova: bot orqali kirish ---------- */

function renderAppLogin(errorText = "") {
  // Bosh ekrandagi ilovada reklama sahifasi emas — ilovadagidek oddiy kirish oynasi
  if (ON_WEB && !AS_PWA) {
    renderWebLogin(errorText);
    return;
  }
  showPage(`
    <div style="text-align:center;padding-top:40px">
      <img src="/img/chittak-icon.png" alt="" id="app-login-logo" style="width:88px;height:88px;border-radius:24px;display:block;margin:0 auto">
      <h1 style="margin:12px 0 8px">Chittak</h1>
      <p class="subtitle">Telegram akkauntingiz bilan kiring — testlar, natijalar va tokenlar Telegram'dagi bilan bir xil bo'ladi.</p>
    </div>
    <button class="btn" id="app-login-button" style="margin-top:24px">✈️ Telegram orqali kirish</button>
    <button class="btn btn-ghost" id="pupil-entry-button" style="margin-top:10px">🎒 Maktab o'quvchisi sifatida kirish</button>
    <p class="subtitle" id="app-login-status" style="text-align:center;margin-top:14px">${escapeHtml(errorText)}</p>
    <p style="text-align:center;margin-top:36px" id="review-login-holder" hidden>
      <button class="link-button" id="review-login-link" type="button" style="border:0;background:none;color:var(--color-text-muted);font:inherit;font-size:13px;text-decoration:underline;cursor:pointer">Sinov akkaunti bilan kirish</button>
    </p>
  `);
  document.getElementById("app-login-button").addEventListener("click", guarded(startAppLogin));
  document.getElementById("pupil-entry-button").addEventListener("click", guarded(renderPupilEntry));
  document.getElementById("review-login-link").addEventListener("click", renderReviewLogin);

  // "Sinov akkaunti" (Google Play tekshiruvchisi uchun) oddiy foydalanuvchiga ko'rinmaydi —
  // logotip 3 soniya ichida 5 marta bosilganda chiqadi
  let logoTaps = [];
  document.getElementById("app-login-logo").addEventListener("click", () => {
    const now = Date.now();
    logoTaps = [...logoTaps.filter((moment) => now - moment < 3000), now];
    if (logoTaps.length >= 5) document.getElementById("review-login-holder").hidden = false;
  });
}

// Google Play tekshiruvchisi uchun: Telegram'siz, login va parol bilan demo akkauntga kirish
function renderReviewLogin() {
  showPage(`
    <div style="text-align:center;padding-top:40px">
      <img src="/img/chittak-icon.png" alt="" style="width:72px;height:72px;border-radius:20px;display:block;margin:0 auto">
      <h1 style="margin:12px 0 8px">Sinov akkaunti</h1>
      <p class="subtitle">Login va parolni kiriting.</p>
    </div>
    <form id="review-login-form" style="display:grid;gap:12px;margin-top:20px">
      <input class="input" id="review-username" type="email" autocomplete="username" placeholder="Login" required />
      <input class="input" id="review-password" type="password" autocomplete="current-password" placeholder="Parol" required />
      <button class="btn" type="submit">Kirish</button>
      <p class="subtitle" id="review-login-status" style="text-align:center;margin:0"></p>
    </form>
    <button class="btn btn-ghost" id="review-login-back" type="button" style="margin-top:12px">← Orqaga</button>
  `);
  document.getElementById("review-login-back").addEventListener("click", () => renderAppLogin());
  document.getElementById("review-login-form").addEventListener(
    "submit",
    guarded(async (event) => {
      event.preventDefault();
      const status = document.getElementById("review-login-status");
      status.textContent = "";
      try {
        const result = await api("/api/review-login", {
          method: "POST",
          body: {
            username: document.getElementById("review-username").value,
            password: document.getElementById("review-password").value,
          },
        });
        setAppSession(result.session);
        startApp();
      } catch (error) {
        status.textContent = error.message;
      }
    })
  );
}

/*
  Botdan kelgan 6 xonali kodni kiritish shakli — saytda ham, ilovada ham bir xil
  ishlaydi. "Tasdiqlash kutilmoqda" kabi fonda kuzatish yo'q: foydalanuvchi
  botdan kodni ko'chirib, shu yerga qo'ygach, «Kirish» bosilganda kiradi.
*/
function appLoginCodeFormHtml(idPrefix) {
  return `
    <form id="${idPrefix}-form" style="margin-top:14px">
      <label class="field-label" for="${idPrefix}-input">Botdan kelgan 6 xonali kod</label>
      <div style="display:flex;gap:8px;align-items:stretch">
        <input class="input" id="${idPrefix}-input" inputmode="numeric" pattern="[0-9]*" maxlength="6"
               autocomplete="one-time-code" placeholder="000000"
               style="flex:1;min-width:0;margin:0;text-align:center;letter-spacing:8px;font-size:22px;font-weight:800" />
        <button class="btn btn-ghost" type="button" id="${idPrefix}-paste" style="width:auto;margin:0;padding:0 16px;white-space:nowrap">📋 Qo'yish</button>
      </div>
      <button class="btn" type="submit" style="margin-top:10px">Kirish</button>
    </form>`;
}

function wireAppLoginCodeForm(idPrefix, token, expiresIn, onExpired) {
  const deadline = Date.now() + expiresIn * 1000;
  const form = document.getElementById(`${idPrefix}-form`);
  const input = document.getElementById(`${idPrefix}-input`);

  // Nusxalangan matndan 6 xonali kod olinadi va maydonga qo'yiladi. Kirish — faqat «Kirish» bosilganda
  // (o'zi kirib ketmaydi: foydalanuvchi kodni ko'rib, o'zi tasdiqlasin)
  const fillCode = (text) => {
    const code = String(text || "").match(/\d{6}/)?.[0] || String(text || "").replace(/\D/g, "");
    if (code.length !== 6) return false;
    input.value = code;
    form.querySelector('button[type="submit"]')?.focus();
    return true;
  };

  // Qo'lda (bosib turib) qo'yilganda ham — bo'shliq yoki matn aralashgan bo'lsa ham kod ajratib olinadi
  input.addEventListener("paste", (event) => {
    const text = event.clipboardData?.getData("text") || "";
    if (/\d{6}/.test(text.replace(/\s/g, ""))) {
      event.preventDefault();
      fillCode(text.replace(/\s/g, ""));
    }
  });

  document.getElementById(`${idPrefix}-paste`).addEventListener("click", async () => {
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch (_) {
      /* Ba'zi ilova/brauzerlarda nusxa xotirasini o'qishga ruxsat yo'q — quyida qo'lda qo'yish yo'li */
    }
    if (fillCode(text.replace(/\s/g, ""))) {
      showToast("📋 Kod qo'yildi — «Kirish»ni bosing");
      return;
    }
    input.focus();
    showToast(text ? "Nusxada 6 xonali kod topilmadi — botda «📋 Kodni nusxalash»ni bosing" : "Kod maydonini bosib turing va «Qo'yish»ni tanlang");
  });
  form.addEventListener(
    "submit",
    guarded(async (event) => {
      event.preventDefault();
      const code = document.getElementById(`${idPrefix}-input`).value.trim();
      if (!code) throw new Error("Kodni kiriting");
      if (Date.now() > deadline) {
        onExpired("Vaqt tugadi — qaytadan urinib ko'ring.");
        return;
      }
      try {
        const result = await api(`/api/app-login/${encodeURIComponent(token)}/verify`, { method: "POST", body: { code } });
        setAppSession(result.session);
        startApp();
        // Qaysi akkaunt bilan kirgani darhol ko'rinsin
        api("/api/me")
          .then((me) => showToast(`✅ Kirdingiz: ${me.full_name || "foydalanuvchi"}`))
          .catch(() => {});
      } catch (error) {
        if (error.status === 410) {
          onExpired(error.message);
          return;
        }
        throw error; // 400 (noto'g'ri kod) — guarded() toast qilib ko'rsatadi
      }
    })
  );
}

async function startAppLogin() {
  const status = document.getElementById("app-login-status");
  const { token, link, expires_in: expiresIn } = await api("/api/app-login", {
    method: "POST",
    body: { source: IN_APP ? "app" : "web" },
  });
  const botName = link.split("/").pop().split("?")[0];
  openExternalLink(link);

  // Qaysi bot va qaysi akkaunt ekani aniq yozilsin; Telegram ochilmasa — qayta ochish tugmasi
  document.getElementById("app-login-button").remove();
  status.outerHTML = `
    <div class="card" style="cursor:default;display:block;margin-top:20px">
      <p style="margin:0"><b>1.</b> Telegram'da <b>@${escapeHtml(botName)}</b> boti ochiladi.</p>
      <p style="margin:8px 0 0"><b>2.</b> Botdagi <b>«✅ Tasdiqlash»</b> tugmasini bosing — bot sizga 6 xonali kod beradi.</p>
      <p style="margin:8px 0 0"><b>3.</b> Shu kodni pastga kiriting.</p>
      <p class="subtitle" style="margin:12px 0 0">👤 Ilovaga Telegram'da <b>hozir ochiq turgan akkaunt</b> bilan kirasiz.
        Telegram'da bir nechta akkaunt bo'lsa — avval keraklisiga o'ting, so'ng tugmani bosing.</p>
    </div>
    <a class="btn" href="${escapeHtml(link)}" style="margin-top:12px;text-decoration:none">✈️ @${escapeHtml(botName)} ni ochish</a>
    ${appLoginCodeFormHtml("app-login-code")}
  `;
  wireAppLoginCodeForm("app-login-code", token, expiresIn, (errorText) => renderAppLogin(errorText));
}

/*
  Akkaunt (bosh sahifaning o'ng yuqorisidagi avatar): profil, o'qituvchining token balansi va obunasi
  (sotib olish shu yerdan), faol qurilmalar — 90 kun ishlatilmagan qurilmadan avtomatik chiqiladi.
*/
async function renderAccount() {
  const account = await api("/api/me/account");
  const deviceIcon = (label) => svgIcon(/Windows|Mac|Linux/.test(label) ? "keyboard" : "device-mobile");

  const balanceHtml = account.is_teacher
    ? `<p class="section-label" style="margin-top:20px">BALANS</p>
       <div class="account-balance">
         <div class="account-stat">
           <small>Tokenlar</small>
           <b>${formatNumber(account.credits)} ta</b>
         </div>
         <div class="account-stat${account.subscription_active ? " is-active" : ""}">
           <small>Oylik obuna</small>
           <b>${account.subscription_active ? `${subscriptionUntilText(account.subscription_until)} gacha` : "Yo'q"}</b>
         </div>
       </div>
       <div class="account-buy">
         <button class="btn btn-ghost" type="button" data-buy="tokens" style="margin:0">🎫 Token sotib olish</button>
         <button class="btn btn-ghost" type="button" data-buy="subscription" style="margin:0">⭐ Obuna olish</button>
       </div>`
    : `<p class="section-label" style="margin-top:20px">BALANS</p>
       <div class="panel">
         <p class="subtitle" style="margin:0">Token va oylik obuna — o'qituvchilar uchun (test yaratish va tekshirish).</p>
         <button class="btn btn-ghost" type="button" id="account-become-teacher" style="margin:10px 0 0">O'qituvchi bo'limiga o'tish</button>
       </div>`;

  const telegramRow = account.via_telegram
    ? `<div class="device-row">
         <span class="device-icon">${svgIcon("telegram-logo")}</span>
         <span class="device-main"><b>Telegram</b> <span class="badge badge-green">Shu qurilma</span>
           <small>Telegram ichida doim o'z Telegram akkauntingiz bilan kirasiz</small></span>
       </div>`
    : "";
  const sessionRows = account.sessions
    .map(
      (item) => `
        <div class="device-row">
          <span class="device-icon">${deviceIcon(item.device)}</span>
          <span class="device-main"><b>${escapeHtml(item.device)}</b>${item.is_current ? ` <span class="badge badge-green">Shu qurilma</span>` : ""}
            <small>${item.is_current ? "Hozir faol" : `Oxirgi faollik: ${formatDateTime(item.last_seen_at)}`} · kirilgan: ${plainDate(item.created_at)}</small></span>
          ${item.is_current ? "" : `<button type="button" class="btn btn-ghost device-revoke" data-revoke-session="${item.id}">Chiqarish</button>`}
        </div>`
    )
    .join("");
  const others = account.sessions.filter((item) => !item.is_current).length;

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="home" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Akkaunt</h2>
    </div>

    <div class="card account-card" style="cursor:default">
      ${memberAvatarHtml({ name: account.full_name, photo_url: account.photo_url || telegram?.initDataUnsafe?.user?.photo_url }, 56)}
      <div class="card-body">
        <h3 style="margin:0">${escapeHtml(account.full_name || "—")}</h3>
        <p class="subtitle" style="margin:4px 0 0">${account.username ? `@${escapeHtml(account.username)} · ` : ""}Telegram ID ${account.tg_id}</p>
      </div>
    </div>

    ${balanceHtml}

    <p class="section-label" style="margin-top:20px">FAOL QURILMALAR</p>
    <div class="panel device-list">
      ${telegramRow}${sessionRows || (telegramRow ? "" : `<p class="subtitle" style="margin:0">Faol qurilma yo'q</p>`)}
    </div>
    ${
      others
        ? `<button class="btn btn-ghost" type="button" id="revoke-other-sessions" style="margin-top:10px">🚪 Boshqa barcha qurilmalardan chiqish</button>`
        : ""
    }
    <p class="subtitle" style="margin:8px 4px 0;font-size:13px">${account.idle_days} kun ishlatilmagan qurilmadan avtomatik chiqiladi.</p>

    ${
      NEEDS_LOGIN && appSession
        ? `<button class="btn btn-danger" type="button" id="account-logout" style="margin-top:22px">🚪 Akkauntdan chiqish</button>`
        : ""
    }
    <button class="btn btn-ghost" type="button" id="account-guides" style="margin-top:22px">🧑‍🏫 Tanishtiruvni qayta ko'rish</button>
    <button class="btn btn-ghost" type="button" id="account-delete" style="margin-top:12px;color:#c0392b">🗑 Hisobni o'chirish</button>
  `);

  // Barcha bo'limlar tanishtiruvi qaytadan yoqiladi — bosh sahifadan boshlanadi
  document.getElementById("account-guides").addEventListener(
    "click",
    guarded(async () => {
      resetGuides();
      showToast("🧑‍🏫 Har bo'limga kirganingizda yana ko'rsataman");
      await loadHome();
    })
  );

  document.querySelector('[data-action="home"]').addEventListener("click", guarded(loadHome));
  document.querySelectorAll("[data-buy]").forEach((button) =>
    button.addEventListener("click", guarded(() => renderCreditPurchaseForm(button.dataset.buy)))
  );
  document.getElementById("account-become-teacher")?.addEventListener("click", guarded(enterTeacherArea));
  document.querySelectorAll("[data-revoke-session]").forEach((button) =>
    button.addEventListener(
      "click",
      guarded(async () => {
        if (!(await askConfirm("Shu qurilmadan chiqarilsinmi? U yerda qaytadan kirish kerak bo'ladi."))) return;
        await api(`/api/me/sessions/${button.dataset.revokeSession}/revoke`, { method: "POST", body: {} });
        showToast("✅ Qurilmadan chiqarildi");
        await renderAccount();
      })
    )
  );
  document.getElementById("revoke-other-sessions")?.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm(`Boshqa ${others} ta qurilmadan chiqarilsinmi? Shu qurilmada kirgan holda qolasiz.`))) return;
      const { revoked } = await api("/api/me/sessions/revoke-others", { method: "POST", body: {} });
      showToast(`✅ ${revoked} ta qurilmadan chiqarildi`);
      await renderAccount();
    })
  );
  document.getElementById("account-logout")?.addEventListener("click", guarded(appLogout));
  document.getElementById("account-delete").addEventListener("click", guarded(renderDeleteAccount));
}

/*
  Hisobni o'chirish (Google Play talabi ham). Ikki bosqich: nima yo'qolishini ko'rsatib so'raladi,
  keyin "O'CHIRISH" so'zi yoziladi. Hisob qaytarilmaydi: ism, testlar, tokenlar, seanslar o'chadi.
  O'chgandan keyin hech qanday so'rov yuborilmaydi — Telegram ichida har so'rov yangi hisob ochib qo'yardi.
*/
async function renderDeleteAccount() {
  const info = await api("/api/me/delete-info");
  const lost = [
    "ismingiz, Telegram username va rasmingiz",
    ...(info.is_teacher
      ? [
          `barcha testlaringiz (${info.tests} ta) — natijalari bilan ro'yxatingizdan`,
          `tokenlar (${formatNumber(info.credits)} ta)${info.subscription_active ? " va oylik obuna" : ""} — pul qaytarilmaydi`,
          "karta ma'lumotlaringiz",
        ]
      : []),
    ...(info.schools.length ? [`${info.schools.map(escapeHtml).join(", ")} dagi a'zoligingiz`] : []),
    "barcha qurilmalardagi kirishlar",
  ];

  showPage(`
    <div class="page-header">
      <button class="back-button" type="button" data-action="back-account" style="margin:0">←</button>
      <h2 style="margin:0;flex:1">Hisobni o'chirish</h2>
    </div>
    ${
      info.blockers.length
        ? `<div class="notice">⚠️ Hisobni hozir o'chirib bo'lmaydi:
             <ul style="margin:8px 0 0;padding-left:18px">${info.blockers.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
           </div>`
        : `<div class="panel">
             <p style="margin:0 0 8px"><b>Butunlay o'chiriladi — qaytarib bo'lmaydi:</b></p>
             <ul style="margin:0;padding-left:18px">${lost.map((item) => `<li>${item}</li>`).join("")}</ul>
             <p class="subtitle" style="margin:12px 0 0">To'lovlar tarixi (qonun bo'yicha) va boshqa o'qituvchilar
               hisobotidagi natijalaringiz ismsiz — «O'chirilgan foydalanuvchi» bo'lib qoladi.</p>
           </div>
           <label class="field-label" for="delete-account-word" style="margin-top:16px">Tasdiqlash uchun <b>${escapeHtml(info.word)}</b> deb yozing</label>
           <input class="input" id="delete-account-word" autocomplete="off" placeholder="${escapeHtml(info.word)}" />
           <button class="btn btn-danger" type="button" id="delete-account-confirm" style="margin-top:12px" disabled>🗑 Hisobni butunlay o'chirish</button>`
    }
  `);

  document.querySelector('[data-action="back-account"]').addEventListener("click", guarded(renderAccount));
  const input = document.getElementById("delete-account-word");
  const button = document.getElementById("delete-account-confirm");
  if (!input) return;
  const normalize = (value) => value.trim().toUpperCase().replace(/[ʻʼ’‘`]/g, "'");
  input.addEventListener("input", () => {
    button.disabled = normalize(input.value) !== info.word;
  });
  button.addEventListener(
    "click",
    guarded(async () => {
      if (!(await askConfirm("Hisobingiz butunlay o'chiriladi. Haqiqatan ham davom etasizmi?", { yes: "Ha, o'chirish", no: "Bekor qilish" }))) return;
      await api("/api/me/delete", { method: "POST", body: { confirm: input.value } });
      setAppSession("");
      homeSnapshot = null;
      homeData = null;
      pageDataCache.clear();
      renderAccountDeleted();
    })
  );
}

function renderAccountDeleted() {
  showPage(`
    <div class="result-number">👋</div>
    <h2 style="text-align:center">Hisobingiz o'chirildi</h2>
    <p class="subtitle" style="text-align:center">Ma'lumotlaringiz o'chirildi. Xohlasangiz, istalgan payt qaytadan ro'yxatdan o'tishingiz mumkin.</p>
    <button class="btn" type="button" id="account-deleted-close" style="margin-top:16px">${telegram?.close && !NEEDS_LOGIN ? "Yopish" : "Bosh sahifa"}</button>
  `);
  document.getElementById("account-deleted-close").addEventListener("click", () => {
    if (telegram?.close && !NEEDS_LOGIN) telegram.close();
    else if (NEEDS_LOGIN) renderAppLogin();
    else window.location.reload();
  });
}

async function appLogout() {
  if (!(await askConfirm("Akkauntdan chiqasizmi?"))) return;
  try {
    await api("/api/app-logout", { method: "POST", body: {} });
  } catch (_) {
    /* internet bo'lmasa ham — telefondagi seans o'chiriladi */
  }
  setAppSession("");
  homeSnapshot = null;
  homeData = null; // keyingi akkauntga oldingisining testlari ko'rinmasin
  pageDataCache.clear();
  renderAppLogin();
}

/* ---------- Web sayt: Telegram bot orqali kirish va chap menyu ---------- */

const WEB_LOGO = `<img src="/img/chittak-icon.png" alt="">`;

const LP_ICONS = {
  shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>`,
  layout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="6" rx="2"/><rect x="4" y="14" width="6" height="6" rx="2"/><path d="M14 15h6M14 19h6"/></svg>`,
  trend: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>`,
  school: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>`,
  sheet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5"/><path d="m9 14 2 2 4-4"/></svg>`,
  chart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 20v-6M12 20V6M18 20v-9"/></svg>`,
  clipboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9z"/><path d="m9 13 2 2 4-4"/></svg>`,
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21 20c0-2.8-1.7-5-4-5.7"/></svg>`,
};

// Kirmagan mehmon uchun sayt bosh sahifasi (landing); "Telegramda ochish" tugmalari kirish oynasini ochadi
function renderWebLogin(errorText = "") {
  document.getElementById("web-sidebar")?.remove();
  document.documentElement.classList.remove("web-signed-in");
  const values = [
    ["shield", "Ishonchli"],
    ["bolt", "Tezkor"],
    ["layout", "Sodda"],
    ["trend", "Kelajak uchun"],
  ];
  const features = [
    ["school", "Maktab CRM", "O'quvchilar, sinflar, guruhlar va ta'lim jarayonini bitta tizimda boshqarish."],
    ["sheet", "Titul testlarini tekshirish", "Skaner orqali testlarni avtomatik va tezkor tekshirish."],
    ["chart", "Rasch modeli", "Natijalarni ilmiy asosda tahlil qilish va dinamikani kuzatish.", true],
    ["clipboard", "Mandat", "Imtihon natijalarini avtomatik hisoblash va hisobotlar."],
    ["users", "Barchasi uchun", "Maktablar, o'quv markazlari va repetitorlar uchun qulay va tushunarli platforma."],
  ];
  const steps = [
    ["Testni yarating", "Yangi test yarating va uni sinf yoki guruhga biriktiring."],
    ["Javoblarni skanerlang", "Titul varaqlari skaner orqali avtomatik va tezkor tekshiriladi."],
    ["Natijani tahlil qiling", "Rasch modeli va mandat hisobotlari natijani aniq ko'rsatadi."],
  ];
  const brand = (cls = "") => `<span class="lp-brand ${cls}"><img src="/img/chittak-icon.png" alt=""><b>Chittak</b></span>`;
  showPage(
    `
    <div class="lp">
      <section class="lp-hero">
        <div class="lp-wrap">
          <header class="lp-nav">
            ${brand()}
            <nav>
              <a href="#lp-features">Imkoniyatlar</a>
              <a href="#lp-how">Qanday ishlaydi</a>
              <button class="lp-btn lp-btn-sm lp-btn-ghost" type="button" data-pupil-login>🎒 O'quvchi</button>
              <button class="lp-btn lp-btn-sm" type="button" data-lp-login>Telegramda ochish</button>
            </nav>
          </header>
          <div class="lp-hero-grid">
            <div>
              <span class="lp-badge">Ta'lim boshqaruvi va aqlli test tahlili: bir platformada</span>
              <h1>Ilg'or ta'lim,<br><em>tezkor natija</em></h1>
              <p class="lp-lead">Chittak maktablar, o'quv markazlari va repetitorlar uchun yaratilgan zamonaviy platforma.
                U ta'lim jarayonini boshqarish, testlarni tekshirish va natijalarni tahlil qilishni bitta tizimda birlashtiradi.</p>
              <div class="lp-actions">
                <button class="lp-btn" type="button" data-lp-login>Telegramda boshlash</button>
                <button class="lp-btn lp-btn-ghost" type="button" data-pupil-login>🎒 Maktab o'quvchisi</button>
                <a class="lp-btn lp-btn-ghost" href="#lp-features">Imkoniyatlarni ko'rish</a>
              </div>
            </div>
            <div class="lp-device" aria-hidden="true">
              <div class="lp-float lp-float-a">
                <span class="lp-float-icon">${LP_ICONS.sheet}</span>
                <div><b>32 ta varaq</b><small>12 soniyada tekshirildi</small></div>
              </div>
              <div class="lp-float lp-float-b"><small>Rasch bali</small><b>78.4</b><em>▲ 6.2</em></div>
              <div class="lp-phone">
                <div class="lp-phone-status"><span>9:41</span><i></i><span class="lp-status-dots"><b></b><b></b><b></b></span></div>
                <div class="lp-phone-top">
                  <div class="lp-phone-head">${brand("is-small")}<span class="lp-bell"></span></div>
                  <div class="lp-hello"><span class="lp-avatar">S</span><div><b>Salom, Suxrobjon!</b><small>O'qituvchi</small></div></div>
                  <div class="lp-stats">
                    <div><b>24</b><small>testlar</small></div>
                    <div><b>68.4%</b><small>o'rtacha</small></div>
                    <div class="is-best"><b>96%</b><small>eng yuqori</small></div>
                  </div>
                  <div class="lp-phone-cta">+ Yangi test yaratish</div>
                </div>
                <div class="lp-phone-body">
                  <div class="lp-mini">
                    <div class="lp-mini-head"><b>Haftalik natijalar</b><span class="lp-pill">+12%</span></div>
                    <div class="lp-bars">
                      ${[46, 58, 52, 70, 64, 82, 76]
                        .map((h, i) => `<div><i style="height:${h}%"${i === 5 ? ' class="is-top"' : ""}></i><small>${"DSCPJSY"[i]}</small></div>`)
                        .join("")}
                    </div>
                  </div>
                  <div class="lp-mini">
                    <div class="lp-mini-head"><b>So'nggi testlar</b><small>Barchasi</small></div>
                    ${[
                      ["Algebra", "9-A sinf · 28 o'quvchi", 84],
                      ["Geometriya", "10-B sinf · 25 o'quvchi", 71],
                    ]
                      .map(
                        ([name, meta, score]) => `
                      <div class="lp-test-row">
                        <div><b>${name}</b><small>${meta}</small></div>
                        <strong>${score}%</strong>
                        <span class="lp-progress"><i style="width:${score}%"></i></span>
                      </div>`
                      )
                      .join("")}
                  </div>
                  <div class="lp-mini lp-mini-credit"><b>Token balansi</b><strong>74 <small>ta</small></strong></div>
                  <div class="lp-phone-nav">
                    <span class="is-on">${LP_ICONS.school}</span>
                    <span>${LP_ICONS.sheet}</span>
                    <i>+</i>
                    <span>${LP_ICONS.chart}</span>
                    <span>${LP_ICONS.users}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="lp-values">
        <div class="lp-wrap">
          ${values.map(([icon, text]) => `<div class="lp-value"><span class="lp-icon">${LP_ICONS[icon]}</span><b>${text}</b></div>`).join("")}
        </div>
      </section>

      <section class="lp-section" id="lp-features">
        <div class="lp-wrap">
          <p class="lp-kicker">Asosiy imkoniyatlar</p>
          <h2>Ta'lim jarayonining hammasi<br>bitta joyda</h2>
          <div class="lp-features">
            ${features
              .map(
                ([icon, title, text, dark]) => `
              <article class="lp-feature${dark ? " is-dark" : ""}">
                <span class="lp-icon">${LP_ICONS[icon]}</span>
                <h3>${title}</h3>
                <p>${text}</p>
              </article>`
              )
              .join("")}
          </div>
        </div>
      </section>

      <section class="lp-section lp-how" id="lp-how">
        <div class="lp-wrap">
          <p class="lp-kicker">Qanday ishlaydi</p>
          <h2>Uch qadamda aniq natija</h2>
          <div class="lp-steps">
            ${steps.map(([title, text], i) => `<div class="lp-step"><span>${i + 1}</span><h3>${title}</h3><p>${text}</p></div>`).join("")}
          </div>
        </div>
      </section>

      <section class="lp-quote">
        <div class="lp-wrap">
          <blockquote>“Zamonaviy ta'lim – aqlli texnologiyalar bilan.”</blockquote>
          <p>Kichik qadamlar – katta natijalar!</p>
        </div>
      </section>

      <section class="lp-final">
        <div class="lp-wrap">
          <h2>Chittak bilan <em>bugun boshlang</em></h2>
          <p>Maktablar, o'quv markazlari va repetitorlar uchun to'liq platforma.<br>Telegramda oching va birinchi testni yarating.</p>
          <button class="lp-btn" type="button" data-lp-login>Telegramda ochish</button>
        </div>
      </section>

      <footer class="lp-footer">
        <div class="lp-wrap lp-footer-grid">
          <div class="lp-footer-about">
            ${brand()}
            <p>Chittak — maktablar, o'quv markazlari va repetitorlar uchun ta'lim boshqaruvi va aqlli test tahlili platformasi.
              Titul varaqlarini skaner orqali tekshirish, Rasch modeli va mandat hisobotlari — bitta tizimda.</p>
            <strong>Ilg'or ta'lim, <em>tezkor natija</em></strong>
          </div>
          <div class="lp-footer-col">
            <h4>Sahifalar</h4>
            <a href="#lp-features">Imkoniyatlar</a>
            <a href="#lp-how">Qanday ishlaydi</a>
            <button type="button" data-lp-login>Kirish</button>
          </div>
          <div class="lp-footer-col">
            <h4>Hujjatlar</h4>
            <a href="/oferta" target="_blank" rel="noopener">Ommaviy oferta</a>
            <a href="/maxfiylik" target="_blank" rel="noopener">Maxfiylik siyosati</a>
            <a href="/delete-account" target="_blank" rel="noopener">Akkauntni o'chirish</a>
          </div>
          <div class="lp-footer-col lp-footer-contact">
            <h4>Aloqa</h4>
            <a href="https://t.me/chittakapp" target="_blank" rel="noopener">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m21 4-18 7 6 2 2 6 3-4 5 4 2-15Z"/><path d="m9 13 8-6"/></svg>
              @chittakapp
            </a>
            <a href="tel:+998905370738">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/></svg>
              +998 90 537 07 38
            </a>
            <a href="https://chittak.uz">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18"/></svg>
              chittak.uz
            </a>
            <span>O'zbekiston</span>
          </div>
        </div>
        <div class="lp-wrap lp-footer-bottom">
          <span>© ${new Date().getFullYear()} Chittak. Barcha huquqlar himoyalangan.</span>
          <a href="#" class="lp-footer-top" data-lp-top aria-label="Yuqoriga">↑</a>
        </div>
      </footer>

      <div class="lp-modal${errorText ? " is-open" : ""}" id="lp-modal">
        <div class="web-login-card" id="web-login-card">
          <h2>Kirish</h2>
          <p class="subtitle">Telegram akkauntingiz bilan kiring — testlar, natijalar va tokenlar botdagi bilan bir xil bo'ladi.</p>
          <button class="btn" id="web-login-button" type="button">✈️ Telegram orqali kirish</button>
          <p class="web-login-status" id="web-login-status">${escapeHtml(errorText)}</p>
          <button class="btn btn-ghost" id="lp-modal-close" type="button">Yopish</button>
        </div>
      </div>
    </div>
  `,
    { exitRoot: true }
  );
  const modal = document.getElementById("lp-modal");
  const closeModal = () => modal.classList.remove("is-open");
  document.querySelectorAll("[data-lp-login]").forEach((button) =>
    button.addEventListener("click", () => modal.classList.add("is-open"))
  );
  document.querySelectorAll("[data-pupil-login]").forEach((button) => button.addEventListener("click", guarded(renderPupilEntry)));
  document.getElementById("lp-modal-close").addEventListener("click", closeModal);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeModal();
  });
  document.querySelectorAll('.lp a[href^="#lp-"]').forEach((link) =>
    link.addEventListener("click", (event) => {
      event.preventDefault();
      document.querySelector(link.getAttribute("href"))?.scrollIntoView({ behavior: "smooth" });
    })
  );
  document.querySelector("[data-lp-top]")?.addEventListener("click", (event) => {
    event.preventDefault();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  document.getElementById("web-login-button").addEventListener("click", guarded(startWebLogin));
}

// Telefon/planshet: Telegram ilovasi shu oynadan ochiladi (yangi oyna ochilmaydi). Foydalanuvchi kodni olib
// qaytganda — aynan kod kiritiladigan shu sahifaga qaytadi (ilgari bo'sh yangi oynaga tushib qolardi)
const IS_TOUCH_DEVICE =
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); // iPadOS o'zini Mac deb ko'rsatadi

// https://t.me/bot?start=X → tg://resolve?domain=bot&start=X (sahifadan chiqmasdan Telegram ilovasini ochadi)
function telegramAppLink(link) {
  try {
    const url = new URL(link);
    if (!/^(www\.)?t\.me$/.test(url.hostname)) return link;
    const domain = url.pathname.replace(/^\/+/, "").split("/")[0];
    const params = new URLSearchParams({ domain });
    url.searchParams.forEach((value, key) => params.set(key, value));
    return `tg://resolve?${params.toString()}`;
  } catch (_) {
    return link;
  }
}

async function startWebLogin() {
  // Kompyuterda bot yangi oynada ochiladi — oyna bosish paytining o'zida ochiladi (so'rovdan keyin ochilsa,
  // brauzer uni to'sib qo'yadi). Telefonda yangi oyna ochilmaydi: Telegram ilovasi shu sahifadan ochiladi.
  const botWindow = IS_TOUCH_DEVICE ? null : window.open("", "_blank");
  let result;
  try {
    result = await api("/api/app-login", { method: "POST", body: { source: "web" } });
  } catch (error) {
    botWindow?.close();
    document.getElementById("web-login-status").textContent = error.message;
    return;
  }
  if (botWindow) botWindow.location.href = result.link;
  else if (IS_TOUCH_DEVICE) window.location.href = telegramAppLink(result.link);

  const botName = result.link.split("/").pop().split("?")[0];
  const botLink = IS_TOUCH_DEVICE ? telegramAppLink(result.link) : result.link;
  document.getElementById("web-login-card").innerHTML = `
    <h2>Botda tasdiqlang</h2>
    <div class="web-steps">
      <p><b>1.</b> Telegram'da <b>@${escapeHtml(botName)}</b> boti ochiladi (ochilmasa — pastdagi tugma).</p>
      <p><b>2.</b> Botdagi <b>«✅ Tasdiqlash»</b> tugmasini bosing — bot sizga 6 xonali kod beradi.</p>
      <p><b>3.</b> Shu kodni pastga kiriting.</p>
    </div>
    <p class="subtitle">👤 Telegram'da <b>hozir ochiq turgan akkaunt</b> bilan kirasiz.</p>
    <a class="btn" href="${escapeHtml(botLink)}" ${IS_TOUCH_DEVICE ? "" : 'target="_blank" rel="noopener"'} style="text-decoration:none">✈️ @${escapeHtml(botName)} ni ochish</a>
    ${
      IS_TOUCH_DEVICE
        ? `<p class="subtitle" style="margin:6px 0 0;text-align:center;font-size:12px">Telegram ochilmadimi?
             <a href="${escapeHtml(result.link)}" target="_blank" rel="noopener">t.me orqali oching</a></p>`
        : ""
    }
    ${appLoginCodeFormHtml("web-login-code")}
    <button class="btn btn-ghost" id="web-login-cancel" type="button" style="margin-top:8px">← Orqaga</button>
  `;
  document.getElementById("web-login-cancel").addEventListener("click", () => renderWebLogin());
  wireAppLoginCodeForm("web-login-code", result.token, result.expires_in, (errorText) => renderWebLogin(errorText));
}

const WEB_NAV_ICONS = {
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/></svg>`,
  logout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/></svg>`,
};

// Kompyuterda chap tomonda turadigan menyu (telefonda yashirin — u yerda sahifaning o'z tugmalari bor)
function renderWebSidebar(active, userName) {
  if (!ON_WEB || !appSession) return;
  document.documentElement.classList.add("web-signed-in");
  let sidebar = document.getElementById("web-sidebar");
  if (!sidebar) {
    sidebar = document.createElement("aside");
    sidebar.id = "web-sidebar";
    sidebar.className = "web-sidebar";
    document.body.appendChild(sidebar);
    sidebar.addEventListener(
      "click",
      guarded(async (event) => {
        const item = event.target.closest("[data-web-nav]");
        if (!item) return;
        const target = item.dataset.webNav;
        if (target === "logout") {
          await appLogout();
          return;
        }
        if (!(await confirmLeave())) return;
        sidebar.querySelectorAll("[data-web-nav]").forEach((el) => el.classList.toggle("active", el === item));
        if (target === "home") await loadHome();
        else if (target === "account") await renderAccount();
        // Bosh sahifadagi tugmalar bilan bir xil: rol bo'limi (birinchi kirishda — kanal obunasi)
        else if (target === "school-folder") await withChannelGate(renderSchoolFolder);
        else if (target === "teacher") await withChannelGate(enterTeacherArea);
        else if (target === "student") await withChannelGate(renderStudentHome);
        else if (target === "admin") {
          setInstKind("school");
          await renderAdminDashboard();
        }
      })
    );
  }
  const item = (key, icon, label) =>
    `<button type="button" class="web-nav-item${key === active ? " active" : ""}" data-web-nav="${key}">
      <span class="web-nav-icon">${icon}</span><span>${label}</span></button>`;
  const name = userName || homeSnapshot?.full_name || "";
  sidebar.innerHTML = `
    <div class="web-brand"><span class="web-logo">${WEB_LOGO}</span><span>Chittak</span></div>
    <nav class="web-nav">
      ${item("home", WEB_NAV_ICONS.home, "Bosh sahifa")}
      ${item("school-folder", ROLE_ICONS.school, "Ta'lim muassasalari")}
      ${item("teacher", ROLE_ICONS.teacher, "O'qituvchi")}
      ${item("student", ROLE_ICONS.student, "O'quvchi")}
      ${isAdmin ? item("admin", ROLE_ICONS.admin, "Admin") : ""}
    </nav>
    <div class="web-account">
      ${name ? `<p class="web-account-name">👤 ${escapeHtml(name)}</p>` : ""}
      ${item("account", svgIcon("user"), "Akkaunt")}
      ${item("logout", WEB_NAV_ICONS.logout, "Chiqish")}
    </div>
  `;
}

// Android'ning "orqaga" tugmasi (ilova shu funksiyani chaqiradi):
// true — ilova ichida orqaga qaytildi, false — ilovadan chiqish mumkin.
window.appBack = () => {
  if (guideState) {
    closeGuide(true); // ochiq tanishtiruv (doska)
    return true;
  }
  if (closeActiveConfirm) {
    closeActiveConfirm(false); // ochiq tasdiq oynasi — "Bekor qilish"
    return true;
  }
  const sheet = document.querySelector(".sheet-backdrop");
  if (sheet) {
    (sheet.querySelector("[data-sheet-close]") || sheet).click();
    return true;
  }
  const back = !exitRootPage && appElement.querySelector(".back-button, [data-action='home']");
  if (back) {
    back.click();
    return true;
  }
  return false;
};

function startApp() {
  // Internetsiz ham ochilishi uchun (qarang: /sw.js); ishlamasa — oddiy rejim
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  setTimeout(() => processScanQueue(), 3000);
  if (NEEDS_LOGIN && !appSession) {
    if (pupilSession) renderPupilHome().catch((error) => renderPupilLogin(error.message));
    else renderAppLogin();
    return;
  }
  loadHome()
    .then(() => {
      // Bo'limlar ma'lumoti darhol fonda yuklanadi — foydalanuvchi bosguncha tayyor tursin
      prefetchSchoolData();
      prefetchSectionData();
      prefetchChannelGate();
      // Taklif/test havolasi bilan kelgan — bu ham rol tanlash, shuning uchun obuna shu yerda so'raladi
      const params = new URLSearchParams(window.location.search);
      if (["test_code", "invite", "school_code"].some((key) => params.has(key))) {
        return withChannelGate(openPendingSchoolInvite);
      }
    });
}

installNavHistory();
startApp();
