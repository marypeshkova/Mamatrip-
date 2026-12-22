// Главная и знакомство: приложение подстраивается под ребёнка.
// Ответы хранятся только в телефоне мамы (localStorage) и никуда не отправляются.
(function () {
  "use strict";

  // Погода: диапазоны совпадают с колонками «Температура от / до» в таблице «Советы».
  const WEATHER = [
    { key: "frost", label: "−20…−10°", lo: -20, hi: -10 },
    { key: "winter", label: "−10…0°", lo: -10, hi: 0 },
    { key: "slush", label: "0…+5°", lo: 0, hi: 5 },
    { key: "mild", label: "+5…+12°", lo: 5, hi: 12 }
  ];
  // «Купить заранее»: летом и осенью готовимся к холодам, зимой и весной к теплу.
  const BUY = { cold: { label: "К холодам", seasons: ["Лето", "Осень"] }, warm: { label: "К теплу", seasons: ["Зима", "Весна"] } };
  const CITIES = [["Helsinki", "Хельсинки"], ["Espoo", "Эспоо"], ["Hämeenlinna", "Хямеенлинна"]];
  const LANGS = [["ru", "Русский"], ["fi", "Suomi"], ["en", "English"], ["sv", "Svenska"], ["uk", "Українська"]];
  const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

  let api = null;
  const now = new Date(), month = now.getMonth();
  const todayKey = `${now.getFullYear()}-${month + 1}-${now.getDate()}`;
  const dayNo = Math.floor((now - now.getTimezoneOffset() * 6e4) / 864e5);

  // ---------- память телефона ----------
  const read = (k, empty) => { try { return JSON.parse(localStorage.getItem(k)) || empty; } catch (e) { return empty; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* без сохранения */ } };
  // Семья: { kids: [{ id, name, y, m, d }], active, city, langs }. Старый формат с одним ребёнком переносим.
  let fam = read("mt_family", null);
  if (!fam) {
    const old = read("mt_child", null);
    if (old) fam = { kids: old.y ? [{ id: "k1", name: old.name || "", y: old.y, m: old.m, d: old.d }] : [], active: "k1", city: old.city || "", langs: old.langs || [] };
  }
  const kids = () => (fam && fam.kids) || [];
  const kid = () => kids().find((k) => k.id === fam.active) || kids()[0] || null;
  const kidById = (id) => kids().find((k) => k.id === id) || kid();
  const kidName = (k) => k.name || (kids().length > 1 ? `Ребёнок ${kids().indexOf(k) + 1}` : "Ваш ребёнок");
  const done = read("mt_done", {});
  if (done.day !== todayKey) { done.day = todayKey; done.ids = []; }
  // План: off — убранные подсказки, shift — замены на сегодня, own — свои дела (who: all, mom или id ребёнка).
  const planner = Object.assign({ off: [], own: [], shift: {}, day: todayKey }, read("mt_plan", {}));
  if (planner.day !== todayKey) { planner.day = todayKey; planner.shift = {}; planner.own = planner.own.filter((x) => x.daily); }
  const savePlan = () => save("mt_plan", planner);

  const ui = {
    weather: [0, 1, 11].includes(month) ? 1 : [2, 10].includes(month) ? 2 : 3,
    buy: month >= 5 && month <= 10 ? "cold" : "warm",
    stage: null, focus: null, step: -1, draft: null, who: "all", daily: false
  };

  // ---------- возраст ----------
  function monthsOld(c) {
    if (!c || !c.y) return null;
    const n = (now.getFullYear() - c.y) * 12 + month + 1 - c.m - (now.getDate() < c.d ? 1 : 0);
    return n >= 0 && n < 156 ? n : null;
  }
  const plural = (n, one, few, many) => {
    const a = n % 10, b = n % 100;
    return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
  };
  function ageText(n) {
    const y = Math.floor(n / 12), m = n % 12, mt = plural(m, "месяц", "месяца", "месяцев");
    return !n ? "меньше месяца" : !y ? mt : plural(y, "год", "года", "лет") + (m && y < 3 ? " " + mt : "");
  }
  const groupFor = (n) => (n < 12 ? "0-1" : n < 36 ? "1-3" : n < 84 ? "3-6" : "7-12");

  // ---------- рисунки ----------
  const OUTFIT = {
    frost: { suit: "#ff5a36", dark: "#d9421f", hat: "#17161d", mitt: "#17161d", boot: "#17161d", scarf: "#e3f56b" },
    winter: { suit: "#ff5a36", dark: "#d9421f", hat: "#e3f56b", mitt: "#17161d", boot: "#17161d" },
    slush: { suit: "#e3f56b", dark: "#bfd13f", hat: "#ff5a36", mitt: "#ff5a36", boot: "#5b45e0", legs: "#17161d" },
    mild: { suit: "#5b45e0", dark: "#4331b5", hat: "#ff5a36", mitt: "#f3b58f", boot: "#ffffff", legs: "#17161d" }
  };
  const face = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f3b58f"/><path d="M${x - r * .97} ${y + r * .25}a${r} ${r} 0 0 0 ${r * 1.94} 0q-${r} ${r * .75}-${r * 1.94} 0z" fill="#e39a72"/>`;

  function childArt(kind) {
    const o = OUTFIT[kind], legs = o.legs || o.suit;
    return `<svg class="art" viewBox="0 0 170 236" aria-hidden="true">
      <ellipse cx="85" cy="226" rx="62" ry="8" fill="#22283c" opacity=".12"/>
      <path d="M58 140h25v68H56zM87 140h25l2 68H87z" fill="${legs}"/>
      <path d="M50 201h33v22H46q-3-15 4-22zM87 201h33q7 7 4 22H87z" fill="${o.boot}"/>
      <path d="M52 104Q26 118 20 150" fill="none" stroke="${o.dark}" stroke-width="23" stroke-linecap="round"/>
      <path d="M118 104q26 10 30-22" fill="none" stroke="${o.suit}" stroke-width="23" stroke-linecap="round"/>
      <circle cx="18" cy="160" r="13" fill="${o.mitt}"/><circle cx="149" cy="70" r="13" fill="${o.mitt}"/>
      <path d="M60 88h50q17 4 17 26v44q0 8-8 8H51q-8 0-8-8v-44q0-22 17-26z" fill="${o.suit}"/>
      <path d="M43 128q0 38 8 38h34v-8q-30 2-42-30z" fill="${o.dark}" opacity=".55"/>
      <path d="M85 92v72" stroke="${o.dark}" stroke-width="3"/>
      <path d="M44 134h82v8H44z" fill="#eef3f5"/>
      ${face(85, 58, 31)}
      <path d="M52 52Q50 17 85 17t33 35q-33-11-66 0z" fill="${o.hat}"/>
      <path d="M50 54q35-14 70 0v-9q-35-14-70 0z" fill="#fff" opacity=".55"/>
      ${kind === "mild" ? "" : `<circle cx="85" cy="14" r="9" fill="#fff"/>`}
      ${kind === "frost" ? `<path d="M52 50q-7 24 6 36l8-8q-8-12-6-28zM118 50q7 24-6 36l-8-8q8-12 6-28z" fill="${o.hat}"/>` : ""}
      ${o.scarf ? `<path d="M56 84q29 15 58 0l3 12q-32 16-64 0z" fill="${o.scarf}"/><path d="M98 97l16-5 4 34-15 2z" fill="${o.scarf}"/>` : ""}
    </svg>`;
  }
  const pramArt = () => `<svg class="art pram" viewBox="0 0 200 210" aria-hidden="true">
      <path d="M56 178l74-46M146 178L72 132" stroke="#17161d" stroke-width="6" stroke-linecap="round"/>
      <path d="M168 96l14-34h14" fill="none" stroke="#17161d" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      ${face(96, 72, 22)}<path d="M74 68a22 22 0 0 1 44 0z" fill="#e3f56b"/>
      <path d="M12 92A78 78 0 0 1 90 14v78z" fill="#17161d"/><path d="M38 92A52 78 0 0 1 90 14v78z" fill="#fff" opacity=".12"/>
      <path d="M12 88h162a62 58 0 0 1-62 58H74a62 58 0 0 1-62-58z" fill="#ff5a36"/><path d="M12 88h162q0 6-1 11H13q-1-5-1-11z" fill="#d9421f"/>
      <g fill="#fff" stroke="#17161d" stroke-width="7"><circle cx="54" cy="184" r="19"/><circle cx="148" cy="184" r="19"/></g></svg>`;

  function sky(kind) {
    const pts = [[6, 40, 9], [30, 30, 5], [46, 62, 12], [62, 20, 6], [90, 34, 11], [95, 74, 6], [22, 86, 7], [54, 92, 5]];
    return `<div class="sky" aria-hidden="true"><b></b>${kind === "mild" ? "" : pts.map(([x, y, r]) =>
      kind === "slush" ? `<i class="drop" style="left:${x}%;top:${y}%"></i>` : `<i style="left:${x}%;top:${y}%;width:${r}px;height:${r}px"></i>`).join("")}</div>`;
  }
  const playArt = `<svg class="play-art" viewBox="0 0 320 120" aria-hidden="true"><rect width="320" height="120" rx="20" fill="#cdc3ff"/>
      <path d="M36 60h60v60H36z" fill="#ff5a36"/><path d="M96 60h60v60H96z" fill="#17161d"/><path d="M66 60a30 30 0 0 1 60 0z" fill="#e3f56b"/><circle cx="222" cy="82" r="38" fill="#fff"/><path d="M222 44a38 38 0 0 1 0 76z" fill="#5b45e0"/></svg>`;
  // Обложки событий: простые фигуры, чередуются.
  const COVERS = [
    `<circle cx="172" cy="52" r="46" fill="#ff5a36"/><path d="M126 104a46 46 0 0 1 92 0z" fill="#17161d"/>`,
    `<path d="M140 104V20a84 84 0 0 1 84 84z" fill="#5b45e0"/><circle cx="196" cy="34" r="17" fill="#ff5a36"/>`,
    `<path d="M128 104l48-84 48 84z" fill="#e3f56b"/><circle cx="142" cy="38" r="14" fill="#fff"/>`
  ];

  const ICON = {
    check: "M5 12.5l4.5 4.5L19 7.5", minus: "M6 12h12", plus: "M6 12h12M12 6v12", close: "M6 6l12 12M18 6L6 18",
    prev: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7", swap: "M4 11a8 8 0 0 1 14-4.5l2 2M20 4v4.5h-4.5M20 13a8 8 0 0 1-14 4.5l-2-2M4 20v-4.5h4.5"
  };
  const icon = (k) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;

  // ---------- данные под ребёнка ----------
  const tips = (k = kid()) => (api.state.data.tips || []).filter((t) => {
    const n = monthsOld(k);
    return n == null ? api.tipAgeOk(t) : (t.ageMinM || 0) <= n && (t.ageMaxM == null ? 999 : t.ageMaxM) >= n;
  });
  const own = (k) => tips(k).filter((t) => !t.ad && !t.author);
  const span = (t) => (t.ageMaxM == null ? 216 : t.ageMaxM) - (t.ageMinM || 0);
  const parts = (s) => String(s || "").split(/\s*[;\n]\s*/).filter(Boolean);
  // «Что делать»: каждая строка «Коротко | подробно».
  const todos = (t) => String(t.todo || "").split(/\n+/).filter(Boolean).map((x) => {
    const [a, b] = x.split(/\s*\|\s*/); return { short: a, text: b || "" };
  });
  function dressTip() {
    const w = WEATHER[ui.weather], known = monthsOld(kid()) != null;
    return own().filter((t) => t.topic === "Одежда по погоде" && t.tMin != null && t.tMax != null && t.tMin <= w.lo && t.tMax >= w.hi)
      .sort((a, b) => (known ? span(a) - span(b) : span(b) - span(a)))[0];
  }
  const stages = () => (api.state.data.tips || []).filter((t) => t.topic === "Развитие" && t.todo && t.ageMinM != null && !t.ad)
    .sort((a, b) => a.ageMinM - b.ageMinM);
  function stageNow(k = kid()) {
    const n = monthsOld(k), list = stages();
    return n == null || !list.length ? -1 : Math.max(0, list.reduce((k, t, i) => (t.ageMinM <= n ? i : k), 0));
  }
  const games = (k) => own(k).filter((t) => t.topic === "Игры и занятия");
  const buyList = (k) => own().filter((t) => t.topic === "Купить заранее" && BUY[k].seasons.includes(t.season));
  const advice = () => tips().filter((t) => t.author && !t.ad);
  const people = () => (api.state.data.specialists || []).filter((s) => api.cityOk(s) || s.online).sort((a, b) => api.speaks(b) - api.speaks(a));

  // ---------- главная ----------
  const ava = (k) => `<span class="h-ava a${kids().indexOf(k) % 4}">${api.esc(kidName(k)[0].toUpperCase())}</span>`;
  function hero() {
    const { esc } = api, k = kid(), n = monthsOld(k), w = WEATHER[ui.weather], t = dressTip();
    const who = n == null ? `<button class="h-me" data-act="setup"><span class="h-ava">+</span><span><b>Расскажите о ребёнке</b>подстроим всё под возраст</span></button>`
      : `<div class="h-family"><button class="h-me" data-act="setup" aria-label="Изменить данные: ${esc(kidName(k))}">${ava(k)}<span><b>${esc(kidName(k))}</b>${ageText(n)}</span></button>
        ${kids().filter((x) => x !== k).map((x) => `<button class="h-other" data-act="kid" data-arg="${esc(x.id)}" aria-label="Показать: ${esc(kidName(x))}">${ava(x)}</button>`).join("")}
        <button class="h-other add" data-act="addKid" aria-label="Добавить ребёнка">${icon("plus")}</button></div>`;
    const pram = n != null ? n < 12 : false;
    const hasDress = (api.state.data.tips || []).some((x) => x.topic === "Одежда по погоде" && x.tMin != null);
    return `<section class="h-hero ${w.key}">${sky(w.key)}${who}
      ${hasDress ? `<div class="h-temp"><h1><span>На прогулку</span><b aria-live="polite">${w.label}</b></h1>
          <button data-act="colder" aria-label="Холоднее"${ui.weather ? "" : " disabled"}>${icon("minus")}</button><button data-act="warmer" aria-label="Теплее"${ui.weather < 3 ? "" : " disabled"}>${icon("plus")}</button></div>
        <div class="h-look">${t ? `<button class="h-items" data-act="dress">${(parts(t.short).length ? parts(t.short) : [t.title]).slice(0, 4).map((x) => `<span>${esc(x)}</span>`).join("")}</button>` : `<p>Для этой погоды совета пока нет</p>`}
        ${pram ? pramArt() : childArt(w.key)}</div>` : ""}
    </section>`;
  }

  function planItems(withHidden) {
    const list = [], many = kids().length > 1, on = (key) => withHidden || !planner.off.includes(key);
    const at = (key, len) => (dayNo + (planner.shift[key] || 0)) % len;
    for (const k of kids()) {
      const s = stages()[stageNow(k)], g = games(k), grow = `${k.id}:grow`, game = `${k.id}:game`, label = (x) => (many ? `${kidName(k)}, ${x}` : x[0].toUpperCase() + x.slice(1));
      if (s && on(grow)) { const td = todos(s), i = at(grow, td.length); list.push({ id: grow, who: k.id, kind: label("развитие"), title: td[i].short, act: "todo", arg: `${k.id}:${i}`, swap: td.length > 1 }); }
      if (g.length && on(game)) { const i = at(game, g.length); list.push({ id: game, who: k.id, kind: label("игра дня"), title: g[i].title, act: "game", arg: `${k.id}:${i}`, swap: g.length > 1 }); }
    }
    if (dressTip() && on("walk")) list.push({ id: "walk", who: "all", kind: kids().length > 1 ? "Все вместе" : "Прогулка", title: "Выйти на улицу", act: "dress", arg: 0 });
    for (const x of planner.own) {
      const k = kids().find((y) => y.id === x.who);
      list.push({ id: x.id, who: x.who, kind: (x.who === "mom" ? "Для мамы" : k ? kidName(k) : "Своё дело") + (x.daily ? ", каждый день" : ""), title: x.text, own: true });
    }
    return list;
  }
  function plan() {
    const { esc } = api, list = planItems();
    const n = list.filter((x) => done.ids.includes(x.id)).length;
    return `<section class="h-plan"><div class="h-head"><h2>План на сегодня</h2><button class="more" data-act="plan">Изменить</button></div>
      ${list.length ? `<ul>${list.map((x) => { const on = done.ids.includes(x.id), text = `<small>${esc(x.kind)}</small><b>${esc(x.title)}</b>`; return `<li class="${on ? "on" : ""}">
        ${x.act ? `<button class="h-do" data-act="${x.act}" data-arg="${esc(x.arg)}">${text}</button>` : `<div class="h-do">${text}</div>`}
        <button class="h-check" data-act="check" data-arg="${esc(x.id)}" aria-pressed="${on}" aria-label="Готово: ${esc(x.title)}">${icon("check")}</button></li>`; }).join("")}</ul>
        <div class="h-bar" role="img" aria-label="Готово ${n} из ${list.length}"><i style="width:${n / list.length * 100}%"></i></div>`
      : `<button class="h-btn wide" data-act="plan">Собрать план</button>`}</section>`;
  }
  function planSheet(text) {
    const { esc } = api, list = planItems();
    const who = [["all", "Все"], ["mom", "Мама"], ...kids().map((k) => [k.id, kidName(k)])];
    openSheet(`<h2>Изменить план</h2>
      ${list.length ? `<ul class="p-list">${list.map((x) => `<li><span><small>${esc(x.kind)}</small><b>${esc(x.title)}</b></span>
        ${x.swap ? `<button data-act="swap" data-arg="${esc(x.id)}" aria-label="Заменить: ${esc(x.title)}">${icon("swap")}</button>` : ""}
        <button data-act="drop" data-arg="${esc(x.id)}" aria-label="Убрать: ${esc(x.title)}">${icon("close")}</button></li>`).join("")}</ul>` : ""}
      ${planner.off.length ? `<button class="p-back" data-act="undrop">Вернуть убранные подсказки</button>` : ""}
      <h3>Добавить своё</h3>
      <input id="p-text" class="p-text" type="text" maxlength="60" autocomplete="off" aria-label="Что добавить в план" placeholder="Например, бассейн в 17:00" value="${esc(text || "")}">
      <div class="p-chips">${["Дневной сон", "Почитать книгу", "Время для себя"].map((x) => `<button data-act="idea" data-arg="${x}">${x}</button>`).join("")}</div>
      <span class="p-label">Для кого</span><div class="p-chips">${who.map(([v, l]) => `<button data-act="who" data-arg="${esc(v)}" aria-pressed="${ui.who === v}">${esc(l)}</button>`).join("")}</div>
      <button class="p-daily" data-act="daily" role="switch" aria-checked="${ui.daily}">Повторять каждый день<i></i></button>
      <button class="h-btn wide" data-act="addOwn">Добавить</button>`);
  }
  const planText = () => document.getElementById("p-text").value;

  function events() {
    const { state, esc, safeUrl, cityOk, ageOk, langOk, extraOk, districtOk, fmtTime, dayKey, tz } = api;
    const t0 = Date.now(), seen = new Set();
    const list = (state.data.events || [])
      .filter((e) => new Date(e.start).getTime() >= t0)
      .filter((e) => cityOk(e) && ageOk(e) && langOk(e.langs, { unknownOk: true }) && extraOk(e) && districtOk(e.district))
      .sort((a, b) => new Date(a.start) - new Date(b.start))
      .filter((e) => !seen.has(e.title) && seen.add(e.title)).slice(0, 8);
    if (!list.length) return "";
    const part = (d, o) => new Date(d).toLocaleDateString("ru-RU", { ...o, timeZone: tz });
    const today = dayKey(t0), tomorrow = dayKey(t0 + 864e5);
    return `<section><div class="h-head"><h2>Куда сходить</h2><button class="more" data-go="events">Все</button></div>
      <div class="h-scroll">${list.map((e, i) => {
        const k = dayKey(e.start), when = k === today ? "сегодня" : k === tomorrow ? "завтра" : part(e.start, { weekday: "short" });
        const price = e.free ? "бесплатно" : e.price && e.price.length < 14 ? e.price : e.price ? "платно" : "";
        const inner = `<div class="h-cover c${i % 3}"><svg viewBox="0 0 224 104" aria-hidden="true">${COVERS[i % 3]}</svg><b>${part(e.start, { day: "numeric" })}</b><span>${part(e.start, { day: "numeric", month: "long" }).replace(/^\d+\s*/, "")}</span></div>
          <h3>${esc(e.title)}</h3><p>${[`${when}, ${fmtTime(e.start)}`, price].filter(Boolean).map(esc).join(" · ")}</p>`;
        return safeUrl(e.url) ? `<a class="h-event" href="${esc(e.url)}" data-ext="1">${inner}</a>` : `<div class="h-event">${inner}</div>`;
      }).join("")}</div></section>`;
  }

  function tiles() {
    const { esc } = api, s = stages()[stageNow()], b = buyList(ui.buy), a = advice()[0], p = people()[0], out = [];
    if (s) out.push(`<button class="lilac" data-act="stage"><small>Сейчас</small><b>${esc(s.short || s.title)}</b></button>`);
    if (b.length) out.push(`<button class="lime" data-act="buy"><small>Купить ${BUY[ui.buy].label.toLowerCase()}</small><b>${esc(b[0].short || b[0].title)}</b>${b.length > 1 ? `<em>и ещё ${b.length - 1}</em>` : ""}</button>`);
    if (a) out.push(`<button class="paper" data-act="advice"><small>Советует ${esc(a.authorRole || a.author)}</small><b>${esc(a.short || a.title)}</b></button>`);
    if (p) out.push(`<button class="ink" data-go="specialists"><small>${api.speaks(p) ? "На вашем языке" : "Специалисты"}</small><b>${esc(p.specialty)}</b>${people().length > 1 ? `<em>и другие рядом</em>` : ""}</button>`);
    return out.length ? `<section class="h-tiles">${out.join("")}</section>` : "";
  }

  function ad() {
    const { esc, safeUrl } = api, t = tips().find((x) => x.ad);
    if (!t) return "";
    const inner = `<small>Реклама</small><b>${esc(t.title)}</b><span>${esc(t.short || t.text)}</span>`;
    return `<section>${safeUrl(t.url) ? `<a class="h-ad" href="${esc(t.url)}" data-ext="1">${inner}</a>` : `<div class="h-ad">${inner}</div>`}</section>`;
  }

  window.renderHome = function () {
    if (!fam && ui.step < 0) startSetup();
    return `<div class="home">${hero()}<div class="h-body">${plan()}${events()}${tiles()}${ad()}${api.cta("suggestPlace", "Предложить место")}</div></div>`;
  };

  // ---------- подробности: шторка снизу ----------
  let sheet = null;
  function openSheet(html) {
    if (!sheet) {
      sheet = document.createElement("dialog");
      sheet.className = "sheet";
      sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); });
      document.body.appendChild(sheet);
    }
    sheet.innerHTML = `<div class="sheet-in"><button class="sheet-x" data-act="close" aria-label="Закрыть">${icon("close")}</button>${html}</div>`;
    if (!sheet.open) sheet.showModal();
  }
  const all = (topic, text) => `<button class="h-btn wide" data-go="tips:${topic}">${text}</button>`;
  const careful = `<p class="h-care">Дети развиваются в разном темпе. Если что-то беспокоит, спросите в neuvola.</p>`;

  function stageSheet() {
    const { esc } = api, list = stages(), i = ui.stage == null ? stageNow(ui.focus || kid()) : ui.stage, t = list[i];
    openSheet(`<div class="h-step"><button data-act="stagePrev" aria-label="Младше"${i ? "" : " disabled"}>${icon("prev")}</button><h2>${esc(t.title.split(":")[0])}</h2><button data-act="stageNext" aria-label="Старше"${i < list.length - 1 ? "" : " disabled"}>${icon("next")}</button></div>
      <p>${esc(t.text)}</p><h3>Что делать</h3><ul class="h-todo">${todos(t).map((x) => `<li><b>${esc(x.short)}</b>${esc(x.text)}</li>`).join("")}</ul>${careful}`);
  }
  function buySheet() {
    const { esc } = api, list = buyList(ui.buy);
    openSheet(`<h2>Купить заранее</h2><div class="h-switch" role="group" aria-label="К какой погоде">${Object.entries(BUY).map(([k, v]) =>
      `<button data-act="buySide" data-arg="${k}" aria-pressed="${k === ui.buy}">${v.label}</button>`).join("")}</div>
      ${list.length ? `<ul class="h-todo">${list.map((t) => `<li><b>${esc(t.title)}</b>${esc(t.text)}</li>`).join("")}</ul>` : "<p>Для этого возраста пока ничего нет.</p>"}`);
  }

  // ---------- знакомство ----------
  const blank = () => ({ id: "k" + Date.now().toString(36), name: "", y: "", m: "", d: "" });
  function startSetup(add) {
    const f = fam || {};
    ui.step = 0;
    ui.draft = { kids: kids().map((k) => ({ ...k })), i: Math.max(0, kids().indexOf(kid())), city: f.city || "", langs: f.langs && f.langs.length ? [...f.langs] : ["ru"] };
    if (add === true || !ui.draft.kids.length) { ui.draft.kids.push(blank()); ui.draft.i = ui.draft.kids.length - 1; }
    drawSetup();
  }
  const cityArt = `<svg class="set-art" viewBox="0 0 320 170" aria-hidden="true"><circle cx="262" cy="42" r="26" fill="#e3f56b"/>
    <path d="M16 60h66v110H16z" fill="#ff5a36"/><path d="M94 92h104v78H94z" fill="#fff"/><path d="M116 92a30 34 0 0 1 60 0z" fill="#5b45e0"/><path d="M144 34h4v28h-4z" fill="#17161d"/>
    <path d="M210 104h94v66h-94z" fill="#17161d"/><path d="M210 104l47-34 47 34z" fill="#5b45e0"/>
    <g fill="#17161d"><path d="M30 76h14v18H30zM54 76h14v18H54zM30 108h14v18H30zM54 108h14v18H54zM108 112h12v26h-12zM172 112h12v26h-12z"/></g><path d="M132 170v-34a14 14 0 0 1 28 0v34z" fill="#ff5a36"/><path d="M226 122h20v20h-20zM268 122h20v20h-20z" fill="#e3f56b"/></svg>`;
  const talkArt = `<svg class="set-art" viewBox="0 0 320 170" aria-hidden="true" font-family="Onest, sans-serif" font-weight="600" font-size="30">
    <path d="M36 4h112a36 36 0 0 1 0 72H0V40A36 36 0 0 1 36 4z" fill="#ff5a36"/><text x="92" y="50" text-anchor="middle" fill="#17161d">Привет</text>
    <path d="M220 48h64a36 36 0 0 1 36 36v36H220a36 36 0 0 1 0-72z" fill="#17161d"/><text x="252" y="94" text-anchor="middle" fill="#fff">Moi</text>
    <path d="M66 96h86a36 36 0 0 1 0 72H30v-36a36 36 0 0 1 36-36z" fill="#e3f56b"/><text x="108" y="142" text-anchor="middle" fill="#17161d">Hello</text></svg>`;

  function drawSetup() {
    const { esc } = api, D = ui.draft, d = ui.step ? D : D.kids[D.i], edit = kids().length > 0;
    let box = document.getElementById("setup");
    if (!box) { box = document.createElement("div"); box.id = "setup"; document.body.appendChild(box); document.body.classList.add("in-setup"); }
    const opts = (from, to, pick, label, name) => { let h = `<option value="">${label}</option>`; const up = to >= from;
      for (let v = from; up ? v <= to : v >= to; up ? v++ : v--) h += `<option value="${v}"${v === pick ? " selected" : ""}>${name ? name(v) : v}</option>`; return h; };
    const step = [
      () => `${D.kids.length > 1 ? "" : `<div class="set-pic">${pramArt()}${childArt("winter")}</div>`}<h1>Кто у вас растёт?</h1>
        ${D.kids.length > 1 ? `<div class="p-chips">${D.kids.map((k, i) => `<button data-act="setKid" data-arg="${i}" aria-pressed="${i === D.i}">${esc(k.name || `Ребёнок ${i + 1}`)}</button>`).join("")}</div>` : ""}
        <label for="s-name">Имя</label><input id="s-name" type="text" maxlength="20" autocomplete="off" value="${esc(d.name)}" placeholder="Можно не указывать">
        <span class="set-label" id="s-born">Дата рождения</span><div class="set-date" role="group" aria-labelledby="s-born">
          <select id="s-d" aria-label="День">${opts(1, 31, d.d, "День")}</select><select id="s-m" aria-label="Месяц">${opts(1, 12, d.m, "Месяц", (v) => MONTHS[v - 1])}</select><select id="s-y" aria-label="Год">${opts(now.getFullYear(), now.getFullYear() - 12, d.y, "Год")}</select></div>
        <p class="set-err" role="alert"></p>
        <div class="set-more"><button data-act="setAdd">Добавить ещё ребёнка</button>${D.kids.length > 1 ? `<button data-act="setDel">Удалить</button>` : ""}</div>`,
      () => `${cityArt}<h1>Где вы живёте?</h1><div class="set-opts">${CITIES.map(([v, l]) => `<button data-act="city" data-arg="${v}" aria-pressed="${d.city === v}">${l}</button>`).join("")}</div>`,
      () => `${talkArt}<h1>На каких языках вам удобно?</h1><div class="set-opts two">${LANGS.map(([v, l]) => `<button data-act="lang" data-arg="${v}" aria-pressed="${d.langs.includes(v)}">${l}</button>`).join("")}</div>`
    ][ui.step]();
    box.className = "s" + ui.step;
    box.innerHTML = `<div class="set-in"><div class="set-top">${ui.step ? `<button data-act="setBack" aria-label="Назад">${icon("prev")}</button>` : `<span></span>`}
      <div class="set-dots" role="img" aria-label="Шаг ${ui.step + 1} из 3">${[0, 1, 2].map((i) => `<i class="${i <= ui.step ? "on" : ""}"></i>`).join("")}</div>
      <button class="set-skip" data-act="setSkip">${edit ? "Закрыть" : "Пропустить"}</button></div>
      <div class="set-main">${step}</div>
      <div class="set-foot"><button class="h-btn wide" data-act="setNext"${ui.step === 1 && !d.city ? " disabled" : ""}>${ui.step < 2 && !(edit && !ui.step) ? "Дальше" : "Готово"}</button>${edit && !ui.step ? `<button class="set-alt" data-act="setCity">Изменить город и языки</button>` : ""}
      <p>Ответы останутся только в вашем телефоне</p></div></div>`;
  }
  function endSetup() {
    ui.step = -1; ui.draft = null; ui.stage = null; ui.focus = null;
    const box = document.getElementById("setup"); if (box) box.remove();
    document.body.classList.remove("in-setup");
    window.scrollTo(0, 0);
  }
  function readStep() {
    const d = ui.draft.kids[ui.draft.i], val = (id) => document.getElementById(id).value;
    d.name = val("s-name").trim(); ["d", "m", "y"].forEach((k) => { d[k] = Number(val("s-" + k)) || ""; });
    const real = d.y && d.m && d.d && new Date(d.y, d.m - 1, d.d).getDate() === d.d;
    const bad = !d.y || !d.m || !d.d ? "Выберите день, месяц и год" : !real ? "Такой даты нет, проверьте день" : monthsOld(d) == null ? "Проверьте дату: приложение для детей до 12 лет" : "";
    document.querySelector(".set-err").textContent = bad;
    return !bad;
  }
  // Ответы включают фильтры города и возраста во всём приложении.
  function applyFamily() {
    api.setFilter("age", [...new Set(kids().map(monthsOld).filter((n) => n != null).map(groupFor))]);
    if (fam.city) api.setFilter("city", [fam.city]);
  }
  window.homeLangs = () => (fam && fam.langs) || [];
  window.homeStart = function (a) { api = a; if (kids().length) applyFamily(); };
  function finish() {
    const D = ui.draft, bad = D.kids.findIndex((k) => monthsOld(k) == null);
    if (bad >= 0) { D.i = bad; ui.step = 0; drawSetup(); readStep(); return; }
    fam = { kids: D.kids, active: D.kids[D.i].id, city: D.city, langs: D.langs }; save("mt_family", fam);
    const ids = D.kids.map((k) => k.id); // дела удалённого ребёнка убираем из плана
    planner.own = planner.own.filter((x) => x.who === "all" || x.who === "mom" || ids.includes(x.who)); ui.who = "all"; savePlan();
    applyFamily(); endSetup(); api.render();
  }

  const ACT = {
    setup: () => startSetup(),
    addKid: () => startSetup(true),
    kid: (id) => { fam.active = id; save("mt_family", fam); ui.stage = null; api.render(); },
    setKid: (i) => { if (readStep()) { ui.draft.i = +i; drawSetup(); } },
    setAdd: () => { if (readStep()) { ui.draft.kids.push(blank()); ui.draft.i = ui.draft.kids.length - 1; drawSetup(); } },
    setDel: () => { ui.draft.kids.splice(ui.draft.i, 1); ui.draft.i = 0; drawSetup(); },
    setCity: () => { if (readStep()) { ui.step = 1; drawSetup(); } },
    plan: () => planSheet(),
    swap: (id) => { const t = planText(); planner.shift[id] = (planner.shift[id] || 0) + 1; done.ids = done.ids.filter((x) => x !== id); save("mt_done", done); savePlan(); api.render(); planSheet(t); },
    drop: (id) => { const t = planText(); if (planner.own.some((x) => x.id === id)) planner.own = planner.own.filter((x) => x.id !== id); else planner.off.push(id); savePlan(); api.render(); planSheet(t); },
    undrop: () => { const t = planText(); planner.off = []; savePlan(); api.render(); planSheet(t); },
    idea: (x) => { if (x === "Время для себя") ui.who = "mom"; planSheet(x); },
    who: (v) => { ui.who = v; planSheet(planText()); },
    daily: () => { ui.daily = !ui.daily; planSheet(planText()); },
    addOwn: () => {
      const text = planText().trim();
      if (!text) { document.getElementById("p-text").focus(); return; }
      planner.own.push({ id: "o" + Date.now().toString(36), text, who: ui.who, daily: ui.daily });
      ui.daily = false; ui.who = "all"; savePlan(); api.render(); planSheet();
    },
    setBack: () => { ui.step--; drawSetup(); },
    setSkip: () => { if (!fam) { fam = { kids: [], active: "", city: "", langs: [] }; save("mt_family", fam); } endSetup(); api.render(); },
    setNext: () => {
      if (ui.step === 0 && !readStep()) return;
      if (ui.step < 2 && !(kids().length && !ui.step)) { ui.step++; drawSetup(); return; }
      finish();
    },
    city: (v) => { ui.draft.city = v; drawSetup(); },
    lang: (v) => { const l = ui.draft.langs; ui.draft.langs = l.includes(v) ? l.filter((x) => x !== v) : l.concat(v); drawSetup(); },
    colder: () => { ui.weather = Math.max(0, ui.weather - 1); api.render(); },
    warmer: () => { ui.weather = Math.min(3, ui.weather + 1); api.render(); },
    check: (id) => { done.ids = done.ids.includes(id) ? done.ids.filter((x) => x !== id) : done.ids.concat(id); save("mt_done", done); api.render(); },
    dress: () => { const t = dressTip(); openSheet(`<h2>${api.esc(t.title)}</h2><p>${api.esc(t.text)}</p>${all("Одежда по погоде", "Все советы по одежде")}`); },
    todo: (a) => { const [id, i] = a.split(":"); ui.focus = kidById(id); const x = todos(stages()[stageNow(ui.focus)])[i]; openSheet(`<h2>${api.esc(x.short)}</h2><p>${api.esc(x.text)}</p>${careful}<button class="h-btn wide" data-act="stageMore">Что ещё в этом возрасте</button>`); },
    game: (a) => { const [id, i] = a.split(":"), g = games(kidById(id)), t = g[i]; openSheet(`${playArt}<h2>${api.esc(t.title)}</h2><p>${api.esc(t.text)}</p>${g.length > 1 ? `<button class="h-btn wide" data-act="game" data-arg="${id}:${(+i + 1) % g.length}">Другая игра</button>` : ""}`); },
    stage: () => { ui.stage = null; ui.focus = null; stageSheet(); },
    stageMore: () => { ui.stage = null; stageSheet(); },
    stagePrev: () => { ui.stage = (ui.stage == null ? stageNow(ui.focus || kid()) : ui.stage) - 1; stageSheet(); },
    stageNext: () => { ui.stage = (ui.stage == null ? stageNow(ui.focus || kid()) : ui.stage) + 1; stageSheet(); },
    buy: buySheet,
    buySide: (k) => { ui.buy = k; buySheet(); api.render(); },
    advice: () => { const t = advice()[0]; openSheet(`<h2>${api.esc(t.title)}</h2><p>${api.esc(t.text)}</p><p class="h-by"><b>${api.esc(t.author)}</b>${t.authorRole ? ", " + api.esc(t.authorRole) : ""}</p><button class="h-btn wide" data-go="specialists">Все специалисты</button>`); },
    close: () => sheet.close()
  };
  document.addEventListener("input", (ev) => {
    const err = ev.target.closest("#setup") && document.querySelector(".set-err");
    if (err) err.textContent = "";
  });
  document.addEventListener("click", (ev) => {
    const go = ev.target.closest("[data-go]");
    if (go) { if (sheet && sheet.open) sheet.close(); api.go(go.dataset.go); return; }
    const b = ev.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const { act, arg } = b.dataset;
    ACT[act](arg);
    if (!b.isConnected) { // после перерисовки возвращаем фокус на ту же кнопку
      const again = document.querySelector(`[data-act="${act}"]${arg != null ? `[data-arg="${CSS.escape(arg)}"]` : ""}`);
      if (again && !act.startsWith("set")) again.focus({ preventScroll: true });
    }
  });
})();
