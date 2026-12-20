# MamaTrip — мини-приложение для Telegram

Афиша, места и раздел «Для мам» (советы, специалисты, няни) для мам с детьми 0–12 в Хельсинки и Эспоо.

## Как это устроено

- `index.html`, `style.css`, `app.js` — само приложение. Открывается в Telegram через бота @mama_trip_bot и в обычном браузере.
- `config.js` — ссылки на канал и формы. Можно править без программиста.
- `data/data.json` — данные. Сейчас там **примеры**. Скрипт заменит их настоящими данными.
- `scripts/build_data.py` — берёт из Airtable записи со статусом «Опубликовано» и детские события города (Linked Events, Хельсинки и Эспоо) на 14 дней вперёд.
- `.github/workflows/update-data.yml` — запускает скрипт каждые 3 часа.

Ты правишь только таблицы в Airtable. Через 3 часа изменения сами появятся в приложении. Обновить сразу можно кнопкой Actions → «Обновить данные» → Run workflow.

## Запуск (один раз)

1. **Токен Airtable только на чтение.** airtable.com → Builder hub → Personal access tokens → Create token. Scope: `data.records:read`. Access: только база MamaTrip. Скопируй токен. **Никому его не отправляй**, он нужен только на шаге 3.
2. **ID базы.** Открой базу в браузере: в адресе есть часть, начинающаяся с `app…`. Это ID.
3. **GitHub.** В репозитории: Settings → Secrets and variables → Actions → New repository secret. Создай два секрета: `AIRTABLE_TOKEN` (токен) и `AIRTABLE_BASE_ID` (ID базы).
4. **Хостинг.** Settings → Pages → Deploy from a branch → `main` / root. Через минуту появится адрес вида `https://marypeshkova.github.io/Mamatrip-/`. На бесплатном тарифе GitHub Pages работает только у публичного репозитория. В коде нет секретов, так что репозиторий можно сделать публичным.
5. **Первые данные.** Actions → «Обновить данные» → Run workflow.
6. **Бот.** В @BotFather: `/mybots` → @mama_trip_bot → Bot Settings → Menu Button → вставить адрес из шага 4, название кнопки «Открыть афишу».

## Формы (без кода)

В Airtable в каждой таблице можно создать вид **Form** (Create new… → Form) и нажать Share form. Получится ссылка. Её нужно вставить в `config.js`:

- `suggestPlace` — форма в таблице «Заявки и ошибки» (тип «Новое место»)
- `report` — та же таблица (тип «Ошибка / жалоба»)
- `joinSpecialist` — форма в таблице «Специалисты» (статус по умолчанию «Черновик»)
- `joinNanny` — форма в таблице «Няни»

Всё, что приходит через формы, остаётся черновиком, пока ты не поставишь статус «Опубликовано».

## Ссылки на вкладки

`https://t.me/mama_trip_bot?startapp=nannies` открывает сразу вкладку «Няни». Вкладки: `events`, `places`, `tips`, `specialists`, `nannies`. Удобно для постов в канале. Для `startapp` нужно один раз создать Mini App в @BotFather (`/newapp`) с тем же адресом.
