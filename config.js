// Настройки, которые можно менять без программиста.
// Ссылки на формы — это общие ссылки на формы Airtable (Form view → Share form).
window.MAMATRIP_CONFIG = {
  dataUrl: "data/data.json",
  channelUrl: "https://t.me/",            // ссылка на Telegram-канал
  privacy: { owner: "Maria Salumaa, создатель MamaTrip", email: "hello.mamatrip@gmail.com" }, // кто отвечает за данные и куда писать: без этого «Конфиденциальность» в профиле не видна
  forms: {
    suggestPlace: "",                     // форма «Предложить место или событие»
    contact: "",                          // «Написать нам» в профиле: чат в Telegram или форма; пусто = письмо на privacy.email
    report: "",                           // форма «Сообщить об ошибке / пожаловаться»
    joinSpecialist: "",                   // анкета «Я специалист»
    joinNanny: ""                         // анкета «Я няня»
  }
};
