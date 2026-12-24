// «Стать специалистом»: что получит специалист, сама заявка и предпросмотр карточки.
// Приложение ничего не хранит и не отправляет само: ответы переносятся в форму Airtable, там их подтверждают.
(function () {
  "use strict";
  let api = null, view = "info", box = null;
  const blank = () => ({ name: "", specialty: "", city: "Helsinki", online: false, langs: ["ru"], about: "", price: "", contact: "", url: "", serv: [["", "", ""]] });
  let form = blank();
  const CITIES = [["Helsinki", "Хельсинки"], ["Espoo", "Эспоо"], ["Hämeenlinna", "Хямеенлинна"]];

  const services = () => form.serv.filter((x) => x[0].trim()).map((x) => x.map((y) => y.replace(/[|\n]/g, " ").trim()).join(" | ")).join("\n");
  const euro = (x) => (/^\d+([.,]\d+)?$/.test(x.trim()) ? `${x.trim()} €` : x.trim());
  const handle = () => { const x = form.contact.trim().replace(/^https?:\/\/t\.me\//, "").replace(/^@/, ""); return /^\w{4,}$/.test(x) && !/^\d+$/.test(x) ? "@" + x : form.contact.trim(); };
  const site = () => { const x = form.url.trim(); return x && !/^https?:\/\//.test(x) ? "https://" + x : x; };
  const person = () => ({ id: "me", name: form.name, specialty: form.specialty, about: form.about, langs: form.langs, district: form.city, city: [form.city], online: form.online, price: euro(form.price), contact: handle(), url: site(), courses: services() });

  // Форма Airtable открывается уже заполненной: имена полей совпадают с колонками таблицы «Специалисты».
  function formUrl() {
    const p = person(), fields = { "Имя": p.name, "Специальность": p.specialty, "О себе": p.about, "Языки свободно": p.langs.join(","), "Город": form.city, "Онлайн": p.online ? "да" : "", "Цена от": p.price, "Контакт": p.contact, "Сайт": p.url, "Курсы и услуги": p.courses };
    const q = Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `prefill_${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    return api.form + (api.form.includes("?") ? "&" : "?") + q;
  }

  const chips = (act, list, on) => `<div class="p-chips">${list.map(([v, l]) => `<button type="button" data-join="${act}" data-v="${api.esc(v)}" aria-pressed="${on(v)}">${api.esc(l)}</button>`).join("")}</div>`;
  const PAGES = {
    info: () => `<h2>Станьте специалистом MamaTrip</h2><p>Для доул, акушерок, консультантов по грудному вскармливанию, психологов, логопедов и всех, кто помогает мамам и детям.</p>
      <h3>Что вы получите</h3><ul class="j-list">
        <li><b>Своя анкета</b>Ваши курсы, цены, языки и город на одной странице</li>
        <li><b>Записи напрямую</b>Мама пишет вам или записывается на вашем сайте, без посредника</li>
        <li><b>Подходящие мамы</b>Беременным и мамам малышей помощь с родами и после них видна первой</li>
        <li><b>Советы от вашего имени</b>Можно прислать короткий совет, он появится на главной с вашим именем</li></ul>
      <h3>Как это проходит</h3><ol class="j-list num">
        <li><b>Вы заполняете заявку</b>Имя, специальность, языки, услуги с ценами и контакт</li>
        <li><b>Мы проверяем</b>Что вы настоящий человек. Акушерок, физиотерапевтов, психологов и врачей ищем в государственном реестре</li>
        <li><b>Анкета появляется в каталоге</b>Изменить или убрать её можно в любой момент, просто напишите нам</li></ol>
      <p class="j-terms"><b>Первый месяц бесплатно</b>Дальше размещение платное. О цене скажем заранее, и вы решите, оставаться ли в каталоге.</p>
      <button class="h-btn wide" data-join="form">Заполнить заявку</button>`,
    form: () => { const { esc } = api; return `<h2>Заявка</h2><form class="j-form" id="j-form">
      <label>Имя и фамилия<input id="j-name" maxlength="40" autocomplete="name" value="${esc(form.name)}"></label>
      <label>Специальность<select id="j-specialty"><option value="">Выберите</option>${Object.entries(api.groups).filter(([, k]) => !k.includes(api.nanny)).map(([g, k]) => `<optgroup label="${esc(g)}">${k.map((x) => `<option${x === form.specialty ? " selected" : ""}>${esc(x)}</option>`).join("")}</optgroup>`).join("")}</select></label>
      <span class="p-label">Город</span>${chips("city", CITIES, (v) => v === form.city)}
      ${chips("online", [["1", "Принимаю и онлайн"]], () => form.online)}
      <span class="p-label">Языки, на которых работаете</span>${chips("lang", Object.entries(api.langs), (v) => form.langs.includes(v))}
      <label>Коротко о себе<textarea id="j-about" maxlength="200" placeholder="Чем помогаете и какой у вас опыт">${esc(form.about)}</textarea></label>
      <span class="p-label">Курсы и услуги</span>${form.serv.map((x, i) => `<div class="j-serv"><input data-serv="${i}:0" maxlength="60" aria-label="Название услуги ${i + 1}" placeholder="Название, например «Подготовка к родам»" value="${esc(x[0])}"><input data-serv="${i}:1" maxlength="60" aria-label="Как проходит услуга ${i + 1}" placeholder="Онлайн, 4 встречи" value="${esc(x[1])}"><input data-serv="${i}:2" maxlength="12" aria-label="Цена услуги ${i + 1}" placeholder="120 €" value="${esc(x[2])}"></div>`).join("")}
      ${form.serv.length < 6 ? `<button type="button" class="p-back" data-join="more">Добавить ещё услугу</button>` : ""}
      <label>Приём от, €<input id="j-price" inputmode="decimal" maxlength="8" value="${esc(form.price)}"></label>
      <label>Имя в Telegram<input id="j-contact" maxlength="60" autocapitalize="none" autocomplete="off" placeholder="@name" value="${esc(form.contact)}"></label>
      <label>Сайт или ссылка на запись<input id="j-url" type="text" inputmode="url" maxlength="200" autocapitalize="none" placeholder="Можно не указывать" value="${esc(form.url)}"></label>
      <p class="j-err" role="alert"></p></form>
      <button class="h-btn wide" data-join="preview">Посмотреть анкету</button>`; },
    preview: () => `<h2>Так вас увидят мамы</h2><div class="j-prev">${api.personCard(person())}</div>
      ${services() ? `<ul class="p-list">${form.serv.filter((x) => x[0].trim()).map((x) => `<li><span><b>${api.esc(x[0])}</b>${api.esc(x[1])}</span>${x[2] ? `<em>${api.esc(euro(x[2]))}</em>` : ""}</li>`).join("")}</ul>` : ""}
      ${form.about ? `<p>${api.esc(form.about)}</p>` : ""}
      <p class="h-care">${api.form ? "Откроется форма с вашими ответами. Там можно добавить фото, дать согласие на публикацию и отправить заявку. Первый месяц размещения бесплатный." : "На этом шаге специалист добавит фото и согласие на публикацию."}</p>
      ${api.form ? `<a class="h-btn wide" href="${api.esc(formUrl())}" data-ext="1">Отправить заявку</a>` : `<button class="h-btn wide" data-join="done">Отправить заявку</button>`}<button class="p-back" data-join="form">Изменить</button>`,
    done: () => `<h2>Заявка готова</h2><p>Это макет, поэтому заявка никуда не отправлена. В приложении она попадёт в вашу таблицу со статусом «Черновик», и вы решите, публиковать ли анкету.</p><button class="h-btn wide" data-act="close">Понятно</button>`
  };
  function draw(keep) {
    const top = keep && box ? box.scrollTop : 0;
    box = window.homeSheet(PAGES[view]());
    box.scrollTop = top;
  }
  function read() {
    if (!document.getElementById("j-form")) return;
    ["name", "specialty", "about", "price", "contact", "url"].forEach((k) => { form[k] = document.getElementById("j-" + k).value.trim(); });
    document.querySelectorAll("[data-serv]").forEach((x) => { const [i, n] = x.dataset.serv.split(":"); form.serv[i][n] = x.value; });
  }
  function problem() {
    return !form.name ? ["Напишите имя", "j-name"] : !form.specialty ? ["Выберите специальность", "j-specialty"] : !form.langs.length ? ["Отметьте хотя бы один язык"]
      : !form.contact && !form.url ? ["Укажите Telegram или сайт, чтобы мамы могли связаться", "j-contact"] : form.url && !api.safeUrl(site()) ? ["Проверьте ссылку", "j-url"] : null;
  }
  const DO = {
    info: () => { view = "info"; draw(); },
    form: () => { view = "form"; draw(); },
    done: () => { view = "done"; draw(); },
    city: (v) => { form.city = v; draw(true); },
    online: () => { form.online = !form.online; draw(true); },
    lang: (v) => { form.langs = form.langs.includes(v) ? form.langs.filter((x) => x !== v) : form.langs.concat(v); draw(true); },
    more: () => { form.serv.push(["", "", ""]); draw(true); document.querySelector(`[data-serv="${form.serv.length - 1}:0"]`).focus(); },
    preview: () => {
      const bad = problem();
      if (bad) { document.querySelector(".j-err").textContent = bad[0]; if (bad[1]) document.getElementById(bad[1]).focus(); return; }
      view = "preview"; draw();
    }
  };
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-join]"); if (!b) return;
    const { join, v } = b.dataset;
    read(); DO[join](v);
    if (!b.isConnected && v) { const again = document.querySelector(`[data-join="${join}"][data-v="${CSS.escape(v)}"]`); if (again) again.focus({ preventScroll: true }); }
  });
  document.addEventListener("submit", (ev) => { if (ev.target.id === "j-form") { ev.preventDefault(); read(); DO.preview(); } });

  // Без ссылки на форму заявку некуда отправить, поэтому блок виден только с ней (или в макете, demo).
  const ready = () => Boolean(api && (api.form || api.demo));
  window.joinStart = (a) => { api = a; };
  window.joinOpen = () => { if (ready()) DO.info(); };
  window.joinBlock = () => (ready() ? `<button class="join" data-join="info"><b>Помогаете мамам и детям?</b><small>Доула, консультант по ГВ, психолог, логопед: добавьте себя в каталог</small><span class="h-btn">Стать специалистом</span></button>` : "");
})();
