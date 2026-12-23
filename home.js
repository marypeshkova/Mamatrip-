// Главная и знакомство: приложение подстраивается под ребёнка.
// Ответы хранятся только в телефоне мамы (localStorage) и никуда не отправляются.
(function () {
  "use strict";

  // Погода: диапазоны совпадают с колонками «Температура от / до» в таблице «Советы».
  const WEATHER = [
    { key: "frost", label: "−20…−10°", lo: -20, hi: -10 },
    { key: "winter", label: "−10…0°", lo: -10, hi: 0 },
    { key: "slush", label: "0…+5°", lo: 0, hi: 5 },
    { key: "mild", label: "+5…+12°", lo: 5, hi: 12 },
    { key: "warm", label: "выше +12°", lo: 12, hi: 20 }
  ];
  const STEADY = 3; // если погода похожа дольше стольких дней, карточка становится маленькой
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
  // План мамы. own: { id, text, who: all | mom | id ребёнка, daily, date, time, ref, note, url }. shift — «другая идея» на сегодня.
  const planner = Object.assign({ own: [], shift: {}, day: todayKey }, read("mt_plan", {}));
  delete planner.off;
  if (planner.day !== todayKey) { // новый день: остаются ежедневные дела и то, что запланировано вперёд
    const iso = `${now.getFullYear()}-${String(month + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    planner.day = todayKey; planner.shift = {}; planner.own = planner.own.filter((x) => x.daily || (x.date && x.date >= iso));
  }
  const savePlan = () => save("mt_plan", planner);
  // Погода по геопозиции: запоминаем только ближайший город, сами координаты никуда не пишем и не отправляем.
  const geo = Object.assign({ on: false, place: "" }, read("mt_geo", {}));

  const ui = {
    buy: month >= 5 && month <= 10 ? "cold" : "warm", shelf: "all", wide: false, geoText: "",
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
    mild: { suit: "#5b45e0", dark: "#4331b5", hat: "#ff5a36", mitt: "#f3b58f", boot: "#ffffff", legs: "#17161d" },
    warm: { suit: "#e3f56b", dark: "#bfd13f", hat: "#5b45e0", mitt: "#f3b58f", boot: "#ffffff", legs: "#5b45e0" }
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
      ${kind === "mild" || kind === "warm" ? "" : `<circle cx="85" cy="14" r="9" fill="#fff"/>`}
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

  function sky(rain, dry) {
    const pts = [[6, 40, 9], [30, 30, 5], [46, 62, 12], [62, 20, 6], [90, 34, 11], [95, 74, 6], [22, 86, 7], [54, 92, 5]];
    return `<div class="sky" aria-hidden="true"><b></b>${dry ? "" : pts.map(([x, y, r]) =>
      rain ? `<i class="drop" style="left:${x}%;top:${y}%"></i>` : `<i style="left:${x}%;top:${y}%;width:${r}px;height:${r}px"></i>`).join("")}</div>`;
  }
  // Рисунок вместо фотографии: выбираем по смыслу названия, чтобы обложка была не случайной.
  const K = "#17161d", R = "#ff5a36", V = "#5b45e0", L = "#e3f56b", W = "#ffffff";
  const MOTIFS = [
    [/vauva|taaper|baby|perhe|малыш|погремуш|мам с/i, "lilac", `<circle cx="54" cy="58" r="36" fill="${W}"/><path d="M36 30q18-26 36-2" fill="none" stroke="${R}" stroke-width="9" stroke-linecap="round"/><circle cx="42" cy="56" r="4.5" fill="${K}"/><circle cx="66" cy="56" r="4.5" fill="${K}"/><path d="M42 70q12 12 24 0" fill="none" stroke="${K}" stroke-width="5" stroke-linecap="round"/>`],
    [/laulu|musiik|music|musik|soin|muskari|музык|песн/i, "lime", `<path d="M44 76V24l44-10v52" fill="none" stroke="${K}" stroke-width="8" stroke-linejoin="round"/><circle cx="32" cy="78" r="16" fill="${R}"/><circle cx="76" cy="68" r="16" fill="${V}"/>`],
    [/askart|craft|kädent|paja|maala|taide|taite|art\b|творч|мастер|рисов/i, "coral", `<path d="M18 86l8-26 44-44 18 18-44 44z" fill="${L}"/><path d="M58 28l18 18 12-12-18-18z" fill="${K}"/><path d="M18 86l8-26 18 18z" fill="${W}"/>`],
    [/satu|story|kirja|luku|lue|reading|книг|сказ|почита/i, "lilac", `<path d="M52 30Q34 16 10 22v58q24-6 42 8z" fill="${W}"/><path d="M52 30q18-14 42-8v58q-24-6-42 8z" fill="${R}"/><path d="M22 38q10-1 18 4M22 52q10-1 18 4" stroke="${K}" stroke-width="5" stroke-linecap="round" fill="none"/>`],
    [/joulu|tontt|christmas|sleigh|winter|talvi|lumi|рождест|новый год|сан[киях]|снег|зим|ледянк/i, "lilac", `<path d="M52 8l26 32H26z" fill="${V}"/><path d="M52 28l34 42H18z" fill="${K}"/><path d="M45 70h14v20H45z" fill="${R}"/><circle cx="16" cy="20" r="5" fill="${W}"/><circle cx="90" cy="30" r="7" fill="${W}"/>`],
    [/elokuv|leffa|film|movie|кино/i, "coral", `<rect x="10" y="22" width="84" height="60" rx="12" fill="${K}"/><path d="M42 38l26 14-26 14z" fill="${L}"/>`],
    [/näyttely|exhib|museum|museo|выстав|музе/i, "lime", `<path d="M52 12l42 26H10z" fill="${V}"/><path d="M18 44h12v36H18zM46 44h12v36H46zM74 44h12v36H74z" fill="${K}"/><path d="M10 80h84v10H10z" fill="${R}"/>`],
    [/tanss|jumppa|liik|temp|dance|sport|спорт|танц|мяч|бассейн/i, "lime", `<circle cx="52" cy="52" r="38" fill="${R}"/><path d="M20 32q32 14 34 58M84 32Q52 46 50 90" fill="none" stroke="${K}" stroke-width="6"/>`],
    [/лото|мемори|настольн|игра на/i, "lilac", `<rect x="12" y="26" width="54" height="54" rx="14" fill="${W}"/><g fill="${K}"><circle cx="27" cy="41" r="5.5"/><circle cx="51" cy="65" r="5.5"/><circle cx="39" cy="53" r="5.5"/></g><path d="M80 34a11 11 0 1 1 .1 0zM68 80q0-40 12-40t12 40z" fill="${R}"/>`],
    [/сортер|пирамид/i, "coral", `<rect x="14" y="72" width="76" height="18" rx="9" fill="${K}"/><rect x="22" y="52" width="60" height="18" rx="9" fill="${L}"/><rect x="30" y="32" width="44" height="18" rx="9" fill="${V}"/><circle cx="52" cy="20" r="10" fill="${W}"/>`],
    [/партн[её]р/i, "lilac", `<path d="M20 38h64l6 52H14z" fill="${R}"/><path d="M36 46V32a16 16 0 0 1 32 0v14" fill="none" stroke="${K}" stroke-width="7" stroke-linecap="round"/>`],
    [/сапог|обув|ботин/i, "lilac", `<path d="M36 12h30v44q24 4 24 28H36z" fill="${R}"/><path d="M32 78h60v12H32z" fill="${K}"/><path d="M36 12h30v10H36z" fill="${L}"/>`],
    [/шапк|вареж/i, "lime", `<path d="M18 62a34 36 0 0 1 68 0z" fill="${V}"/><rect x="12" y="58" width="80" height="20" rx="10" fill="${W}"/><circle cx="52" cy="20" r="11" fill="${R}"/>`],
    [/комбинез|комплект|куртк|брюк|одежд|плед/i, "coral", `<path d="M34 16h36l22 26-12 12-10-10v46H56V66h-8v24H34V44L24 54 12 42z" fill="${L}"/><path d="M52 18v44" stroke="${K}" stroke-width="5"/>`]
  ];
  const BLOCKS = `<path d="M12 50h38v38H12z" fill="${R}"/><path d="M54 50h38v38H54z" fill="${K}"/><path d="M30 46a22 22 0 0 1 44 0z" fill="${V}"/>`;
  function motif(text) {
    const m = MOTIFS.find((x) => x[0].test(text)) || [0, "lime", BLOCKS];
    return { color: m[1], svg: `<svg class="motif" viewBox="0 0 104 104" aria-hidden="true">${m[2]}</svg>` };
  }
  // Обложка: настоящая фотография, а если её нет, рисунок по теме.
  function cover(x, text, inner, cls) {
    const m = motif(text), ok = /^data\/img\/[\w.-]+$/.test(x.img || "");
    return `<div class="${cls} ${ok ? "photo" : m.color}">${ok ? `<img src="${x.img}" alt="" loading="lazy">` : m.svg}${inner || ""}${ok && (x.photo || "").length > 2 ? `<cite>${api.esc(x.photo)}</cite>` : ""}</div>`;
  }
  window.homeCover = cover;

  const ICON = {
    check: "M5 12.5l4.5 4.5L19 7.5", minus: "M6 12h12", plus: "M6 12h12M12 6v12", close: "M6 6l12 12M18 6L6 18",
    pin: "M12 21s7-6.3 7-11.5a7 7 0 0 0-14 0C5 14.7 12 21 12 21zM12 7.4a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z", down: "M6 9l6 6 6-6",
    prev: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7"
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
  // ---------- погода ----------
  const EDGES = [-10, 0, 5, 12];
  // Границу переходим с запасом, иначе около нуля совет прыгал бы каждый день.
  function band(f, prev) {
    const raw = EDGES.filter((e) => f >= e).length;
    return prev != null && Math.abs(raw - prev) === 1 && Math.abs(f - EDGES[Math.min(raw, prev)]) < 1.5 ? prev : raw;
  }
  const deg = (t) => (t > 0 ? "+" : t < 0 ? "−" : "") + Math.abs(Math.round(t)) + "°";
  function skyWord(s) {
    return /thunder/.test(s) ? "гроза" : /sleet/.test(s) ? "мокрый снег" : /snow/.test(s) ? "снег" : /rain/.test(s) ? "дождь" : /fog/.test(s) ? "туман"
      : /^cloudy/.test(s) ? "пасмурно" : /partlycloudy/.test(s) ? "облачно" : s ? "ясно" : "";
  }
  const points = () => (api.state.weather || {}).points || [];
  function weatherPoint() {
    const all = points(), city = fam && fam.city;
    return (geo.on && all.find((p) => p.name === geo.place)) || all.find((p) => p.city && p.city === city) || all[0] || null;
  }
  function weather() {
    const p = weatherPoint(), today = api.dayKey(Date.now()), guess = [0, 1, 11].includes(month) ? 1 : [2, 3, 9, 10].includes(month) ? 2 : month === 4 || month === 8 ? 3 : 4;
    const i = p ? p.days.findIndex((d) => d.d === today) : -1;
    if (i < 0) return { place: p ? p.name : "", band: guess, known: false, same: 1 };
    let prev = null;
    const days = p.days.map((d) => { prev = band(d.f, prev); return { ...d, band: prev, key: `${prev}${prev > 2 && d.wet ? "w" : ""}` }; });
    const t0 = Date.now(), h = p.hours.find((x) => { const t = Date.parse(x.h); return t <= t0 && t > t0 - 36e5; }) || { t: days[i].t, f: days[i].f, s: "" };
    let same = 1;
    while (i - same >= 0 && days[i - same].key === days[i].key) same++;
    const next = days.slice(i + 1, i + 7).find((d) => d.band !== days[i].band && Math.abs(d.t - days[i].t) >= 2);
    return { place: p.name, band: days[i].band, known: true, now: h, word: skyWord(h.s), rain: /rain|sleet|thunder/.test(h.s), snow: /snow/.test(h.s), same, next, up: next && next.t > days[i].t };
  }
  function nextText(w) {
    if (!w.next) return "";
    const noon = new Date(w.next.d + "T12:00:00Z"), tomorrow = w.next.d === api.dayKey(Date.now() + 864e5);
    const day = tomorrow ? "Завтра" : ["В воскресенье", "В понедельник", "Во вторник", "В среду", "В четверг", "В пятницу", "В субботу"][noon.getUTCDay()];
    return `${day} ${w.up ? "теплее" : "холоднее"}, ${deg(w.next.t)}`;
  }

  // Геопозиция: сначала способ Telegram, в обычном браузере встроенный.
  function position(ok, fail) {
    const lm = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.LocationManager;
    const web = () => (navigator.geolocation ? navigator.geolocation.getCurrentPosition((x) => ok(x.coords.latitude, x.coords.longitude), fail, { timeout: 12000, maximumAge: 18e5 }) : fail());
    if (!lm || !window.Telegram.WebApp.isVersionAtLeast("8.0")) { web(); return; }
    const ask = () => (lm.isLocationAvailable ? lm.getLocation((x) => (x ? ok(x.latitude, x.longitude) : fail())) : web());
    if (lm.isInited) ask(); else lm.init(ask);
  }
  function nearest(lat, lon, list) {
    const far = (p) => Math.hypot((p.lat - lat) * 111, (p.lon - lon) * 111 * Math.cos(lat * Math.PI / 180));
    return list.map((p) => ({ p, km: far(p) })).sort((a, b) => a.km - b.km)[0];
  }
  function locate(then) {
    const say = (text) => { ui.geoText = text; then(null); };
    say("Определяем…");
    position((lat, lon) => {
      const n = nearest(lat, lon, points());
      if (!n || n.km > 120) { say("Рядом нет города с прогнозом"); return; }
      geo.on = true; geo.place = n.p.name; save("mt_geo", geo);
      ui.geoText = ""; then(nearest(lat, lon, points().filter((p) => p.city)));
    }, () => say("Нет доступа к геопозиции"));
  }

  function dressTip() {
    const w = WEATHER[weather().band], known = monthsOld(kid()) != null;
    return own().filter((t) => t.topic === "Одежда по погоде" && t.tMin != null && t.tMax != null && t.tMin <= w.lo && t.tMax >= w.hi)
      .sort((a, b) => (known ? span(a) - span(b) : span(b) - span(a)))[0];
  }
  const stages = () => (api.state.data.tips || []).filter((t) => t.topic === "Развитие" && t.todo && t.ageMinM != null && !t.ad)
    .sort((a, b) => a.ageMinM - b.ageMinM);
  function stageNow(k = kid()) {
    const n = monthsOld(k), list = stages();
    return n == null || !list.length ? -1 : Math.max(0, list.reduce((k, t, i) => (t.ageMinM <= n ? i : k), 0));
  }
  const forWeather = (t) => { const w = WEATHER[weather().band]; return (t.tMin == null || t.tMin <= w.lo) && (t.tMax == null || t.tMax >= w.hi); };
  const games = (k) => own(k).filter((t) => t.topic === "Игры и занятия" && forWeather(t));
  // «На прогулке»: занятие, которое подходит и к погоде, и всем детям сразу (или хотя бы выбранному).
  function walks() {
    const fit = (k) => own(k).filter((t) => t.topic === "На прогулке" && forWeather(t));
    const every = fit(kid()).filter((t) => kids().every((k) => fit(k).includes(t)));
    return every.length ? every : fit(kid());
  }
  const advice = () => tips().filter((t) => t.author && !t.ad);
  const people = () => (api.state.data.specialists || []).filter((s) => api.cityOk(s) || s.online).sort((a, b) => api.speaks(b) - api.speaks(a));

  // ---------- главная ----------
  const ava = (k) => `<span class="h-ava a${kids().indexOf(k) % 4}">${api.esc(kidName(k)[0].toUpperCase())}</span>`;
  function hero() {
    const { esc } = api, k = kid(), n = monthsOld(k), W = weather(), w = WEATHER[W.band], t = dressTip();
    const who = n == null ? `<button class="h-me" data-act="setup"><span class="h-ava">+</span><span><b>Расскажите о ребёнке</b>подстроим всё под возраст</span></button>`
      : `<div class="h-family"><button class="h-me" data-act="setup" aria-label="Изменить данные: ${esc(kidName(k))}">${ava(k)}<span><b>${esc(kidName(k))}</b>${ageText(n)}</span></button>
        ${kids().filter((x) => x !== k).map((x) => `<button class="h-other" data-act="kid" data-arg="${esc(x.id)}" aria-label="Показать: ${esc(kidName(x))}">${ava(x)}</button>`).join("")}
        <button class="h-other add" data-act="addKid" aria-label="Добавить ребёнка">${icon("plus")}</button></div>`;
    const pram = n != null && n < 12, art = pram ? pramArt() : childArt(w.key);
    const hasDress = (api.state.data.tips || []).some((x) => x.topic === "Одежда по погоде" && x.tMin != null);
    const small = W.known && W.same > STEADY && !ui.wide, soon = nextText(W);
    const facts = [W.known && Math.abs(W.now.f - W.now.t) >= 3 ? `ощущается ${deg(W.now.f)}` : "", W.word].filter(Boolean).join(", ");
    const pin = `<button class="h-pin${geo.on ? " on" : ""}" data-act="locate" aria-label="Погода: ${esc(W.place)}. Определить по геопозиции">${icon("pin")}<span aria-live="polite">${esc(ui.geoText || W.place || "Где вы?")}</span></button>`;
    const temp = W.known ? deg(W.now.t) : w.label;
    if (small) return `<section class="h-hero small ${w.key}">${sky(W.rain, !W.rain && !W.snow)}${who}
      <div class="h-calm"><button class="h-same" data-act="wide" aria-expanded="false"><b>${temp}</b><span><strong>Одеваемся как вчера</strong>${esc(soon || facts || "Погода почти не меняется")}</span>${icon("down")}</button>${pin}</div></section>`;
    const items = t ? (parts(t.short).length ? parts(t.short) : [t.title]).slice(0, 4) : [];
    return `<section class="h-hero ${w.key}">${sky(W.rain, !W.rain && !W.snow)}${who}
      <div class="h-temp"><h1><b>${temp}</b><span>${esc(facts || (W.known ? "сейчас" : "обычно в это время года"))}</span></h1>${pin}</div>
      ${soon ? `<p class="h-soon">${esc(soon)}</p>` : ""}
      ${hasDress ? `<div class="h-look">${t ? `<button class="h-items" data-act="dress">${items.map((x) => `<span>${esc(x)}</span>`).join("")}</button>` : `<p>Для этой погоды совета пока нет</p>`}${art}</div>` : `<div class="h-look"><span></span>${art}</div>`}
    </section>`;
  }

  // ---------- идеи на сегодня и план ----------
  // Идеи предлагает приложение, в план попадает только то, что мама выбрала сама.
  function ideas() {
    const list = [], many = kids().length > 1;
    const at = (key, len) => (dayNo + (planner.shift[key] || 0)) % len;
    const add = (key, who, kind, set, color, svg) => {
      if (!set.length) return;
      const i = at(key, set.length), x = set[i];
      list.push({ id: `${key}:${i}`, key, who, kind, title: x.title, text: x.text, more: set.length > 1, color, svg });
    };
    for (const k of kids()) {
      const s = stages()[stageNow(k)], label = (x) => (many ? `${kidName(k)}, ${x.toLowerCase()}` : x);
      if (s) add(`${k.id}:grow`, k.id, label("Учимся новому"), todos(s).map((x) => ({ title: x.short, text: x.text })), "lilac", `<circle cx="52" cy="28" r="18" fill="${W}"/><path d="M22 92V72a30 24 0 0 1 60 0v20z" fill="${V}"/><path d="M70 52l24-24" stroke="${K}" stroke-width="10" stroke-linecap="round"/>`);
      add(`${k.id}:game`, k.id, label("Поиграть дома"), games(k), "coral", BLOCKS.replace(R, L));
    }
    if (kid()) add("walk", kids().length > 1 ? "all" : kid().id, "На прогулке", walks(), "lime", `<circle cx="78" cy="24" r="14" fill="${R}"/><path d="M4 92l34-56 34 56z" fill="${K}"/><path d="M48 92l24-38 26 38z" fill="${V}"/>`);
    return list;
  }
  const isoDay = () => api.dayKey(Date.now());
  const isToday = (x) => x.daily || !x.date || x.date === isoDay();
  const inPlan = (ref) => planner.own.some((x) => x.ref === ref);
  function toggle(item) {
    if (inPlan(item.ref)) planner.own = planner.own.filter((x) => x.ref !== item.ref);
    else planner.own.push({ id: "o" + Date.now().toString(36), daily: false, ...item });
    savePlan();
  }
  const plusBtn = (act, arg, title, on) => `<button class="h-plus" data-act="${act}" data-arg="${api.esc(arg)}" aria-pressed="${on}" aria-label="${on ? "Убрать из плана" : "В план"}: ${api.esc(title)}">${icon(on ? "check" : "plus")}</button>`;
  window.homePlus = (e) => plusBtn("planEvent", e.id, e.title, inPlan("e:" + e.id));

  function ideasBlock() {
    const { esc } = api, list = ideas();
    if (!list.length) return "";
    return `<section class="h-ideas"><div class="h-head"><h2>Идеи на сегодня</h2></div><ul>${list.map((x) => `<li>
      <button class="h-do" data-act="idea" data-arg="${esc(x.key)}"><i class="h-pic ${x.color}"><svg viewBox="0 0 104 104" aria-hidden="true">${x.svg}</svg></i><span><small>${esc(x.kind)}</small><b>${esc(x.title)}</b></span></button>
      ${plusBtn("planIdea", x.key, x.title, inPlan(x.id))}</li>`).join("")}</ul></section>`;
  }
  function planList() {
    const order = (x) => `${isToday(x) ? "0" : x.date}${x.time || "99"}`;
    return [...planner.own].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0)).map((x) => {
      const k = kids().find((y) => y.id === x.who), today = isToday(x);
      const day = today ? "" : new Date(x.date + "T12:00:00Z").toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });
      return { ...x, today, kind: [day, x.time, x.who === "mom" ? "для мамы" : k && kids().length > 1 ? kidName(k) : "", x.daily ? "каждый день" : ""].filter(Boolean).join(", ") };
    });
  }
  function plan() {
    const { esc } = api, list = planList(), mine = list.filter((x) => x.today), n = mine.filter((x) => done.ids.includes(x.id)).length;
    return `<section class="h-plan"><div class="h-head"><h2>Мой план</h2><button class="more" data-act="plan">${list.length ? "Изменить" : "Добавить"}</button></div>
      ${list.length ? `<ul>${list.map((x) => { const on = done.ids.includes(x.id), text = `${x.kind ? `<small>${esc(x.kind[0].toUpperCase() + x.kind.slice(1))}</small>` : ""}<b>${esc(x.text)}</b>`; return `<li class="${on ? "on" : ""}">
        ${x.note || x.url ? `<button class="h-do" data-act="planItem" data-arg="${esc(x.id)}"><span>${text}</span></button>` : `<div class="h-do"><span>${text}</span></div>`}
        ${x.today ? `<button class="h-check" data-act="check" data-arg="${esc(x.id)}" aria-pressed="${on}" aria-label="Готово: ${esc(x.text)}">${icon("check")}</button>` : ""}</li>`; }).join("")}</ul>
        ${mine.length > 1 ? `<div class="h-bar" role="img" aria-label="Готово ${n} из ${mine.length}"><i style="width:${n / mine.length * 100}%"></i></div>` : ""}`
      : `<p class="h-empty">Нажмите плюс у идеи или события, и оно появится здесь</p>`}</section>`;
  }
  function planSheet(text) {
    const { esc } = api, list = planList();
    const who = [["all", "Все"], ["mom", "Мама"], ...kids().map((k) => [k.id, kidName(k)])];
    openSheet(`<h2>Мой план</h2>
      ${list.length ? `<ul class="p-list">${list.map((x) => `<li><span>${x.kind ? `<small>${esc(x.kind)}</small>` : ""}<b>${esc(x.text)}</b></span>
        <button data-act="drop" data-arg="${esc(x.id)}" aria-label="Убрать: ${esc(x.text)}">${icon("close")}</button></li>`).join("")}</ul>` : ""}
      <h3>Добавить своё</h3>
      <input id="p-text" class="p-text" type="text" maxlength="60" autocomplete="off" aria-label="Что добавить в план" placeholder="Например, бассейн в 17:00" value="${esc(text || "")}">
      <div class="p-chips">${["Дневной сон", "Почитать книгу", "Время для себя"].map((x) => `<button data-act="quick" data-arg="${x}">${x}</button>`).join("")}</div>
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
      <div class="h-scroll">${list.map((e) => {
        const k = dayKey(e.start), when = k === today ? "сегодня" : k === tomorrow ? "завтра" : part(e.start, { weekday: "short" });
        const price = e.free ? "бесплатно" : e.price && e.price.length < 14 ? e.price : e.price ? "платно" : "";
        const inner = `${cover(e, e.title, `<b class="h-date">${part(e.start, { day: "numeric" })}<span>${part(e.start, { day: "numeric", month: "short" }).replace(/^\d+\s*/, "")}</span></b>`, "h-cover")}
          <h3>${esc(e.title)}</h3><p>${[`${when}, ${fmtTime(e.start)}`, price].filter(Boolean).map(esc).join(" · ")}</p>`;
        return `<div class="h-event">${safeUrl(e.url) ? `<a href="${esc(e.url)}" data-ext="1">${inner}</a>` : `<div>${inner}</div>`}${window.homePlus(e)}</div>`;
      }).join("")}</div></section>`;
  }

  // ---------- что купить: вещи к сезону, игры и партнёры ----------
  const SHELF = { all: "Всё", wear: "Одежда", play: "Игры" };
  const shelfOf = (t) => (t.topic === "Игрушки и развивашки" ? "play" : "wear");
  function shelf() {
    const list = tips().filter((t) => (t.topic === "Купить заранее" && (!t.season || BUY[ui.buy].seasons.includes(t.season))) || t.topic === "Игрушки и развивашки")
      .filter((t) => ui.shelf === "all" || shelfOf(t) === ui.shelf);
    const ads = list.filter((t) => t.ad), good = list.filter((t) => !t.ad && t.short), wear = good.filter((t) => shelfOf(t) === "wear"), play = good.filter((t) => shelfOf(t) === "play");
    const mix = [];
    for (let i = 0; i < Math.max(wear.length, play.length); i++) mix.push(...[wear[i], play[i]].filter(Boolean));
    ads.slice(0, 3).forEach((t, i) => mix.splice(1 + i * 3, 0, t)); // реклама стоит вторым номером и дальше через две карточки
    return mix.slice(0, 10);
  }
  function buyBlock() {
    const { esc } = api, list = shelf(), t0 = api.state.data.tips || [];
    if (!list.length && ui.shelf === "all") return "";
    return `<section class="h-buy"><div class="h-head"><h2>Что купить</h2><button class="more" data-go="tips:Купить заранее">Все</button></div>
      <div class="p-chips">${Object.entries(SHELF).map(([k, v]) => `<button data-act="shelf" data-arg="${k}" aria-pressed="${k === ui.shelf}">${v}</button>`).join("")}</div>
      ${list.length ? `<div class="h-scroll">${list.map((t) => `<button class="h-good${t.ad ? " ad" : ""}" data-act="good" data-arg="${t0.indexOf(t)}">${cover(t, `${t.short} ${t.title}`, "", "h-shot")}
        <small>${t.ad ? "Реклама" : shelfOf(t) === "play" ? "Для игр" : t.season ? BUY[ui.buy].label : "Пригодится"}</small><b>${esc(t.ad ? t.title : t.short)}</b></button>`).join("")}</div>` : `<p class="h-empty">Для этого возраста пока ничего нет</p>`}</section>`;
  }

  function tiles() {
    const { esc } = api, s = stages()[stageNow()], a = advice()[0], p = people()[0], out = [];
    if (s) out.push(`<button class="lilac" data-act="stage"><small>Сейчас</small><b>${esc(s.short || s.title)}</b></button>`);
    if (p) out.push(`<button class="ink" data-go="specialists"><small>${api.speaks(p) ? "На вашем языке" : "Специалисты"}</small><b>${esc(p.specialty)}</b>${people().length > 1 ? `<em>и другие рядом</em>` : ""}</button>`);
    if (a) out.push(`<button class="paper" data-act="advice"><small>Советует ${esc(a.authorRole || a.author)}</small><b>${esc(a.short || a.title)}</b></button>`);
    return out.length ? `<section class="h-tiles">${out.join("")}</section>` : "";
  }

  window.renderHome = function () {
    if (!fam && ui.step < 0) startSetup();
    return `<div class="home">${hero()}<div class="h-body">${ideasBlock()}${plan()}${events()}${buyBlock()}${tiles()}${api.cta("suggestPlace", "Предложить место")}</div></div>`;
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
      () => `${cityArt}<h1>Где вы живёте?</h1><button class="set-geo" data-act="setGeo">${icon("pin")}<span aria-live="polite">${ui.geoText || (geo.on ? `Рядом: ${esc(geo.place)}` : "Определить по геопозиции")}</span></button><div class="set-opts">${CITIES.map(([v, l]) => `<button data-act="city" data-arg="${v}" aria-pressed="${d.city === v}">${l}</button>`).join("")}</div>`,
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
  // Если мама уже разрешила геопозицию, при каждом входе тихо уточняем город для погоды.
  window.homeLocate = function () {
    if (!geo.on) return;
    position((lat, lon) => { const n = nearest(lat, lon, points()); if (n && n.km <= 120 && n.p.name !== geo.place) { geo.place = n.p.name; save("mt_geo", geo); if (ui.step < 0) api.render(); } }, () => {});
  };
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
    drop: (id) => { const t = planText(); planner.own = planner.own.filter((x) => x.id !== id); savePlan(); api.render(); planSheet(t); },
    quick: (x) => { if (x === "Время для себя") ui.who = "mom"; planSheet(x); },
    idea: (key) => {
      const x = ideas().find((y) => y.key === key), on = inPlan(x.id);
      openSheet(`<h2>${api.esc(x.title)}</h2><p>${api.esc(x.text)}</p>${key.endsWith("grow") ? careful : ""}<button class="h-btn wide" data-act="planIdea" data-arg="${api.esc(key)}">${on ? "Убрать из плана" : "Добавить в план"}</button>
        ${x.more ? `<button class="p-back" data-act="other" data-arg="${api.esc(key)}">Другая идея</button>` : ""}`);
    },
    other: (key) => { planner.shift[key] = (planner.shift[key] || 0) + 1; savePlan(); api.render(); ACT.idea(key); },
    planIdea: (key) => {
      const x = ideas().find((y) => y.key === key);
      toggle({ ref: x.id, text: x.title, who: x.who, date: isoDay(), note: x.text });
      if (sheet && sheet.open) sheet.close();
      api.render();
    },
    planEvent: (id) => {
      const e = api.state.data.events.find((x) => String(x.id) === id), today = isoDay(), day = api.dayKey(e.start), going = day < today;
      toggle({ ref: "e:" + id, text: e.title.slice(0, 80), who: "all", date: going ? today : day, time: going ? "" : api.fmtTime(e.start), note: [e.place, e.address].filter(Boolean).join(", "), url: api.safeUrl(e.url) });
      api.render();
    },
    planItem: (id) => { const x = planner.own.find((y) => y.id === id); openSheet(`<h2>${api.esc(x.text)}</h2><p>${api.esc(x.note)}</p>${api.safeUrl(x.url) ? `<a class="h-btn wide" href="${api.esc(x.url)}" data-ext="1">Подробнее</a>` : ""}`); },
    wide: () => { ui.wide = true; api.render(); },
    locate: () => locate(() => api.render()),
    setGeo: () => locate((city) => { if (city) ui.draft.city = city.p.city; if (ui.step === 1) drawSetup(); }),
    shelf: (k) => { ui.shelf = k; api.render(); },
    good: (i) => {
      const { esc, safeUrl } = api, t = api.state.data.tips[i];
      openSheet(`${t.ad ? `<span class="tag ad">Реклама</span>` : ""}<h2>${esc(t.title)}</h2><p>${esc(t.text)}</p>${t.example ? `<p class="h-care">Например: ${esc(t.example)}</p>` : ""}
        ${safeUrl(t.url) ? `<a class="h-btn wide" href="${esc(t.url)}" data-ext="1">Посмотреть</a>` : ""}`);
    },
    who: (v) => { ui.who = v; planSheet(planText()); },
    daily: () => { ui.daily = !ui.daily; planSheet(planText()); },
    addOwn: () => {
      const text = planText().trim();
      if (!text) { document.getElementById("p-text").focus(); return; }
      planner.own.push({ id: "o" + Date.now().toString(36), text, who: ui.who, daily: ui.daily, date: isoDay() });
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
    check: (id) => { done.ids = done.ids.includes(id) ? done.ids.filter((x) => x !== id) : done.ids.concat(id); save("mt_done", done); api.render(); },
    dress: () => { const t = dressTip(); openSheet(`<h2>${api.esc(t.title)}</h2><p>${api.esc(t.text)}</p>${all("Одежда по погоде", "Все советы по одежде")}`); },
    stage: () => { ui.stage = null; ui.focus = null; stageSheet(); },
    stagePrev: () => { ui.stage = (ui.stage == null ? stageNow(ui.focus || kid()) : ui.stage) - 1; stageSheet(); },
    stageNext: () => { ui.stage = (ui.stage == null ? stageNow(ui.focus || kid()) : ui.stage) + 1; stageSheet(); },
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
