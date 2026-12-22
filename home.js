// Главная: собирает интересное из всех разделов. Данные те же, что и в остальных вкладках.
(function () {
  "use strict";

  // Погода: диапазоны совпадают с колонками «Температура от / до» в таблице «Советы».
  const WEATHER = [
    { key: "frost", label: "−20…−10°", lo: -20, hi: -10 },
    { key: "winter", label: "−10…0°", lo: -10, hi: 0 },
    { key: "slush", label: "0…+5°", lo: 0, hi: 5 },
    { key: "mild", label: "+5…+12°", lo: 5, hi: 12 }
  ];
  const AGES = [["0-1", "до года"], ["1-3", "1–3"], ["3-6", "3–6"], ["7-12", "7–12"]];
  // «Купить заранее»: летом и осенью готовимся к холодам, зимой и весной к теплу.
  const BUY = { cold: { label: "Холодает", seasons: ["Лето", "Осень"] }, warm: { label: "Теплеет", seasons: ["Зима", "Весна"] } };

  // Дата рождения хранится только в телефоне мамы и никуда не отправляется.
  function readBirth() { try { return localStorage.getItem("mt_birth") || ""; } catch (e) { return ""; } }
  function saveBirth(v) { try { v ? localStorage.setItem("mt_birth", v) : localStorage.removeItem("mt_birth"); } catch (e) { /* без сохранения */ } }
  function monthsOld(birth) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth || "");
    if (!m) return null;
    const now = new Date();
    const n = (now.getFullYear() - m[1]) * 12 + now.getMonth() + 1 - m[2] - (now.getDate() < +m[3] ? 1 : 0);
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

  const month = new Date().getMonth();
  const ui = {
    weather: [0, 1, 11].includes(month) ? "winter" : [2, 10].includes(month) ? "slush" : "mild",
    buy: month >= 5 && month <= 10 ? "cold" : "warm",
    play: 0,
    stage: null, // что листают стрелками; null — по дате рождения или выбранному возрасту
    birth: readBirth(),
    editBirth: false
  };

  // ---------- рисунки ----------
  const OUTFIT = {
    frost: { suit: "#c4345a", dark: "#a02547", hat: "#ffd35c", mitt: "#ffd35c", boot: "#2b3350", scarf: "#2f6f9f" },
    winter: { suit: "#c4345a", dark: "#a02547", hat: "#2f6f9f", mitt: "#2f6f9f", boot: "#2b3350" },
    slush: { suit: "#ffc93c", dark: "#e0a51a", hat: "#c4345a", mitt: "#c4345a", boot: "#2f7d6b", legs: "#2b3350" },
    mild: { suit: "#2f7d6b", dark: "#22614f", hat: "#c4345a", mitt: "#f6cfae", boot: "#8a4b2a", legs: "#3d5a8c" }
  };
  const face = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f6cfae"/>
    <circle cx="${x - r * .36}" cy="${y + r * .1}" r="${r * .09}" fill="#22283c"/><circle cx="${x + r * .36}" cy="${y + r * .1}" r="${r * .09}" fill="#22283c"/>
    <circle cx="${x - r * .58}" cy="${y + r * .42}" r="${r * .17}" fill="#ee9d8c"/><circle cx="${x + r * .58}" cy="${y + r * .42}" r="${r * .17}" fill="#ee9d8c"/>
    <path d="M${x - r * .22} ${y + r * .42}q${r * .22} ${r * .24} ${r * .44} 0" fill="none" stroke="#22283c" stroke-width="2" stroke-linecap="round"/>`;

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
  const pramArt = () => `<svg class="art" viewBox="0 0 170 236" aria-hidden="true">
      <ellipse cx="82" cy="226" rx="68" ry="8" fill="#22283c" opacity=".12"/>
      <path d="M42 208l64-50M122 208L58 158" stroke="#2b3350" stroke-width="6" stroke-linecap="round"/>
      <path d="M138 128l18-34h12" fill="none" stroke="#2b3350" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      ${face(64, 102, 23)}
      <path d="M40 98q0-24 24-24t24 24q-24-9-48 0z" fill="#ffd35c"/><circle cx="64" cy="73" r="6" fill="#fff"/>
      <path d="M16 118q0-58 58-60l-22 60z" fill="#a02547"/>
      <path d="M12 116h130q-2 48-46 48H58q-44 0-46-48z" fill="#c4345a"/>
      <path d="M48 116h94q-1 16-8 27-38 6-70-6-14-8-16-21z" fill="#2f6f9f"/>
      <path d="M12 116h130v9H12z" fill="#fff" opacity=".45"/>
      <g fill="#fff" stroke="#2b3350" stroke-width="7"><circle cx="40" cy="208" r="16"/><circle cx="124" cy="208" r="16"/></g>
    </svg>`;

  function sky(kind) {
    const pts = [[8, 16], [22, 48], [35, 9], [47, 34], [61, 12], [73, 44], [88, 14], [94, 58], [5, 74], [55, 66], [80, 76], [30, 80]];
    if (kind === "mild") return "";
    return `<div class="sky" aria-hidden="true">${pts.map(([x, y], i) =>
      `<i class="${kind === "slush" ? "drop" : "flake"}${i % 3 ? "" : " big"}" style="left:${x}%;top:${y}%"></i>`).join("")}</div>`;
  }
  const playArt = `<svg class="play-art" viewBox="0 0 150 104" aria-hidden="true">
      <path d="M8 58h40v40H8z" fill="#c4345a"/><path d="M8 58h40v10H8z" fill="#fff" opacity=".22"/>
      <path d="M54 58h40v40H54z" fill="#2f6f9f"/><path d="M54 58h40v10H54z" fill="#fff" opacity=".22"/>
      <path d="M31 14h40v40H31z" fill="#2f7d6b"/><path d="M31 14h40v10H31z" fill="#fff" opacity=".22"/>
      <circle cx="122" cy="76" r="22" fill="#fff"/><path d="M122 54a22 22 0 0 1 0 44q-15-22 0-44z" fill="#c4345a"/><path d="M100 76q22-13 44 0" fill="none" stroke="#2b3350" stroke-width="3"/>
    </svg>`;

  // ---------- блоки ----------
  window.renderHome = function (api) {
    const { state, esc, safeUrl, tipAgeOk, ageLabelM, cityOk, ageOk, langOk, extraOk, districtOk, fmtTime, dayKey, tz, cta } = api;
    const tips = (state.data.tips || []).filter(tipAgeOk);
    const own = tips.filter((t) => !t.ad && !t.author);
    const more = (go, text) => `<button class="more" data-go="${go}">${text}</button>`;
    const head = (title, link) => `<div class="h-head"><h2>${title}</h2>${link || ""}</div>`;
    const span = (t) => (t.ageMaxM == null ? 216 : t.ageMaxM) - (t.ageMinM || 0);

    function ages() {
      return `<div class="h-ages" role="group" aria-label="Возраст ребёнка"><span>Ребёнку</span>${AGES.map(([v, l]) =>
        `<button data-homeage="${v}" aria-pressed="${state.f.age.has(v)}">${l}</button>`).join("")}</div>`;
    }

    function dress() {
      const wear = own.filter((t) => t.topic === "Одежда по погоде" && t.tMin != null && t.tMax != null);
      if (!wear.length) return "";
      const w = WEATHER.find((x) => x.key === ui.weather);
      const fit = wear.filter((t) => t.tMin <= w.lo && t.tMax >= w.hi)
        .sort((a, b) => (state.f.age.size ? span(a) - span(b) : span(b) - span(a)));
      const t = fit[0];
      const pram = t && t.ageMaxM != null && t.ageMaxM <= 12;
      return `<section class="h-dress ${w.key}">${sky(w.key)}
        <h1>Как одеть на прогулку</h1>
        <div class="h-temps" role="group" aria-label="Температура на улице">${WEATHER.map((x) =>
          `<button data-weather="${x.key}" aria-pressed="${x === w}">${x.label}</button>`).join("")}</div>
        <div class="h-dress-row">${pram ? pramArt() : childArt(w.key)}
          <div>${t ? `<h3>${esc(t.title.replace(/^[^:]*°C:\s*/, "").replace(/^./, (c) => c.toUpperCase()))}</h3><p>${esc(t.text)}</p>`
            : `<p>Для этой погоды и возраста совета пока нет.</p>`}
            ${more("tips:Одежда по погоде", "Все советы")}</div>
        </div>
      </section>`;
    }

    function growth() {
      const stages = (state.data.tips || []).filter((t) => t.topic === "Развитие" && t.todo && t.ageMinM != null && !t.ad)
        .sort((a, b) => a.ageMinM - b.ageMinM);
      if (!stages.length) return "";
      const old = monthsOld(ui.birth);
      const picked = [...state.f.age][0];
      const at = old != null ? old : picked ? { "0-1": 0, "1-3": 12, "3-6": 36, "7-12": 84 }[picked] : 0;
      const auto = Math.max(0, stages.reduce((k, t, i) => (t.ageMinM <= at ? i : k), 0));
      const i = Math.min(stages.length - 1, Math.max(0, ui.stage == null ? auto : ui.stage));
      const t = stages[i];
      const arrow = (dir, label, path, off) => `<button data-stage="${dir}" aria-label="${label}"${off ? " disabled" : ""}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`;
      const today = new Date(), iso = (y) => `${y}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      const who = old != null && !ui.editBirth
        ? `<p class="h-born">Вашему ребёнку ${ageText(old)}. <button class="more" data-birth="edit">Изменить</button></p>`
        : `<div class="h-born"><label for="birth">Дата рождения ребёнка</label><div><input type="date" id="birth" value="${esc(ui.birth)}" min="${iso(today.getFullYear() - 12)}" max="${iso(today.getFullYear())}"><button class="h-btn" data-birth="save">Готово</button></div><p>Подберём советы под точный возраст. Дата останется только в вашем телефоне.</p></div>`;
      ui.shown = i;
      return `<section class="h-growth"><h2>Что сейчас с ребёнком</h2>${who}
        <div class="h-stage">${arrow("prev", "Младше", "M15 5l-7 7 7 7", i === 0)}<b aria-live="polite">${esc(t.title.split(":")[0])}</b>${arrow("next", "Старше", "M9 5l7 7-7 7", i === stages.length - 1)}</div>
        <article><h3>Что происходит</h3><p>${esc(t.text)}</p>
          <h3>Что делать</h3><ul>${t.todo.split(/\n+/).filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></article>
        ${more("tips:Развитие", "Все о развитии")}
      </section>`;
    }

    function events() {
      const now = Date.now(), seen = new Set();
      const list = (state.data.events || [])
        .filter((e) => new Date(e.start).getTime() >= now)
        .filter((e) => cityOk(e) && ageOk(e) && langOk(e.langs, { unknownOk: true }) && extraOk(e) && districtOk(e.district))
        .sort((a, b) => new Date(a.start) - new Date(b.start))
        .filter((e) => !seen.has(e.title) && seen.add(e.title)).slice(0, 8);
      if (!list.length) return "";
      const part = (d, o) => new Date(d).toLocaleDateString("ru-RU", { ...o, timeZone: tz });
      const today = dayKey(now), tomorrow = dayKey(now + 864e5);
      return `<section>${head("Куда сходить", more("events", "Вся афиша"))}
        <div class="h-scroll">${list.map((e) => {
          const k = dayKey(e.start), when = k === today ? "сегодня" : k === tomorrow ? "завтра" : part(e.start, { weekday: "long" });
          const price = e.free ? "бесплатно" : e.price && e.price.length < 14 ? e.price : e.price ? "платно" : "";
          const inner = `<div class="h-date"><b>${part(e.start, { day: "numeric" })}</b><span>${part(e.start, { day: "numeric", month: "long" }).replace(/^\d+\s*/, "")}<br>${when}</span></div>
            <h3>${esc(e.title)}</h3>
            <p>${esc(fmtTime(e.start))} · ${esc(e.place || e.district || "")}</p>
            ${price ? `<p class="h-price">${esc(price)}</p>` : ""}`;
          return safeUrl(e.url) ? `<a class="h-event" href="${esc(e.url)}" data-ext="1">${inner}</a>` : `<div class="h-event">${inner}</div>`;
        }).join("")}</div></section>`;
    }

    function play() {
      const list = own.filter((t) => t.topic === "Игры и занятия");
      if (!list.length) return "";
      const t = list[ui.play % list.length];
      return `<section class="h-play">${playArt}
        <h2>Во что поиграть</h2>
        <h3>${esc(t.title)}</h3><p>${esc(t.text)}</p><p class="h-age">${esc(ageLabelM(t))}</p>
        <div class="h-row">${list.length > 1 ? `<button class="h-btn" data-play="next">Другая идея</button>` : ""}${more("tips:Игры и занятия", "Все игры")}</div>
      </section>`;
    }

    function buy() {
      const all = own.filter((t) => t.topic === "Купить заранее" && t.season);
      if (!all.length) return "";
      const list = all.filter((t) => BUY[ui.buy].seasons.includes(t.season)).slice(0, 3);
      return `<section>${head("Что купить заранее", more("tips:Купить заранее", "Весь список"))}
        <div class="h-switch" role="group" aria-label="Погода меняется">${Object.entries(BUY).map(([k, v]) =>
          `<button data-buy="${k}" aria-pressed="${k === ui.buy}">${v.label}</button>`).join("")}</div>
        ${list.length ? `<ul class="h-list">${list.map((t) => `<li><h3>${esc(t.title)}</h3><p>${esc(t.text)}</p></li>`).join("")}</ul>`
          : `<p class="meta">Для этого возраста пока ничего нет.</p>`}</section>`;
    }

    function ad() {
      const t = tips.find((x) => x.ad);
      if (!t) return "";
      return `<aside class="h-ad"><span>Реклама</span><h3>${esc(t.title)}</h3><p>${esc(t.text)}</p>
        ${safeUrl(t.url) ? `<a class="h-btn" href="${esc(t.url)}" data-ext="1">${esc(t.example || "Подробнее")}</a>` : ""}</aside>`;
    }

    function experts() {
      const advice = tips.filter((t) => t.author && !t.ad).slice(0, 2);
      const people = (state.data.specialists || []).filter((s) => cityOk(s) && langOk([...(s.langs || []), ...(s.langsBasic || [])], { interpreter: s.interpreter }) && districtOk(s.district)).slice(0, 6);
      if (!advice.length && !people.length) return "";
      return `<section class="h-experts">${head("Советуют специалисты", more("specialists", "Все специалисты"))}
        ${advice.map((t) => `<article><h3>${esc(t.title)}</h3><p>${esc(t.text)}</p>
          <p class="h-author"><b>${esc(t.author)}</b>${t.authorRole ? ", " + esc(t.authorRole) : ""}</p></article>`).join("")}
        ${people.length ? `<div class="h-people">${people.map((s) => `<button data-go="specialists"><b>${esc(s.specialty)}</b><span>${esc(s.name)}</span></button>`).join("")}</div>` : ""}
      </section>`;
    }

    const body = dress() + growth() + events() + play() + buy() + ad() + experts();
    return `<div class="home">${ages()}${body || `<div class="empty">Для этих фильтров пока ничего нет.</div>`}${cta("suggestPlace", "Предложить место или событие")}
      <p class="h-foot">Советы общие и не заменяют врача. Если что-то беспокоит, обратитесь в вашу neuvola.</p></div>`;
  };

  // Нажатия внутри главной. Возвращает true, если нужно перерисовать.
  window.homeClick = function (el, api) {
    const d = el.dataset;
    if (d.weather) ui.weather = d.weather;
    else if (d.buy) ui.buy = d.buy;
    else if (d.play) ui.play++;
    else if (d.stage) ui.stage = ui.shown + (d.stage === "next" ? 1 : -1);
    else if (d.birth === "save") return saveNew(document.getElementById("birth").value, api);
    else if (d.birth) ui.editBirth = true;
    else if (d.homeage) {
      // Возраст выбран вручную: показываем этап для него, а не по дате рождения.
      const on = api.state.f.age.has(d.homeage);
      [...api.state.f.age].forEach(api.toggleAge);
      if (!on) api.toggleAge(d.homeage);
      ui.play = 0; ui.stage = null;
      if (!on && ui.birth && groupFor(monthsOld(ui.birth)) !== d.homeage) { ui.birth = ""; saveBirth(""); }
    }
    else return false;
    return true;
  };

  function saveNew(value, api) {
    const n = monthsOld(value);
    if (n == null) return false;
    ui.birth = value; ui.editBirth = false; ui.stage = null; ui.play = 0; saveBirth(value);
    [...api.state.f.age].forEach(api.toggleAge);
    api.toggleAge(groupFor(n));
    return true;
  }
  // При открытии сразу подставляем возраст по сохранённой дате рождения.
  window.homeStart = function (api) {
    const n = monthsOld(ui.birth);
    if (n != null) api.toggleAge(groupFor(n));
  };
})();
