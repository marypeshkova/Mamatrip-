// Подставляет в политику, кто отвечает за данные (config.js, раздел privacy). Работает и на отдельной странице, и в окне приложения.
window.fillPrivacy = function (root) {
  const p = (window.MAMATRIP_CONFIG || {}).privacy || {};
  [["owner", p.owner], ["mail", p.email]].forEach(([k, v]) => { const el = root.querySelector(`[data-${k}]`); if (!el || !v) return; el.textContent = v; if (k === "mail") el.innerHTML = `<a href="mailto:${el.innerHTML}">${el.innerHTML}</a>`; });
};
if (document.body && document.body.classList.contains("legal")) window.fillPrivacy(document);
