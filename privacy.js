// Подставляет в политику, кто отвечает за данные (config.js, раздел privacy). Работает и на отдельной странице, и в окне приложения.
window.fillPrivacy = function (root) {
  const p = (window.MAMATRIP_CONFIG || {}).privacy || {};
  [["owner", p.owner], ["mail", p.email]].forEach(([k, v]) => { const el = root.querySelector(`[data-${k}]`); if (el && v) el.textContent = v; });
};
if (document.body && document.body.classList.contains("legal")) window.fillPrivacy(document);
