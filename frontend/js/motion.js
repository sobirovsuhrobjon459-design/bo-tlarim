/*
  Ilovaning harakatlari: CSS bilan qilib bo'lmaydigan qismi (uslublari — css/motion.css).
    1) menyu va tablarda belgi eski tugmadan yangisiga sirg'aladi;
    2) grafik chiziqlari va halqalari o'sib chiqadi;
    3) pastdan ochilgan oyna ichidagi qatorlar ketma-ket chiqadi.
  Sahifalar bundan bexabar: app.js odatdagidek HTML chizadi, bu fayl esa natijani kuzatadi.
  Fayl yuklanmasa ham ilova to'liq ishlaydi — faqat harakatsiz.
*/
(function () {
  const app = document.getElementById("app");
  if (!app || !Element.prototype.animate) return;

  const reduced = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
  const SPRING = "cubic-bezier(0.34, 1.4, 0.64, 1)";

  /* ---------- 1) Sirg'aluvchi belgi ----------
    Bosilgan paytda belgining joyi eslab qolinadi; sahifa qayta chizilib, tanlov
    o'zgarishi bilan belgi o'sha joydan yangi tugmaga boradi. Tab sahifa bilan birga
    qayta chizilsa ham ishlaydi: guruh turi va tugmalar soni bo'yicha topiladi. */
  const GROUPS = [
    { host: ".bottom-nav", item: ".nav-item" },
    { host: ".tabs", item: ".tab" },
    { host: ".admin-tabs", item: ".admin-tab" },
    { host: ".purchase-tabs", item: ".purchase-tab" },
  ];
  const WAIT_MS = 1500; // ma'lumot shuncha vaqtda kelmasa — sirg'alishsiz almashadi
  let slide = null;
  let stopSlide = null;

  const isShown = (element) => element.getClientRects().length > 0;
  const itemsOf = (host, group) => [...host.querySelectorAll(group.item)];
  const activeIndex = (items) => items.findIndex((item) => item.classList.contains("active"));

  // Belgi: pastki menyuda ikonka foni, tabda (va kompyuterdagi chap menyuda) — tugmaning o'zi
  function markOf(item, inIcon) {
    return inIcon ? item.querySelector(".nav-icon") : item;
  }

  function boxIn(host, element) {
    const outer = host.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    return {
      left: inner.left - outer.left - host.clientLeft + host.scrollLeft,
      top: inner.top - outer.top - host.clientTop + host.scrollTop,
      width: inner.width,
      height: inner.height,
    };
  }

  document.addEventListener(
    "click",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const group = GROUPS.find((entry) => target?.closest(entry.item)?.closest(entry.host));
      if (!group || reduced()) return;
      const host = target.closest(group.host);
      const items = itemsOf(host, group);
      const from = activeIndex(items);
      if (from < 0 || items[from] === target.closest(group.item)) return;

      const icon = items[from].querySelector(".nav-icon");
      const inIcon = Boolean(icon) && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(getComputedStyle(icon).backgroundColor);
      const mark = markOf(items[from], inIcon);
      const style = getComputedStyle(mark);
      slide = {
        group,
        host,
        from,
        count: items.length,
        inIcon,
        // O'rtadagi doira («Yaratish») o'z foniga ega — belgi undan va unga sirg'almaydi
        still: style.position === "absolute",
        box: boxIn(host, mark),
        look: { background: style.background, borderRadius: style.borderRadius, boxShadow: style.boxShadow },
        until: performance.now() + WAIT_MS,
      };
      requestAnimationFrame(watchSlide);
    },
    true
  );

  function watchSlide() {
    if (!slide) return;
    if (performance.now() > slide.until) {
      slide = null;
      return;
    }
    const { group, count } = slide;
    const host = slide.host.isConnected
      ? slide.host
      : [...document.querySelectorAll(group.host)].find((entry) => itemsOf(entry, group).length === count);
    const items = host && isShown(host) ? itemsOf(host, group) : [];
    const to = activeIndex(items);
    if (items.length !== count || to < 0 || to === slide.from) {
      requestAnimationFrame(watchSlide);
      return;
    }
    const job = slide;
    slide = null;
    runSlide(job, host, items[to]);
  }

  function runSlide(job, host, item) {
    stopSlide?.();
    item.querySelector(".nav-icon")?.firstElementChild?.animate(
      [{ transform: "scale(0.78)" }, { transform: "scale(1.14)", offset: 0.55 }, { transform: "scale(1)" }],
      { duration: 380, easing: "ease-out" }
    );
    const mark = markOf(item, job.inIcon);
    if (job.still || !mark || getComputedStyle(mark).position === "absolute") return;

    const box = boxIn(host, mark);
    const ghost = document.createElement("i");
    ghost.className = "slide-mark";
    ghost.setAttribute("aria-hidden", "true");
    Object.assign(ghost.style, job.look, {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
    const needsPosition = getComputedStyle(host).position === "static";
    if (needsPosition) host.style.position = "relative";
    host.classList.add("is-sliding");
    mark.classList.add("slide-target");
    host.appendChild(ghost);

    const animation = ghost.animate(
      [
        {
          transform: `translate(${job.box.left - box.left}px, ${job.box.top - box.top}px)`,
          width: `${job.box.width}px`,
          height: `${job.box.height}px`,
        },
        { transform: "none", width: `${box.width}px`, height: `${box.height}px` },
      ],
      { duration: 360, easing: SPRING }
    );

    let timer = 0;
    const clean = () => {
      clearTimeout(timer);
      animation.cancel();
      ghost.remove();
      mark.classList.remove("slide-target");
      host.classList.remove("is-sliding");
      if (needsPosition) host.style.position = "";
      if (stopSlide === clean) stopSlide = null;
    };
    stopSlide = clean;
    animation.onfinish = () => {
      // Avval tugmaning o'z foni qaytadi (0,2 s da), keyin belgi olinadi — orada miltillamaydi
      mark.classList.remove("slide-target");
      timer = setTimeout(clean, 260);
    };
  }

  /* ---------- 2) Grafiklar ----------
    Yangi sahifada chiziq 0 dan o'sadi. O'sha sahifa qayta chizilsa — avvalgi qiymatidan
    yangisiga boradi: davomat belgilanganda halqa har safar noldan boshlanmaydi. */
  const CHARTS = [
    { selector: ".payments-progress > span, .rq-progress-track > i, .lp-progress > i", property: "width" },
    { selector: ".tpq-col-track > i", property: "height" },
    // Qadamlar (so'rovnoma, mashq): sahifa almashsa ham oldingi qadamdan davom etadi
    { selector: ".ts-progress > i, .drill-progress > span, .asg-cards-track > i", property: "width", keep: true },
    { selector: ".subj-ring-fg, .tpq-ring-fg, .adv-ring-value", property: "strokeDasharray" },
    { selector: ".review-ring", property: "--p" },
  ];
  let chartValues = new Map();
  let chartPage = null;
  const waiting = new WeakMap(); // kuzatilayotgan blok -> undagi to'xtatib turilgan animatsiyalar

  // Ekranga kirganda boshlanadi — pastdagi grafik ko'rinmay turib o'ynab bo'lmasin
  const chartObserver =
    "IntersectionObserver" in window
      ? new IntersectionObserver((entries) =>
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            chartObserver.unobserve(entry.target);
            waiting.get(entry.target)?.forEach((animation) => animation.play());
            waiting.delete(entry.target);
          })
        )
      : null;

  function chartValue(element, property) {
    if (property === "strokeDasharray") return element.getAttribute("stroke-dasharray");
    if (property === "--p") return element.style.getPropertyValue("--p").trim();
    return element.style[property];
  }

  function chartZero(value, property) {
    if (property === "strokeDasharray") return value.trim().replace(/^[\d.]+/, "0");
    return property === "--p" ? "0" : "0%";
  }

  function growCharts() {
    const page = app.firstElementChild;
    const isNewPage = page !== chartPage && page?.classList.contains("page-enter");
    chartPage = page;
    CHARTS.forEach(({ selector, property, keep }) => {
      if (isNewPage && !keep) chartValues.delete(selector);
      const elements = app.querySelectorAll(selector);
      if (!elements.length) return;
      const before = chartValues.get(selector) || [];
      const now = [];
      elements.forEach((element, index) => {
        const value = chartValue(element, property);
        now.push(value);
        if (element.dataset.grown) return;
        element.dataset.grown = "1";
        if (!value || !chartObserver || reduced()) return;
        const from = before[index] || chartZero(value, property);
        if (from === value) return;
        const animation = element.animate([{ [property]: from }, { [property]: value }], {
          duration: 750,
          delay: before[index] ? 0 : 140 + Math.min(index, 8) * 45,
          easing: OUT,
          fill: "backwards",
        });
        animation.pause();
        // Eni 0 bo'lgan chiziqni kuzatib bo'lmaydi — uni o'rab turgan blok kuzatiladi
        const block = element.ownerSVGElement || element.parentElement;
        waiting.set(block, [...(waiting.get(block) || []), animation]);
        chartObserver.observe(block);
      });
      chartValues.set(selector, now);
    });
  }

  new MutationObserver(growCharts).observe(app, { childList: true, subtree: true });

  /* ---------- 3) Pastdan ochilgan oyna ---------- */
  new MutationObserver((records) => {
    if (reduced()) return;
    records.forEach((record) =>
      record.addedNodes.forEach((node) => {
        if (!(node instanceof Element) || !node.classList.contains("sheet-backdrop")) return;
        const rows = [...(node.querySelector(".sheet")?.children || [])].filter((row) => !row.matches(".sheet-handle"));
        rows.slice(0, 10).forEach((row, index) =>
          row.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], {
            duration: 360,
            delay: 90 + index * 30,
            easing: OUT,
            fill: "backwards",
          })
        );
      })
    );
  }).observe(document.body, { childList: true });
})();
