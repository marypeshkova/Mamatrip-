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

  // ---------- картинки ----------
  // Тонкие иконки лежат в icons.js: у каждой мягкая заливка и линия. Толщину линии и цвет заливки задаёт стиль.
  const mark = (name) => { const [tint, line] = window.ICONS[name]; return `<path class="ic-t" d="${tint}"/><path class="ic-l" d="${line}"/>`; };
  const drawn = (name, cls = "ic") => `<svg class="${cls}" viewBox="0 0 256 256" aria-hidden="true">${mark(name)}</svg>`;
  // Несколько иконок в белых кругах: одежда по погоде, знакомство.
  const scene = (list, cls) => `<div class="${cls}" aria-hidden="true">${list.map((x) => `<i>${drawn(x)}</i>`).join("")}</div>`;
  // Рисованные сцены лежат в scenes.js. Для близких тем берём одну сцену, для остальных ставим иконку на цветном фоне.
  const NEAR = { baby: "horse", backpack: "clipboard-text", stethoscope: "clipboard-text", users: "heart", phone: "chat-circle-text", translate: "chat-circle-text", ear: "chat-circle-text",
    beanie: "hoodie", boot: "hoodie", sock: "hoodie", shapes: "puzzle-piece", "dice-five": "puzzle-piece", snowflake: "tree", "tree-evergreen": "tree", bird: "tree" };
  const sceneSvg = (name, cls = "scn") => `<svg class="${cls}" viewBox="0 0 ${window.SCENES[name][0]}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${window.SCENES[name][1]}</svg>`;
  const painted = (name) => { const x = window.SCENES[name] ? name : NEAR[name]; return x ? sceneSvg(x) : drawn(name, "ic tint" + (name.length % 4)); };
  // Что надеть на улицу: четыре вещи по погоде.
  const OUTFIT = {
    frost: ["hoodie", "beanie", "boot", "snowflake"], winter: ["hoodie", "beanie", "boot", "sock"], slush: ["umbrella", "hoodie", "boot", "sock"],
    mild: ["hoodie", "baseball-cap", "pants", "sneaker"], warm: ["t-shirt", "baseball-cap", "sneaker", "sunglasses"]
  };
  function sky(rain, dry) {
    const pts = [[6, 40, 9], [30, 30, 5], [46, 62, 12], [62, 20, 6], [90, 34, 11], [95, 74, 6], [22, 86, 7], [54, 92, 5]];
    return `<div class="sky" aria-hidden="true">${sceneSvg("town", "town")}${dry ? "" : pts.map(([x, y, r]) =>
      rain ? `<i class="drop" style="left:${x}%;top:${y}%"></i>` : `<i style="left:${x}%;top:${y}%;width:${r}px;height:${r}px"></i>`).join("")}</div>`;
  }
  // Иконка вместо фотографии: выбираем по смыслу названия, чтобы обложка была не случайной.
  const MOTIFS = [
    [/спит|спать|(^|\s)сон|темнот|ноч/i, "moon-stars"],
    [/птиц/i, "bird"],
    [/носк/i, "sock"],
    [/звук/i, "ear"],
    [/язык|языч|русский и|речь|говор/i, "translate"],
    [/театр|цирк|teatteri|sirkus/i, "mask-happy"],
    [/vauva|taaper|baby|perhe|малыш|погремуш|мам с/i, "baby"],
    [/laulu|musiik|music|musik|soin|muskari|музык|песн/i, "music-notes"],
    [/askart|craft|kädent|paja|maala|taide|taite|art\b|творч|мастер|рисов/i, "palette"],
    [/satu|story|kirja|luku|lue|reading|сказ|почита|библиот/i, "books"],
    [/joulu|tontt|christmas|рождест|новый год/i, "tree-evergreen"],
    [/sleigh|winter|talvi|lumi|сан[киях]|снег|зим|ледянк/i, "snowflake"],
    [/elokuv|leffa|film|movie|кино/i, "film-slate"],
    [/näyttely|exhib|museum|museo|выстав|музе/i, "bank"],
    [/бассейн|uima|плава/i, "swimming-pool"],
    [/tanss|jumppa|liik|temp|dance|sport|спорт|танц|мяч/i, "volleyball"],
    [/лото|мемори|настольн|игра на/i, "dice-five"],
    [/сортер|пирамид/i, "shapes"],
    [/игров|leikkip|площадк/i, "pinwheel"],
    [/партн[её]р/i, "storefront"],
    [/торгов/i, "handbag-simple"],
    [/книг|книж/i, "book-open"],
    [/рядом|поддерж|друга/i, "users"],
    [/подготов|первый приём|узи/i, "stethoscope"],
    [/кормлен/i, "drop-half"],
    [/звонить|телефон/i, "phone"],
    [/kela|пособи|декрет/i, "clipboard-text"],
    [/термос|сумк|дорог[уе]|поездк|рюкзак|самол/i, "backpack"],
    [/безопас|крепл|заглуш|ворот|светоотр/i, "shield-check"],
    [/сапог|обув|ботин/i, "boot"],
    [/шапк|вареж/i, "beanie"],
    [/комбинез|комплект|куртк|брюк|одежд|плед|холодно/i, "hoodie"],
    [/машин|скотч/i, "car"]
  ];
  const motif = (text, other) => {
    const m = MOTIFS.find((x) => x[0].test(text));
    return m ? m[1] : other || "puzzle-piece";
  };
  // Обложка: настоящая фотография, а если её нет, картинка по теме.
  function cover(x, text, inner, cls) {
    const ok = /^data\/img\/[\w.-]+$/.test(x.img || "");
    return `<div class="${cls} ${ok ? "photo" : "obj"}">${ok ? `<img src="${x.img}" alt="" loading="lazy">` : drawn(motif(text), "ic motif")}${inner || ""}</div>`;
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
  const doing = (t) => (t.topic === "Одежда по погоде" ? "Надеваем по порядку" : "Что делать");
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

  function dressTip(b = weather().band) {
    const w = WEATHER[b], known = monthsOld(kid()) != null;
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
  const pic = (x) => `<i class="h-pic ${x.img ? "photo" : "obj"}">${x.img ? `<img src="${x.img}" alt="">` : drawn(x.svg)}</i>`;
  const SUN = "tree", GROW = "plant", HEART = "heart", TALK = "chat-circle-text", COAT = "hoodie", TOYS = "horse", PLAY = "puzzle-piece";

  // ---------- главная ----------
  const ava = (k) => `<span class="h-ava a${kids().indexOf(k) % 4}">${api.esc(kidName(k)[0].toUpperCase())}</span>`;
  // Имя и фото мамы даёт сам Telegram, отдельной регистрации нет. Имя можно исправить, своё храним в телефоне.
  const me = read("mt_me", {}), tgUser = () => (window.Telegram && window.Telegram.WebApp && (window.Telegram.WebApp.initDataUnsafe || {}).user) || {};
  const myName = () => String(me.name || tgUser().first_name || (api.demo ? "Лена" : "")).trim().slice(0, 40);
  const myFace = () => { const url = api.safeUrl(tgUser().photo_url), n = myName();
    return `<span class="h-ava">${n ? api.esc([...n][0].toUpperCase()) : glyph("user")}${url ? `<img src="${api.esc(url)}" alt="" referrerpolicy="no-referrer">` : ""}</span>`; };
  document.addEventListener("error", (e) => { if (e.target.matches && e.target.matches(".h-ava img")) e.target.remove(); }, true); // фото закрыто или не загрузилось: остаётся буква

  // Профиль на весь экран: открывается по кружку слева вверху. Сверху мама, ниже дети и строки с тем, что выбрано сейчас.
  const GLYPH = { lock: "M208 80h-32V56a48 48 0 0 0-96 0v24H48a16 16 0 0 0-16 16v112a16 16 0 0 0 16 16h160a16 16 0 0 0 16-16V96a16 16 0 0 0-16-16ZM96 56a32 32 0 0 1 64 0v24H96Z", save: "M184,32H72A16,16,0,0,0,56,48V224a8,8,0,0,0,12.24,6.78L128,193.43l59.77,37.35A8,8,0,0,0,200,224V48A16,16,0,0,0,184,32Z", city: "M128,16a88.1,88.1,0,0,0-88,88c0,75.3,80,132.17,83.41,134.55a8,8,0,0,0,9.18,0C136,236.17,216,179.3,216,104A88.1,88.1,0,0,0,128,16Zm0,56a32,32,0,1,1-32,32A32,32,0,0,1,128,72Z", langs: "M160,129.89,175.06,160H144.94l6.36-12.7v0ZM224,48V208a16,16,0,0,1-16,16H48a16,16,0,0,1-16-16V48A16,16,0,0,1,48,32H208A16,16,0,0,1,224,48ZM207.16,188.42l-40-80a8,8,0,0,0-14.32,0L139.66,134.8a62.31,62.31,0,0,1-23.61-10A79.61,79.61,0,0,0,135.6,80H152a8,8,0,0,0,0-16H112V56a8,8,0,0,0-16,0v8H56a8,8,0,0,0,0,16h63.48a63.73,63.73,0,0,1-15.3,34.05,65.93,65.93,0,0,1-9-13.61,8,8,0,0,0-14.32,7.12,81.75,81.75,0,0,0,11.4,17.15A63.62,63.62,0,0,1,56,136a8,8,0,0,0,0,16,79.56,79.56,0,0,0,48.11-16.13,78.33,78.33,0,0,0,28.18,13.66l-19.45,38.89a8,8,0,0,0,14.32,7.16L136.94,176h46.12l9.78,19.58a8,8,0,1,0,14.32-7.16Z", chat: "M128,24A104,104,0,0,0,36.18,176.88L24.83,210.93a16,16,0,0,0,20.24,20.24l34.05-11.35A104,104,0,1,0,128,24ZM84,140a12,12,0,1,1,12-12A12,12,0,0,1,84,140Zm44,0a12,12,0,1,1,12-12A12,12,0,0,1,128,140Zm44,0a12,12,0,1,1,12-12A12,12,0,0,1,172,140Z", user: "M230.93,220a8,8,0,0,1-6.93,4H32a8,8,0,0,1-6.92-12c15.23-26.33,38.7-45.21,66.09-54.16a72,72,0,1,1,73.66,0c27.39,8.95,50.86,27.83,66.09,54.16A8,8,0,0,1,230.93,220Z" }; // Phosphor, MIT
  const glyph = (k) => `<svg class="i fill" viewBox="0 0 256 256" aria-hidden="true"><path d="${GLYPH[k]}"/></svg>`;
  let page = null;
  function drawProfile() {
    const { esc } = api, f = fam || {}, n = api.state.saved.size, name = (x) => esc(x.due && !x.name ? "Ждём малыша" : kidName(x));
    const cityName = (CITIES.find(([v]) => v === f.city) || [])[1] || "Не выбран", talk = LANGS.filter(([v]) => (f.langs || []).includes(v)).map((x) => x[1]).join(", ") || "Не выбраны";
    const row = (key, attrs, title, value, tag = "button") => `<${tag} class="s-row" ${attrs}><i class="s-ico ${key}">${glyph(key)}</i><b>${title}</b>${value ? `<span>${value}</span>` : ""}${icon("next")}</${tag}>`;
    const write = api.safeUrl(api.contact) ? row("chat", `href="${esc(api.contact)}" data-ext="1"`, "Написать нам", "", "a") : api.email ? row("chat", 'data-act="mail"', "Написать нам") : "";
    page.innerHTML = `<div class="pf"><button class="pf-x" data-act="profileClose" aria-label="Закрыть">${icon("close")}</button>
      <div class="pf-top">${myFace()}<h2>${esc(myName() || "Профиль")}</h2><button class="pf-edit" data-act="myName">${myName() ? "Изменить имя" : "Как вас зовут?"}</button></div>
      <div class="s-list">${kids().map((x) => `<button class="s-row" data-act="editKid" data-arg="${esc(x.id)}" aria-label="Изменить: ${name(x)}">${ava(x)}<b>${name(x)}</b><span>${kidAge(x)}</span>${icon("next")}</button>`).join("")}
        <button class="s-row" data-act="newKid"><span class="h-ava plus">${icon("plus")}</span><b>${kids().length ? "Добавить ребёнка" : "Рассказать о ребёнке"}</b>${icon("next")}</button></div>
      <div class="s-list">${row("save", n ? 'data-go="places:Сохранённые"' : 'data-act="savedInfo"', "Сохранённые места", n || "")}</div>
      <div class="s-list">${row("city", 'data-act="pickCity"', "Город", cityName)}${row("langs", 'data-act="pickLangs"', "Языки", talk)}</div>
      ${write || api.privacy ? `<div class="s-list">${write}${api.privacy ? row("lock", 'data-act="privacy"', "Конфиденциальность") : ""}</div>` : ""}
      <p class="pf-note">Данные хранятся только в этом телефоне<br><button data-act="wipeAsk">Удалить мои данные</button></p></div>`;
  }
  function profile() {
    if (!page) { page = document.createElement("dialog"); page.className = "profile"; page.setAttribute("aria-label", "Профиль"); document.body.appendChild(page); }
    drawProfile();
    if (!page.open) page.showModal();
  }
  const redrawProfile = () => { if (page && page.open) drawProfile(); };
  const pick = (title, act, list, on, foot = "") => openSheet(`<h2>${title}</h2><div class="s-pick">${list.map(([v, l]) => `<button data-act="${act}" data-arg="${v}" aria-pressed="${on(v)}">${l}${icon("check")}</button>`).join("")}</div>${foot}`);
  const pickLangs = () => pick("Языки", "myLang", LANGS, (v) => ((fam && fam.langs) || []).includes(v), '<button class="h-btn wide" data-act="close">Готово</button>');
  function saveFam(x) { fam = { kids: [], active: "", city: "", langs: [], ...fam, ...x }; save("mt_family", fam); }
  // Анкета ребёнка закрывает весь экран, после неё возвращаемся в профиль.
  function kidFromProfile(add) { page.close(); startSetup(add); ui.back = true; }
  const FAMILY = `<svg class="i fill family" viewBox="0 0 256 256" aria-hidden="true"><circle cx="84" cy="72" r="32"/><circle cx="172" cy="72" r="32"/><path d="M28 196v-30a56 56 0 0 1 100-34 56 56 0 0 1 100 34v30a12 12 0 0 1-12 12H40a12 12 0 0 1-12-12z"/><g class="kid"><circle cx="128" cy="142" r="25"/><path d="M84 224v-6a44 44 0 0 1 88 0v6a8 8 0 0 1-8 8H92a8 8 0 0 1-8-8z"/></g></svg>`;
  function hero() {
    const { esc } = api, k = kid(), n = monthsOld(k), wk = weekOf(k), W = weather(), w = WEATHER[W.band], t = dressTip();
    // Слева значок семьи (это вход в профиль), рядом все дети с возрастом. По нажатию советы переключаются на другого ребёнка.
    const kidText = (x) => `<b>${esc(x.due && !x.name ? "Ждём малыша" : kidName(x))}</b>${kidAge(x)}`;
    const who = `<div class="h-family"><button class="h-other" data-act="profile" aria-label="Профиль и настройки"><span class="h-ava">${FAMILY}</span></button>${!k
      ? `<button class="h-me" data-act="setup"><span><b>Расскажите о ребёнке</b>подстроим всё под возраст</span></button>`
      : kids().length === 1 ? `<button class="h-me" data-act="profile"><span>${kidText(k)}</span></button>`
      : `<div class="h-kids" role="group" aria-label="Чьи советы показать">${kids().map((x) => `<button data-act="kid" data-arg="${esc(x.id)}" aria-pressed="${x === k}">${kidText(x)}</button>`).join("")}</div>`}</div>`;
    const pram = n != null && n < 12, art = wk != null ? `<div class="art one" aria-hidden="true"><i>${painted("flower-lotus")}</i></div>` : scene(pram ? ["baby-carriage", ...OUTFIT[w.key].filter((x) => !["boot", "sneaker", "pants"].includes(x)).slice(0, 3)] : OUTFIT[w.key], "art");
    const hasDress = (api.state.data.tips || []).some((x) => x.topic === "Одежда по погоде" && x.tMin != null);
    const steady = wk == null && W.known && W.same > STEADY, small = steady && !ui.wide, soon = nextText(W);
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
      ${steady ? `<button class="h-fold" data-act="wide" aria-expanded="true">Свернуть${icon("down")}</button>` : ""}
    </section>`;
  }

  // ---------- сторис ----------
  const CARE = "Дети развиваются в разном темпе. Если что-то беспокоит, спросите у вашего врача или в neuvola.";
  function stories() {
    const k = kid(), out = [], all0 = api.state.data.tips || [];
    const add = (id, label, svg, slides) => { if (slides.length) out.push({ id, label, svg, slides }); };
    const plain = (over) => (t) => ({ over, title: t.title, text: t.text });
    const planned = (over) => (t) => ({ over, title: t.title, text: t.text, act: "planTip", arg: all0.indexOf(t), label: "Добавить в план" });
    const s = stages()[stageNow(k)], w = worry(), t = dressTip(), a = advice(), W0 = weather();
    if (weekOf(k) != null) {
      own(k).filter((x) => x.topic === WAIT).slice(0, 7).forEach((x, i) => {
        const steps = [{ over: weeksText(x), title: x.title, text: x.text }, ...todos(x).map((y) => ({ over: "Что делать", title: y.short, text: y.text }))];
        if (x.kind) Object.assign(steps[steps.length - 1], { go: "kind:" + x.kind, label: "Найти специалиста" });
        add("w" + i, x.short || x.title, motif(`${x.short} ${x.title}`), steps);
      });
      return out;
    }
    if (w) add("worry", w.short, motif(`${w.short} ${w.title}`, HEART), worrySlides(w));
    if (s) add("now", `${k.name || "Ребёнок"} сейчас`, GROW, [{ over: ageText(monthsOld(k)), title: s.short, text: s.text }, ...todos(s).map((x) => ({ over: "Что делать", title: x.short, text: x.text })), { over: "Важно помнить", title: "У каждого свой темп", text: CARE }]);
    add("dress", "Как одеть", COAT, [...(t ? [{ over: W0.known ? `Сейчас ${deg(W0.now.t)}` : "По погоде", title: t.title, text: t.text, ...(t.todo ? { act: "dress", label: "Что под что надеть" } : {}) }] : []), ...own(k).filter((x) => x.topic === "Одежда по погоде" && x.tMin == null).map(plain("Полезно знать"))]);
    const turn = (list) => list.map((_, i) => list[(i + dayNo) % list.length]).slice(0, 4);
    add("game", "Во что играть", PLAY, turn(games(k)).map(planned("Поиграть дома")));
    add("walk", "На прогулке", SUN, turn(walks()).map(planned("На улице")));
    if (a.length) add("advice", `Советует ${a[0].authorRole || a[0].author}`, TALK, a.map((x) => ({ over: [x.authorRole, x.author].filter(Boolean).join(", "), title: x.short || x.title, text: x.text, go: "specialists", label: "Все специалисты" })));
    add("toys", "Про игрушки", TOYS, own(k).filter((x) => x.topic === "Игрушки и развивашки" && !x.short).map(plain("Игрушки")));
    return out;
  }
  // Если у совета указан специалист (колонка «Что это»), на последнем шаге есть кнопка, которая открывает таких специалистов.
  const askExpert = (t, slides) => { if (t.kind && t.topic === "Что волнует") Object.assign(slides[slides.length - 1], { go: "kind:" + t.kind, label: "Найти специалиста", act: null }); return slides; };
  const worrySlides = (w) => askExpert(w, [{ over: "Сейчас волнует", title: w.title, text: w.text }, ...todos(w).map((x, i) => ({ over: `Шаг ${i + 1}`, title: x.short, text: x.text }))]);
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
  // Куда сходить беременной: встречи, где ждут и будущих мам, потом студии и массаж.
  function pregnantBlock() {
    const { esc, state, cityOk, tz } = api, names = new Set();
    const meet = nearEvents().filter((e) => (e.moms || []).includes("беременным") && !names.has(e.place) && names.add(e.place)).slice(0, 2);
    const spots = (state.data.places || []).filter((p) => cityOk(p) && (p.moms || []).includes("беременным")), mix = [];
    const rows = ["йога и спорт", "встречи", "массаж"].map((k) => spots.filter((p) => p.moms.includes(k))); // по одному каждого вида, чтобы был выбор
    for (let i = 0; rows.some((x) => x[i]); i++) rows.forEach((x) => { if (x[i] && !mix.includes(x[i])) mix.push(x[i]); });
    if (!meet.length && !mix.length) return "";
    const card = (act, id, what, name, foot) => `<button class="h-person h-mom" data-act="${act}" data-arg="${esc(id)}"><small>${esc(what)}</small><b>${esc(name)}</b><em>${esc(foot)}</em></button>`;
    return `<section>${head("Куда сходить беременной", "places:Для мам:беременным")}<div class="h-scroll">${meet.map((e) => card("event", e.id, "Встреча", e.place, new Date(e.start).toLocaleDateString("ru-RU", { day: "numeric", month: "short", timeZone: tz }) + (e.free ? ", бесплатно" : "")))
      .concat(mix.slice(0, 6).map((p) => card("place", p.id, p.moms.includes("йога и спорт") ? "Йога и спорт" : p.moms.includes("массаж") ? "Массаж" : "Встреча", p.name, p.free ? "Бесплатно" : p.price || "Цена на сайте"))).join("")}</div></section>`;
  }
  // Быстрые входы: главные разделы плитками, как в приложениях банков.
  function tiles() {
    const born = weekOf(kid()) == null;
    const list = [["pinwheel", "Игровые", "places:Игровые"], ["books", "Библиотеки", "places:Библиотеки"], ["handbag-simple", "Торговые центры", "places:Торговые центры"],
      ["bank", "Музеи", "places:Музеи"], ["storefront", "Детские магазины", "places:Детские магазины"], ["map-pin", "Все места", "places"]];
    if (!born) list.splice(0, 1, ["flower-lotus", "Роды", "birth"]);
    else if (kid() && monthsOld(kid()) < 12) list.splice(0, 1, ["flower-lotus", "Студии для мам", "places:Для мам:с малышом"]); // до года игровые ещё рано
    return `<section class="h-tiles three" aria-label="Разделы">${list.map(([i, name, go]) => `<button data-go="${go}"><i>${painted(i)}</i><span>${name}</span></button>`).join("")}</section>`;
  }
  function storyRow() {
    const list = stories();
    if (!list.length) return "";
    // Все карточки видны сразу, без прокрутки вбок. Ряды полные, остальное во вкладке «Советы».
    const first = list.slice(0, list.length > 5 ? 6 : list.length > 2 ? 3 : list.length);
    return `<section class="h-stories">${head("Все советы", "tips")}<div class="h-grid">${first.map((x) => `<button class="h-story${seen.ids.includes(x.id) ? " seen" : ""}" data-act="story" data-arg="${x.id}">
      ${painted(x.svg)}<b><span>${api.esc(x.label)}</span></b></button>`).join("")}</div></section>`;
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
  const only = (id) => /^t\d+$/.test(id); // советы из списка прочитанными не отмечаем
  function drawStory() {
    const { esc } = api, x = show.list[show.i], z = x.slides[show.n], sec = Math.round(4 + (z.title.length + z.text.length) / 13);
    if (!only(x.id) && !seen.ids.includes(x.id)) { seen.ids.push(x.id); save("mt_seen", seen); }
    const added = z.act === "planTip" && inPlan("t:" + z.title);
    show.body.innerHTML = `<div class="st"><div class="st-bars">${x.slides.map((_, i) => `<i class="${i < show.n ? "full" : i === show.n ? "now" : ""}"><b style="animation-duration:${sec}s"></b></i>`).join("")}</div>
      <div class="st-top"><span>${esc(x.label)}</span><button data-act="storyClose" aria-label="Закрыть">${icon("close")}</button></div>
      <button class="st-zone prev" data-act="storyStep" data-arg="-1" aria-label="Назад"></button><button class="st-zone next" data-act="storyStep" data-arg="1" aria-label="Дальше"></button>
      <i class="st-art">${painted(x.svg)}</i>
      <div class="st-text" aria-live="polite"><small>${esc(z.over)}</small><h2>${esc(z.title)}</h2><p>${esc(z.text)}</p></div>
      <div class="st-foot">${z.label ? `<button class="h-btn wide" ${z.go ? `data-go="${esc(z.go)}"` : `data-act="${z.act}" data-arg="${z.arg}"`}${added ? " disabled" : ""}>${added ? "Уже в плане" : esc(z.label)}</button>` : ""}</div></div>`;
  }
  // Главная тема раздела «Советы»: то, что волнует в этом возрасте.
  window.homeFocus = function () {
    const { esc } = api, w = worry(), k = kid();
    if (!k) return `<button class="focus" data-act="setup"><small>Советы под возраст</small><b>Расскажите о ребёнке</b><span class="h-btn">Заполнить</span></button>`;
    if (weekOf(k) != null) {
      const t = own(k).find((x) => x.topic === WAIT);
      return t ? `<button class="focus" data-act="tip" data-arg="${api.state.data.tips.indexOf(t)}">${drawn(motif(`${t.short} ${t.title}`, HEART))}<small>Сейчас важно · ${kidAge(k)}</small><b>${esc(t.title)}</b><span class="h-btn">Что делать</span></button>` : "";
    }
    if (!w) return "";
    return `<button class="focus" data-act="worry">${drawn(motif(`${w.short} ${w.title}`, HEART))}<small>Сейчас волнует · ${esc(k.name || "ребёнок")}, ${ageText(monthsOld(k))}</small><b>${esc(w.title)}</b><span class="h-btn">Что помогает</span></button>`;
  };
  // Строка списка советов: рисунок по теме, заголовок, подробности в шторке.
  const LOOK = { "Одежда по погоде": COAT, "Развитие": GROW, "Игры и занятия": PLAY, "На прогулке": SUN, "Что волнует": HEART, "Игрушки и развивашки": TOYS };
  // Темы вкладки «Советы»: картинки вместо ленты тегов, чтобы все темы были видны сразу.
  const TOPIC_ART = { [WAIT]: "baby-carriage", "Одежда по погоде": COAT, "Развитие": GROW, "Игры и занятия": PLAY, "На прогулке": SUN, "Что волнует": HEART };
  window.homeTopics = (topics) => `<section class="h-tiles tip-topics" aria-label="Темы">${topics.map((t) => `<button data-topic="${api.esc(t)}"><i>${painted(TOPIC_ART[t] || "handbag-simple")}</i><span>${api.esc(t)}</span></button>`).join("")}</section>`;
  // Совет открывается историей, дальше листаются остальные советы этой же темы.
  function openTipStory(i) {
    const all0 = api.state.data.tips, row = document.querySelector(`.tip-row[data-act="tipStory"][data-arg="${i}"]`);
    const ids = [...row.closest(".tip-list").querySelectorAll('[data-act="tipStory"]')].map((x) => Number(x.dataset.arg));
    openStory("t" + i, ids.map((n) => {
      const t = all0[n], act = ["Игры и занятия", "На прогулке"].includes(t.topic) ? { act: "planTip", arg: n, label: "Добавить в план" } : {};
      const slides = [{ over: t.author ? `Советует ${[t.author, t.authorRole].filter(Boolean).join(", ")}` : t.topic, title: t.title, text: t.text, ...act }, ...todos(t).map((x) => ({ over: doing(t), title: x.short, text: x.text }))];
      askExpert(t, slides);
      if (t.topic === "Развитие") slides.push({ over: "Важно помнить", title: "У каждого свой темп", text: CARE });
      return { id: "t" + n, label: t.topic, svg: motif(`${t.short} ${t.title}`, LOOK[t.topic]), slides };
    }));
  }
  window.homeTipRow = function (t, i, meta) {
    const svg = motif(`${t.short} ${t.title}`, LOOK[t.topic]);
    return `<button class="tip-row" data-act="${t.ad || api.safeUrl(t.url) || !LOOK[t.topic] && t.topic !== WAIT || t.topic === "Игрушки и развивашки" ? "tip" : "tipStory"}" data-arg="${i}">${pic({ svg, img: /^data\/img\/[\w.-]+$/.test(t.img || "") ? t.img : "" })}<span><b>${api.esc(t.title)}</b><small>${t.ad ? "Реклама" : api.esc(meta)}</small></span>${icon("next")}</button>`;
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
    toast(`Добавлено на ${dayName(item.date, true)}`, `<button data-act="toPlan" data-arg="${item.date}">Открыть план</button>`);
  }
  // Дела, которые исчезнут вместе с ребёнком. Даты беременности уходят, когда больше никого не ждут.
  const kidPlan = (id) => { const k = kids().find((x) => x.id === id), last = k && k.due && !kids().some((x) => x.due && x !== k);
    return planner.own.filter((x) => x.who === id || (last && /^d:/.test(x.ref || ""))); };
  const unplan = (test) => { planner.own = planner.own.filter((x) => !test(x)); savePlan(); };
  let toastTimer = 0;
  function toast(text, button, ms = 4500) {
    let box = document.getElementById("toast");
    if (!box) { box = document.createElement("div"); box.id = "toast"; box.setAttribute("role", "status"); }
    (document.querySelector("dialog[open]") || document.body).appendChild(box); // поверх открытой шторки
    box.innerHTML = `<span>${api.esc(text)}</span>${button}`;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => box.remove(), ms);
  }
  window.homePlus = function (e) {
    const on = inPlan("e:" + e.id);
    return `<button class="h-add" data-act="planEvent" data-arg="${api.esc(e.id)}" aria-pressed="${on}" aria-label="${on ? "В плане, убрать" : "В план"}: ${api.esc(e.title)}">${icon(on ? "check" : "plus")}${on ? "В плане" : "Добавить"}</button>`;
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
      list.push({ item: eventItem(e), kind: `Событие в ${api.fmtTime(e.start)}`, title: e.title, text: e.description || "", img: e.img, svg: motif(e.title) });
    }
    if (!k) return list;
    const who = many ? `, ${kidName(k)}` : "", s = stages()[stageNow(k)];
    const set = slot === "am" ? walks(b).map((t) => ({ kind: "На прогулке", title: t.title, text: t.text, who: "all", svg: motif(t.title, SUN) }))
      : slot === "day" ? games(k, b).map((t) => ({ kind: "Поиграть дома" + who, title: t.title, text: t.text, who: k.id, svg: motif(t.title, PLAY) }))
      : s ? todos(s).map((t) => ({ kind: "Полезно в этом возрасте" + who, title: t.short, text: t.text, who: k.id, svg: motif(t.short, GROW) })) : [];
    if (k.due && slot === "day") set.push(...own(k).filter((t) => t.topic === WAIT).map((t) => ({ kind: "Для будущей мамы", title: t.title, text: t.text, who: "mom", svg: motif(`${t.short} ${t.title}`) })));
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
    const ideas = [], rows = Object.entries(SLOTS).map(([slot, [name, end]]) => {
      const mine = onDay(day).filter((x) => slotOf(x) === slot).sort((a, b) => (a.time || "99").localeCompare(b.time || "99")), late = today && hour >= end, x = mine.length || late ? null : idea(slot);
      if (x) ideas.push([slot, name, x]);
      if (!mine.length) return "";
      return `<div class="pl-slot"><h3>${name}</h3>${mine.map((m) => {
        const on = today && done.ids.includes(m.id), k = kids().find((y) => y.id === m.who);
        const sub = [m.time, m.who === "mom" ? "для мамы" : k && kids().length > 1 ? kidName(k) : "", m.daily ? "каждый день" : "", m.time && m.note ? m.note : ""].filter(Boolean).join(" · ");
        return `<div class="pl-item${on ? " on" : ""}"><button class="h-do" data-act="planItem" data-arg="${esc(m.id)}"><span><b>${esc(m.text)}</b>${sub ? `<small>${esc(upper(sub))}</small>` : ""}</span></button>
          ${today ? `<button class="h-check" data-act="check" data-arg="${esc(m.id)}" aria-pressed="${on}" aria-label="Готово: ${esc(m.text)}">${icon("check")}</button>` : ""}</div>`;
      }).join("")}</div>`;
    }).join("");
    return `<section class="h-plan">${head("Мой план")}<div class="h-scroll pl-days p-chips">${strip}</div>
      ${rows || `<p class="h-empty">${today && hour >= 17 ? "На сегодня всё. Загляните в завтра" : "Пока пусто. Добавьте событие или своё дело"}</p>`}
      <button class="pl-own" data-act="own">${icon("plus")}Добавить своё</button></section>
      ${ideas.length ? `<section class="h-ideas">${head(`Идеи на ${dayName(day, true)}`)}${ideas.map(([slot, name, x]) => `<div class="pl-idea"><button class="h-do" data-act="idea" data-arg="${slot}">${pic(x)}<span><small>${name} · ${esc(x.kind[0].toLowerCase() + x.kind.slice(1))}</small><b>${esc(x.title)}</b></span></button><button class="h-add" data-act="planIdea" data-arg="${slot}" aria-label="Добавить в план: ${esc(x.title)}">${icon("plus")}</button></div>`).join("")}</section>` : ""}`;
  }
  // Своё дело: что, когда и для кого.
  function ownSheet() {
    const { esc } = api, f = ui.form, chips = (act, list, cur) => `<div class="p-chips">${list.map(([v, l]) => `<button data-act="${act}" data-arg="${esc(v)}" aria-pressed="${v === cur}">${esc(l)}</button>`).join("")}</div>`;
    openSheet(`<h2>${f.extra ? "Когда пойдёте?" : "Своё дело"}</h2>
      <input id="p-text" class="p-text" type="text" maxlength="60" autocomplete="off" aria-label="Что добавить" placeholder="Например, педиатр" value="${esc(f.text)}">
      ${f.extra ? "" : `<div class="p-chips">${["Приём в neuvola", "Кружок", "Встреча с подругой", "Час для себя"].map((x) => `<button data-act="quick" data-arg="${x}">${x}</button>`).join("")}</div>`}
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
    const { esc, fmtTime, dayKey, tz } = api, t0 = Date.now(), names = new Set();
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
        return `<div class="h-event"><button class="open" data-act="event" data-arg="${esc(e.id)}">${inner}</button>${window.homePlus(e)}</div>`;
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
        <small>${t.ad ? "Реклама" : t.season ? BUY[ui.buy].label : esc(goodKind(t))}</small><b>${esc(t.ad ? t.title : t.short)}</b>${api.safeUrl(t.url) ? `<em>${esc(t.example || "Посмотреть")}${icon("out")}</em>` : ""}</button>`).join("")}</div></section>`;
  }

  function experts() {
    const { esc } = api, a = advice()[0], list = people().slice(0, 7);
    if (!a && !list.length) return "";
    return `<section class="h-people">${kid() && kid().due ? head("Специалисты для мамы", "birth") : head("Специалисты", "specialists")}
      ${a ? `<button class="h-advice" data-act="story" data-arg="advice"><span class="h-who"><i>${esc(a.author[0])}</i><span><b>${esc(a.author)}</b>${esc(a.authorRole || "")}</span></span><strong>${esc(a.short || a.title)}</strong><em>Прочитать совет</em></button>` : ""}
      ${list.length ? `<div class="h-scroll">${list.map((p) => `<button class="h-person" data-act="person" data-arg="${esc(p.id)}">${api.personFace(p)}<b>${esc(p.specialty)}</b><small>${esc(p.name)}</small><em>${esc(api.personPrice(p))}</em></button>`).join("")}</div>` : ""}</section>`;
  }

  window.renderHome = function () {
    if (!fam && ui.step < 0) startSetup();
    return `<div class="home">${hero()}<div class="h-body">${weekOf(kid()) != null ? storyRow() + pregnantBlock() + datesBlock() + tiles() + experts() + events() + plan() + buyBlock() : events() + storyRow() + tiles() + plan() + buyBlock() + experts()}${api.cta("suggestPlace", "Предложить место")}</div></div>`;
  };

  // ---------- подробности: шторка снизу ----------
  let sheet = null;
  function openSheet(html) {
    if (!sheet) {
      sheet = document.createElement("dialog");
      sheet.className = "sheet";
      sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); });
      sheet.addEventListener("close", () => { if (show.box) show.box.classList.remove("hold"); });
      document.body.appendChild(sheet);
    }
    sheet.innerHTML = `<div class="sheet-in"><button class="sheet-x" data-act="close" aria-label="Закрыть">${icon("close")}</button>${html}</div>`;
    if (!sheet.open) sheet.showModal();
  }
  // Одежда по порядку: что на тело, что сверху, какие носки.
  const layers = (t) => { const list = todos(t); return list.length ? `<h3>${doing(t)}</h3><ol class="h-todo layers">${list.map((x) => `<li><b>${api.esc(x.short)}</b>${api.esc(x.text)}</li>`).join("")}</ol>` : ""; };
  const all = (topic, text) => `<button class="h-btn wide" data-go="tips:${topic}">${text}</button>`;
  // ---------- знакомство ----------
  const isSaved = (k) => kids().some((x) => x.id === k.id);
  const blank = () => ({ id: "k" + Date.now().toString(36), name: "", y: "", m: "", d: "" });
  function startSetup(add) {
    const f = fam || {};
    ui.step = 0;
    ui.draft = { kids: kids().map((k) => ({ ...k })), i: Math.max(0, kids().indexOf(kid())), city: f.city || "", langs: f.langs && f.langs.length ? [...f.langs] : ["ru"] };
    if (add === true || !ui.draft.kids.length) { ui.draft.kids.push(blank()); ui.draft.i = ui.draft.kids.length - 1; }
    drawSetup();
  }
  const SET = { baby: ["horse", "baby", "pinwheel"], due: ["plant", "flower-lotus", "heart"], city: ["tree-evergreen", "house-line", "buildings"], talk: ["chat-circle-text", "translate", "hand-waving"] };
  const setPic = (key) => `<div class="set-art" aria-hidden="true">${SET[key].map((x) => `<i>${painted(x)}</i>`).join("")}</div>`;

  function drawSetup() {
    const { esc } = api, D = ui.draft, d = ui.step ? D : D.kids[D.i], edit = kids().length > 0;
    let box = document.getElementById("setup");
    if (!box) { box = document.createElement("div"); box.id = "setup"; document.body.appendChild(box); document.body.classList.add("in-setup"); }
    const opts = (from, to, pick, label, name) => { let h = `<option value="">${label}</option>`; const up = to >= from;
      for (let v = from; up ? v <= to : v >= to; up ? v++ : v--) h += `<option value="${v}"${v === pick ? " selected" : ""}>${name ? name(v) : v}</option>`; return h; };
    const step = [
      () => `${D.kids.length > 1 ? "" : setPic(d.due ? "due" : "baby")}<h1>${d.due ? "Когда ждёте малыша?" : "Кто у вас растёт?"}</h1>
        ${D.kids.length > 1 ? `<div class="p-chips">${D.kids.map((k, i) => `<button data-act="setKid" data-arg="${i}" aria-pressed="${i === D.i}">${esc(k.name || (k.due ? "Малыш" : `Ребёнок ${i + 1}`))}</button>`).join("")}</div>` : ""}
        <div class="set-kind" role="group" aria-label="Малыш уже родился?"><button data-act="setDue" data-arg="" aria-pressed="${!d.due}">Уже родился</button><button data-act="setDue" data-arg="1" aria-pressed="${Boolean(d.due)}">Жду малыша</button></div>
        <label for="s-name">Имя</label><input id="s-name" type="text" maxlength="20" autocomplete="off" value="${esc(d.name)}" placeholder="Можно не указывать">
        <span class="set-label" id="s-born">${d.due ? "Предполагаемая дата родов" : "Дата рождения"}</span><div class="set-date" role="group" aria-labelledby="s-born">
          <select id="s-d" aria-label="День">${opts(1, 31, d.d, "День")}</select><select id="s-m" aria-label="Месяц">${opts(1, 12, d.m, "Месяц", (v) => MONTHS[v - 1])}</select><select id="s-y" aria-label="Год">${d.due ? opts(now.getFullYear() - (month ? 0 : 1), now.getFullYear() + 1, d.y, "Год") : opts(now.getFullYear(), now.getFullYear() - 12, d.y, "Год")}</select></div>
        <p class="set-err" role="alert"></p>
        <div class="set-more"><button data-act="setAdd">Добавить ещё ребёнка</button>${isSaved(d) ? `<button class="danger" data-act="setDel">Удалить профиль</button>` : D.kids.length > 1 ? `<button data-act="setDel">Не добавлять</button>` : ""}</div>`,
      () => `${setPic("city")}<h1>Где вы живёте?</h1><button class="set-geo" data-act="setGeo">${icon("pin")}<span aria-live="polite">${ui.geoText || (geo.on ? `Рядом: ${esc(geo.place)}` : "Определить по геопозиции")}</span></button><div class="set-opts">${CITIES.map(([v, l]) => `<button data-act="city" data-arg="${v}" aria-pressed="${d.city === v}">${l}</button>`).join("")}</div>`,
      () => `${setPic("talk")}<h1>На каких языках вам удобно?</h1><div class="set-opts two">${LANGS.map(([v, l]) => `<button data-act="lang" data-arg="${v}" aria-pressed="${d.langs.includes(v)}">${l}</button>`).join("")}</div>`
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
    if (ui.back) { ui.back = false; setTimeout(profile); } // после перерисовки главной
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
    api.setFilter("age", window.homeBase().age);
    if (fam.city) api.setFilter("city", [fam.city]);
  }
  window.homePosition = position;
  // Город и возраст из анкеты: в счётчике фильтров их не показываем.
  window.homeBase = () => ({ city: fam && fam.city ? [fam.city] : [], age: [...new Set(kids().map((k) => (k.due ? 0 : monthsOld(k))).filter((n) => n != null).map(groupFor))] });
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
    profile: () => profile(),
    profileClose: () => { const t = document.getElementById("toast"); if (t) document.body.appendChild(t); page.close(); },
    myName: () => { openSheet(`<h2>Как вас зовут?</h2><input id="my-name" class="p-text" type="text" maxlength="40" autocomplete="given-name" aria-label="Ваше имя" value="${api.esc(myName())}"><button class="h-btn wide" data-act="saveName">Сохранить</button>`); },
    saveName: () => { me.name = document.getElementById("my-name").value.trim(); save("mt_me", me); api.render(); redrawProfile(); sheet.close(); }, // пустое поле вернёт имя из Telegram
    pickCity: () => pick("Город", "myCity", CITIES, (v) => fam && fam.city === v),
    myCity: (v) => { saveFam({ city: v }); api.setFilter("city", [v]); api.render(); redrawProfile(); sheet.close(); },
    pickLangs: () => pickLangs(),
    myLang: (v) => { const l = (fam && fam.langs) || []; saveFam({ langs: l.includes(v) ? l.filter((x) => x !== v) : l.concat(v) }); api.render(); redrawProfile(); pickLangs(); },
    savedInfo: () => openSheet('<h2>Сохранённых мест пока нет</h2><p>Нажмите флажок в углу карточки, и место появится здесь.</p><button class="h-btn wide" data-go="places">Посмотреть места</button>'),
    editKid: (id) => { kidFromProfile(); ui.draft.i = kids().findIndex((k) => k.id === id); drawSetup(); },
    newKid: () => kidFromProfile(true),
    privacy: () => fetch("privacy.html").then((r) => { if (!r.ok) throw r; return r.text(); }).then((t) => {
      const main = new DOMParser().parseFromString(t, "text/html").querySelector("main"); window.fillPrivacy(main); openSheet(`<div class="legal">${main.innerHTML}</div>`);
    }).catch(() => openSheet("<h2>Не удалось открыть</h2><p>Проверьте интернет и попробуйте ещё раз.</p>")),
    wipeAsk: () => openSheet(`<h2>Удалить все данные?</h2><p>Сотрутся дети, план, сохранённые места и настройки в этом телефоне. Вернуть их не получится.</p><button class="h-btn wide" data-act="wipe">Удалить</button><button class="h-btn soft wide" data-act="close">Оставить</button>`),
    wipe: () => { Object.keys(localStorage).filter((k) => k.startsWith("mt_")).forEach((k) => localStorage.removeItem(k)); location.reload(); },
    mail: () => { const m = api.esc(api.email); openSheet(`<h2>Написать нам</h2><p>Вопрос, ошибка или идея: напишите на почту.</p><p class="mail-to">${m}</p><a class="h-btn wide" href="mailto:${m}">Открыть почту</a><button class="h-btn soft wide" data-act="mailCopy">Скопировать адрес</button>`); },
    mailCopy: () => { const el = document.querySelector(".mail-to"), done = () => { const btn = document.querySelector('[data-act="mailCopy"]'); if (btn) btn.textContent = "Скопировано"; };
      const old = () => { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); if (document.execCommand("copy")) done(); };
      if (navigator.clipboard) navigator.clipboard.writeText(api.email).then(done, old); else old(); },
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
      const D = ui.draft, d = kids().find((k) => k.id === D.kids[D.i].id);
      if (!d) { D.kids.splice(D.i, 1); D.i = 0; drawSetup(); return; } // ещё не сохранён, спрашивать нечего
      const n = kidPlan(d.id).length, rest = kids().length > 1;
      openSheet(`<h2>${d.due ? "Удалить данные о беременности?" : d.name ? `Удалить профиль «${api.esc(d.name)}»?` : "Удалить профиль ребёнка?"}</h2>
        <p>Удалим ${d.due ? "срок родов" : "имя и дату рождения"}${n ? ` и ${plural(n, "дело", "дела", "дел")} из плана` : ""}. ${rest ? "Остальные дети, общие дела," : "Общие дела,"} сохранённые места, город и языки останутся.</p>
        <button class="h-btn wide" data-act="kidDrop" data-arg="${api.esc(d.id)}">Удалить</button><button class="h-btn soft wide" data-act="close">Оставить</button>`);
    },
    // Удаление действует сразу. Несколько секунд его можно отменить: ребёнок и его дела вернутся на место.
    kidDrop: (id) => {
      const list = kids(), at = list.findIndex((k) => k.id === id); if (at < 0) return;
      ui.undo = { kid: list[at], at, active: fam.active === id, own: kidPlan(id) };
      // Правки, которые мама успела внести в анкеты других детей, не теряем.
      const left = ui.draft.kids.filter((k) => k.id !== id && (k.due ? k.y : monthsOld(k) != null)), gone = ui.undo.own;
      saveFam({ kids: left, active: fam.active === id ? (left[0] || {}).id || "" : fam.active });
      unplan((x) => gone.includes(x));
      sheet.close(); applyFamily(); endSetup(); api.render();
      setTimeout(() => toast("Профиль удалён", '<button data-act="kidBack">Вернуть</button>', 8000)); // после возврата в профиль
    },
    kidBack: () => {
      const u = ui.undo, box = document.getElementById("toast"); if (box) box.remove();
      if (!u) return;
      ui.undo = null;
      const list = [...kids()]; list.splice(u.at, 0, u.kid);
      saveFam({ kids: list, active: u.active || !fam.active ? u.kid.id : fam.active });
      planner.own = planner.own.concat(u.own); savePlan();
      applyFamily(); api.render(); redrawProfile();
    },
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
      const again = sheet && sheet.open && sheet.querySelector(`[data-act="planEvent"][data-arg="${CSS.escape(id)}"]`);
      if (again) again.outerHTML = window.homePlus(e);
      api.render();
    },
    event: (id) => openSheet(api.eventPage(id)),
    place: (id) => openSheet(api.placePage(id)),
    save: (id) => {
      const open = sheet && sheet.open && sheet.querySelector('[data-act="save"]');
      api.savePlace(id); api.render(); if (open) openSheet(api.placePage(id));
    },
    planPlace: (id) => {
      const p = api.state.data.places.find((x) => String(x.id) === id);
      ui.form = { text: p.name.slice(0, 60), date: planDay(), slot: "am", time: "", who: "all", daily: false, extra: { ref: "p:" + id, note: p.address || p.district || "" } }; ownSheet();
    },
    planItem: (id) => {
      const { esc, safeUrl } = api, x = planner.own.find((y) => y.id === id), [kind, ref] = [String(x.ref || "")[0], String(x.ref || "").slice(2)];
      const source = kind === "e" ? api.state.data.events.some((y) => String(y.id) === ref) && "event" : kind === "p" ? api.state.data.places.some((y) => String(y.id) === ref) && "place" : "";
      openSheet(`<h2>${esc(x.text)}</h2>${x.note ? `<p>${esc(x.note)}</p>` : ""}
        ${x.time ? `<p class="h-care">${esc(upper(x.daily ? "каждый день" : dayName(x.date || isoDay(), true)))}, ${esc(x.time)}</p>` : `<span class="p-label">Когда</span><div class="p-chips">${Object.entries(SLOTS).map(([k, v]) => `<button data-act="move" data-arg="${esc(id)}:${k}" aria-pressed="${slotOf(x) === k}">${v[0]}</button>`).join("")}</div>`}
        ${source ? `<button class="h-btn wide" data-act="${source}" data-arg="${esc(ref)}">Подробнее</button>` : safeUrl(x.url) ? `<a class="h-btn wide" href="${esc(x.url)}" data-ext="1">Подробнее</a>` : ""}<button class="p-back" data-act="drop" data-arg="${esc(id)}">Убрать из плана</button>`);
    },
    move: (a) => { const [id, slot] = a.split(":"); planner.own.find((x) => x.id === id).slot = slot; savePlan(); api.render(); ACT.planItem(id); },
    drop: (id) => { unplan((x) => x.id === id); sheet.close(); api.render(); },
    own: () => { ui.form = { text: "", date: planDay(), slot: planDay() === isoDay() && hourNow() >= 17 ? "eve" : "day", time: "", who: "all", daily: false }; ownSheet(); },
    quick: (x) => { readOwn(); ui.form.text = x; if (x === "Час для себя") ui.form.who = "mom"; ownSheet(); },
    ownDay: (d) => { readOwn(); ui.form.date = d; ownSheet(); },
    slot: (k) => { readOwn(); ui.form.slot = k; ui.form.time = ""; ownSheet(); },
    story: (id) => openStory(id),
    tipStory: (i) => openTipStory(Number(i)),
    worry: () => { const w = worry(); openStory("worry", [{ id: "worry", label: "Сейчас волнует", svg: motif(`${w.short} ${w.title}`, HEART), slides: worrySlides(w) }]); },
    storyStep: (d) => stepStory(Number(d)),
    storyClose: () => show.box.close(),
    tip: (i) => {
      const { esc, safeUrl } = api, t = api.state.data.tips[i], list = todos(t);
      openSheet(`${t.ad ? `<span class="tag ad">Реклама</span>` : ""}<h2>${esc(t.title)}</h2>${t.author ? `<p class="h-care">Советует ${esc([t.author, t.authorRole].filter(Boolean).join(", "))}</p>` : ""}<p>${esc(t.text)}</p>
        ${list.length ? `<h3>${doing(t)}</h3><ul class="h-todo">${list.map((x) => `<li><b>${esc(x.short)}</b>${esc(x.text)}</li>`).join("")}</ul>` : ""}${t.topic === "Развитие" ? `<p class="h-care">${CARE}</p>` : ""}
        ${t.example ? `<p class="h-care">Например: ${esc(t.example)}</p>` : ""}${t.topic === WAIT ? `<p class="h-care">Совет общий. О своём самочувствии спрашивайте в neuvola.</p>${t.kind ? `<button class="h-btn wide" data-go="kind:${esc(t.kind)}">Найти специалиста</button>` : ""}` : ""}${safeUrl(t.url) ? `<a class="h-btn wide${t.kind && t.topic === WAIT ? " soft" : ""}" href="${esc(t.url)}" data-ext="1"${t.ad ? ` rel="sponsored noopener"` : ""}>${SHELF_TOPICS.includes(t.topic) ? "Перейти к товару" : "Подробнее"}</a>` : ""}`);
    },
    agency: (id) => openSheet(api.agencyPage(id)),
    person: (id) => openSheet(api.personPage(id)),
    wide: () => { ui.wide = !ui.wide; api.render(); },
    locate: () => locate(() => api.render()),
    setGeo: () => locate((city) => { if (city) ui.draft.city = city.p.city; if (ui.step === 1) drawSetup(); }),
    who: (v) => { readOwn(); ui.form.who = v; ownSheet(); },
    daily: () => { readOwn(); ui.form.daily = !ui.form.daily; ownSheet(); },
    addOwn: () => {
      readOwn();
      const { text, slot, time, who, daily, date, extra } = ui.form;
      if (!text.trim()) { document.getElementById("p-text").focus(); return; }
      sheet.close(); put({ ...extra, text: text.trim(), slot, time, who, daily, date: date < isoDay() ? isoDay() : date }); api.render();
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
    // Как одеть сейчас и, по кнопкам сверху, в любую другую погоду.
    dress: (a) => { const b = a === "" || a == null ? weather().band : +a, t = dressTip(b); if (show.box) show.box.classList.add("hold"); // пока открыта подсказка, история стоит
      openSheet(`<h2>Как одеть</h2><div class="p-chips dress-t" role="group" aria-label="Погода">${WEATHER.map((w, i) => (dressTip(i) ? `<button data-act="dress" data-arg="${i}" aria-pressed="${i === b}">${w.label}</button>` : "")).join("")}</div><p>${api.esc(t.text)}</p>${layers(t)}${all("Одежда по погоде", "Все советы по одежде")}`); },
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
