// Настройки, которые можно менять без программиста.
// Ссылки на формы — это общие ссылки на формы Airtable (Form view → Share form).
window.MAMATRIP_CONFIG = {
  dataUrl: "data/data.json",
  channelUrl: "https://t.me/",            // ссылка на Telegram-канал
  forms: {
    suggestPlace: "",                     // форма «Предложить место или событие»
    contact: "",                          // «Написать нам» в настройках: чат в Telegram или форма
    report: "",                           // форма «Сообщить об ошибке / пожаловаться»
    joinSpecialist: "",                   // анкета «Я специалист»
    joinNanny: ""                         // анкета «Я няня»
  }
};
