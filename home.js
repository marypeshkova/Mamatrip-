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
  // Семья: { kids: [{ id, name, y, m, d, due }], active, city, langs }. due: малыша ещё ждут, и дата это срок родов. Старый формат с одним ребёнком переносим.
  let fam = read("mt_family", null);
  if (!fam) {
    const old = read("mt_child", null);
    if (old) fam = { kids: old.y ? [{ id: "k1", name: old.name || "", y: old.y, m: old.m, d: old.d }] : [], active: "k1", city: old.city || "", langs: old.langs || [] };
  }
  const kids = () => (fam && fam.kids) || [];
  const kid = () => kids().find((k) => k.id === fam.active) || kids()[0] || null;
  const kidName = (k) => k.name || (k.due ? "Малыш" : kids().length > 1 ? `Ребёнок ${kids().indexOf(k) + 1}` : "Ваш ребёнок");
  const done = read("mt_done", {});
  if (done.day !== todayKey) { done.day = todayKey; done.ids = []; }
  // План мамы. own: { id, text, who: all | mom | id ребёнка, daily, date, slot: am | day | eve, time, ref, note, url }. shift — «другая идея».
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
    buy: month >= 5 && month <= 10 ? "cold" : "warm", wide: false, geoText: "",
    day: "", form: null, step: -1, draft: null
  };
  const seen = read("mt_seen", {}); // просмотренные сегодня сторис
  if (seen.day !== todayKey) { seen.day = todayKey; seen.ids = []; }

  // ---------- возраст ----------
  function monthsOld(c) {
    if (!c || !c.y || c.due) return null;
    const n = (now.getFullYear() - c.y) * 12 + month + 1 - c.m - (now.getDate() < c.d ? 1 : 0);
    return n >= 0 && n < 156 ? n : null;
  }
  // ---------- беременность ----------
  // Срок считаем как в neuvola: 40 полных недель до предполагаемой даты родов.
  const WAIT = "Жду малыша";
  const dueDay = (k) => Date.UTC(k.y, k.m - 1, k.d) / 864e5;
  const daysLeft = (k) => dueDay(k) - Date.UTC(now.getFullYear(), month, now.getDate()) / 864e5;
  const weekOf = (k) => (k && k.due && k.y ? Math.min(42, Math.max(0, Math.floor((280 - daysLeft(k)) / 7))) : null);
  const plural = (n, one, few, many) => {
    const a = n % 10, b = n % 100;
    return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
  };
  function ageText(n) {
    const y = Math.floor(n / 12), m = n % 12, mt = plural(m, "месяц", "месяца", "месяцев");
    return !n ? "меньше месяца" : !y ? mt : plural(y, "год", "года", "лет") + (m && y < 3 ? " " + mt : "");
  }
  const kidAge = (k) => (k.due ? plural(weekOf(k), "неделя", "недели", "недель") : ageText(monthsOld(k)));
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

  function momArt(kind) {
    const o = OUTFIT[kind];
    return `<svg class="art" viewBox="0 0 170 236" aria-hidden="true">
      <ellipse cx="85" cy="226" rx="62" ry="8" fill="#22283c" opacity=".12"/>
      <path d="M60 180h20v34H60zM90 180h20v34H90z" fill="${o.legs || "#17161d"}"/><path d="M52 206h28v18H48q-2-13 4-18zM90 206h28q6 5 4 18H90z" fill="${o.boot}"/>
      <circle cx="85" cy="12" r="13" fill="#17161d"/><path d="M52 50Q50 14 85 14t33 36q2 24-6 34H58q-8-10-6-34z" fill="#17161d"/>
      <path d="M66 82h38q20 5 22 34 12 20 8 44-3 22-12 28H48q-9-6-12-28-4-24 8-44 2-29 22-34z" fill="${o.suit}"/>
      <circle cx="85" cy="144" r="38" fill="#fff" opacity=".2"/>
      <path d="M50 100Q28 124 54 148M120 100q22 24-4 48" fill="none" stroke="${o.dark}" stroke-width="18" stroke-linecap="round"/>
      <circle cx="62" cy="150" r="10" fill="#f3b58f"/><circle cx="108" cy="150" r="10" fill="#f3b58f"/>
      <path d="M85 158s-13-8-13-17a6.5 6.5 0 0 1 13-2 6.5 6.5 0 0 1 13 2c0 9-13 17-13 17z" fill="${o.suit === "#ff5a36" ? "#e3f56b" : R}"/>
      ${face(85, 54, 25)}<path d="M59 50Q62 26 85 26t26 24q-20-2-30-14-6 11-22 14z" fill="#17161d"/>
      ${kind === "frost" || kind === "winter" ? `<path d="M58 80q27 15 54 0l3 12q-30 16-60 0z" fill="#fff"/>` : ""}</svg>`;
  }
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
    [/satu|story|kirja|luku|lue|reading|сказ|почита|библиот/i, "lilac", `<path d="M52 30Q34 16 10 22v58q24-6 42 8z" fill="${W}"/><path d="M52 30q18-14 42-8v58q-24-6-42 8z" fill="${R}"/><path d="M22 38q10-1 18 4M22 52q10-1 18 4" stroke="${K}" stroke-width="5" stroke-linecap="round" fill="none"/>`],
    [/joulu|tontt|christmas|sleigh|winter|talvi|lumi|рождест|новый год|сан[киях]|снег|зим|ледянк/i, "lilac", `<path d="M52 8l26 32H26z" fill="${V}"/><path d="M52 28l34 42H18z" fill="${K}"/><path d="M45 70h14v20H45z" fill="${R}"/><circle cx="16" cy="20" r="5" fill="${W}"/><circle cx="90" cy="30" r="7" fill="${W}"/>`],
    [/elokuv|leffa|film|movie|кино/i, "coral", `<rect x="10" y="22" width="84" height="60" rx="12" fill="${K}"/><path d="M42 38l26 14-26 14z" fill="${L}"/>`],
    [/näyttely|exhib|museum|museo|выстав|музе/i, "lime", `<path d="M52 12l42 26H10z" fill="${V}"/><path d="M18 44h12v36H18zM46 44h12v36H46zM74 44h12v36H74z" fill="${K}"/><path d="M10 80h84v10H10z" fill="${R}"/>`],
    [/tanss|jumppa|liik|temp|dance|sport|спорт|танц|мяч|бассейн/i, "lime", `<circle cx="52" cy="52" r="38" fill="${R}"/><path d="M20 32q32 14 34 58M84 32Q52 46 50 90" fill="none" stroke="${K}" stroke-width="6"/>`],
    [/лото|мемори|настольн|игра на/i, "lilac", `<rect x="12" y="26" width="54" height="54" rx="14" fill="${W}"/><g fill="${K}"><circle cx="27" cy="41" r="5.5"/><circle cx="51" cy="65" r="5.5"/><circle cx="39" cy="53" r="5.5"/></g><path d="M80 34a11 11 0 1 1 .1 0zM68 80q0-40 12-40t12 40z" fill="${R}"/>`],
    [/сортер|пирамид/i, "coral", `<rect x="14" y="72" width="76" height="18" rx="9" fill="${K}"/><rect x="22" y="52" width="60" height="18" rx="9" fill="${L}"/><rect x="30" y="32" width="44" height="18" rx="9" fill="${V}"/><circle cx="52" cy="20" r="10" fill="${W}"/>`],
    [/игров|leikkip|площадк/i, "lime", `<path d="M20 90V26M20 26h22v20M42 40q10 40 48 46" fill="none" stroke="${K}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><path d="M48 46q12 30 42 34" fill="none" stroke="${R}" stroke-width="9" stroke-linecap="round"/><circle cx="72" cy="28" r="13" fill="${V}"/>`],
    [/партн[её]р|торгов/i, "lilac", `<path d="M20 38h64l6 52H14z" fill="${R}"/><path d="M36 46V32a16 16 0 0 1 32 0v14" fill="none" stroke="${K}" stroke-width="7" stroke-linecap="round"/>`],
    [/книг|книж/i, "coral", `<path d="M52 30Q34 16 10 22v58q24-6 42 8z" fill="${W}"/><path d="M52 30q18-14 42-8v58q-24-6-42 8z" fill="${L}"/><path d="M22 38q10-1 18 4M22 52q10-1 18 4" stroke="${K}" stroke-width="5" stroke-linecap="round" fill="none"/>`],
    [/рядом|поддерж/i, "lilac", `<circle cx="34" cy="28" r="15" fill="${K}"/><path d="M8 90V70a26 22 0 0 1 52 0v20z" fill="${R}"/><circle cx="74" cy="38" r="13" fill="${K}"/><path d="M52 90V76a22 20 0 0 1 44 0v14z" fill="${L}"/>`],
    [/подготов|первый приём|узи/i, "lime", `<circle cx="52" cy="52" r="42" fill="${W}"/><path d="M52 80S28 65 28 47a12 12 0 0 1 24-4 12 12 0 0 1 24 4c0 18-24 33-24 33z" fill="${R}"/>`],
    [/кормлен/i, "coral", `<path d="M40 8h24v12H40z" fill="${L}"/><rect x="32" y="20" width="40" height="12" rx="6" fill="${K}"/><path d="M30 36h44v44q0 14-14 14H44q-14 0-14-14z" fill="${W}"/><path d="M30 58h44v22q0 14-14 14H44q-14 0-14-14z" fill="${V}"/>`],
    [/звонить|телефон/i, "coral", `<rect x="28" y="8" width="48" height="88" rx="14" fill="${K}"/><rect x="35" y="20" width="34" height="56" rx="5" fill="${L}"/><circle cx="52" cy="86" r="4" fill="${W}"/>`],
    [/kela|пособи|декрет/i, "lime", `<rect x="18" y="12" width="68" height="80" rx="12" fill="${W}"/><path d="M32 34h40M32 50h40M32 66h22" stroke="${K}" stroke-width="7" stroke-linecap="round"/><circle cx="76" cy="78" r="18" fill="${R}"/><path d="M67 78l7 7 12-14" fill="none" stroke="${W}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`],
    [/термос|сумк|дорог[уе]|поездк|рюкзак|самол/i, "lime", `<path d="M36 26V18a16 16 0 0 1 32 0v8" fill="none" stroke="${K}" stroke-width="7"/><rect x="20" y="24" width="64" height="66" rx="20" fill="${V}"/><rect x="32" y="54" width="40" height="26" rx="8" fill="${R}"/><path d="M32 42h40" stroke="${W}" stroke-width="6" stroke-linecap="round"/>`],
    [/безопас|крепл|заглуш|ворот|светоотр/i, "lilac", `<path d="M52 10l36 12v26q0 30-36 46-36-16-36-46V22z" fill="${K}"/><path d="M34 50l13 13 23-25" fill="none" stroke="${L}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`],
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
    out: "M8 16L16.5 7.5M9 7h8v8", prev: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7"
  };
  const icon = (k) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;

  // ---------- данные под ребёнка ----------
  const tips = (k = kid()) => (api.state.data.tips || []).filter((t) => {
    const n = monthsOld(k), w = weekOf(k);
    if (w != null) return t.topic === WAIT ? (t.weekMin || 0) <= w && (t.weekMax == null ? 42 : t.weekMax) >= w : SHELF_TOPICS.includes(t.topic) && !t.ageMinM; // будущей маме: советы срока и вещи с рождения
    if (t.topic === WAIT) return false;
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
    return { place: p.name, days, band: days[i].band, known: true, now: h, word: skyWord(h.s), rain: /rain|sleet|thunder/.test(h.s), snow: /snow/.test(h.s), same, next, up: next && next.t > days[i].t };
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
  const bandOn = (day) => { const w = weather(), d = (w.days || []).find((x) => x.d === day); return d ? d.band : w.band; };
  const forWeather = (t, b) => { const w = WEATHER[b]; return (t.tMin == null || t.tMin <= w.lo) && (t.tMax == null || t.tMax >= w.hi); };
  const games = (k, b = weather().band) => own(k).filter((t) => t.topic === "Игры и занятия" && forWeather(t, b));
  // «На прогулке»: занятие, которое подходит и к погоде, и всем детям сразу (или хотя бы выбранному).
  function walks(b = weather().band) {
    const fit = (k) => own(k).filter((t) => t.topic === "На прогулке" && forWeather(t, b));
    const every = fit(kid()).filter((t) => kids().every((k) => k.due || fit(k).includes(t)));
    return every.length ? every : fit(kid());
  }
  const advice = () => tips().filter((t) => t.author && !t.ad);
  // Пока малыша ждут или ему нет года, на главной первыми стоят те, кто помогает с родами и после них.
  const people = () => {
    const young = kids().some((k) => k.due || (monthsOld(k) != null && monthsOld(k) < 12)) ? 1 : 0;
    return api.people().filter((s) => api.cityOk(s) || s.online).sort((a, b) => young * (api.forBirth(b) - api.forBirth(a)) || api.speaks(b) - api.speaks(a));
  }
  const worry = () => own().filter((t) => t.topic === "Что волнует" && t.todo).sort((a, b) => span(a) - span(b))[0];

  // Заголовок блока. Если есть куда перейти, нажимается весь заголовок со стрелкой.
  const head = (title, go) => `<div class="h-head"><h2>${go ? `<button class="h-link" data-go="${go}">${title}${icon("next")}</button>` : title}</h2></div>`;
  const pic = (x) => `<i class="h-pic ${x.img ? "photo" : x.color}">${x.img ? `<img src="${x.img}" alt="">` : `<svg viewBox="0 0 104 104" aria-hidden="true">${x.svg}</svg>`}</i>`;
  const SUN = `<circle cx="78" cy="24" r="14" fill="${R}"/><path d="M4 92l34-56 34 56z" fill="${K}"/><path d="M48 92l24-38 26 38z" fill="${V}"/>`;
  const GROW = `<circle cx="52" cy="28" r="18" fill="${W}"/><path d="M22 92V72a30 24 0 0 1 60 0v20z" fill="${V}"/><path d="M70 52l24-24" stroke="${K}" stroke-width="10" stroke-linecap="round"/>`;
  const HEART = `<path d="M52 88S14 64 14 38a19 19 0 0 1 38-6 19 19 0 0 1 38 6c0 26-38 50-38 50z" fill="${R}"/><path d="M26 40a9 9 0 0 1 9-9" fill="none" stroke="${W}" stroke-width="6" stroke-linecap="round"/>`;
  const TALK = `<path d="M24 14h56a14 14 0 0 1 14 14v28a14 14 0 0 1-14 14H50L28 90V70h-4a14 14 0 0 1-14-14V28a14 14 0 0 1 14-14z" fill="${W}"/><path d="M28 34h48M28 50h30" stroke="${V}" stroke-width="7" stroke-linecap="round"/>`;
  const COAT = `<path d="M34 16h36l22 26-12 12-10-10v46H34V44L24 54 12 42z" fill="${V}"/><path d="M52 18v70" stroke="${W}" stroke-width="5"/>`;

  // ---------- главная ----------
  const ava = (k) => `<span class="h-ava a${kids().indexOf(k) % 4}">${api.esc(kidName(k)[0].toUpperCase())}</span>`;
  function hero() {
    const { esc } = api, k = kid(), n = monthsOld(k), wk = weekOf(k), W = weather(), w = WEATHER[W.band], t = dressTip();
    const who = n == null && wk == null ? `<button class="h-me" data-act="setup"><span class="h-ava">+</span><span><b>Расскажите о ребёнке</b>подстроим всё под возраст</span></button>`
      : `<div class="h-family"><button class="h-me" data-act="setup" aria-label="Изменить данные: ${esc(kidName(k))}">${ava(k)}<span><b>${esc(k.due && !k.name ? "Ждём малыша" : kidName(k))}</b>${kidAge(k)}</span></button>
        ${kids().filter((x) => x !== k).map((x) => `<button class="h-other" data-act="kid" data-arg="${esc(x.id)}" aria-label="Показать: ${esc(kidName(x))}">${ava(x)}</button>`).join("")}
        <button class="h-other add" data-act="addKid" aria-label="Добавить ребёнка">${icon("plus")}</button></div>`;
    const pram = n != null && n < 12, art = pram ? pramArt() : wk != null ? momArt(w.key) : childArt(w.key);
    const hasDress = (api.state.data.tips || []).some((x) => x.topic === "Одежда по погоде" && x.tMin != null);
    const small = W.known && W.same > STEADY && !ui.wide, soon = nextText(W);
    const facts = [W.known && Math.abs(W.now.f - W.now.t) >= 3 ? `ощущается ${deg(W.now.f)}` : "", W.word].filter(Boolean).join(", ");
    const pin = `<button class="h-pin${geo.on ? " on" : ""}" data-act="locate" aria-label="Погода: ${esc(W.place)}. Определить по геопозиции">${icon("pin")}<span aria-live="polite">${esc(ui.geoText || W.place || "Где вы?")}</span></button>`;
    const temp = W.known ? deg(W.now.t) : w.label;
    if (small) return `<section class="h-hero small ${w.key}">${sky(W.rain, !W.rain && !W.snow)}${who}
      <div class="h-calm"><button class="h-same" data-act="wide" aria-expanded="false"><b>${temp}</b><span><strong>${wk == null ? "Одеваемся как вчера" : "Погода как вчера"}</strong>${esc(soon || facts || (wk == null ? "Погода почти не меняется" : "Без перемен"))}</span>${icon("down")}</button>${pin}</div></section>`;
    if (wk != null) {
      const left = daysLeft(k), now0 = own(k).filter((x) => x.topic === WAIT).slice(0, 2);
      const look = left < 0 || wk >= 39 ? `<div class="h-items"><span>Встреча уже скоро</span><button class="h-born" data-act="born">Малыш родился</button></div>`
        : `<button class="h-items" data-act="${now0.length ? "story" : "setup"}" data-arg="w0"><span>Ещё ${left > 13 ? plural(Math.floor(left / 7), "неделя", "недели", "недель") : plural(left, "день", "дня", "дней")}</span>${now0.map((x) => `<span>${esc(x.short || x.title)}</span>`).join("")}</button>`;
      return `<section class="h-hero ${w.key}">${sky(W.rain, !W.rain && !W.snow)}${who}
      <div class="h-temp"><h1><b>${temp}</b><span>${esc(facts || (W.known ? "сейчас" : "обычно в это время года"))}</span></h1>${pin}</div>
      ${soon ? `<p class="h-soon">${esc(soon)}</p>` : ""}<div class="h-look">${look}${art}</div></section>`;
    }
    const items = t ? (parts(t.short).length ? parts(t.short) : [t.title]).slice(0, 4) : [];
    return `<section class="h-hero ${w.key}">${sky(W.rain, !W.rain && !W.snow)}${who}
      <div class="h-temp"><h1><b>${temp}</b><span>${esc(facts || (W.known ? "сейчас" : "обычно в это время года"))}</span></h1>${pin}</div>
      ${soon ? `<p class="h-soon">${esc(soon)}</p>` : ""}
      ${hasDress ? `<div class="h-look">${t ? `<button class="h-items" data-act="dress">${items.map((x) => `<span>${esc(x)}</span>`).join("")}</button>` : `<p>Для этой погоды совета пока нет</p>`}${art}</div>` : `<div class="h-look"><span></span>${art}</div>`}
    </section>`;
  }

  // ---------- сторис ----------
  const CARE = "Дети развиваются в разном темпе. Если что-то беспокоит, спросите в neuvola.";
  function stories() {
    const k = kid(), out = [], all0 = api.state.data.tips || [];
    const add = (id, label, color, svg, slides) => { if (slides.length) out.push({ id, label, color, svg, slides }); };
    const plain = (over) => (t) => ({ over, title: t.title, text: t.text });
    const planned = (over) => (t) => ({ over, title: t.title, text: t.text, act: "planTip", arg: all0.indexOf(t), label: "Добавить в план" });
    const s = stages()[stageNow(k)], w = worry(), t = dressTip(), a = advice(), W0 = weather();
    if (weekOf(k) != null) {
      const colors = ["coral", "lilac", "lime", "ink"];
      own(k).filter((x) => x.topic === WAIT).slice(0, 7).forEach((x, i) => {
        const steps = [{ over: weeksText(x), title: x.title, text: x.text }, ...todos(x).map((y) => ({ over: "Что делать", title: y.short, text: y.text }))];
        if (x.kind) Object.assign(steps[steps.length - 1], { go: "kind:" + x.kind, label: "Найти специалиста" });
        add("w" + i, x.short || x.title, colors[i % 4], motif(`${x.short} ${x.title}`).svg.replace(/^<svg[^>]*>|<\/svg>$/g, ""), steps);
      });
      return out;
    }
    if (w) add("worry", w.short, "coral", HEART.replace(R, K), worrySlides(w));
    if (s) add("now", `${k.name || "Ребёнок"} сейчас`, "lilac", GROW, [{ over: ageText(monthsOld(k)), title: s.short, text: s.text }, ...todos(s).map((x) => ({ over: "Что делать", title: x.short, text: x.text })), { over: "Важно помнить", title: "У каждого свой темп", text: CARE }]);
    add("dress", "Как одеть", "lime", COAT, [...(t ? [{ over: W0.known ? `Сейчас ${deg(W0.now.t)}` : "По погоде", title: t.title, text: t.text }] : []), ...own(k).filter((x) => x.topic === "Одежда по погоде" && x.tMin == null).map(plain("Полезно знать"))]);
    const turn = (list) => list.map((_, i) => list[(i + dayNo) % list.length]).slice(0, 4);
    add("game", "Во что играть", "ink", BLOCKS.replace(K, W), turn(games(k)).map(planned("Поиграть дома")));
    add("walk", "На прогулке", "air", SUN, turn(walks()).map(planned("На улице")));
    if (a.length) add("advice", `Советует ${a[0].authorRole || a[0].author}`, "lilac", TALK, a.map((x) => ({ over: [x.authorRole, x.author].filter(Boolean).join(", "), title: x.short || x.title, text: x.text, go: "specialists", label: "Все специалисты" })));
    add("toys", "Про игрушки", "lime", BLOCKS, own(k).filter((x) => x.topic === "Игрушки и развивашки" && !x.short).map(plain("Игрушки")));
    return out;
  }
  const worrySlides = (w) => [{ over: "Сейчас волнует", title: w.title, text: w.text }, ...todos(w).map((x, i) => ({ over: `Шаг ${i + 1}`, title: x.short, text: x.text }))];
  const weeksText = (t) => (t.weekMin ? `${t.weekMin}–${t.weekMax || 42}-я неделя` : `до ${t.weekMax}-й недели`);
  // Для вкладки «Советы»: подходит ли совет семье, где ждут малыша, и подпись со сроком.
  window.homeWait = { topic: WAIT, fits: (t) => kids().some((k) => k.due && (t.weekMax == null ? 42 : t.weekMax) >= weekOf(k)), label: weeksText };
  // Важные даты считаем от срока родов. Правила Kela и сроки УЗИ проверены на kela.fi и hel.fi 24.12.2026.
  function dates(k) {
    const at = (n) => new Date((dueDay(k) - n) * 864e5).toISOString().slice(0, 10);
    const two = new Date(Date.UTC(k.y, k.m - 3, 1)), last = new Date(Date.UTC(k.y, k.m - 2, 0)).getUTCDate(); // за два месяца до срока
    two.setUTCDate(Math.min(k.d, last));
    return [["scan1", at(217), "Записаться на первое УЗИ", "Обычно на 9–12-й неделе"], ["scan2", at(140), "Второе УЗИ", "Около 20-й недели, точный день скажут в neuvola"],
      ["kela1", at(126), "Можно подать на пособие Kela", "С 22 полных недель, понадобится справка из neuvola"], ["kela2", two.toISOString().slice(0, 10), "Последний срок для пособия Kela", "Коробка для малыша или 210 €"],
      ["leave", at(35), "Может начаться декрет", "За 14–30 рабочих дней до срока, примерно"], ["bag", at(28), "Собрать сумку в роддом", "Документы, лекарства, вещи для малыша"], ["due", at(0), "Предполагаемая дата родов", ""]]
      .map(([id, date, title, note]) => ({ id, date, title, note })).filter((x) => x.date >= isoDay());
  }
  function datesBlock() {
    const { esc } = api, list = dates(kid()).slice(0, 4);
    if (!list.length) return "";
    return `<section class="h-dates">${head("Важные даты")}${list.map((x) => { const on = inPlan("d:" + x.id), [day, mon] = new Date(x.date + "T12:00:00Z").toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" }).split(" ");
      return `<div class="h-dayrow"><i><b>${day}</b>${esc(mon.replace(".", ""))}</i><span><b>${esc(x.title)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ""}</span><button class="h-add" data-act="planDate" data-arg="${x.id}" aria-pressed="${on}" aria-label="${on ? "В плане, убрать" : "В план"}: ${esc(x.title)}">${icon(on ? "check" : "plus")}</button></div>`; }).join("")}</section>`;
  }
  // Быстрые входы: главные разделы плитками, как в приложениях банков.
  const TILE = {
    play: "M4 20V9l5-5 5 5v2h2.5c2 0 3.5 1.5 3.5 3.5V20h-3v-5a1 1 0 0 0-1-1h-2v6h-3v-5H7v5z", book: "M11 6C9 4.5 6 4 3 4.5V18c3-.5 6 0 8 1.5zM13 6c2-1.5 5-2 8-1.5V18c-3-.5-6 0-8 1.5z",
    museum: "M12 3l9 5v2H3V8zM5 11.5h3V17H5zM10.5 11.5h3V17h-3zM16 11.5h3V17h-3zM3 18.5h18V21H3z", mall: "M8 8V7a4 4 0 0 1 8 0v1h3.5l1 11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2l1-11zm2 0h4V7a2 2 0 0 0-4 0z",
    nanny: "M8.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM17 14a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM2 20v-2a6 6 0 0 1 11.5-2.5A6 6 0 0 0 12.5 20zM14 20a3.5 3.5 0 0 1 7 0z", doctor: "M12 21S3 15.5 3 9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6.5-9 12-9 12zM11 9v2H9v2h2v2h2v-2h2v-2h-2V9z",
    tip: "M12 2.5a7 7 0 0 0-4 12.700V17h8v-1.800a7 7 0 0 0-4-12.700zM9 18.5h6V20a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 9 20z", star: "M12 2.5l2.900 6 6.600.9-4.800 4.600 1.200 6.5L12 17.400l-5.900 3.100 1.200-6.5L2.5 9.400l6.600-.9z"
  };
  function tiles() {
    const born = weekOf(kid()) == null;
    const list = [["play", "Игровые", "places:Игровые"], ["book", "Библиотеки", "places:Библиотеки"], ["museum", "Музеи", "places:Музеи"], ["mall", "Торговые центры", "places:Торговые центры"],
      ["nanny", "Няни", "nannies"], ["doctor", born ? "Помощь маме" : "Роды", "birth"], ["tip", "Советы", "tips"], ["star", "Рекомен\u00adдации", "tips:Рекомендации"]];
    return `<section class="h-tiles" aria-label="Разделы">${list.map(([i, name, go]) => `<button data-go="${go}"><i><svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="${TILE[i]}"/></svg></i><span>${name}</span></button>`).join("")}</section>`;
  }
  function storyRow() {
    const list = stories();
    if (!list.length) return "";
    return `<section class="h-stories" aria-label="Советы"><div class="h-scroll">${list.map((x) => `<button class="h-story ${x.color}${seen.ids.includes(x.id) ? " seen" : ""}" data-act="story" data-arg="${x.id}">
      <svg viewBox="0 0 104 104" aria-hidden="true">${x.svg}</svg><b>${api.esc(x.label)}</b></button>`).join("")}</div></section>`;
  }
  const show = { box: null, list: [], i: 0, n: 0 };
  function openStory(id, only) {
    show.list = only || stories(); show.i = Math.max(0, show.list.findIndex((x) => x.id === id)); show.n = 0;
    if (!show.box) {
      const box = show.box = document.createElement("dialog");
      box.className = "story";
      show.body = box.appendChild(document.createElement("div")); // отдельно, чтобы перерисовка не стирала сообщение «Добавлено»
      box.addEventListener("close", () => { show.body.innerHTML = ""; api.render(); });
      // Листаем сами, когда полоска сверху заполнилась. Пока палец на экране, время стоит.
      box.addEventListener("animationend", (e) => { if (e.target.matches(".st-bars .now b")) stepStory(1); });
      const hold = (on) => () => box.classList.toggle("hold", on);
      box.addEventListener("pointerdown", hold(true));
      ["pointerup", "pointercancel", "pointerleave"].forEach((x) => box.addEventListener(x, hold(false)));
      box.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") stepStory(1); if (e.key === "ArrowLeft") stepStory(-1); });
      let y0 = 0;
      box.addEventListener("touchstart", (e) => { y0 = e.touches[0].clientY; }, { passive: true });
      box.addEventListener("touchend", (e) => { if (e.changedTouches[0].clientY - y0 > 90) box.close(); });
      document.body.appendChild(box);
    }
    drawStory();
    if (!show.box.open) show.box.showModal();
  }
  function stepStory(d) {
    const cur = show.list[show.i];
    if (show.n + d >= 0 && show.n + d < cur.slides.length) show.n += d;
    else if (d > 0 && show.i < show.list.length - 1) { show.i++; show.n = 0; }
    else if (d < 0 && show.i) { show.i--; show.n = 0; }
    else { if (d > 0) show.box.close(); return; }
    drawStory();
  }
  function drawStory() {
    const { esc } = api, x = show.list[show.i], z = x.slides[show.n], sec = Math.round(4 + (z.title.length + z.text.length) / 13);
    if (!seen.ids.includes(x.id)) { seen.ids.push(x.id); save("mt_seen", seen); }
    const added = z.act === "planTip" && inPlan("t:" + z.title);
    show.body.innerHTML = `<div class="st ${x.color}"><div class="st-bars">${x.slides.map((_, i) => `<i class="${i < show.n ? "full" : i === show.n ? "now" : ""}"><b style="animation-duration:${sec}s"></b></i>`).join("")}</div>
      <div class="st-top"><span>${esc(x.label)}</span><button data-act="storyClose" aria-label="Закрыть">${icon("close")}</button></div>
      <button class="st-zone prev" data-act="storyStep" data-arg="-1" aria-label="Назад"></button><button class="st-zone next" data-act="storyStep" data-arg="1" aria-label="Дальше"></button>
      <svg class="st-art" viewBox="0 0 104 104" aria-hidden="true">${x.svg}</svg>
      <div class="st-text" aria-live="polite"><small>${esc(z.over)}</small><h2>${esc(z.title)}</h2><p>${esc(z.text)}</p></div>
      <div class="st-foot">${z.label ? `<button class="h-btn wide" ${z.go ? `data-go="${z.go}"` : `data-act="${z.act}" data-arg="${z.arg}"`}${added ? " disabled" : ""}>${added ? "Уже в плане" : z.label}</button>` : ""}</div></div>`;
  }
  // Главная тема раздела «Советы»: то, что волнует в этом возрасте.
  window.homeFocus = function () {
    const { esc } = api, w = worry(), k = kid();
    if (!k) return `<button class="focus" data-act="setup"><small>Советы под возраст</small><b>Расскажите о ребёнке</b><span class="h-btn">Заполнить</span></button>`;
    if (weekOf(k) != null) {
      const t = own(k).find((x) => x.topic === WAIT);
      return t ? `<button class="focus" data-act="tip" data-arg="${api.state.data.tips.indexOf(t)}"><svg viewBox="0 0 104 104" aria-hidden="true">${HEART}</svg><small>Сейчас важно · ${kidAge(k)}</small><b>${esc(t.title)}</b><span class="h-btn">Что делать</span></button>` : "";
    }
    if (!w) return "";
    return `<button class="focus" data-act="worry"><svg viewBox="0 0 104 104" aria-hidden="true">${HEART}</svg><small>Сейчас волнует · ${esc(k.name || "ребёнок")}, ${ageText(monthsOld(k))}</small><b>${esc(w.title)}</b><span class="h-btn">Что помогает</span></button>`;
  };
  // Строка списка советов: рисунок по теме, заголовок, подробности в шторке.
  const LOOK = { "Одежда по погоде": ["lime", COAT], "Развитие": ["lilac", GROW], "Игры и занятия": ["coral", BLOCKS.replace(R, L)], "На прогулке": ["lime", SUN], "Что волнует": ["ink", HEART], "Игрушки и развивашки": ["lilac", BLOCKS] };
  window.homeTipRow = function (t, i, meta) {
    const l = LOOK[t.topic], m = motif(`${t.short} ${t.title}`), x = l ? { color: l[0], svg: l[1] } : { color: m.color, svg: m.svg.replace(/^<svg[^>]*>|<\/svg>$/g, "") };
    return `<button class="tip-row" data-act="tip" data-arg="${i}">${pic({ ...x, img: /^data\/img\/[\w.-]+$/.test(t.img || "") ? t.img : "" })}<span><b>${api.esc(t.title)}</b><small>${t.ad ? "Реклама" : api.esc(meta)}</small></span>${icon("next")}</button>`;
  };

  // ---------- мой план ----------
  // День делится на утро, день и вечер. Пустую часть приложение предлагает заполнить: событием этого дня или идеей под возраст и погоду.
  const SLOTS = { am: ["Утро", 12], day: ["День", 17], eve: ["Вечер", 24] };
  const isoDay = (n = 0) => api.dayKey(Date.now() + n * 864e5);
  const hourNow = () => Number(api.fmtTime(Date.now()).slice(0, 2));
  const planDay = () => (ui.day && ui.day >= isoDay() ? ui.day : isoDay(hourNow() >= 20 ? 1 : 0));
  const slotAt = (time) => { const h = parseInt(time, 10); return h < 12 ? "am" : h < 17 ? "day" : "eve"; };
  const slotOf = (x) => (x.time ? slotAt(x.time) : SLOTS[x.slot] ? x.slot : "day");
  const onDay = (day) => planner.own.filter((x) => x.daily || (x.date || isoDay()) === day);
  const inPlan = (ref) => planner.own.some((x) => x.ref === ref);
  const dayName = (day, long) => (day === isoDay() ? "сегодня" : day === isoDay(1) ? "завтра"
    : new Date(day + "T12:00:00Z").toLocaleDateString("ru-RU", { weekday: long ? undefined : "short", day: "numeric", month: long ? "long" : undefined, timeZone: "UTC" }));
  const upper = (t) => t[0].toUpperCase() + t.slice(1);
  function put(item) {
    planner.own.push({ id: "o" + Date.now().toString(36), who: "all", daily: false, ...item });
    savePlan();
    toast(`Добавлено на ${dayName(item.date, true)}`, item.date);
  }
  const unplan = (test) => { planner.own = planner.own.filter((x) => !test(x)); savePlan(); };
  let toastTimer = 0;
  function toast(text, day) {
    let box = document.getElementById("toast");
    if (!box) { box = document.createElement("div"); box.id = "toast"; box.setAttribute("role", "status"); }
    (document.querySelector("dialog[open]") || document.body).appendChild(box); // поверх открытой шторки
    box.innerHTML = `<span>${api.esc(text)}</span><button data-act="toPlan" data-arg="${day}">Открыть план</button>`;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => box.remove(), 4500);
  }
  window.homePlus = function (e) {
    const on = inPlan("e:" + e.id);
    return `<button class="h-add" data-act="planEvent" data-arg="${api.esc(e.id)}" aria-pressed="${on}" aria-label="${on ? "В плане, убрать" : "В план"}: ${api.esc(e.title)}">${icon(on ? "check" : "plus")}${on ? "В плане" : "В план"}</button>`;
  };
  const eventItem = (e) => {
    const day = api.dayKey(e.start), going = day < isoDay();
    return { ref: "e:" + e.id, text: e.title.slice(0, 80), date: going ? isoDay() : day, time: going ? "" : api.fmtTime(e.start), note: [e.place, e.address].filter(Boolean).join(", "), url: api.safeUrl(e.url) };
  };

  function candidates(slot, day) {
    const no = Math.round(Date.parse(day + "T00:00:00Z") / 864e5), b = bandOn(day), many = kids().length > 1, k = kids()[no % (kids().length || 1)];
    const taken = (t) => onDay(day).some((x) => x.text === t), list = [], names = new Set();
    for (const e of nearEvents()) {
      if (list.length > 1 || api.dayKey(e.start) !== day || slotAt(api.fmtTime(e.start)) !== slot || taken(e.title) || names.has(e.title)) continue;
      names.add(e.title);
      list.push({ item: eventItem(e), kind: `Событие в ${api.fmtTime(e.start)}`, title: e.title, text: e.description || "", img: e.img, ...(({ color, svg }) => ({ color, svg: svg.replace(/^<svg[^>]*>|<\/svg>$/g, "") }))(motif(e.title)) });
    }
    if (!k) return list;
    const who = many ? `, ${kidName(k)}` : "", s = stages()[stageNow(k)];
    const set = slot === "am" ? walks(b).map((t) => ({ kind: "На прогулке", title: t.title, text: t.text, who: "all", color: "lime", svg: SUN }))
      : slot === "day" ? games(k, b).map((t) => ({ kind: "Поиграть дома" + who, title: t.title, text: t.text, who: k.id, color: "coral", svg: BLOCKS.replace(R, L) }))
      : s ? todos(s).map((t) => ({ kind: "Полезно в этом возрасте" + who, title: t.short, text: t.text, who: k.id, color: "lilac", svg: GROW })) : [];
    if (k.due && slot === "day") set.push(...own(k).filter((t) => t.topic === WAIT).map((t) => ({ kind: "Для будущей мамы", title: t.title, text: t.text, who: "mom", ...(({ color, svg }) => ({ color, svg: svg.replace(/^<svg[^>]*>|<\/svg>$/g, "") }))(motif(`${t.short} ${t.title}`)) })));
    const free = set.filter((x) => !taken(x.title));
    return list.concat(free.map((_, i) => free[(i + no) % free.length]).map((x) => ({ ...x, item: { ref: "t:" + x.title, text: x.title, who: x.who, date: day, slot, note: x.text } })));
  }
  function idea(slot) {
    const day = planDay(), list = candidates(slot, day);
    return list.length ? { ...list[(planner.shift[`${slot}:${day}`] || 0) % list.length], more: list.length > 1 } : null;
  }

  function plan() {
    const { esc } = api, day = planDay(), today = day === isoDay(), hour = hourNow();
    const busy = planner.own.filter((x) => !x.daily && x.date > isoDay(1)).map((x) => x.date);
    const strip = [...new Set([isoDay(0), isoDay(1), ...busy, day])].sort().map((d) => `<button data-act="day" data-arg="${d}" aria-pressed="${d === day}">${upper(dayName(d))}</button>`).join("");
    const rows = Object.entries(SLOTS).map(([slot, [name, end]]) => {
      const mine = onDay(day).filter((x) => slotOf(x) === slot).sort((a, b) => (a.time || "99").localeCompare(b.time || "99")), late = today && hour >= end, x = mine.length || late ? null : idea(slot);
      if (!mine.length && !x) return "";
      return `<div class="pl-slot"><h3>${name}</h3>${mine.map((m) => {
        const on = today && done.ids.includes(m.id), k = kids().find((y) => y.id === m.who);
        const sub = [m.time, m.who === "mom" ? "для мамы" : k && kids().length > 1 ? kidName(k) : "", m.daily ? "каждый день" : "", m.time && m.note ? m.note : ""].filter(Boolean).join(" · ");
        return `<div class="pl-item${on ? " on" : ""}"><button class="h-do" data-act="planItem" data-arg="${esc(m.id)}"><span><b>${esc(m.text)}</b>${sub ? `<small>${esc(upper(sub))}</small>` : ""}</span></button>
          ${today ? `<button class="h-check" data-act="check" data-arg="${esc(m.id)}" aria-pressed="${on}" aria-label="Готово: ${esc(m.text)}">${icon("check")}</button>` : ""}</div>`;
      }).join("")}${x ? `<div class="pl-idea"><button class="h-do" data-act="idea" data-arg="${slot}">${pic(x)}<span><small>${esc(x.kind)}</small><b>${esc(x.title)}</b></span></button><button class="h-add" data-act="planIdea" data-arg="${slot}" aria-label="В план: ${esc(x.title)}">В план</button></div>` : ""}</div>`;
    }).join("");
    return `<section class="h-plan">${head("Мой план")}<div class="h-scroll pl-days p-chips">${strip}</div>
      ${rows || `<p class="h-empty">${today && hour >= 17 ? "На сегодня всё. Загляните в завтра" : "Пока пусто"}</p>`}
      <button class="pl-own" data-act="own">${icon("plus")}Добавить своё</button></section>`;
  }
  // Своё дело: что, когда и для кого.
  function ownSheet() {
    const { esc } = api, f = ui.form, chips = (act, list, cur) => `<div class="p-chips">${list.map(([v, l]) => `<button data-act="${act}" data-arg="${esc(v)}" aria-pressed="${v === cur}">${esc(l)}</button>`).join("")}</div>`;
    openSheet(`<h2>Своё дело</h2>
      <input id="p-text" class="p-text" type="text" maxlength="60" autocomplete="off" aria-label="Что добавить" placeholder="Например, педиатр" value="${esc(f.text)}">
      <div class="p-chips">${["Приём в neuvola", "Кружок", "Встреча с подругой", "Час для себя"].map((x) => `<button data-act="quick" data-arg="${x}">${x}</button>`).join("")}</div>
      <span class="p-label">Когда</span><div class="p-when"><div class="p-chips">${[isoDay(0), isoDay(1)].map((d) => `<button data-act="ownDay" data-arg="${d}" aria-pressed="${d === f.date}">${upper(dayName(d))}</button>`).join("")}</div>
      <label>Другой день<input id="p-date" type="date" min="${isoDay()}" value="${esc(f.date)}"></label>${chips("slot", Object.entries(SLOTS).map(([k, v]) => [k, v[0]]), f.time ? slotAt(f.time) : f.slot)}
      <label>Точное время<input id="p-time" type="time" value="${esc(f.time)}"></label></div>
      <span class="p-label">Для кого</span>${chips("who", [["all", "Все"], ["mom", "Мама"], ...kids().filter((k) => !k.due).map((k) => [k.id, kidName(k)])], f.who)}
      <button class="p-daily" data-act="daily" role="switch" aria-checked="${f.daily}">Повторять каждый день<i></i></button>
      <button class="h-btn wide" data-act="addOwn">Добавить</button>`);
  }
  const readOwn = () => { ui.form.text = document.getElementById("p-text").value; ui.form.time = document.getElementById("p-time").value; ui.form.date = document.getElementById("p-date").value || isoDay(); };

  const nearEvents = () => {
    const { state, cityOk, ageOk, langOk, extraOk, districtOk } = api, t0 = Date.now();
    return (state.data.events || []).filter((e) => new Date(e.start).getTime() >= t0)
      .filter((e) => cityOk(e) && ageOk(e) && langOk(e.langs, { unknownOk: true }) && extraOk(e) && districtOk(e.district))
      .sort((a, b) => new Date(a.start) - new Date(b.start));
  };
  function events() {
    const { esc, safeUrl, fmtTime, dayKey, tz } = api, t0 = Date.now(), names = new Set();
    const list = nearEvents().filter((e) => !e.weekly && !names.has(e.title) && names.add(e.title)).slice(0, 7);
    if (!list.length) return "";
    const part = (d, o) => new Date(d).toLocaleDateString("ru-RU", { ...o, timeZone: tz });
    const today = dayKey(t0), tomorrow = dayKey(t0 + 864e5);
    return `<section>${head("Куда сходить", "events")}
      <div class="h-scroll">${list.map((e) => {
        const k = dayKey(e.start), when = k === today ? "сегодня" : k === tomorrow ? "завтра" : part(e.start, { weekday: "short" });
        const price = e.free ? "бесплатно" : e.price && e.price.length < 14 ? e.price : e.price ? "платно" : "";
        const inner = `${cover(e, e.title, `<b class="h-date">${part(e.start, { day: "numeric" })}<span>${part(e.start, { day: "numeric", month: "short" }).replace(/^\d+\s*/, "")}</span></b>`, "h-cover")}
          <h3>${esc(e.title)}</h3><p>${[`${when}, ${fmtTime(e.start)}`, price].filter(Boolean).map(esc).join(" · ")}</p>`;
        return `<div class="h-event">${safeUrl(e.url) ? `<a href="${esc(e.url)}" data-ext="1">${inner}</a>` : `<div>${inner}</div>`}${window.homePlus(e)}</div>`;
      }).join("")}</div></section>`;
  }

  // ---------- что купить: вещи к сезону, игры и партнёры ----------
  const SHELF_TOPICS = ["Купить заранее", "Игрушки и развивашки"];
  // Тип покупки из колонки «Что это», а если она пустая, понятен по теме совета.
  const goodKind = (t) => t.kind || (t.topic === "Игрушки и развивашки" ? "Игрушки и игры" : "Одежда");
  // Подходит ли совет к сегодняшней погоде: такие в списке стоят первыми.
  window.homeWeatherFits = (t) => t.tMin == null || forWeather(t, weather().band);
  window.homeGoods = { topics: SHELF_TOPICS, kind: goodKind };
  function shelf() {
    const list = tips().filter((t) => SHELF_TOPICS.includes(t.topic) && (!t.season || BUY[ui.buy].seasons.includes(t.season)));
    const ads = list.filter((t) => t.ad), good = list.filter((t) => !t.ad && t.short), mix = [];
    const rows = [...new Set(good.map(goodKind))].map((k) => good.filter((t) => goodKind(t) === k)); // по одному из каждого типа, потом по второму
    for (let i = 0; rows.some((x) => x[i]); i++) mix.push(...rows.map((x) => x[i]).filter(Boolean));
    ads.slice(0, 3).forEach((t, i) => mix.splice(1 + i * 3, 0, t)); // реклама стоит вторым номером и дальше через две карточки
    return mix.slice(0, 7);
  }
  function buyBlock() {
    const { esc } = api, list = shelf(), t0 = api.state.data.tips || [];
    if (!list.length) return "";
    return `<section class="h-buy">${head("Рекомендации", "tips:Рекомендации")}
      <div class="h-scroll">${list.map((t) => `<button class="h-good${t.ad ? " ad" : ""}" data-act="tip" data-arg="${t0.indexOf(t)}">${cover(t, `${t.short} ${t.title}`, "", "h-shot")}
        <small>${t.ad ? "Реклама" : t.season ? BUY[ui.buy].label : goodKind(t)}</small><b>${esc(t.ad ? t.title : t.short)}</b>${api.safeUrl(t.url) ? `<em>${esc(t.example || "Посмотреть")}${icon("out")}</em>` : ""}</button>`).join("")}</div></section>`;
  }

  function experts() {
    const { esc } = api, a = advice()[0], list = people().slice(0, 7);
    if (!a && !list.length) return "";
    return `<section class="h-people">${kid() && kid().due ? head("Роды и восстановление", "birth") : head("Специалисты", "specialists")}
      ${a ? `<button class="h-advice" data-act="story" data-arg="advice"><span class="h-who"><i>${esc(a.author[0])}</i><span><b>${esc(a.author)}</b>${esc(a.authorRole || "")}</span></span><strong>${esc(a.short || a.title)}</strong><em>Прочитать совет</em></button>` : ""}
      ${list.length ? `<div class="h-scroll">${list.map((p) => `<button class="h-person" data-act="person" data-arg="${esc(p.id)}">${api.personFace(p)}<b>${esc(p.specialty)}</b><small>${esc(p.name)}</small><em>${esc(api.personPrice(p))}</em></button>`).join("")}</div>` : ""}</section>`;
  }

  window.renderHome = function () {
    if (!fam && ui.step < 0) startSetup();
    return `<div class="home">${hero()}<div class="h-body">${storyRow()}${weekOf(kid()) != null ? datesBlock() + tiles() + experts() + plan() + events() + buyBlock() : tiles() + plan() + events() + buyBlock() + experts()}${api.cta("suggestPlace", "Предложить место")}</div></div>`;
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
      () => `${D.kids.length > 1 ? "" : `<div class="set-pic">${pramArt()}${d.due ? momArt("winter") : childArt("winter")}</div>`}<h1>${d.due ? "Когда ждёте малыша?" : "Кто у вас растёт?"}</h1>
        ${D.kids.length > 1 ? `<div class="p-chips">${D.kids.map((k, i) => `<button data-act="setKid" data-arg="${i}" aria-pressed="${i === D.i}">${esc(k.name || (k.due ? "Малыш" : `Ребёнок ${i + 1}`))}</button>`).join("")}</div>` : ""}
        <div class="set-kind" role="group" aria-label="Малыш уже родился?"><button data-act="setDue" data-arg="" aria-pressed="${!d.due}">Уже родился</button><button data-act="setDue" data-arg="1" aria-pressed="${Boolean(d.due)}">Жду малыша</button></div>
        <label for="s-name">Имя</label><input id="s-name" type="text" maxlength="20" autocomplete="off" value="${esc(d.name)}" placeholder="Можно не указывать">
        <span class="set-label" id="s-born">${d.due ? "Предполагаемая дата родов" : "Дата рождения"}</span><div class="set-date" role="group" aria-labelledby="s-born">
          <select id="s-d" aria-label="День">${opts(1, 31, d.d, "День")}</select><select id="s-m" aria-label="Месяц">${opts(1, 12, d.m, "Месяц", (v) => MONTHS[v - 1])}</select><select id="s-y" aria-label="Год">${d.due ? opts(now.getFullYear() - (month ? 0 : 1), now.getFullYear() + 1, d.y, "Год") : opts(now.getFullYear(), now.getFullYear() - 12, d.y, "Год")}</select></div>
        <p class="set-err" role="alert"></p>
        <div class="set-more"><button data-act="setAdd">Добавить ещё ребёнка</button>${D.kids.length > 1 || (d.due && edit) ? `<button data-act="setDel">Удалить</button>` : ""}</div>`,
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
    ui.step = -1; ui.draft = null; 
    const box = document.getElementById("setup"); if (box) box.remove();
    document.body.classList.remove("in-setup");
    window.scrollTo(0, 0);
  }
  function readStep() {
    const d = ui.draft.kids[ui.draft.i], val = (id) => document.getElementById(id).value;
    d.name = val("s-name").trim(); ["d", "m", "y"].forEach((k) => { d[k] = Number(val("s-" + k)) || ""; });
    const real = d.y && d.m && d.d && new Date(d.y, d.m - 1, d.d).getDate() === d.d;
    const bad = !d.y || !d.m || !d.d ? "Выберите день, месяц и год" : !real ? "Такой даты нет, проверьте день" : d.due ? (daysLeft(d) > 280 || daysLeft(d) < -21 ? "Проверьте дату: срок родов в ближайшие девять месяцев" : "") : monthsOld(d) == null ? "Проверьте дату: приложение для детей до 12 лет" : "";
    document.querySelector(".set-err").textContent = bad;
    return !bad;
  }
  // Ответы включают фильтры города и возраста во всём приложении.
  function applyFamily() {
    api.setFilter("age", [...new Set(kids().map((k) => (k.due ? 0 : monthsOld(k))).filter((n) => n != null).map(groupFor))]);
    if (fam.city) api.setFilter("city", [fam.city]);
  }
  window.homePosition = position;
  window.homeSheet = (html) => { openSheet(html); return sheet; };
  window.homeLangs = () => (fam && fam.langs) || [];
  window.homeStart = function (a) { api = a; if (kids().length) applyFamily(); };
  // Если мама уже разрешила геопозицию, при каждом входе тихо уточняем город для погоды.
  window.homeLocate = function () {
    if (!geo.on) return;
    position((lat, lon) => { const n = nearest(lat, lon, points()); if (n && n.km <= 120 && n.p.name !== geo.place) { geo.place = n.p.name; save("mt_geo", geo); if (ui.step < 0) api.render(); } }, () => {});
  };
  function finish() {
    const D = ui.draft, bad = D.kids.findIndex((k) => (k.due ? !k.y : monthsOld(k) == null));
    if (bad >= 0) { D.i = bad; ui.step = 0; drawSetup(); readStep(); return; }
    fam = { kids: D.kids, active: D.kids[D.i].id, city: D.city, langs: D.langs }; save("mt_family", fam);
    const ids = D.kids.map((k) => k.id); // дела удалённого ребёнка убираем из плана
    planner.own = planner.own.filter((x) => !x.who || x.who === "all" || x.who === "mom" || ids.includes(x.who)); savePlan();
    applyFamily(); endSetup(); api.render();
  }

  const ACT = {
    setup: () => startSetup(),
    addKid: () => startSetup(true),
    kid: (id) => { fam.active = id; save("mt_family", fam); api.render(); },
    setKid: (i) => { if (readStep()) { ui.draft.i = +i; drawSetup(); } },
    setAdd: () => { if (readStep()) { ui.draft.kids.push(blank()); ui.draft.i = ui.draft.kids.length - 1; drawSetup(); } },
    setDue: (v) => { const d = ui.draft.kids[ui.draft.i]; d.name = document.getElementById("s-name").value.trim(); if (Boolean(d.due) !== Boolean(v)) { d.due = Boolean(v); d.y = d.m = d.d = ""; } drawSetup(); },
    born: () => { startSetup(); ACT.setDue(""); },
    planDate: (id) => {
      const x = dates(kid()).find((y) => y.id === id), ref = "d:" + id;
      if (inPlan(ref)) unplan((y) => y.ref === ref); else put({ ref, text: x.title, who: "mom", date: x.date, slot: "am", note: x.note });
      api.render();
    },
    setDel: () => {
      if (ui.draft.kids.length === 1) { fam = { ...fam, kids: [], active: "" }; save("mt_family", fam); unplan((x) => /^d:/.test(x.ref || "")); applyFamily(); endSetup(); api.render(); return; }
      ui.draft.kids.splice(ui.draft.i, 1); ui.draft.i = 0; drawSetup(); },
    setCity: () => { if (readStep()) { ui.step = 1; drawSetup(); } },
    day: (d) => { ui.day = d; api.render(); },
    toPlan: (d) => {
      ui.day = d;
      document.querySelectorAll("dialog[open]").forEach((x) => x.close());
      const box = document.getElementById("toast"); if (box) box.remove();
      api.go("home"); document.querySelector(".h-plan").scrollIntoView({ block: "start" });
    },
    idea: (slot) => {
      const x = idea(slot);
      openSheet(`<h2>${api.esc(x.title)}</h2>${x.text ? `<p>${api.esc(x.text)}</p>` : ""}${x.item.time ? `<p class="h-care">${api.esc([x.item.time, x.item.note].filter(Boolean).join(", "))}</p>` : ""}
        <button class="h-btn wide" data-act="planIdea" data-arg="${slot}">Добавить в план</button>${x.more ? `<button class="p-back" data-act="other" data-arg="${slot}">Другая идея</button>` : ""}`);
    },
    other: (slot) => { const key = `${slot}:${planDay()}`; planner.shift[key] = (planner.shift[key] || 0) + 1; savePlan(); api.render(); ACT.idea(slot); },
    planIdea: (slot) => { const x = idea(slot); if (sheet && sheet.open) sheet.close(); put(x.item); api.render(); },
    planTip: (i) => { const t = api.state.data.tips[i], day = isoDay(hourNow() >= 20 ? 1 : 0); put({ ref: "t:" + t.title, text: t.title, who: "all", date: day, slot: hourNow() < 12 || hourNow() >= 20 ? "am" : hourNow() < 17 ? "day" : "eve", note: t.text }); drawStory(); },
    planEvent: (id) => {
      const e = api.state.data.events.find((x) => String(x.id) === id);
      if (inPlan("e:" + id)) unplan((x) => x.ref === "e:" + id); else put(eventItem(e));
      api.render();
    },
    planItem: (id) => {
      const { esc, safeUrl } = api, x = planner.own.find((y) => y.id === id);
      openSheet(`<h2>${esc(x.text)}</h2>${x.note ? `<p>${esc(x.note)}</p>` : ""}
        ${x.time ? `<p class="h-care">${esc(upper(x.daily ? "каждый день" : dayName(x.date || isoDay(), true)))}, ${esc(x.time)}</p>` : `<span class="p-label">Когда</span><div class="p-chips">${Object.entries(SLOTS).map(([k, v]) => `<button data-act="move" data-arg="${esc(id)}:${k}" aria-pressed="${slotOf(x) === k}">${v[0]}</button>`).join("")}</div>`}
        ${safeUrl(x.url) ? `<a class="h-btn wide" href="${esc(x.url)}" data-ext="1">Подробнее</a>` : ""}<button class="p-back" data-act="drop" data-arg="${esc(id)}">Убрать из плана</button>`);
    },
    move: (a) => { const [id, slot] = a.split(":"); planner.own.find((x) => x.id === id).slot = slot; savePlan(); api.render(); ACT.planItem(id); },
    drop: (id) => { unplan((x) => x.id === id); sheet.close(); api.render(); },
    own: () => { ui.form = { text: "", date: planDay(), slot: planDay() === isoDay() && hourNow() >= 17 ? "eve" : "day", time: "", who: "all", daily: false }; ownSheet(); },
    quick: (x) => { readOwn(); ui.form.text = x; if (x === "Час для себя") ui.form.who = "mom"; ownSheet(); },
    ownDay: (d) => { readOwn(); ui.form.date = d; ownSheet(); },
    slot: (k) => { readOwn(); ui.form.slot = k; ui.form.time = ""; ownSheet(); },
    story: (id) => openStory(id),
    worry: () => { const w = worry(); openStory("worry", [{ id: "worry", label: "Сейчас волнует", color: "coral", svg: HEART.replace(R, K), slides: worrySlides(w) }]); },
    storyStep: (d) => stepStory(Number(d)),
    storyClose: () => show.box.close(),
    tip: (i) => {
      const { esc, safeUrl } = api, t = api.state.data.tips[i], list = todos(t);
      openSheet(`${t.ad ? `<span class="tag ad">Реклама</span>` : ""}<h2>${esc(t.title)}</h2>${t.author ? `<p class="h-care">Советует ${esc([t.author, t.authorRole].filter(Boolean).join(", "))}</p>` : ""}<p>${esc(t.text)}</p>
        ${list.length ? `<h3>Что делать</h3><ul class="h-todo">${list.map((x) => `<li><b>${esc(x.short)}</b>${esc(x.text)}</li>`).join("")}</ul>` : ""}${t.topic === "Развитие" ? `<p class="h-care">${CARE}</p>` : ""}
        ${t.example ? `<p class="h-care">Например: ${esc(t.example)}</p>` : ""}${t.topic === WAIT ? `<p class="h-care">Совет общий. О своём самочувствии спрашивайте в neuvola.</p>${t.kind ? `<button class="h-btn wide" data-go="kind:${esc(t.kind)}">Найти специалиста</button>` : ""}` : ""}${safeUrl(t.url) ? `<a class="h-btn wide${t.kind && t.topic === WAIT ? " soft" : ""}" href="${esc(t.url)}" data-ext="1"${t.ad ? ` rel="sponsored noopener"` : ""}>${SHELF_TOPICS.includes(t.topic) ? "Перейти к товару" : "Подробнее"}</a>` : ""}`);
    },
    agency: (id) => openSheet(api.agencyPage(id)),
    person: (id) => openSheet(api.personPage(id)),
    wide: () => { ui.wide = true; api.render(); },
    locate: () => locate(() => api.render()),
    setGeo: () => locate((city) => { if (city) ui.draft.city = city.p.city; if (ui.step === 1) drawSetup(); }),
    who: (v) => { readOwn(); ui.form.who = v; ownSheet(); },
    daily: () => { readOwn(); ui.form.daily = !ui.form.daily; ownSheet(); },
    addOwn: () => {
      readOwn();
      const { text, slot, time, who, daily, date } = ui.form;
      if (!text.trim()) { document.getElementById("p-text").focus(); return; }
      sheet.close(); put({ text: text.trim(), slot, time, who, daily, date: date < isoDay() ? isoDay() : date }); api.render();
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
    close: () => sheet.close()
  };
  document.addEventListener("input", (ev) => {
    const err = ev.target.closest("#setup") && document.querySelector(".set-err");
    if (err) err.textContent = "";
  });
  document.addEventListener("click", (ev) => {
    const go = ev.target.closest("[data-go]");
    if (go) { document.querySelectorAll("dialog[open]").forEach((x) => x.close()); api.go(go.dataset.go); return; }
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
