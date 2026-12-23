// Карта для «Куда сходить». Подложка своя (папка map), поэтому на чужие серверы ничего не отправляется.
// Данные подложки: © участники OpenStreetMap, Overture Maps Foundation (ODbL).
(function () {
  "use strict";

  const REGIONS = [
    { file: "helsinki", box: [[60.10, 24.52], [60.34, 25.26]] },
    { file: "hameenlinna", box: [[60.94, 24.36], [61.05, 24.58]] }
  ];
  const HOME = { Helsinki: [60.185, 24.94, 12], Espoo: [60.2, 24.7, 12], "Hämeenlinna": [60.995, 24.462, 13] };
  const ROADS = [["small", "#ffffff", 1.2], ["mid", "#ffffff", 2.2], ["rail", "#a9a5bb", 1.2], ["big", "#ffd9a0", 3]];

  let map = null, box = null, cluster = null, labels = null, me = null, ready = null, state = {}, canvas = null;
  const lines = [], names = [], streets = {};

  const script = (src) => new Promise((ok, bad) => {
    const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s);
  });
  const json = (name) => fetch(`map/${name}.json`).then((r) => r.json());
  // Координаты в файлах сжаты: первая точка и дальше разницы, в стотысячных долях градуса.
  function line(a) {
    const out = []; let x = 0, y = 0;
    for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; out.push([y / 1e5, x / 1e5]); }
    return out;
  }
  const wide = (w) => w * Math.pow(1.35, Math.max(0, map.getZoom() - 12));

  function addLines(list, color, width) {
    const l = L.polyline(list.map(line), { renderer: canvas, color, weight: wide(width), interactive: false, smoothFactor: 1.5 }).addTo(map);
    lines.push([l, width]);
    return l;
  }
  async function start(el) {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "lib/leaflet.css"; document.head.appendChild(css);
    await script("lib/leaflet.js"); await script("lib/leaflet.markercluster.js");
    map = L.map(el, { zoomControl: false, minZoom: 10, maxZoom: 17, maxBounds: [[59.95, 24.2], [61.2, 25.6]], attributionControl: true, zoomSnap: 0.5 });
    canvas = L.canvas({ padding: 0.4 });
    map.attributionControl.setPrefix("").addAttribution('© <a href="https://www.openstreetmap.org/copyright" data-ext="1">OpenStreetMap</a>, Overture');
    L.control.zoom({ position: "topright", zoomInTitle: "Ближе", zoomOutTitle: "Дальше" }).addTo(map);
    const at = HOME[state.city] || HOME.Helsinki;
    map.setView([at[0], at[1]], at[2]);
    const parts = await Promise.all(REGIONS.map((r) => json(r.file)));
    for (const p of parts) {
      L.rectangle([[p.bbox[1], p.bbox[0]], [p.bbox[3], p.bbox[2]]], { renderer: canvas, stroke: false, fillColor: "#eeecf4", fillOpacity: 1, interactive: false }).addTo(map);
      const fill = (list, color) => L.polygon(list.map((poly) => poly.map(line)), { renderer: canvas, stroke: false, fillColor: color, fillOpacity: 1, interactive: false }).addTo(map);
      fill(p.park, "#d9ecc0"); fill(p.water, "#b9d4f7");
      ROADS.forEach(([k, color, w]) => addLines(p[k], color, w));
      names.push(...p.labels);
    }
    labels = L.layerGroup().addTo(map);
    cluster = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 46, spiderfyOnMaxZoom: false, zoomToBoundsOnClick: true, disableClusteringAtZoom: 16,
      iconCreateFunction: (c) => { const n = c.getAllChildMarkers().reduce((s, m) => s + m.options.items.length, 0); return L.divIcon({ className: "pin-box", html: `<span class="pin many">${n}</span>`, iconSize: [44, 44] }); } }).addTo(map);
    cluster.on("click", (e) => state.pick(e.layer.options.items));
    map.on("click", () => state.pick([]));
    map.on("zoomend", () => lines.forEach(([l, w]) => l.setStyle({ weight: wide(w) })));
    map.on("moveend", () => { drawNames(); loadStreets(); });
    drawNames();
  }
  // Мелкие улицы нужны только вблизи, поэтому догружаются потом.
  function loadStreets() {
    if (map.getZoom() < 14) return;
    REGIONS.filter((r) => !streets[r.file] && map.getBounds().intersects(r.box)).forEach((r) => {
      streets[r.file] = true;
      json(r.file + "-streets").then((d) => addLines(d.streets, "#ffffff", 0.7).bringToFront()).catch(() => { streets[r.file] = false; });
    });
  }
  // Подписи районов: чем ближе, тем мельче районы, и без наложения друг на друга.
  function drawNames() {
    labels.clearLayers();
    const z = map.getZoom(), rank = { locality: 0, macrohood: 1, neighborhood: 2, microhood: 3 }, max = z < 11.5 ? 0 : z < 13 ? 1 : z < 14.5 ? 2 : 3;
    const view = map.getBounds(), used = [], done = new Set();
    names.filter((n) => rank[n[1]] <= max && view.contains([n[3], n[2]])).sort((a, b) => rank[a[1]] - rank[b[1]]).forEach((n) => {
      const p = map.latLngToContainerPoint([n[3], n[2]]), w = n[0].length * 4 + 10;
      if (done.has(n[0]) || used.some((u) => Math.abs(u.x - p.x) < u.w + w && Math.abs(u.y - p.y) < 30)) return;
      used.push({ x: p.x, y: p.y, w }); done.add(n[0]);
      labels.addLayer(L.marker([n[3], n[2]], { interactive: false, keyboard: false, zIndexOffset: -10000, icon: L.divIcon({ className: "map-name", html: `<span>${n[0].replace(/[&<>"]/g, "")}</span>`, iconSize: [0, 0] }) }));
    });
  }
  function fillPins(items) {
    cluster.clearLayers();
    const spots = new Map(); // всё, что происходит по одному адресу, стоит одной меткой
    items.forEach((x) => { const k = `${x.lat.toFixed(4)},${x.lon.toFixed(4)}`; spots.set(k, (spots.get(k) || []).concat(x)); });
    cluster.addLayers([...spots.values()].map((list) => {
      const event = list.some((x) => x.event), title = list.length > 1 ? `Здесь: ${list.length}` : list[0].title;
      return L.marker([list[0].lat, list[0].lon], { items: list, title, alt: title, icon: L.divIcon({ className: "pin-box", iconSize: [44, 44], html: `<span class="pin ${event ? "event" : "place"}">${list.length > 1 ? list.length : ""}</span>` }) });
    }));
  }

  // Карта живёт одна на всё приложение: при перерисовке страницы её элемент просто переезжает на новое место.
  window.showMap = function (slot, opts) {
    if (!box) { box = document.createElement("div"); box.className = "map"; }
    slot.prepend(box);
    const moved = state.city !== opts.city, changed = state.key !== opts.key;
    state = opts;
    if (!ready) ready = start(box).catch((e) => { ready = null; box.textContent = "Карта не загрузилась. Попробуйте ещё раз позже."; throw e; });
    ready.then(() => {
      map.invalidateSize();
      if (changed || !cluster.getLayers().length) fillPins(state.items);
      if (moved) { const at = HOME[state.city] || HOME.Helsinki; map.setView([at[0], at[1]], at[2]); }
    }).catch(() => {});
  };
  window.mapNear = function (say) {
    say("Определяем…");
    window.homePosition((lat, lon) => {
      say("");
      if (!REGIONS.some((r) => L.latLngBounds(r.box).contains([lat, lon]))) { say("Вы за пределами карты"); return; }
      if (me) me.remove();
      me = L.circleMarker([lat, lon], { radius: 9, color: "#fff", weight: 3, fillColor: "#5b45e0", fillOpacity: 1, interactive: false }).addTo(map);
      map.setView([lat, lon], 14);
    }, () => say("Нет доступа к геопозиции"));
  };
})();
