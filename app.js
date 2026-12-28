(function () {
  "use strict";

  const CFG = window.MAMATRIP_CONFIG || {};
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) {
    tg.ready(); tg.expand();
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes(); // иначе прокрутка карты и совета закрывает приложение
    try { tg.setHeaderColor("#e3ebf3"); tg.setBackgroundColor("#f4f5f7"); } catch (e) { /* старая версия Telegram */ }
  }

  const LANG_NAMES = { ru: "русский", en: "английский", fi: "финский", sv: "шведский", uk: "украинский", et: "эстонский" };
  const AGE_GROUPS = { "0-1": [0, 1], "1-3": [1, 3], "3-6": [3, 6], "7-12": [7, 12] };
  const GOODS = "Рекомендации"; // две темы про покупки показываем вместе, внутри выбор по типу
  const TOPICS = ["Жду малыша", "Что волнует", "Одежда по погоде", "Развитие", "Игры и занятия", "На прогулке", GOODS];
  const NANNY = "Няня";
  // Группы и теги раздела. Специальность из таблицы, которой здесь нет, сама встанет в «Для ребёнка».
  const GROUPS = {
    "Для мамы": ["Подготовка к родам", "Восстановление после родов", "Доула", "Акушерка", "Грудное вскармливание", "Физиотерапевт по тазовому дну", "Психолог для мам"],
    "Для ребёнка": ["Логопед", "Психолог", "Педиатр", "Консультант по сну", "Дефектолог", "Физиотерапевт", "Эрготерапевт", "Массажист", "Детский стоматолог", "Репетитор"],
    "Няни": [NANNY]
  };
  const KINDS = Object.values(GROUPS).flat();
  const groupOf = (kind) => Object.keys(GROUPS).find((g) => GROUPS[g].includes(kind)) || "Для ребёнка";

  const state = {
    tab: "home",
    when: "all",
    topic: "",
    good: "",
    map: false,
    picked: [],
    price: "",      // "" | "0" | "10" | "20": бесплатно или не дороже
    cheap: false,
    placeType: "", mom: "",
    room: false,
    saved: new Set(JSON.parse(localStorage.getItem("mt_saved") || "[]")), // места, которые мама сохранила
    limit: 20,     // сколько мест показано в списке
    kinds: new Set(),
    group: "",
    data: null,
    weather: null,
    f: { city: new Set(JSON.parse(localStorage.getItem("mt_city") || "[]")), age: new Set(), lang: new Set(), extra: new Set(), district: "", interpreter: false }
  };

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
  const langList = (codes) => (codes || []).map((c) => LANG_NAMES[c] || c).join(", ");
  const tz = "Europe/Helsinki";
  const fmtDay = (d) => new Date(d).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: tz });
  const fmtTime = (d) => new Date(d).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  const dayKey = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: tz });

  function link(url, text, cls) {
    const u = safeUrl(url);
    if (!u) return "";
    return `<a class="btn ${cls || ""}" href="${esc(u)}" data-ext="1">${esc(text)}</a>`;
  }
  function mapLink(item, cls) {
    const q = item.lat && item.lon ? `${item.lat},${item.lon}` : item.address ? encodeURIComponent(item.address) : "";
    return q ? link(`https://www.google.com/maps/search/?api=1&query=${q}`, "Маршрут", cls) : "";
  }

  // ---------- filters ----------
  function ageOk(item) {
    if (!state.f.age.size) return true;
    const min = item.ageMin == null ? 0 : Number(item.ageMin);
    const max = item.ageMax == null ? 18 : Number(item.ageMax);
    for (const g of state.f.age) {
      const [a, b] = AGE_GROUPS[g];
      if (min <= b && max >= a) return true;
    }
    return false;
  }
  function langOk(langs, opts) {
    if (!state.f.lang.size) return true;
    const all = new Set(langs || []);
    if (opts && opts.unknownOk && all.size === 0) return true;
    for (const l of state.f.lang) if (all.has(l)) return true;
    return !!(opts && opts.interpreter && state.f.interpreter);
  }
  function extraOk(item) {
    const e = state.f.extra;
    if (e.has("indoor") && item.where && item.where !== "indoor" && item.where !== "both") return false;
    if (e.has("outdoor") && item.where && item.where !== "outdoor" && item.where !== "both") return false;
    if (e.has("stroller") && !(item.amenities || []).some((a) => /коляск|lift|лифт/i.test(a))) return false;
    return true;
  }
  // Цена из текста: «12 €», «9–16 €», «€23 / €14». Берём самую большую, чтобы не обещать дешевле, чем на кассе.
  function cost(item) {
    if (item.free) return 0;
    const text = safeUrl(item.price) ? "" : String(item.price || "");
    if (!/€|eur|евро/i.test(text)) return null;
    const list = (text.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => parseFloat(x.replace(",", ".")));
    return list.length ? Math.max(...list) : null;
  }
  function priceOk(item) {
    if (state.price === "") return true;
    const c = cost(item);
    return c != null && c <= Number(state.price);
  }
  const CENTER = { Helsinki: [60.2, 24.96, 16], Espoo: [60.2, 24.7, 16], "Hämeenlinna": [60.99, 24.46, 30] };
  function cityOk(item) {
    if (!state.f.city.size) return true;
    const list = Array.isArray(item.city) ? item.city : item.city ? [item.city] : [];
    // Город не указан: смотрим по координатам, а если и их нет, показываем везде.
    if (!list.length) return !item.lat || [...state.f.city].some((c) => { const [lat, lon, km] = CENTER[c]; return Math.hypot((item.lat - lat) * 111, (item.lon - lon) * 55) < km; });
    return list.some((c) => state.f.city.has(c));
  }
  function districtOk(d) {
    if (!state.f.district) return true;
    const list = Array.isArray(d) ? d : [d];
    return list.includes(state.f.district);
  }

  // ---------- views ----------
  // «Куда сходить»: события и постоянные места в одной вкладке, выбор по дню.
  const WHEN = { all: "Все", today: "Сегодня", tomorrow: "Завтра", weekend: "Выходные" };
  const DAY = 864e5;
  function whenDays() {
    const now = Date.now(), at = (n) => dayKey(now + n * DAY);
    if (state.when === "today") return [at(0)];
    if (state.when === "tomorrow") return [at(1)];
    return weekend();
  }
  function weekend() {
    const now = Date.now(), at = (n) => dayKey(now + n * DAY);
    const wd = new Date(at(0) + "T12:00:00Z").getUTCDay(); // 0 — воскресенье
    return wd === 0 ? [at(0)] : [at(6 - wd), at(7 - wd)];
  }

  // Вид места: в таблице он может быть записан по-фински или в единственном числе.
  const PLACE_TYPES = [["Для мам", /для мам|мамы?$|для малыш/i], ["Торговые центры", /торгов/i], ["Детские магазины", /магазин/i], ["Игровые", /игров/i], ["Библиотеки", /библиот|kirjasto/i], ["Музеи", /музе|museo/i], ["Площадки", /площадк|leikkipuisto/i], ["Бассейны", /бассейн|uimahalli/i], ["Культурные центры", /культур/i]];
  const placeType = (p) => (PLACE_TYPES.find((x) => x[1].test(p.type || "")) || ["Другое"])[0];
  const SAVED = "Сохранённые";
  const isShop = (p) => placeType(p) === "Детские магазины"; // цена входа и комната матери тут ни к чему
  // Студии, массаж и встречи для беременных и мам с малышами. Подробный выбор по колонке «Для мам».
  const forMoms = (p) => placeType(p) === "Для мам";
  const MOM_TAGS = ["беременным", "с малышом", "йога и спорт", "массаж", "встречи", "бассейн"];
  const noRoom = (p) => isShop(p) || forMoms(p);
  const hasRoom = (p) => /^да/i.test(p.room || "");
  function roomTag(p) {
    if (hasRoom(p)) return `<span class="tag good">комната матери и ребёнка${p.room.length > 3 ? ": " + esc(p.room.replace(/^да[\s,:]*/i, "")) : ""}</span>`;
    if (/^нет/i.test(p.room || "")) return '<span class="tag">без комнаты матери и ребёнка</span>';
    return placeType(p) === "Площадки" || noRoom(p) ? "" : '<span class="tag unknown">комната матери и ребёнка: не проверено</span>';
  }
  const priceTag = (x) => (x.free ? '<span class="tag good">бесплатно</span>' : x.price && !safeUrl(x.price) ? `<span class="tag">${esc(x.price)}</span>` : '<span class="tag unknown">цена на сайте</span>');

  // Одно занятие в разные дни показываем одной карточкой: ближайшая дата и сколько ещё.
  function fold(list) {
    const seen = new Map();
    for (const e of list) {
      const k = e.series || e.id;
      if (seen.has(k)) seen.get(k).dates.push(e.start); else seen.set(k, { ...e, dates: [e.start] });
    }
    return [...seen.values()];
  }
  const years = (n) => (n % 10 === 1 && n !== 11 ? "года" : "лет");
  const ageLine = (e) => (e.ageMax != null ? (e.ageMin ? (e.ageMin === e.ageMax ? `с ${e.ageMin} ${years(e.ageMin)}` : `${e.ageMin}–${e.ageMax} ${e.ageMax < 5 ? "года" : "лет"}`) : `до ${e.ageMax} ${years(e.ageMax)}`) : e.ageMin ? `от ${e.ageMin} ${years(e.ageMin)}` : "");
  const shortDay = (d) => new Date(d).toLocaleDateString("ru-RU", { weekday: "short", timeZone: tz });
  const times = (n) => `ещё ${n} ${n % 10 === 1 && n % 100 !== 11 ? "дата" : n % 10 > 1 && n % 10 < 5 && (n % 100 < 11 || n % 100 > 14) ? "даты" : "дат"}`;

  // Погода на день из прогноза: в дождь и сильный холод первыми идут места под крышей.
  function dayWeather(day) {
    const all = (state.weather || {}).points || [], p = all.find((x) => x.city && state.f.city.has(x.city)) || all[0];
    return p && p.days.find((d) => d.d === day);
  }
  const roofFirst = (days) => days.some((d) => { const w = dayWeather(d); return w && (w.wet || w.f <= -10); });
  function weatherLine(days) {
    const parts = days.map((d) => [d, dayWeather(d)]).filter((x) => x[1]).map(([d, w]) => `${shortDay(d + "T12:00:00Z")} ${w.t > 0 ? "+" : w.t < 0 ? "−" : ""}${Math.abs(Math.round(w.t))}°${w.wet ? ", осадки" : ""}`);
    return parts.length ? `<p class="out-note">${esc(parts.join(" · "))}${roofFirst(days) ? ". Сначала то, что под крышей" : ""}</p>` : "";
  }

  // «На выходных»: события субботы и воскресенья, выставки и постоянные места в одной ленте.
  function weekendMix(events, places) {
    const days = weekend(), on = (e) => days.filter((d) => dayKey(e.start) <= d && dayKey(e.end || e.start) >= d);
    const roof = roofFirst(days), dry = (x) => (roof && x.where === "outdoor" ? 1 : 0);
    const list = fold(events.filter((e) => !e.weekly && on(e).length)).map((e) => {
      const going = dayKey(e.start) < days[0], dd = [...new Set(e.dates.map(shortDay))].join(" и ");
      return { x: e, going, title: e.title, line: going ? `до ${new Date(e.end).toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: tz })}` : `${dd}, ${fmtTime(e.start)}` };
    }).sort((a, b) => a.going - b.going || dry(a.x) - dry(b.x));
    const open = days.filter((d) => !HOLIDAYS.some((h) => h[0] === d.slice(5))), types = new Set();
    const spots = !open.length ? [] : places.filter((p) => !noRoom(p) && !/пн.{1,3}пт/i.test(p.hours || "") && placeType(p) !== "Площадки").sort((a, b) => dry(a) - dry(b))
      .filter((p) => !types.has(placeType(p)) && types.add(placeType(p))).slice(0, 4)
      .map((p) => ({ x: p, place: true, title: p.name, line: `${open.map((d) => shortDay(d + "T12:00:00Z")).join(" и ")}, часы на сайте` }));
    const mix = [];
    while (list.length || spots.length) { mix.push(...list.splice(0, 2)); if (spots.length) mix.push(spots.shift()); }
    return mix;
  }
  function weekendCard(m) {
    const x = m.x, inner = `${window.homeCover(x, `${m.title} ${x.type || ""}`, `<b class="out-kind">${m.place ? esc(x.type || "Место") : m.going ? "Идёт сейчас" : "Событие"}</b>`, "h-cover")}
      <h3>${esc(m.title)}</h3><p>${[m.line, x.free ? "бесплатно" : ""].filter(Boolean).map(esc).join(" · ")}</p>`;
    return `<div class="h-event"><button class="open" data-act="${m.place ? "place" : "event"}" data-arg="${esc(x.id)}">${inner}</button>${m.place ? "" : window.homePlus(x)}</div>`;
  }

  // В праздники площадки закрыты, а в городской базе повторы стоят и на эти дни, поэтому их пропускаем.
  // «Каждую неделю рядом»: занятия на площадках, в семейных домах и библиотеках.
  const farText = (n) => (n < 1 ? `${Math.max(100, Math.round(n * 10) * 100)} м` : `${n.toFixed(1).replace(".", ",")} км`);
  const km = (x) => (state.me && x.lat ? Math.hypot((x.lat - state.me[0]) * 111, (x.lon - state.me[1]) * 55) : null);
  function weeklyList(events, days) {
    const list = fold(events.filter((e) => e.weekly && dayKey(e.start) >= dayKey(Date.now()) && !HOLIDAYS.some((h) => h[0] === dayKey(e.start).slice(5) && h[0] !== "12-31") && (!days || days.includes(dayKey(e.start)))));
    return state.me ? list.sort((a, b) => (km(a) ?? 1e4) - (km(b) ?? 1e4)) : list;
  }
  const ON_DAY = { "пн": "по понедельникам", "вт": "по вторникам", "ср": "по средам", "чт": "по четвергам", "пт": "по пятницам", "сб": "по субботам", "вс": "по воскресеньям" };
  function weeklyRow(e) {
    const dd = [...new Set(e.dates.map(shortDay))], far = km(e);
    const next = new Date(e.start).toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: tz });
    const when = e.dates.length > 1 ? `${dd.length === 1 ? ON_DAY[dd[0]] : dd.join(", ")}, ${fmtTime(e.start)}, с ${next}` : `${dd[0]}, ${next}, ${fmtTime(e.start)}`;
    const text = `<b>${esc(e.title)}</b><small>${esc(when)}</small><small>${[e.place, far == null ? e.district : farText(far), ageLine(e)].filter(Boolean).map(esc).join(" · ")}</small>`;
    return `<div class="week-row"><button class="open" data-act="event" data-arg="${esc(e.id)}">${text}</button>${window.homePlus(e)}</div>`;
  }
  function weeklyBlock(list, title, limit) {
    if (!list.length) return "";
    return `<h2 class="out-h">${title}</h2>
      ${state.me ? "" : `<button class="near-me" data-me>${esc(state.meText || "Показать ближайшие ко мне")}</button>`}
      <div class="week">${list.slice(0, limit).map(weeklyRow).join("")}</div>
      ${list.length > limit ? `<button class="show-all" data-when="weekly">Все занятия: ${list.length}</button>` : ""}`;
  }

  function eventCard(e, ongoing) {
    const age = ageLine(e);
    const time = ongoing ? `до ${new Date(e.end).toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: tz })}`
      : fmtTime(e.start) + (e.end && dayKey(e.end) === dayKey(e.start) ? "–" + fmtTime(e.end) : "");
    return `<article class="card event">
        <button class="open" data-act="event" data-arg="${esc(e.id)}"><div class="event-top"><div><h3>${esc(e.title)}</h3>
        <div class="meta">${[time, e.dates && e.dates.length > 1 ? times(e.dates.length - 1) : "", e.place, e.district].filter(Boolean).map(esc).join(" · ")}</div></div>${window.homeCover(e, e.title, "", "event-pic")}</div>
        ${e.description ? `<p class="lead">${esc(e.description)}</p>` : ""}</button>
        <div class="tags">
          ${e.translated === false ? '<span class="tag unknown">без перевода</span>' : ""}
          ${priceTag(e)}
          ${age ? `<span class="tag">${esc(age)}</span>` : ""}${(e.moms || []).length ? '<span class="tag good">можно беременным</span>' : ""}
          ${(e.langs || []).length ? `<span class="tag">язык: ${esc(langList(e.langs))}</span>` : ""}
          ${e.where === "outdoor" ? '<span class="tag">на улице</span>' : e.where === "indoor" ? '<span class="tag">в помещении</span>' : ""}
        </div>
        <div class="actions"><button class="btn" data-act="event" data-arg="${esc(e.id)}">Подробнее</button>${window.homePlus(e)}</div>
      </article>`;
  }
  const street = (p) => String(p.address || "").replace(/,\s*(Helsinki|Espoo|Hämeenlinna)$/, "");
  function placeCard(p) {
    return `<article class="card place">${flag(p)}
        <button class="open" data-act="place" data-arg="${esc(p.id)}"><div class="event-top"><div><h3>${esc(p.name)}</h3>
        <div class="meta">${[km(p) == null ? "" : farText(km(p)), p.type, street(p), p.district].filter(Boolean).map(esc).join(" · ")}${p.hours ? `<br>${esc(p.hours)}` : ""}</div></div>${p.img ? window.homeCover(p, p.type, "", "event-pic") : ""}</div>
        ${p.notes ? `<p class="lead">${esc(p.notes)}</p>` : ""}</button>
        <div class="tags">
          ${isShop(p) ? "" : priceTag(p)}
          ${p.play ? `<span class="tag good">игровая: ${esc(p.play)}</span>` : ""}
          ${roomTag(p)}
          ${(p.moms || []).slice(0, 3).map((a) => `<span class="tag${MOM_TAGS.indexOf(a) < 2 ? " good" : ""}">${esc(a)}</span>`).join("")}${(p.amenities || []).map((a) => `<span class="tag">${esc(a)}</span>`).join("")}
          ${(p.langs || []).length ? `<span class="tag">персонал: ${esc(langList(p.langs))}</span>` : ""}
        </div>
        <div class="actions"><button class="btn" data-act="place" data-arg="${esc(p.id)}">Подробнее</button>${mapLink(p)}</div>
      </article>`;
  }
  const FLAG = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4.500L6 20V5a1 1 0 0 1 1-1z"/></svg>`;
  const flag = (p) => { const on = state.saved.has(String(p.id)); return `<button class="flag" data-act="save" data-arg="${esc(p.id)}" aria-pressed="${on}" aria-label="${on ? "Убрать из сохранённых" : "Сохранить"}: ${esc(p.name)}">${FLAG}</button>`; };
  const saveButton = (p) => { const on = state.saved.has(String(p.id)); return `<button class="btn save" data-act="save" data-arg="${esc(p.id)}" aria-pressed="${on}">${FLAG}${on ? "Сохранено" : "Сохранить"}</button>`; };

  // Страница события и места: всё, что нужно для решения, внутри приложения. Чужой сайт только по отдельной кнопке.
  const factRow = (name, html) => (html ? `<div><dt>${name}</dt><dd>${html}</dd></div>` : "");
  const priceText = (x) => (x.free ? "Бесплатно" : x.price && !safeUrl(x.price) ? esc(x.price) : "Не указана, проверьте на сайте");
  const roof = { outdoor: "На улице", indoor: "В помещении", both: "На улице и в помещении" };
  const photoBy = (x) => (x.img && (x.photo || "").length > 2 ? `<p class="h-care">Фото: ${esc(x.photo)}</p>` : "");
  function eventPage(id) {
    const e = state.data.events.find((x) => String(x.id) === id); if (!e) return "";
    const day = (d) => new Date(d).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: tz }), today = dayKey(Date.now());
    const going = dayKey(e.start) < today, oneDay = !e.end || dayKey(e.end) === dayKey(e.start);
    const when = going ? `до ${day(e.end)}` : `${day(e.start)}, ${fmtTime(e.start)}${e.end && oneDay ? "–" + fmtTime(e.end) : ""}${oneDay ? "" : `, до ${day(e.end)}`}`;
    const more = e.series ? [...new Set(state.data.events.filter((x) => x.series === e.series && x.start > e.start).map((x) => new Date(x.start).toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: tz })))].slice(0, 5) : [];
    return `<div class="p-page x-page">${window.homeCover(e, e.title, "", "x-cover")}<h2>${esc(e.title)}</h2>
      ${e.translated && e.original ? `<p class="h-care">На сайте: ${esc(e.original)}</p>` : e.translated === false ? `<p class="h-care">Название и описание пока без перевода</p>` : ""}
      ${e.description ? `<p>${esc(e.description)}</p>` : ""}
      <dl>${factRow("Когда", esc(when[0].toUpperCase() + when.slice(1)))}${factRow("Ещё даты", more.map(esc).join(", "))}${factRow("Где", [e.place, e.address, e.district].filter((x, i, a) => x && a.indexOf(x) === i).map(esc).join(", "))}
        ${factRow("Цена", priceText(e))}${factRow("Возраст", esc(ageLine(e)))}${factRow("Беременным", (e.moms || []).length ? "Можно прийти" : "")}${factRow("Язык", esc(langList(e.langs)))}${factRow("Условия", roof[e.where])}</dl>
      ${photoBy(e)}<div class="p-book">${going ? "" : window.homePlus(e)}${mapLink(e, "h-btn soft")}${link(e.url, "Сайт", "h-btn soft")}</div></div>`;
  }
  function placePage(id) {
    const p = (state.data.places || []).find((x) => String(x.id) === id); if (!p) return "";
    return `<div class="p-page x-page">${p.img ? window.homeCover(p, p.type, "", "x-cover") : ""}<h2>${esc(p.name)}</h2>
      ${p.notes ? `<p>${esc(p.notes)}</p>` : ""}
      <dl>${factRow("Что это", esc(p.type || ""))}${factRow("Часы", esc(p.hours || "Смотрите на сайте"))}${factRow("Где", [p.address, p.district].filter(Boolean).map(esc).join(", "))}${isShop(p) ? "" : factRow("Цена", priceText(p))}
        ${factRow("Игровая", esc(p.play || ""))}${factRow("Для кого", (p.moms || []).filter((a) => MOM_TAGS.indexOf(a) < 2).map(esc).join(", "))}${factRow("Язык", esc(langList(p.langs)))}${noRoom(p) ? "" : factRow("Комната матери и ребёнка", hasRoom(p) ? esc(p.room) : /^нет/i.test(p.room || "") ? "Нет" : "Не проверено")}${factRow(isShop(p) ? "Что продают" : "Удобства", (p.amenities || []).map(esc).join(", "))}</dl>
      ${photoBy(p)}<div class="x-save">${saveButton(p)}</div><div class="p-book"><button class="h-btn" data-act="planPlace" data-arg="${esc(p.id)}">Добавить в план</button>${mapLink(p, "h-btn soft")}${link(p.url, "Сайт", "h-btn soft")}</div></div>`;
  }

  function outLists() {
    const now = Date.now(), fits = (x) => cityOk(x) && ageOk(x) && langOk(x.langs, { unknownOk: true }) && extraOk(x) && districtOk(x.district) && priceOk(x);
    const byPrice = (a, b) => (cost(a) ?? 1e4) - (cost(b) ?? 1e4), useful = (p) => Number(hasRoom(p)) + Number(Boolean(p.play));
    const inPlaces = state.when === "places";
    const places = state.when === "events" ? [] : (state.data.places || []).filter(fits)
      .filter((p) => !inPlaces || (!state.placeType || (state.placeType === SAVED ? state.saved.has(String(p.id)) : placeType(p) === state.placeType)))
      .filter((p) => !inPlaces || state.placeType !== "Для мам" || !state.mom || (p.moms || []).includes(state.mom))
      .filter((p) => !state.room || hasRoom(p))
      .sort((a, b) => (state.cheap ? byPrice(a, b) : 0) || (state.me ? (km(a) ?? 1e4) - (km(b) ?? 1e4) : 0) || useful(b) - useful(a) || String(a.name).localeCompare(String(b.name), "ru"));
    if (state.when === "places") return { places, dated: [], ongoing: [], weekly: [], every: [], days: null, now };
    let list = (state.data.events || []).filter((e) => new Date(e.end || e.start).getTime() >= now).filter(fits)
      .sort((a, b) => (state.cheap ? dayKey(a.start).localeCompare(dayKey(b.start)) || byPrice(a, b) : 0) || new Date(a.start) - new Date(b.start));
    const days = ["all", "events", "weekly"].includes(state.when) ? null : whenDays();
    const every = list, weekly = weeklyList(list, days);
    list = list.filter((e) => !e.weekly);
    if (days) list = list.filter((e) => days.some((d) => dayKey(e.start) <= d && dayKey(e.end || e.start) >= d));
    // Выставки и другое, что началось раньше выбранных дней, идут отдельно, чтобы не заслонять события дня.
    const first = days ? days[0] : dayKey(now);
    if (state.when === "weekly") list = [];
    return { places: state.when === "weekly" ? [] : places, days, now, weekly, every, dated: fold(list.filter((e) => dayKey(e.start) >= first)), ongoing: list.filter((e) => dayKey(e.start) < first) };
  }
  function mapCard(x) {
    const when = !x.event ? "" : dayKey(x.start) < dayKey(Date.now()) ? "идёт несколько дней" : `${new Date(x.start).toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "long", timeZone: tz })}, ${fmtTime(x.start)}`;
    return `<article class="map-item">${x.event || x.img ? window.homeCover(x, `${x.title} ${x.type || ""}`, "", "event-pic") : ""}<div><h3>${esc(x.title)}</h3><div class="meta">${[when, x.event ? x.place : x.type, x.free ? "бесплатно" : ""].filter(Boolean).map(esc).join(" · ")}</div>
      <div class="actions"><button class="btn" data-act="${x.event ? "event" : "place"}" data-arg="${esc(x.id)}">Подробнее</button>${mapLink(x)}</div></div></article>`;
  }
  function drawMap() {
    const { places, dated, ongoing, weekly } = outLists(), all = [...dated, ...ongoing, ...weekly].map((e) => ({ ...e, event: true })).concat(state.when === "places" ? places.map((p) => ({ ...p, title: p.name })) : []);
    const items = all.filter((x) => x.lat && x.lon), id = (x) => String(x.id);
    const card = document.querySelector(".map-card");
    const paint = () => {
      const list = state.picked.map((k) => items.find((x) => id(x) === k)).filter(Boolean);
      card.hidden = !list.length; card.innerHTML = list.slice(0, 12).map(mapCard).join("");
    };
    paint();
    const slot = document.querySelector(".map-slot"), room = innerHeight - slot.getBoundingClientRect().top - scrollY - 138;
    slot.style.height = Math.max(340, room) + "px"; // до нижнего меню
    window.showMap(slot, { items, key: items.map(id).join(), city: state.f.city.size === 1 ? [...state.f.city][0] : "Helsinki",
      pick: (list) => { state.picked = list.map(id); render(); } });
  }

  // В праздники городские места работают иначе, а в таблице записаны обычные часы.
  const HOLIDAYS = [["12-24", "24–26 декабря"], ["12-25", "24–26 декабря"], ["12-26", "24–26 декабря"], ["12-31", "31 декабря и 1 января"], ["01-01", "1 января"], ["01-06", "6 января"], ["05-01", "1 мая"], ["12-06", "6 декабря"]];
  function holiday() {
    const near = [0, 1, 2, 3].map((n) => dayKey(Date.now() + n * DAY).slice(5)), h = HOLIDAYS.filter((x) => near.includes(x[0])).sort((a, b) => near.indexOf(a[0]) - near.indexOf(b[0]))[0];
    return h ? `<p class="holiday">Праздники: ${h[1]} часы другие, многое закрыто. Проверьте на сайте перед выходом.</p>` : "";
  }
  const PRICES = [["0", "Бесплатно"], ["10", "до 10 €"], ["20", "до 20 €"]];
  const EXTRAS = { indoor: "В помещении", outdoor: "На улице", stroller: "С коляской" };
  // Что выбрано в фильтрах сверх анкеты: видно на экране и снимается одним нажатием.
  function picks() {
    const base = window.homeBase(), same = (k) => state.f[k].size === base[k].length && base[k].every((x) => state.f[k].has(x)), out = [];
    if (state.price !== "") out.push(["price", PRICES.find((x) => x[0] === state.price)[1]]);
    if (state.tab === "out" && state.room) out.push(["room", "Комната матери и ребёнка"]);
    if (state.cheap) out.push(["cheap", "Сначала дешевле"]);
    state.f.extra.forEach((x) => out.push(["extra:" + x, EXTRAS[x]]));
    if (state.f.district) out.push(["district", state.f.district]);
    if (!same("city") && state.f.city.size) out.push(["city", "Город: " + [...state.f.city].map((c) => (document.querySelector(`[data-filter="city"] [data-value="${c}"]`) || { textContent: c }).textContent).join(", ")]);
    if (!same("age") && state.f.age.size) out.push(["age", "Возраст: " + [...state.f.age].map((x) => x.replace("-", "–")).join(", ")]);
    if (state.f.lang.size) out.push(["lang", "Язык: " + langList([...state.f.lang])]);
    return out;
  }
  function chosen() {
    const list = picks();
    return list.length ? `<div class="chosen">${list.map(([k, v]) => `<button data-clear="${esc(k)}" aria-label="Убрать фильтр: ${esc(v)}">${esc(v)}<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button>`).join("")}</div>` : "";
  }
  function clearPick(key) {
    const [k, v] = key.split(":");
    if (k === "price") state.price = ""; else if (k === "room") state.room = false; else if (k === "cheap") state.cheap = false;
    else if (k === "extra") setFilter("extra", [...state.f.extra].filter((x) => x !== v));
    else if (k === "district") { state.f.district = ""; document.getElementById("district").value = ""; }
    else setFilter(k, window.homeBase()[k] || []);
  }
  const placesWord = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? "место" : n % 10 > 1 && n % 10 < 5 && (n % 100 < 11 || n % 100 > 14) ? "места" : "мест"}`;
  function renderOut() {
    const { places, days, dated, ongoing, weekly, every, now } = outLists();
    const spots = state.when === "places";
    const nav = `<div class="out-head"><div class="subnav"><button data-when="all" class="${spots ? "" : "on"}">События</button><button data-when="places" class="${spots ? "on" : ""}">Места</button></div><div class="view-switch" role="group" aria-label="Вид"><button data-map="0" aria-pressed="${!state.map}" aria-label="Списком"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01"/></svg></button><button data-map="1" aria-pressed="${state.map}" aria-label="На карте"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3.500 6v14L9 18l6 2 5.500-2V4L15 6zM9 4v14M15 6v14"/></svg></button></div></div>
      ${spots ? `<div class="topics">${["", ...(state.saved.size ? [SAVED] : []), ...PLACE_TYPES.map((x) => x[0]).filter((k) => (state.data.places || []).some((p) => cityOk(p) && placeType(p) === k && (k !== "Для мам" || ageOk(p))))].map((k) => `<button data-place="${k}" class="${state.placeType === k ? "on" : ""}">${k || "Все"}</button>`).join("")}</div>${state.placeType === "Для мам" ? `<div class="topics pick">${MOM_TAGS.map((k) => `<button data-mom="${k}" class="${state.mom === k ? "on" : ""}" aria-pressed="${state.mom === k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div>` : ""}`
        : `<div class="topics when">${Object.entries(WHEN).map(([k, v]) => `<button data-when="${k}" class="${state.when === k ? "on" : ""}">${v}</button>`).join("")}</div>`}${chosen()}`;
    if (state.map) return nav + `<div class="map-slot"><button class="map-near" data-near>Рядом со мной</button><div class="map-card" hidden></div></div>
      <p class="map-legend">${spots ? `<i class="place"></i>места` : `<i class="event"></i>события`}</p>`;
    if (state.when === "places") return nav + (places.length ? `<div class="near-row"><span>${placesWord(places.length)}</span>${state.me ? "<span>сначала ближайшие</span>" : `<button data-me>${esc(state.meText || "Сначала ближайшие")}</button>`}</div>` : "") + holiday()
      + (places.slice(0, state.limit).map(placeCard).join("") || empty("Мест под эти фильтры пока нет."))
      + (places.length > state.limit ? `<button class="show-all" data-more>Показать ещё ${Math.min(20, places.length - state.limit)}</button>` : "") + cta("suggestPlace", "Предложить место");
    if (state.when === "weekly") return nav + (weeklyBlock(weekly, "Каждую неделю рядом", 200) || empty("Занятий под эти фильтры нет.")) + source();
    const short = state.when === "all", sat = weekend();
    const mix = short ? weekendMix(every, places) : [];
    const later = short ? dated.filter((e) => !sat.includes(dayKey(e.start))) : dated, shown = later.slice(0, short ? 5 : 150);
    let html = "", cur = "";
    if (mix.length) html += `<h2 class="out-h">На выходных</h2>${weatherLine(sat)}${holiday()}<div class="h-scroll">${mix.slice(0, 12).map(weekendCard).join("")}</div>
      <button class="show-all" data-when="weekend">Всё на выходные</button>`;
    if (short && shown.length) html += `<h2 class="out-h">Ближайшие дни</h2>`;
    for (const e of shown) {
      const k = dayKey(e.start);
      if (k !== cur) { cur = k; html += `<div class="section-title">${esc(k === dayKey(now) ? "сегодня" : k === dayKey(now + DAY) ? "завтра" : fmtDay(e.start))}</div>`; }
      html += eventCard(e);
    }
    if (short && later.length > shown.length) html += `<button class="show-all" data-when="events">Все события</button>`;
    if (!short && ongoing.length) html += `<div class="section-title">Идёт несколько дней</div>` + ongoing.map((e) => eventCard(e, true)).join("");
    if (state.when !== "events") html += weeklyBlock(weekly, short ? "Каждую неделю рядом" : "Занятия рядом", short ? 5 : 8);
    if (!html) html = empty(days ? "На этот день событий нет, но можно пойти в одно из мест ниже." : "Под эти фильтры событий нет. Попробуйте убрать часть фильтров.");
    if (places.length && state.when !== "events") {
      const types = new Set(); // по одному месту каждого вида, чтобы был выбор
      const kinds = places.filter((p) => !noRoom(p)).filter((p) => state.when !== "weekend" || !/пн.{1,3}пт/i.test(p.hours || "")).filter((p) => !types.has(placeType(p)) && types.add(placeType(p))).slice(0, 5);
      html += `<h2 class="out-h">${state.when === "weekend" ? "Места на выходные" : "Можно в любой день"}</h2>${mix.length ? "" : holiday()}` + kinds.map(placeCard).join("");
      if (places.length > kinds.length) html += `<button class="show-all" data-when="places">Все места</button>`;
    }
    return nav + html + cta("suggestPlace", "Знаете, куда ещё сходить? Предложить") + source();
  }
  // Город разрешает брать события, если назвать источник.
  const source = () => `<p class="out-source">Городские события: <a href="https://hri.fi/data/en_GB/dataset/linked-events-tapahtumarajapinta" data-ext="1">Linked Events</a>, город Хельсинки, CC BY 4.0. Русские названия и описания наши, перед выходом проверьте время на сайте.</p>`;

  // Специалисты и няни в одном списке, выбор по тегам.
  // У одного человека может быть несколько тегов: например, доула, которая ведёт подготовку к родам.
  const kindsOf = (s) => (s.nanny ? [NANNY] : [s.specialty, ...(s.also || [])].filter(Boolean).map((x) => KINDS.find((k) => k.toLowerCase() === String(x).toLowerCase()) || x));
  function allPeople() {
    return (state.data.specialists || []).concat((state.data.nannies || []).map((n) => ({ ...n, nanny: true, specialty: NANNY })));
  }
  const peopleHere = () => {
    const fits = (s) => (s.online || cityOk(s)) && langOk([...(s.langs || []), ...(s.langsBasic || [])], s.nanny ? undefined : { interpreter: s.interpreter })
      && (s.nanny ? ageOk(s) && districtOk(s.districts || []) : s.online || districtOk(s.district));
    return allPeople().filter(fits);
  };
  // Что город даёт бесплатно после родов. Проверено на hel.fi 24.12.2026.
  function birthHelp() {
    const free = cityOk({ city: ["Helsinki"] }) ? `<details class="notice"><summary>Бесплатно в Хельсинки после родов</summary>
      <p><b>Физиотерапия.</b> Группы и личный приём бесплатны в течение года после родов. На группу можно записаться в Maisa после послеродового осмотра, на личный приём нужно направление.</p>
      <p><b>Грустно или нет сил.</b> Расскажите об этом в neuvola, телефон 09 3105 5530.</p>
      ${link("https://www.hel.fi/en/health-and-social-services/health-care/other-health-care-services/rehabilitation-and-therapies/physiotherapy/physiotherapy-for-people-who-have-recently-given-birth", "Подробнее на hel.fi")}</details>` : "";
    return free + `<p class="meta tip-note">Каталог не заменяет врача. При опасности для жизни звоните 112.</p>`;
  }
  // Агентства и городские службы нянь: agencies.json, цены и языки с их сайтов.
  const agencies = () => ((state.agencies || {}).list || []).filter((a) => cityOk(a) && (!a.langs.length || langOk(a.langs, { unknownOk: true }))).sort((a, b) => a.public - b.public || speaks(b) - speaks(a));
  const agencyDate = () => new Date(state.agencies.checked + "T12:00:00Z").toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).replace(/\s*г\.$/, "");
  function agencyCard(a) {
    return `<button class="person" data-act="agency" data-arg="${esc(a.id)}">
        <span class="p-top">${face(a)}<span><b>${esc(a.name)}</b><small>${a.public ? "Городская служба" : "Агентство"}</small></span>${a.price ? `<em>${esc(a.price)}</em>` : ""}</span>
        <span class="tags">${a.langs.filter((l) => window.homeLangs().includes(l)).map((l) => `<span class="tag good">${esc(LANG_NAMES[l] || l)}</span>`).join("")}${a.public ? "" : `<span class="tag">${esc(a.city.join(" · "))}</span>`}</span>
      </button>`;
  }
  function agencyPage(id) {
    const a = agencies().find((x) => x.id === id); if (!a) return "";
    const row = (name, text) => (text ? `<div><dt>${name}</dt><dd>${esc(text)}</dd></div>` : "");
    return `<div class="p-page"><h2>${esc(a.name)}</h2><p>${esc(a.about)}</p>
      <dl>${row("Цена", a.price)}${row("Условия", a.how)}${row("Язык", a.langs.length ? langList(a.langs) : a.public ? "" : "на сайте не указан, спросите")}${row("Где", a.city.join(" · "))}</dl>
      <p class="h-care">Данные с сайта ${a.public ? "службы" : "агентства"}, ${agencyDate()}. MamaTrip не сотрудничает с ним и не отвечает за нянь.</p>
      <div class="p-book"><a class="h-btn" href="${esc(a.url)}" data-ext="1">Сайт</a>${a.phone ? `<a class="h-btn soft" href="tel:${a.phone.replace(/^0/, "+358").replace(/\s/g, "")}">Позвонить</a>` : ""}</div></div>`;
  }
  function renderNannies(list) {
    const all = agencies(), firms = all.filter((a) => !a.public), city = all.filter((a) => a.public);
    return (firms.length ? `<h2 class="tip-head">Агентства</h2>${firms.map(agencyCard).join("")}<p class="meta tip-note">Часть цены можно вернуть через налоговый вычет kotitalousvähennys.</p>` : "")
      + (city.length ? `<h2 class="tip-head">Помощь от города</h2>${city.map(agencyCard).join("")}` : "")
      + `<h2 class="tip-head">Няни о себе</h2><p class="meta p-self">Эти анкеты няни заполнили сами. MamaTrip их не проверял.</p>`
      + (list.map(personCard).join("") || empty("Анкет пока нет."));
  }
  function renderPeople() {
    const here = peopleHere(), inGroup = (s) => !state.group || kindsOf(s).some((k) => groupOf(k) === state.group);
    const mine = here.filter(inGroup), count = (k) => mine.filter((s) => kindsOf(s).includes(k)).length;
    const known = (GROUPS[state.group] || []).concat(allPeople().flatMap(kindsOf).filter((k) => state.group && groupOf(k) === state.group));
    const kinds = [...new Set(known)].sort((a, b) => Boolean(count(b)) - Boolean(count(a)));
    const list = mine.filter((s) => !state.kinds.size || kindsOf(s).some((k) => state.kinds.has(k)))
      .sort((a, b) => speaks(b) - speaks(a) || String(a.specialty).localeCompare(String(b.specialty), "ru"));
    const nannies = state.group === "Няни";
    const nav = `<div class="topics">${["", ...Object.keys(GROUPS)].map((g) => `<button data-group="${g}" class="${state.group === g ? "on" : ""}">${g || "Все"}</button>`).join("")}</div>
      ${kinds.length > 1 ? `<div class="topics pick">${kinds.map((k) => `<button data-kind="${esc(k)}" aria-pressed="${state.kinds.has(k)}" class="${state.kinds.has(k) ? "on" : ""}">${esc(k)}</button>`).join("")}</div>` : ""}`;
    const note = `<details class="notice"${nannies ? " open" : ""}><summary>Что мы проверяем</summary>
      <p>MamaTrip это каталог: вы договариваетесь напрямую, и каждый сам отвечает за свои услуги.${nannies ? "" : " Мы проверяем, что специалист настоящий, а врачей, акушерок, физиотерапевтов и психологов ищем в государственном реестре медработников."}</p>
      <p><b>Няни.</b> Анкеты няни заполняют сами, мы их не проверяем. Попросите документ и контакты двух семей, а первую встречу проведите при себе.</p></details>`;
    return nav + (nannies ? renderNannies(list) : list.map(personCard).join("") || empty(state.kinds.size ? "Здесь пока никого нет. Попробуйте другой тег." : "Под эти фильтры пока никого нет."))
      + (state.group === "Для мамы" ? birthHelp() : "") + note + interpreterHelp() + window.joinBlock(nannies);
  }
  // Карточка в списке короткая: кто, где, цена, язык и первый курс. Остальное открывается по нажатию.
  const bare = (name) => String(name || "").replace(/^Пример:\s*/, "");
  const face = (s) => (/^data\/img\/[\w.-]+$/.test(s.img || "") ? `<i class="face photo"><img src="${s.img}" alt=""></i>` : `<i class="face a${bare(s.name).length % 4}">${esc(bare(s.name)[0] || "")}</i>`);
  // «Курсы и услуги»: каждая строка «Название | как проходит | цена».
  const courses = (s) => String(s.courses || "").split(/\n+/).filter((x) => x.trim()).map((x) => { const [title, how, price] = x.split(/\s*\|\s*/); return { title: title.trim(), how: how || "", price: price || "" }; });
  const personPrice = (s) => (s.nanny ? (s.rate ? `${s.rate} €/ч` : "") : s.price ? `от ${s.price}` : "");
  const personWhere = (s) => [...(s.nanny ? s.districts || [] : [s.district]), s.online ? "онлайн" : ""].filter(Boolean).join(" · ");
  function personCard(s) {
    const c = courses(s);
    return `<button class="person" data-act="person" data-arg="${esc(s.id)}">
        <span class="p-top">${face(s)}<span><b>${esc(s.name)}</b><small>${esc(s.specialty || "")}</small></span>${personPrice(s) ? `<em>${esc(personPrice(s))}</em>` : ""}</span>
        <span class="tags">${(s.langs || []).map((l) => `<span class="tag${window.homeLangs().includes(l) ? " good" : ""}">${esc(LANG_NAMES[l] || l)}</span>`).join("")}${personWhere(s) ? `<span class="tag">${esc(personWhere(s))}</span>` : ""}</span>
        ${c.length ? `<span class="p-course"><span>${esc(c[0].title)}</span><small>${c.length > 1 ? `и ещё ${c.length - 1}` : esc(c[0].price)}</small></span>` : ""}
      </button>`;
  }
  function personPage(id) {
    const s = typeof id === "object" ? id : allPeople().find((x) => String(x.id) === id); if (!s) return "";
    const c = courses(s), n = s.badges || {}, at = /^@(\w{4,})$/.exec(s.contact || "");
    const checks = [!s.nanny && s.verified ? "личность проверена" : "", s.valvira ? "есть в государственном реестре медработников" : "", n.mll ? "курс MLL" : "", n.ea1 ? "первая помощь EA1" : "", n.education || "", n.refs ? `рекомендаций: ${n.refs}` : ""].filter(Boolean);
    const row = (name, text) => (text ? `<div><dt>${name}</dt><dd>${esc(text)}</dd></div>` : "");
    return `<div class="p-page"><div class="p-top">${face(s)}<span><h2>${esc(s.name)}</h2><small>${esc(s.specialty || "")}</small></span></div>
      ${s.about ? `<p>${esc(s.about)}</p>` : ""}
      ${c.length ? `<h3>Курсы и услуги</h3><ul class="p-list">${c.map((x) => `<li><span><b>${esc(x.title)}</b>${esc(x.how)}</span>${x.price ? `<em>${esc(x.price)}</em>` : ""}</li>`).join("")}</ul>` : ""}
      <dl>${row("Язык", [langList(s.langs), (s.langsBasic || []).length ? `базово ${langList(s.langsBasic)}` : "", s.interpreter ? "можно с переводчиком" : ""].filter(Boolean).join(", "))}
        ${row("Где", personWhere(s))}${row(s.nanny ? "Цена" : "Приём", personPrice(s))}${row("Опыт", s.experience ? `${s.experience} года`.replace(/^1 года/, "1 год").replace(/^([5-9]|1\d|\d*0) года/, "$1 лет") : "")}${row("Возраст детей", s.childAges)}</dl>
      ${checks.length ? `<h3>${s.nanny ? "Няня указала сама" : "Что проверено"}</h3><div class="tags">${checks.map((x) => `<span class="tag${s.nanny ? "" : " good"}">${esc(x)}</span>`).join("")}</div>` : ""}
      ${kindsOf(s).includes("Доула") ? `<p class="h-care">Доула поддерживает маму, но не заменяет акушерку и врача.</p>` : ""}
      ${s.nanny ? `<p class="p-warn">Анкету заполнила сама няня, MamaTrip её не проверял. Попросите документ и контакты двух семей, а первую встречу проведите при себе.</p>` : ""}
      ${s.mode ? `<p class="h-care">${s.mode === "Предприниматель" ? "Работает как предприниматель (Y-tunnus)." : "Если платите напрямую, работодатель вы."}</p>` : ""}
      <div class="p-book">${safeUrl(s.url) ? `<a class="h-btn" href="${esc(s.url)}" data-ext="1">Записаться</a>` : ""}${at ? `<a class="h-btn${safeUrl(s.url) ? " soft" : ""}" href="https://t.me/${at[1]}" data-ext="1">Написать</a>` : s.contact ? `<span class="p-contact">${esc(s.contact)}</span>` : ""}</div>
      ${s.nanny ? cfgLink("report", "Пожаловаться") : ""}</div>`;
  }

  function interpreterHelp() {
    if (!state.f.interpreter) return "";
    return `<div class="notice"><b>Если нужен переводчик.</b> Можно прийти с подругой или родственником, который знает язык, или нанять платного устного переводчика. В городских службах (neuvola и др.) переводчика обычно организует сама служба: скажите об этом при записи.</div>`;
  }

  function tipAgeOk(t) {
    if (!state.f.age.size) return true;
    const min = t.ageMinM == null ? 0 : Number(t.ageMinM);
    const max = t.ageMaxM == null ? 216 : Number(t.ageMaxM);
    for (const g of state.f.age) {
      const [a, b] = AGE_GROUPS[g];
      if (min <= b * 12 && max >= a * 12) return true;
    }
    return false;
  }
  function ageLabelM(t) {
    const f = (m) => (m < 24 ? `${m} мес` : `${Math.round(m / 12)} лет`);
    if (!t.ageMinM && (t.ageMaxM == null || t.ageMaxM >= 144)) return "для всех";
    if (t.ageMaxM == null) return `от ${f(t.ageMinM)}`;
    return `${f(t.ageMinM || 0)} – ${f(t.ageMaxM)}`;
  }

  // «Советы»: сверху одна крупная тема, которая волнует в этом возрасте, ниже короткий список.
  function tipList() {
    const { topics } = window.homeGoods, topicOf = (t) => (topics.includes(t.topic) ? GOODS : t.topic);
    return (state.data.tips || []).filter((t) => tipAgeOk(t) && (t.topic !== window.homeWait.topic || window.homeWait.fits(t))).map((t) => ({ t, topic: topicOf(t) }));
  }
  // Советы не по сезону опускаем вниз: сначала этот сезон и следующий.
  const SEASONS = ["Зима", "Весна", "Лето", "Осень"];
  const late = (t) => { const i = SEASONS.indexOf(t.season), cur = Math.floor(((new Date().getMonth() + 1) % 12) / 3); return i < 0 ? 0 : Number((i - cur + 4) % 4 > 1); };
  function renderTips() {
    const all = tipList(), topics = TOPICS.concat([...new Set(all.map((x) => x.topic))].filter((x) => x && !TOPICS.includes(x))).filter((k) => all.some((x) => x.topic === k));
    const kinds = [...new Set(all.filter((x) => x.topic === GOODS && !x.t.ad).map((x) => window.homeGoods.kind(x.t)))];
    let html = state.topic ? "" : window.homeFocus() + window.homeTopics(topics);
    if (state.topic === GOODS && kinds.length > 1) html += `<div class="kinds small">${["", ...kinds].map((k) => `<button data-good="${esc(k)}" aria-pressed="${state.good === k}">${esc(k || "Всё")}</button>`).join("")}</div>`;
    const list = all.filter((x) => (!state.topic || x.topic === state.topic) && (state.topic !== GOODS || !state.good || (!x.t.ad && window.homeGoods.kind(x.t) === state.good)))
      .sort((a, b) => topics.indexOf(a.topic) - topics.indexOf(b.topic) || late(a.t) - late(b.t) || window.homeWeatherFits(b.t) - window.homeWeatherFits(a.t) || (a.t.ageMinM ?? 0) - (b.t.ageMinM ?? 0) || (a.t.weekMin ?? 0) - (b.t.weekMin ?? 0) || (a.t.tMin ?? 0) - (b.t.tMin ?? 0));
    if (!list.length) return html + empty("Советов под этот возраст и тему пока нет.");
    const row = ({ t }) => window.homeTipRow(t, state.data.tips.indexOf(t), [t.topic === window.homeWait.topic ? window.homeWait.label(t) : ageLabelM(t), t.season].filter(Boolean).join(" · "));
    if (state.topic) html += `<div class="tip-list">${list.map(row).join("")}</div>`;
    else for (const k of topics) { // в общем списке по три совета на тему, остальное внутри темы
      const part = list.filter((x) => x.topic === k);
      if (part.length && !(k === "Что волнует" && part.length === 1)) html += `<h2 class="tip-head">${part.length > 3 ? `<button class="h-link" data-topic="${esc(k)}">${esc(k)}<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>` : esc(k)}</h2><div class="tip-list">${part.slice(0, 3).map(row).join("")}</div>`;
    }
    // Откуда советы: только внизу раздела и только о том, что волнует, и о развитии. На странице совета и у одежды источника нет.
    const from = [...new Set(list.filter((x) => ["Что волнует", "Развитие"].includes(x.topic)).flatMap((x) => String(x.t.source || "").split(/\s*,\s*/)).filter(Boolean))];
    if (from.length) html += `<p class="meta tip-note src">Советы о поведении, сне и развитии собраны по материалам: ${esc(from.join(", "))}.</p>`;
    return html + `<p class="meta tip-note">Советы общие и не заменяют врача. Если что-то беспокоит, обратитесь к вашему врачу или в neuvola.</p>`;
  }

  function empty(text) { return `<div class="empty">${esc(text)}</div>`; }
  function cfgLink(key, text) { return link((CFG.forms || {})[key], text); }
  function cta(key, text) { const l = cfgLink(key, text); return l ? `<div class="cta">${l}</div>` : ""; }

  // ---------- render ----------
  // Говорит ли человек на языке, выбранном при знакомстве.
  const speaks = (p) => { const l = [...(p.langs || []), ...(p.langsBasic || [])]; return Number(window.homeLangs().some((x) => l.includes(x))); };
  function setFilter(name, values) {
    state.f[name] = new Set(values);
    document.querySelectorAll(`.chips[data-filter="${name}"] button`).forEach((b) => b.classList.toggle("on", state.f[name].has(b.dataset.value)));
    if (name === "city") localStorage.setItem("mt_city", JSON.stringify(values));
  }
  function go(target) {
    const [where, topic, more] = target.split(":");
    if (where === "events" || where === "places") { state.when = where === "places" ? "places" : topic === "today" ? "today" : "all"; state.map = topic === "map"; state.limit = 20; if (where === "places") { state.placeType = topic || ""; state.mom = more || ""; } openTab("out"); }
    else if (where === "nannies") { state.kinds.clear(); state.group = "Няни"; openTab("people"); }
    else if (where === "birth") { state.kinds.clear(); state.group = "Для мамы"; openTab("people"); }
    else if (where === "kind") { state.kinds = new Set([KINDS.find((k) => k.toLowerCase() === topic.toLowerCase()) || topic]); state.group = groupOf([...state.kinds][0]); openTab("people"); }
    else if (where === "tips") { state.good = ""; state.topic = topic || ""; openTab("tips"); } else if (where === "specialists") { state.kinds.clear(); state.group = ""; openTab("people"); } else openTab(where);
  }
  const homeApi = { contact: (CFG.forms || {}).contact, email: (CFG.privacy || {}).email, privacy: !!(CFG.demo || ((CFG.privacy || {}).owner && (CFG.privacy || {}).email)), demo: CFG.demo, state, esc, safeUrl, tipAgeOk, cityOk, ageOk, langOk, extraOk, districtOk, fmtTime, dayKey, tz, cta, speaks, people: allPeople, personPage, eventPage, placePage, savePlace, agencyPage, personFace: face, personPrice, forBirth: (s) => kindsOf(s).some((k) => groupOf(k) === "Для мамы"), setFilter, go, render: () => render() };
  function savePlace(id) {
    if (!state.saved.delete(id)) state.saved.add(id);
    if (!state.saved.size && state.placeType === SAVED) state.placeType = "";
    localStorage.setItem("mt_saved", JSON.stringify([...state.saved]));
  }
  window.joinStart({ esc, safeUrl, form: (CFG.forms || {}).joinSpecialist, nannyForm: (CFG.forms || {}).joinNanny, demo: CFG.demo, groups: GROUPS, nanny: NANNY, langs: LANG_NAMES, personCard, personPage });
  const markTab = () => document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x.dataset.tab === state.tab));
  let homeY = 0, fromHome = false; // тему открыли с главной: стрелка «назад» вернёт туда же, где остановились
  function openTab(tab, y = 0) {
    fromHome = state.tab === "home" && tab === "tips" && !!state.topic;
    if (state.tab === "home") homeY = window.scrollY;
    state.tab = tab; state.picked = [];
    markTab(); render(); window.scrollTo(0, y);
    if (window.plausible) window.plausible("tab", { props: { tab } });
  }
  const VIEWS = { home: () => window.renderHome(), out: renderOut, tips: () => chosen() + renderTips(), people: () => chosen() + renderPeople() };
  // Название раздела стоит в шапке и остаётся на экране при прокрутке. Внутри темы советов рядом стрелка назад.
  const BACK = '<button data-back aria-label="Назад"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>';
  function drawTitle() {
    const inTopic = state.tab === "tips" && state.topic;
    document.getElementById("title").innerHTML = `${inTopic ? BACK : ""}<h1>${esc(inTopic || { out: "Куда сходить", tips: "Советы", people: "Специалисты" }[state.tab] || "MamaTrip")}</h1>`;
  }
  function render() {
    const view = document.getElementById("view");
    if (!state.data) { view.innerHTML = empty("Загружаем…"); return; }
    document.body.classList.toggle("on-home", state.tab === "home");
    drawTitle();
    // Ленты с карточками после перерисовки остаются там, где их прокрутили.
    const strips = view.dataset.tab === state.tab ? [...view.querySelectorAll(".h-scroll")].map((x) => x.scrollLeft) : [];
    view.innerHTML = VIEWS[state.tab]();
    view.dataset.tab = state.tab;
    if (state.tab === "out" && state.map) drawMap();
    drawFilters();
    view.querySelectorAll(".h-scroll").forEach((x, i) => { if (strips[i]) x.scrollLeft = strips[i]; });
    const n = picks().length + (state.f.interpreter ? 1 : 0); // город и возраст из анкеты не считаем: их мама не выбирала в фильтрах
    const badge = document.getElementById("filterCount");
    badge.hidden = !n; badge.textContent = n;
  }

  // Фильтры в шторке. Показываем только те, что работают в открытом разделе, и сразу считаем результат.
  function drawFilters() {
    const place = state.tab === "people" ? "people" : state.tab === "tips" ? "tips" : "out";
    document.querySelectorAll("#filters [data-for]").forEach((x) => { x.hidden = !x.dataset.for.split(" ").includes(place); });
    document.querySelectorAll("#filters [data-price]").forEach((x) => x.classList.toggle("on", x.dataset.price === state.price));
    document.querySelectorAll("#filters [data-cheap]").forEach((x) => x.classList.toggle("on", (x.dataset.cheap === "1") === state.cheap));
    document.querySelector("#filters [data-room]").classList.toggle("on", state.room);
    let n;
    if (place === "out") { const o = outLists(); n = o.dated.length + o.ongoing.length + o.weekly.length + o.places.length; }
    else n = place === "people" ? (state.group === "Няни" ? agencies().length : 0) + peopleHere().filter((s) => (!state.group || kindsOf(s).some((k) => groupOf(k) === state.group)) && (!state.kinds.size || kindsOf(s).some((k) => state.kinds.has(k)))).length : tipList().filter((x) => !state.topic || x.topic === state.topic).length;
    const b = document.getElementById("applyFilters");
    b.textContent = n ? `Показать ${n}` : "Ничего не нашлось";
  }

  // ---------- events ----------
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => { if (b.dataset.tab === "tips") state.topic = state.good = ""; openTab(b.dataset.tab); }));
  document.querySelectorAll(".chips[data-filter]").forEach((group) => group.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button"); if (!btn) return;
    const set = state.f[group.dataset.filter], v = btn.dataset.value;
    set.has(v) ? set.delete(v) : set.add(v);
    btn.classList.toggle("on", set.has(v));
    if (group.dataset.filter === "city") localStorage.setItem("mt_city", JSON.stringify([...set]));
    render();
  }));
  document.getElementById("needInterpreter").addEventListener("change", (e) => { state.f.interpreter = e.target.checked; render(); });
  document.getElementById("district").addEventListener("change", (e) => { state.f.district = e.target.value; render(); });
  const filters = document.getElementById("filters");
  document.getElementById("filterToggle").addEventListener("click", () => filters.showModal());
  document.getElementById("applyFilters").addEventListener("click", () => filters.close());
  document.getElementById("closeFilters").addEventListener("click", () => filters.close());
  filters.addEventListener("click", (e) => { if (e.target === filters) filters.close(); });
  filters.addEventListener("click", (e) => {
    const b = e.target.closest("[data-price], [data-cheap], [data-room]"); if (!b) return;
    if (b.dataset.room != null) state.room = !state.room;
    else if (b.dataset.cheap) state.cheap = b.dataset.cheap === "1"; else state.price = state.price === b.dataset.price ? "" : b.dataset.price;
    render();
  });
  document.getElementById("resetFilters").addEventListener("click", () => {
    state.f.city.clear(); localStorage.removeItem("mt_city"); state.f.age.clear(); state.f.lang.clear(); state.f.extra.clear(); state.f.district = ""; state.f.interpreter = false; state.price = ""; state.cheap = false; state.room = false; state.placeType = "";
    document.querySelectorAll(".chips button.on").forEach((b) => b.classList.remove("on"));
    document.getElementById("needInterpreter").checked = false;
    document.getElementById("district").value = ""; render();
  });
  document.getElementById("title").addEventListener("click", (ev) => {
    if (ev.target.closest("[data-back]")) { state.topic = ""; state.good = ""; return fromHome ? openTab("home", homeY) : openTab("tips"); }
  });
  document.getElementById("view").addEventListener("click", (ev) => {
    const when = ev.target.closest("button[data-when]");
    const kindOfMap = ev.target.closest("button[data-map]");
    if (kindOfMap) { state.map = kindOfMap.dataset.map === "1"; state.picked = []; render(); return; }
    const mom = ev.target.closest("button[data-mom]");
    if (mom) { state.picked = []; state.mom = state.mom === mom.dataset.mom ? "" : mom.dataset.mom; state.limit = 20; render(); return; }
    const pick = ev.target.closest("button[data-place]");
    if (pick) { state.picked = []; state.placeType = pick.dataset.place; state.mom = ""; state.limit = 20; render(); return; }
    const clear = ev.target.closest("button[data-clear]");
    if (clear) { state.picked = []; clearPick(clear.dataset.clear); render(); return; }
    if (ev.target.closest("button[data-more]")) { state.limit += 20; render(); return; }
    const near = ev.target.closest("button[data-near]");
    if (near) { window.mapNear((text) => { const b = document.querySelector("[data-near]"); if (b) b.textContent = text || "Рядом со мной"; }); return; }
    if (ev.target.closest("button[data-me]")) {
      state.meText = "Определяем…"; render();
      window.homePosition((lat, lon) => { state.me = [lat, lon]; state.meText = ""; render(); }, () => { state.meText = "Нет доступа к геопозиции. Попробовать ещё раз"; render(); });
      return;
    }
    const good = ev.target.closest("button[data-good]");
    if (good) { state.good = good.dataset.good; render(); return; }
    if (when) { state.picked = []; state.when = when.dataset.when; state.limit = 20; window.scrollTo(0, 0); render(); return; }
    const kind = ev.target.closest("button[data-kind]");
    if (kind) {
      const k = kind.dataset.kind;
      if (!state.kinds.delete(k)) state.kinds.add(k);
      render(); return;
    }
    const group = ev.target.closest("button[data-group]");
    if (group) { state.group = group.dataset.group; state.kinds.clear(); render(); return; }
    const top = ev.target.closest("button[data-topic]");
    if (top) { state.topic = top.dataset.topic; state.good = ""; openTab("tips"); }
  });
  window.homeStart(homeApi);
  document.addEventListener("click", (ev) => {
    const a = ev.target.closest("a[data-ext]");
    if (a && tg && tg.openLink) { ev.preventDefault(); tg.openLink(a.href); }
  });

  // Открыть нужную вкладку по ссылке: ...?tab=nannies или t.me/mama_trip_bot?startapp=nannies
  const startTab = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || new URLSearchParams(location.search).get("tab");
  const MAP = { events: ["out", "all"], places: ["out", "places"], specialists: ["people"], nannies: ["people"], moms: ["tips"], join: ["people"], joinnanny: ["people"] };
  if (startTab === "join" || startTab === "joinnanny") setTimeout(() => window.joinOpen(startTab === "joinnanny"));
  if (startTab === "nannies") state.group = "Няни";
  if (startTab && (VIEWS[startTab] || MAP[startTab])) {
    if (MAP[startTab]) { state.tab = MAP[startTab][0]; if (MAP[startTab][1]) state.when = MAP[startTab][1]; } else state.tab = startTab;
    markTab();
  }

  document.querySelectorAll('.chips[data-filter="city"] button').forEach((b) => b.classList.toggle("on", state.f.city.has(b.dataset.value)));

  // ---------- load ----------
  const load = (url) => fetch(url, { cache: "no-cache" }).then((r) => r.json());
  Promise.all([load(CFG.dataUrl || "data/data.json"), load("data/weather.json").catch(() => null), load("agencies.json").catch(() => null)])
    .then(([data, weather, agencyList]) => {
      state.data = data; state.weather = weather; state.agencies = agencyList;
      const districts = new Set();
      ["events", "places", "specialists"].forEach((k) => (data[k] || []).forEach((x) => x.district && districts.add(x.district)));
      (data.nannies || []).forEach((n) => (n.districts || []).forEach((d) => districts.add(d)));
      const sel = document.getElementById("district");
      [...districts].sort().forEach((d) => { const o = document.createElement("option"); o.value = d; o.textContent = d; sel.appendChild(o); });
      render(); window.homeLocate();
    })
    .catch((e) => { console.error(e); document.getElementById("view").innerHTML = empty("Не получилось загрузить данные. Попробуйте позже."); });
  render();
})();
