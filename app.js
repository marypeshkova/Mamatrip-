(function () {
  "use strict";

  const CFG = window.MAMATRIP_CONFIG || {};
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) {
    tg.ready(); tg.expand();
    try { tg.setHeaderColor("#cdc3ff"); tg.setBackgroundColor("#f3f2f7"); } catch (e) { /* старая версия Telegram */ }
  }

  const LANG_NAMES = { ru: "русский", en: "английский", fi: "финский", sv: "шведский", uk: "украинский", et: "эстонский" };
  const AGE_GROUPS = { "0-1": [0, 1], "1-3": [1, 3], "3-6": [3, 6], "7-12": [7, 12] };
  const TOPICS = ["Одежда по погоде", "Развитие", "Игры и занятия", "На прогулке", "Игрушки и развивашки", "Купить заранее"];
  const SUBS = { tips: "Советы", specialists: "Специалисты и няни" };
  const NANNY = "Няня";
  // Теги раздела. Специальность из таблицы, которой здесь нет, добавится сама.
  const KINDS = [NANNY, "Логопед", "Психолог", "Педиатр", "Консультант по сну", "Грудное вскармливание", "Дефектолог", "Физиотерапевт", "Эрготерапевт", "Массажист", "Детский стоматолог", "Репетитор"];

  const state = {
    tab: "home",
    sub: "tips",
    when: "all",
    topic: "",
    kinds: new Set(),
    allKinds: false,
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
  function mapLink(item) {
    if (item.lat && item.lon) return link(`https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lon}`, "На карте");
    if (item.address) return link(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.address)}`, "На карте");
    return "";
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
    if (e.has("free") && !item.free) return false;
    if (e.has("indoor") && item.where && item.where !== "indoor" && item.where !== "both") return false;
    if (e.has("outdoor") && item.where && item.where !== "outdoor" && item.where !== "both") return false;
    if (e.has("stroller") && !(item.amenities || []).some((a) => /коляск|lift|лифт/i.test(a))) return false;
    return true;
  }
  function cityOk(item) {
    if (!state.f.city.size) return true;
    const list = Array.isArray(item.city) ? item.city : item.city ? [item.city] : [];
    if (!list.length) return true; // город не указан — показываем везде
    return list.some((c) => state.f.city.has(c));
  }
  function districtOk(d) {
    if (!state.f.district) return true;
    const list = Array.isArray(d) ? d : [d];
    return list.includes(state.f.district);
  }

  // ---------- views ----------
  // «Куда сходить»: события и постоянные места в одной вкладке, выбор по дню.
  const WHEN = { all: "Всё", today: "Сегодня", tomorrow: "Завтра", weekend: "Выходные", places: "Места" };
  const DAY = 864e5;
  function whenDays() {
    const now = Date.now(), at = (n) => dayKey(now + n * DAY);
    if (state.when === "today") return [at(0)];
    if (state.when === "tomorrow") return [at(1)];
    const wd = new Date(at(0) + "T12:00:00Z").getUTCDay(); // 0 — воскресенье
    return wd === 0 ? [at(0)] : [at(6 - wd), at(7 - wd)];
  }

  function eventCard(e, ongoing) {
    const age = e.ageMin != null || e.ageMax != null ? `${e.ageMin ?? 0}–${e.ageMax ?? "…"} лет` : "";
    const time = ongoing ? `до ${new Date(e.end).toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: tz })}`
      : fmtTime(e.start) + (e.end && dayKey(e.end) === dayKey(e.start) ? "–" + fmtTime(e.end) : "");
    return `<article class="card event">
        <div class="event-top"><div><h3>${esc(e.title)}</h3>
        <div class="meta">${[time, e.place, e.district].filter(Boolean).map(esc).join(" · ")}</div></div>${window.homeCover(e, e.title, "", "event-pic")}</div>
        ${e.description ? `<p>${esc(e.description)}</p>` : ""}
        <div class="tags">
          ${e.free ? '<span class="tag good">бесплатно</span>' : e.price && !safeUrl(e.price) ? `<span class="tag">${esc(e.price)}</span>` : ""}
          ${age ? `<span class="tag">${esc(age)}</span>` : ""}
          ${(e.langs || []).length ? `<span class="tag">язык: ${esc(langList(e.langs))}</span>` : ""}
          ${e.where === "outdoor" ? '<span class="tag">на улице</span>' : e.where === "indoor" ? '<span class="tag">в помещении</span>' : ""}
        </div>
        <div class="actions">${link(e.url, "Подробнее")}${mapLink(e)}${window.homePlus(e)}</div>
        ${e.img && (e.photo || "").length > 2 ? `<div class="meta photo-by">Фото: ${esc(e.photo)}</div>` : ""}
      </article>`;
  }
  function placeCard(p) {
    return `<article class="card">
        <h3>${esc(p.name)}</h3>
        <div class="meta">${[p.type, p.district, p.hours].filter(Boolean).map(esc).join(" · ")}</div>
        ${p.notes ? `<p>${esc(p.notes)}</p>` : ""}
        <div class="tags">
          ${p.free ? '<span class="tag good">бесплатно</span>' : p.price ? `<span class="tag">${esc(p.price)}</span>` : ""}
          ${(p.amenities || []).map((a) => `<span class="tag">${esc(a)}</span>`).join("")}
          ${(p.langs || []).length ? `<span class="tag">персонал: ${esc(langList(p.langs))}</span>` : ""}
        </div>
        <div class="actions">${link(p.url, "Сайт")}${mapLink(p)}</div>
      </article>`;
  }

  function renderOut() {
    const now = Date.now(), fits = (x) => cityOk(x) && ageOk(x) && langOk(x.langs, { unknownOk: true }) && extraOk(x) && districtOk(x.district);
    const nav = `<h1 class="out-title">Куда сходить</h1><div class="topics when">${Object.entries(WHEN).map(([k, v]) =>
      `<button data-when="${k}" class="${state.when === k ? "on" : ""}">${v}</button>`).join("")}</div>`;
    const places = (state.data.places || []).filter(fits).sort((a, b) => String(a.name).localeCompare(String(b.name), "ru"));
    if (state.when === "places") return nav + (places.map(placeCard).join("") || empty("Мест под эти фильтры пока нет.")) + cta("suggestPlace", "Предложить место");

    let list = (state.data.events || []).filter((e) => new Date(e.end || e.start).getTime() >= now).filter(fits)
      .sort((a, b) => new Date(a.start) - new Date(b.start));
    const days = state.when === "all" || state.when === "events" ? null : whenDays();
    if (days) list = list.filter((e) => days.some((d) => dayKey(e.start) <= d && dayKey(e.end || e.start) >= d));
    // Выставки и другое, что началось раньше выбранных дней, идут отдельно, чтобы не заслонять события дня.
    const first = days ? days[0] : dayKey(now);
    const dated = list.filter((e) => dayKey(e.start) >= first), ongoing = list.filter((e) => dayKey(e.start) < first);
    const short = state.when === "all", shown = dated.slice(0, short ? 5 : 150);
    let html = "", cur = "";
    for (const e of shown) {
      const k = dayKey(e.start);
      if (k !== cur) { cur = k; html += `<div class="section-title">${esc(k === dayKey(now) ? "сегодня" : k === dayKey(now + DAY) ? "завтра" : fmtDay(e.start))}</div>`; }
      html += eventCard(e);
    }
    if (short && dated.length + ongoing.length > shown.length) html += `<button class="show-all" data-when="events">Все события</button>`;
    if (!short && ongoing.length) html += `<div class="section-title">Идёт несколько дней</div>` + ongoing.map((e) => eventCard(e, true)).join("");
    if (!html) html = empty(days ? "На этот день событий нет, но можно пойти в одно из мест ниже." : "Под эти фильтры событий нет. Попробуйте убрать часть фильтров.");
    if (places.length && state.when !== "events") {
      const types = new Set(); // по одному месту каждого вида, чтобы был выбор
      const mix = places.filter((p) => !types.has(p.type) && types.add(p.type)).slice(0, 5);
      html += `<div class="section-title">Можно в любой день</div>` + mix.map(placeCard).join("");
      if (places.length > mix.length) html += `<button class="show-all" data-when="places">Все места</button>`;
    }
    return nav + html + cta("suggestPlace", "Знаете, куда ещё сходить? Предложить");
  }

  // Специалисты и няни в одном списке, выбор по тегам.
  const kindOf = (s) => (s.nanny ? NANNY : KINDS.find((k) => k.toLowerCase() === String(s.specialty).toLowerCase()) || s.specialty || "Другое");
  function allPeople() {
    return (state.data.specialists || []).concat((state.data.nannies || []).map((n) => ({ ...n, nanny: true, specialty: NANNY })));
  }
  function renderPeople() {
    const fits = (s) => cityOk(s) && langOk([...(s.langs || []), ...(s.langsBasic || [])], s.nanny ? undefined : { interpreter: s.interpreter })
      && (s.nanny ? ageOk(s) && districtOk(s.districts || []) : districtOk(s.district));
    const everyone = allPeople(), here = everyone.filter(fits), count = (k) => here.filter((s) => kindOf(s) === k).length;
    const kinds = [...new Set([...KINDS, ...everyone.map(kindOf)])].sort((a, b) => Boolean(count(b)) - Boolean(count(a)));
    const shown = state.allKinds ? kinds : kinds.filter((k, i) => i < 7 || state.kinds.has(k));
    const list = here.filter((s) => !state.kinds.size || state.kinds.has(kindOf(s)))
      .sort((a, b) => speaks(b) - speaks(a) || kindOf(a).localeCompare(kindOf(b), "ru"));
    const nannies = state.kinds.has(NANNY);
    const nav = `<div class="kinds"><button data-kind="" aria-pressed="${!state.kinds.size}">Все</button>${shown.map((k) =>
      `<button data-kind="${esc(k)}" aria-pressed="${state.kinds.has(k)}">${esc(k)}${count(k) ? ` <small>${count(k)}</small>` : ""}</button>`).join("")}
      ${kinds.length > 7 ? `<button class="kinds-more" data-kinds-more aria-expanded="${state.allKinds}">${state.allKinds ? "Свернуть" : "Ещё"}</button>` : ""}</div>`;
    const note = `<details class="notice"${nannies ? " open" : ""}><summary>Что мы проверяем</summary>
      <p>MamaTrip это каталог: вы договариваетесь напрямую, и каждый сам отвечает за свои услуги. Мы проверяем, что человек настоящий, а для регулируемых профессий смотрим реестр Valvira.</p>
      <p><b>Няни.</b> Значки показывают, что именно мы проверили. Справку о несудимости частная площадка запросить не может. Первую встречу лучше провести при вас.</p></details>`;
    return nav + note + (list.map((s) => (s.nanny ? nannyCard(s) : specialistCard(s))).join("") || empty(state.kinds.size ? "Здесь пока никого нет. Попробуйте другой тег." : "Под эти фильтры пока никого нет."))
      + interpreterHelp() + cta("joinSpecialist", "Я специалист: добавить анкету") + cta("joinNanny", "Я няня: добавить анкету");
  }
  function specialistCard(s) {
    const langMatch = !state.f.lang.size || [...state.f.lang].some((l) => (s.langs || []).concat(s.langsBasic || []).includes(l));
    return `<article class="card">
        <h3>${esc(s.name)}</h3>
        <div class="meta">${esc(s.specialty || "")}${s.district ? " · " + esc(s.district) : ""}${s.online ? " · онлайн" : ""}${s.price ? " · от " + esc(s.price) : ""}</div>
        ${s.about ? `<p>${esc(s.about)}</p>` : ""}
        <div class="tags">
          ${(s.langs || []).length ? `<span class="tag">свободно: ${esc(langList(s.langs))}</span>` : ""}
          ${(s.langsBasic || []).length ? `<span class="tag">базово: ${esc(langList(s.langsBasic))}</span>` : ""}
          ${s.interpreter ? '<span class="tag good">работает с переводчиком</span>' : ""}
          ${!langMatch && s.interpreter ? '<span class="tag">понадобится переводчик</span>' : ""}
          ${s.verified ? '<span class="tag good">личность проверена</span>' : ""}
          ${s.valvira ? '<span class="tag good">есть в реестре Valvira</span>' : ""}
        </div>
        <div class="actions">${link(s.url, "Сайт / запись")}${s.contact ? `<span class="btn">${esc(s.contact)}</span>` : ""}</div>
      </article>`;
  }

  function interpreterHelp() {
    if (!state.f.interpreter) return "";
    return `<div class="notice"><b>Если нужен переводчик.</b> Можно прийти с подругой или родственником, который знает язык, или нанять платного устного переводчика. В городских службах (neuvola и др.) переводчика обычно организует сама служба: скажите об этом при записи.</div>`;
  }

  function nannyCard(n) {
      const b = n.badges || {};
      return `<article class="card">
        <h3>${esc(n.name)}</h3>
        <div class="meta">${[NANNY, ...(n.districts || [])].map(esc).join(" · ")}${n.experience ? " · опыт (лет): " + esc(n.experience) : ""}${n.rate ? " · " + esc(n.rate) + " €/ч" : ""}</div>
        <div class="tags">
          ${(n.langs || []).length ? `<span class="tag">свободно: ${esc(langList(n.langs))}</span>` : ""}
          ${(n.langsBasic || []).length ? `<span class="tag">базово: ${esc(langList(n.langsBasic))}</span>` : ""}
          ${n.childAges ? `<span class="tag">дети ${esc(n.childAges)}</span>` : ""}
          ${b.identity ? '<span class="tag good">личность проверена</span>' : ""}
          ${b.mll ? '<span class="tag good">курс MLL</span>' : ""}
          ${b.ea1 ? '<span class="tag good">первая помощь EA1</span>' : ""}
          ${b.education ? `<span class="tag good">${esc(b.education)}</span>` : ""}
          ${b.refs ? `<span class="tag good">рекомендаций: ${esc(b.refs)}</span>` : ""}
        </div>
        ${n.mode ? `<p class="meta">${esc(n.mode === "Предприниматель" ? "Работает как предприниматель (Y-tunnus)." : "Если платите напрямую, работодатель — семья.")}</p>` : ""}
        <div class="actions">${n.contact ? `<span class="btn">${esc(n.contact)}</span>` : ""}${cfgLink("report", "Пожаловаться")}</div>
      </article>`;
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
    if (t.ageMinM == null && t.ageMaxM == null) return "";
    if (t.ageMaxM == null) return `от ${f(t.ageMinM)}`;
    return `${f(t.ageMinM || 0)} – ${f(t.ageMaxM)}`;
  }

  function renderTips() {
    const all = (state.data.tips || []).filter(tipAgeOk);
    const topics = TOPICS.concat([...new Set(all.map((t) => t.topic))].filter((x) => x && !TOPICS.includes(x)));
    let html = `<div class="topics">${["", ...topics].map((t) =>
      `<button data-topic="${esc(t)}" class="${state.topic === t ? "on" : ""}">${esc(t || "Все")}</button>`).join("")}</div>`;
    if (!state.f.age.size) html += `<div class="hint-age">Выберите возраст ребёнка в фильтрах, чтобы видеть только подходящие советы.</div>`;
    const list = all.filter((t) => !state.topic || t.topic === state.topic)
      .sort((a, b) => topics.indexOf(a.topic) - topics.indexOf(b.topic) || (a.ageMinM ?? 0) - (b.ageMinM ?? 0) || (a.tMin ?? 0) - (b.tMin ?? 0));
    if (!list.length) return html + empty("Советов под этот возраст и тему пока нет.");
    let cur = null;
    for (const t of list) {
      if (!state.topic && t.topic !== cur) { cur = t.topic; html += `<div class="section-title">${esc(cur || "Разное")}</div>`; }
      const temp = t.tMin != null || t.tMax != null ? `${t.tMin ?? ""}…${t.tMax ?? ""} °C` : "";
      html += `<details class="card tip"><summary>${t.ad ? '<span class="tag ad">Реклама</span>' : ""}<h3>${esc(t.title)}</h3></summary>
        ${t.author ? `<div class="meta">Советует ${esc(t.author)}${t.authorRole ? ", " + esc(t.authorRole) : ""}</div>` : ""}
        <div class="meta">${[ageLabelM(t), t.season, temp].filter(Boolean).map(esc).join(" · ")}</div>
        ${t.text ? `<p>${esc(t.text)}</p>` : ""}
        ${t.todo ? `<p><b>Что делать.</b> ${esc(t.todo.split(/\n+/).map((x) => x.split("|").pop().trim()).join(" "))}</p>` : ""}
        ${t.example ? `<p class="meta">Например: ${safeUrl(t.url) ? `<a href="${esc(t.url)}" data-ext="1">${esc(t.example)}</a>` : esc(t.example)}</p>` : ""}
      </details>`;
    }
    return html + `<p class="meta">Советы общие и не заменяют врача. Если что-то в развитии или здоровье ребёнка беспокоит, обратитесь в вашу neuvola.</p>`;
  }

  function renderMoms() {
    const nav = `<div class="subnav">${Object.entries(SUBS).map(([k, v]) =>
      `<button data-sub="${k}" class="${state.sub === k ? "on" : ""}">${v}</button>`).join("")}</div>`;
    const body = state.sub === "specialists" ? renderPeople() : renderTips();
    return nav + body;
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
    const [where, topic] = target.split(":");
    if (where === "events" || where === "places") { state.when = where === "events" ? "all" : "places"; openTab("out"); }
    else if (where === "nannies") { state.kinds = new Set([NANNY]); state.sub = "specialists"; openTab("moms"); }
    else if (SUBS[where]) { state.sub = where; state.topic = topic || ""; openTab("moms"); } else openTab(where);
  }
  const homeApi = { state, esc, safeUrl, tipAgeOk, cityOk, ageOk, langOk, extraOk, districtOk, fmtTime, dayKey, tz, cta, speaks, setFilter, go, render: () => render() };
  function openTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x.dataset.tab === tab));
    window.scrollTo(0, 0); render();
    if (window.plausible) window.plausible("tab", { props: { tab } });
  }
  const VIEWS = { home: () => window.renderHome(), out: renderOut, moms: renderMoms };
  function render() {
    const view = document.getElementById("view");
    if (!state.data) { view.innerHTML = empty("Загружаем…"); return; }
    document.body.classList.toggle("on-home", state.tab === "home");
    // Ленты с карточками после перерисовки остаются там, где их прокрутили.
    const strips = view.dataset.tab === state.tab ? [...view.querySelectorAll(".h-scroll")].map((x) => x.scrollLeft) : [];
    view.innerHTML = VIEWS[state.tab]();
    view.dataset.tab = state.tab;
    view.querySelectorAll(".h-scroll").forEach((x, i) => { if (strips[i]) x.scrollLeft = strips[i]; });
    const n = state.f.city.size + state.f.age.size + state.f.lang.size + state.f.extra.size + (state.f.district ? 1 : 0) + (state.f.interpreter ? 1 : 0);
    const badge = document.getElementById("filterCount");
    badge.hidden = !n; badge.textContent = n;
  }

  // ---------- events ----------
  document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => openTab(b.dataset.tab)));
  document.querySelectorAll(".chips").forEach((group) => group.addEventListener("click", (ev) => {
    const btn = ev.target.closest("button"); if (!btn) return;
    const set = state.f[group.dataset.filter], v = btn.dataset.value;
    set.has(v) ? set.delete(v) : set.add(v);
    btn.classList.toggle("on", set.has(v));
    if (group.dataset.filter === "city") localStorage.setItem("mt_city", JSON.stringify([...set]));
    render();
  }));
  document.getElementById("needInterpreter").addEventListener("change", (e) => { state.f.interpreter = e.target.checked; render(); });
  document.getElementById("district").addEventListener("change", (e) => { state.f.district = e.target.value; render(); });
  document.getElementById("filterToggle").addEventListener("click", (e) => {
    const p = document.getElementById("filters"); p.hidden = !p.hidden;
    e.currentTarget.setAttribute("aria-expanded", String(!p.hidden));
  });
  document.getElementById("resetFilters").addEventListener("click", () => {
    state.f.city.clear(); localStorage.removeItem("mt_city"); state.f.age.clear(); state.f.lang.clear(); state.f.extra.clear(); state.f.district = ""; state.f.interpreter = false;
    document.querySelectorAll(".chips button.on").forEach((b) => b.classList.remove("on"));
    document.getElementById("needInterpreter").checked = false;
    document.getElementById("district").value = ""; render();
  });
  document.getElementById("view").addEventListener("click", (ev) => {
    const when = ev.target.closest("button[data-when]");
    if (when) { state.when = when.dataset.when; window.scrollTo(0, 0); render(); return; }
    const kind = ev.target.closest("button[data-kind]");
    if (kind) {
      const k = kind.dataset.kind;
      if (!k) state.kinds.clear(); else if (!state.kinds.delete(k)) state.kinds.add(k);
      render(); return;
    }
    if (ev.target.closest("[data-kinds-more]")) { state.allKinds = !state.allKinds; render(); return; }
    const sub = ev.target.closest("button[data-sub]");
    if (sub) { state.sub = sub.dataset.sub; render(); return; }
    const top = ev.target.closest("button[data-topic]");
    if (top) { state.topic = top.dataset.topic; render(); }
  });
  window.homeStart(homeApi);
  document.addEventListener("click", (ev) => {
    const a = ev.target.closest("a[data-ext]");
    if (a && tg && tg.openLink) { ev.preventDefault(); tg.openLink(a.href); }
  });

  // Открыть нужную вкладку по ссылке: ...?tab=nannies или t.me/mama_trip_bot?startapp=nannies
  const startTab = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || new URLSearchParams(location.search).get("tab");
  const MAP = { events: ["out", "all"], places: ["out", "places"], specialists: ["moms", "specialists"], nannies: ["moms", "specialists"], tips: ["moms", "tips"] };
  if (startTab === "nannies") state.kinds.add(NANNY);
  if (startTab && (VIEWS[startTab] || MAP[startTab])) {
    if (MAP[startTab]) { state.tab = MAP[startTab][0]; state[state.tab === "out" ? "when" : "sub"] = MAP[startTab][1]; } else state.tab = startTab;
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x.dataset.tab === state.tab));
  }

  document.querySelectorAll('.chips[data-filter="city"] button').forEach((b) => b.classList.toggle("on", state.f.city.has(b.dataset.value)));

  // ---------- load ----------
  const load = (url) => fetch(url, { cache: "no-cache" }).then((r) => r.json());
  Promise.all([load(CFG.dataUrl || "data/data.json"), load("data/weather.json").catch(() => null)])
    .then(([data, weather]) => {
      state.data = data; state.weather = weather;
      const districts = new Set();
      ["events", "places", "specialists"].forEach((k) => (data[k] || []).forEach((x) => x.district && districts.add(x.district)));
      (data.nannies || []).forEach((n) => (n.districts || []).forEach((d) => districts.add(d)));
      const sel = document.getElementById("district");
      [...districts].sort().forEach((d) => { const o = document.createElement("option"); o.value = d; o.textContent = d; sel.appendChild(o); });
      render(); window.homeLocate();
    })
    .catch(() => { document.getElementById("view").innerHTML = empty("Не получилось загрузить данные. Попробуйте позже."); });
  render();
})();
