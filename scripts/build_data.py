#!/usr/bin/env python3
"""Собирает data/data.json для мини-приложения MamaTrip.

Источники:
  1. Airtable (места, события, специалисты, няни, советы) — только записи со статусом «Опубликовано».
  2. Открытый API событий Хельсинки и Эспоо (Linked Events) — события для семей на 30 дней вперёд.
     Картинки событий уменьшаются и складываются в data/img (нужен Pillow, без него картинок не будет).

Погода (Норвежский метеоинститут, CC BY 4.0) складывается в data/weather.json для списка городов.
Приложение само выбирает ближайший город, поэтому координаты мамы никуда не уходят из телефона.

Переменные окружения:
  AIRTABLE_TOKEN    — личный токен Airtable только на чтение (data.records:read)
  AIRTABLE_BASE_ID  — id базы, начинается с app...
Без них скрипт соберёт только события города.
"""
import datetime as dt
import hashlib
import html
import io
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

try:
    from PIL import Image, ImageOps
except ImportError:
    Image = None

OUT = os.path.join(os.path.dirname(__file__), "..", "data", "data.json")
WEATHER_OUT = os.path.join(os.path.dirname(OUT), "weather.json")
IMG_DIR = os.path.join(os.path.dirname(OUT), "img")
TABLES = {
    "places": os.getenv("T_PLACES", "Места"),
    "events": os.getenv("T_EVENTS", "События"),
    "specialists": os.getenv("T_SPECIALISTS", "Специалисты"),
    "nannies": os.getenv("T_NANNIES", "Няни"),
    "tips": os.getenv("T_TIPS", "Советы"),
}
PUBLISHED = "Опубликовано"
DAYS_AHEAD = 30
LE_URL = "https://api.hel.fi/linkedevents/v1/event/"
# дети, семьи с детьми, семьи с малышами, малыши, тоддлеры, семьи, семьи с детьми (Эспоо), семейные кафе
LE_KEYWORD = "yso:p4354,yso:p13050,yso:p20513,yso:p15937,yso:p27455,yso:p4363,espoo_le:aggh5gwmlm,helsinki:agm43z6rei"
TITLES = os.path.join(os.path.dirname(__file__), "titles_ru.txt")

LANG_CODES = {
    "ru": "ru", "рус": "ru", "русский": "ru", "venäjä": "ru", "russian": "ru",
    "en": "en", "англ": "en", "английский": "en", "englanti": "en", "english": "en",
    "fi": "fi", "фин": "fi", "финский": "fi", "suomi": "fi", "finnish": "fi",
    "sv": "sv", "швед": "sv", "шведский": "sv", "ruotsi": "sv", "swedish": "sv",
    "uk": "uk", "укр": "uk", "украинский": "uk", "ukraina": "uk", "ukrainian": "uk",
    "et": "et", "эст": "et", "эстонский": "et", "viro": "et", "estonian": "et",
}
WHERE = {"помещение": "indoor", "в помещении": "indoor", "улица": "outdoor", "на улице": "outdoor", "оба": "both"}


def get_json(url, headers=None):
    req = urllib.request.Request(url, headers={"User-Agent": "mamatrip-build", **(headers or {})})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def as_list(v):
    if v is None or v == "":
        return []
    if isinstance(v, list):
        return [str(x).strip() for x in v if str(x).strip()]
    return [x.strip() for x in str(v).split(",") if x.strip()]


def langs(v):
    out = []
    for x in as_list(v):
        code = LANG_CODES.get(x.lower(), x.lower())
        if code not in out:
            out.append(code)
    return out


def yes(v):
    if isinstance(v, bool):
        return v
    return str(v or "").strip().lower() in ("да", "yes", "true", "1", "x", "✓")


def num(v):
    if v in (None, ""):
        return None
    try:
        return float(str(v).replace(",", ".").replace("−", "-"))
    except ValueError:
        return None


def first(v):
    lst = as_list(v)
    return lst[0] if lst else ""


def text(v):
    if isinstance(v, list):
        # ссылки на другие записи Airtable приходят как id вида recXXXX — их не показываем
        return ", ".join(x for x in as_list(v) if not re.fullmatch(r"rec[A-Za-z0-9]{14}", x))
    return str(v).strip() if v is not None else ""


# ---------- Airtable ----------
def airtable_rows(table):
    token, base = os.getenv("AIRTABLE_TOKEN"), os.getenv("AIRTABLE_BASE_ID")
    if not token or not base:
        return []
    rows, offset = [], None
    while True:
        params = {"pageSize": "100", "filterByFormula": f"{{Статус}}='{PUBLISHED}'"}
        if offset:
            params["offset"] = offset
        url = f"https://api.airtable.com/v0/{base}/{urllib.parse.quote(table)}?{urllib.parse.urlencode(params)}"
        try:
            data = get_json(url, {"Authorization": f"Bearer {token}"})
        except Exception as e:  # таблицы может не быть — не валим всю сборку
            print(f"Airtable: таблица «{table}» не прочиталась: {e}", file=sys.stderr)
            return rows
        rows += [r["fields"] | {"_id": r["id"]} for r in data.get("records", [])]
        offset = data.get("offset")
        if not offset:
            return rows


# В описании прямо сказано, что ждут и будущих мам.
EXPECTING = re.compile(r"perheenjäsentä odotta|(?:lasta|vauvaa) odotta|odottavat (?:äidit|vanhemmat|perheet)|odottaville|raskaana|expecting (?:a|parents|mothers|famil)", re.I)

CITY_NAMES = {"helsinki": "Helsinki", "helsingfors": "Helsinki", "хельсинки": "Helsinki",
              "espoo": "Espoo", "esbo": "Espoo", "эспоо": "Espoo",
              "hämeenlinna": "Hämeenlinna", "hameenlinna": "Hämeenlinna", "tavastehus": "Hämeenlinna", "хямеенлинна": "Hämeenlinna"}


def cities(v):
    return [CITY_NAMES.get(x.lower(), x) for x in as_list(v)]


def map_place(f):
    return {
        "id": f["_id"], "city": cities(f.get("Город")), "name": text(f.get("Название")), "type": first(f.get("Тип")),
        "district": first(f.get("Район")), "address": text(f.get("Адрес")), "url": text(f.get("Сайт")),
        "free": yes(f.get("Бесплатно")), "price": text(f.get("Цена")),
        "where": WHERE.get(first(f.get("Где")).lower(), ""),
        "ageMin": num(f.get("Возраст от")), "ageMax": num(f.get("Возраст до")),
        "amenities": as_list(f.get("Удобства")), "langs": langs(f.get("Языки персонала")),
        "hours": text(f.get("Часы работы")), "lat": num(f.get("Широта")), "lon": num(f.get("Долгота")),
        "notes": text(f.get("Заметки")),
        "room": text(f.get("Комната матери и ребёнка")), "play": text(f.get("Игровая зона")),
        "moms": [x.lower() for x in as_list(f.get("Для мам"))],
    }


def picture(v):
    """Картинка из Airtable: загруженный файл или ссылка. Возвращает (постоянный ключ, адрес)."""
    if isinstance(v, list) and v and isinstance(v[0], dict):
        return v[0].get("id") or v[0].get("url"), v[0].get("url")
    url = text(v)
    return (url, url) if url else None


def map_event(f):
    return {
        "id": f["_id"], "city": cities(f.get("Город")), "title": text(f.get("Название")), "description": text(f.get("Описание"))[:300],
        "start": f.get("Начало"), "end": f.get("Конец"), "place": text(f.get("Место")),
        "district": first(f.get("Район")), "free": yes(f.get("Бесплатно")), "price": text(f.get("Цена")),
        "ageMin": num(f.get("Возраст от")), "ageMax": num(f.get("Возраст до")),
        "langs": langs(f.get("Язык события")), "where": WHERE.get(first(f.get("Где")).lower(), ""),
        "url": text(f.get("Ссылка")), "amenities": as_list(f.get("Удобства")), "source": "manual",
        "_img": picture(f.get("Картинка")),
    }


def map_specialist(f):
    return {
        "id": f["_id"], "city": cities(f.get("Город")), "name": text(f.get("Имя")), "specialty": first(f.get("Специальность")),
        "also": (as_list(f.get("Специальность"))[1:] + as_list(f.get("Ещё теги"))), "courses": text(f.get("Курсы и услуги")), "_img": picture(f.get("Фото")), "_face": True,
        "about": text(f.get("О себе")), "langs": langs(f.get("Языки свободно")),
        "langsBasic": langs(f.get("Языки базово")), "interpreter": yes(f.get("Работает с переводчиком")),
        "district": first(f.get("Район")), "online": yes(f.get("Онлайн")), "price": text(f.get("Цена от")),
        "contact": text(f.get("Контакт")), "url": text(f.get("Сайт")),
        "valvira": bool(text(f.get("Регистрация Valvira"))), "verified": yes(f.get("Личность проверена")),
    }


def map_nanny(f):
    ages = text(f.get("Возраст детей"))
    m = re.match(r"\s*(\d+)\s*[–-]\s*(\d+)", ages)
    return {
        "id": f["_id"], "city": cities(f.get("Город")), "name": text(f.get("Имя")), "langs": langs(f.get("Языки свободно")),
        "langsBasic": langs(f.get("Языки базово")), "districts": as_list(f.get("Районы")),
        "experience": text(f.get("Опыт (лет)")), "childAges": ages, "about": text(f.get("О себе")), "_img": picture(f.get("Фото")), "_face": True,
        "ageMin": num(m.group(1)) if m else None, "ageMax": num(m.group(2)) if m else None,
        "rate": text(f.get("Ставка €/ч")), "mode": first(f.get("Как работает")),
        "contact": text(f.get("Контакт")),
        "badges": {
            "identity": yes(f.get("Личность проверена")), "mll": yes(f.get("Курс MLL")),
            "ea1": yes(f.get("Первая помощь EA1")), "education": text(f.get("Профобразование")),
            "refs": int(num(f.get("Рекомендации (шт)")) or 0),
        },
    }


def map_tip(f):
    return {
        "topic": first(f.get("Тема")), "title": text(f.get("Заголовок")), "text": text(f.get("Текст")),
        "ageMinM": num(f.get("Возраст от (мес)")), "ageMaxM": num(f.get("Возраст до (мес)")),
        "weekMin": num(f.get("Неделя от")), "weekMax": num(f.get("Неделя до")),
        "season": first(f.get("Сезон")), "tMin": num(f.get("Температура от")), "tMax": num(f.get("Температура до")),
        "example": text(f.get("Пример (бренд/товар)")), "url": text(f.get("Ссылка")), "ad": yes(f.get("Реклама")),
        "short": text(f.get("Кратко")), "todo": text(f.get("Что делать")), "author": text(f.get("Автор")), "authorRole": text(f.get("Кто автор")),
        "kind": text(f.get("Что это")), "source": text(f.get("Источник")), "_img": picture(f.get("Картинка")),
    }


def consent_ok(f):
    # Анкеты людей публикуем только с согласием, если такое поле есть.
    return "Согласие на публикацию" not in f or yes(f.get("Согласие на публикацию"))


# ---------- Linked Events ----------
def pick(d, *langs_order):
    d = d or {}
    for l in langs_order:
        if d.get(l):
            return d[l]
    return ""


def strip_html(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def event_picture(e):
    """Первая картинка, которую разрешено показывать рядом с событием, и её автор."""
    for i in e.get("images") or []:
        if i.get("license") in ("cc_by", "event_only") and i.get("url"):
            who = re.sub(r"^\s*(kuva|photo|foto|valokuva)\s*:\s*", "", i.get("photographer_name") or "", flags=re.I)
            return (i["url"], i["url"]), who.strip()[:80] if len(who.strip()) > 2 else ""
    return None, ""


def russian_rules():
    rules = []
    with open(TITLES, encoding="utf-8") as fh:
        for line in fh:
            if line.strip() and not line.startswith("#"):
                pattern, value = line.rstrip("\n").split(" => ", 1)
                rules.append((re.compile(pattern), [x.strip() for x in value.split("|")] + [""] * 4))
    return rules


def ages(e, name, note, rule):
    """Возраст: сначала поля города, потом «0–3-vuotiaat» из текста, потом наше правило."""
    lo, hi = e.get("audience_min_age"), e.get("audience_max_age")
    if hi is not None and (hi == 0 or hi > 17):  # «0–0» и «0–99» город ставит, когда возраст любой
        lo, hi = lo or None, None
    if lo is None and hi is None:
        m = re.search(r"(?<![\d.,:])(\d{1,2})\s?[-–]\s?(\d{1,2})\s?-?\s?(?:v\b|vuoti)", f"{name} {note}")
        if m and int(m[1]) < int(m[2]) <= 17:
            return int(m[1]), int(m[2])
        return num(rule[2]) if rule else None, num(rule[3]) if rule else None
    return lo, hi


OUTDOOR = re.compile(r"piha|ulkona|ulkoil|rekiajelu|luistel|jääurheilu|majakanvartijan|spektri", re.I)
INDOOR = re.compile(r"kirjasto|museo|talo\b|annantalo|caisa|perhetalo|sisällä|sisätil", re.I)


def mark_weekly(events):
    """Повторы одного занятия получают общий номер. Занятие еженедельное, если на площадке,
    в семейном доме или библиотеке оно проходит хотя бы на двух разных неделях."""
    groups = {}
    for e in events:
        groups.setdefault((e.pop("_name"), e["place"]), []).append(e)
    for items in groups.values():
        weeks = {dt.date.fromisoformat(e["start"][:10]).isocalendar()[:2] for e in items}
        local = re.search(r"leikkipuisto|perhetalo|kirjasto", items[0]["place"], re.I)
        for e in items:
            e["series"], e["weekly"] = items[0]["id"], bool(local and len(weeks) > 1)


def city_events():
    rules = russian_rules()
    today = dt.date.today()
    params = {
        "keyword": LE_KEYWORD, "start": today.isoformat(),
        "end": (today + dt.timedelta(days=DAYS_AHEAD)).isoformat(),
        "include": "location", "page_size": "100", "sort": "start_time",
        "super_event_type": "none",
    }
    url, out, pages = f"{LE_URL}?{urllib.parse.urlencode(params)}", [], 0
    while url and pages < 25:
        try:
            data = get_json(url)
        except Exception as e:
            print(f"Linked Events недоступен: {e}", file=sys.stderr)
            break
        for e in data.get("data", []):
            name = pick(e.get("name"), "en", "fi", "sv")
            if e.get("event_status") != "EventScheduled" or re.match(r"(PERUTTU|CANCELLED|INSTÄLLT)", name, re.I):
                continue
            fi, note = pick(e.get("name"), "fi", "sv", "en"), strip_html(pick(e.get("short_description"), "fi", "sv", "en"))
            rule = next((v for pattern, v in rules if pattern.search(fi.lower())), None)
            if rule and rule[0] == "-":
                continue
            age_min, age_max = ages(e, fi, note, rule)
            if (age_min or 0) > 12:
                continue
            loc = e.get("location") or {}
            offers = e.get("offers") or [{}]
            hood = next((pick(x.get("name"), "fi") for x in loc.get("divisions", []) if x.get("type") == "neighborhood"), "")
            pos = (loc.get("position") or {}).get("coordinates") or [None, None]
            img, photo = event_picture(e)
            out.append({
                "id": e.get("id"), "title": rule[0] if rule else name, "original": fi, "_name": fi.lower().strip(), "_img": img, "photo": photo,
                "city": cities(pick(loc.get("address_locality"), "fi", "sv")),
                "description": rule[1] if rule else strip_html(pick(e.get("short_description"), "en", "fi", "sv"))[:300],
                "translated": bool(rule), "start": e.get("start_time"), "end": e.get("end_time"),
                "place": pick(loc.get("name"), "fi", "en", "sv"),
                "address": pick(loc.get("street_address"), "fi", "sv"),
                "district": hood or pick(loc.get("address_locality"), "fi", "sv"),
                "lat": pos[1], "lon": pos[0],
                "free": bool(offers[0].get("is_free")),
                "price": pick(offers[0].get("price"), "en", "fi") if not offers[0].get("is_free") else "",
                "ageMin": age_min, "ageMax": age_max,
                "langs": [x["@id"].rstrip("/").split("/")[-1].split("?")[0] for x in e.get("in_language", []) if "@id" in x],
                "where": "outdoor" if OUTDOOR.search(f"{fi} {note}") and not INDOOR.search(f"{fi} {note}") else "indoor" if INDOOR.search(f"{fi} {note} {pick(loc.get('name'), 'fi')}") else "", "url": pick(e.get("info_url"), "en", "fi", "sv"), "amenities": [], "source": "linkedevents",
                "moms": ["беременным"] if EXPECTING.search(" ".join(strip_html(pick(e.get(k), "fi", "en")) for k in ("name", "short_description", "description"))) else [],
            })
        url, pages = data.get("meta", {}).get("next"), pages + 1
    mark_weekly(out)
    return out


# ---------- картинки ----------
def add_images(items):
    """Делает из больших фотографий лёгкие обложки. Уже готовые не скачивает, лишние удаляет."""
    os.makedirs(IMG_DIR, exist_ok=True)
    used, failed = set(), set()
    for x in items:
        key, url = x.pop("_img", None) or (None, None)
        size = (240, 240) if x.pop("_face", False) else (560, 330)  # у людей квадратный портрет
        if not url or not re.match(r"https?://", url):
            continue
        name = hashlib.sha1(key.encode()).hexdigest()[:16] + ".webp"
        path = os.path.join(IMG_DIR, name)
        if name in failed:
            continue
        if not os.path.exists(path) and not make_cover(url, path, size):
            failed.add(name)
            continue
        used.add(name)
        x["img"] = f"data/img/{name}"
    for name in os.listdir(IMG_DIR):
        if name.endswith(".webp") and name not in used:
            os.remove(os.path.join(IMG_DIR, name))


def make_cover(url, path, size=(560, 330)):
    if Image is None:
        return False
    try:
        req = urllib.request.Request(urllib.parse.quote(url, safe=":/?&=%#+,;@"), headers={"User-Agent": "mamatrip-build"})
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read(15_000_000)
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
        ImageOps.fit(img, size, centering=(0.5, 0.4)).save(path, "WEBP", quality=72)
        return True
    except Exception as e:  # одна битая картинка не должна ломать сборку
        print(f"Картинка не загрузилась: {url}: {e}", file=sys.stderr)
        return False


# ---------- погода ----------
MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
TZ = ZoneInfo("Europe/Helsinki")
POINTS = [
    ("Helsinki", "Хельсинки", 60.17, 24.94), ("Espoo", "Эспоо", 60.21, 24.66), ("Hämeenlinna", "Хямеенлинна", 60.99, 24.46),
    ("", "Вантаа", 60.29, 25.04), ("", "Кирконумми", 60.12, 24.44), ("", "Ярвенпяа", 60.47, 25.09), ("", "Порвоо", 60.39, 25.66),
    ("", "Хювинкяа", 60.63, 24.86), ("", "Лохья", 60.25, 24.07), ("", "Лахти", 60.98, 25.66), ("", "Тампере", 61.50, 23.76),
    ("", "Турку", 60.45, 22.27), ("", "Пори", 61.49, 21.80), ("", "Котка", 60.47, 26.95), ("", "Лаппеенранта", 61.06, 28.19),
    ("", "Миккели", 61.69, 27.27), ("", "Йювяскюля", 62.24, 25.75), ("", "Вааса", 63.10, 21.62), ("", "Куопио", 62.89, 27.68),
    ("", "Йоэнсуу", 62.60, 29.76), ("", "Оулу", 65.01, 25.47), ("", "Рованиеми", 66.50, 25.73),
]


def feels(t, wind):
    """Ощущаемая температура с учётом ветра (обычная формула для холода)."""
    kmh = wind * 3.6
    if t > 10 or kmh < 4.8:
        return t
    return 13.12 + 0.6215 * t - 11.37 * kmh ** 0.16 + 0.3965 * t * kmh ** 0.16


def forecast(series, now, old_days):
    """Почасовой прогноз на двое суток и по одной строке на день. Прошедшие дни берём из прошлого файла."""
    hours, by_day = [], {}
    for x in series:
        at = dt.datetime.fromisoformat(x["time"].replace("Z", "+00:00")).astimezone(TZ)
        d = x["data"]
        now_ = d["instant"]["details"]
        ahead = d.get("next_1_hours") or d.get("next_6_hours") or {}
        t = now_["air_temperature"]
        row = {"t": t, "f": feels(t, now_.get("wind_speed", 0)), "s": (ahead.get("summary") or {}).get("symbol_code", ""),
               "mm": (ahead.get("details") or {}).get("precipitation_amount", 0)}
        if "next_1_hours" in d and len(hours) < 48:
            hours.append({"h": x["time"], "t": round(t), "f": round(row["f"]), "s": row["s"]})
        if 8 <= at.hour <= 20:  # время прогулок
            by_day.setdefault(at.date().isoformat(), []).append(row)
    today = now.date().isoformat()
    days = {d["d"]: d for d in old_days if d["d"] < today or (d["d"] == today and now.hour >= 11)}
    for day, rows in by_day.items():
        if day not in days:
            mean = lambda k: round(sum(r[k] for r in rows) / len(rows), 1)
            days[day] = {"d": day, "t": mean("t"), "f": mean("f"), "wet": sum(r["mm"] for r in rows) >= 1}
    return hours, [days[k] for k in sorted(days)][-24:]


def build_weather():
    now = dt.datetime.now(TZ)
    try:
        with open(WEATHER_OUT, encoding="utf-8") as fh:
            old = {p["name"]: p for p in json.load(fh)["points"]}
    except (OSError, ValueError, KeyError):
        old = {}
    points = []
    for city, name, lat, lon in POINTS:
        try:
            series = get_json(f"{MET_URL}?lat={lat}&lon={lon}")["properties"]["timeseries"]
            hours, days = forecast(series, now, old.get(name, {}).get("days", []))
            points.append({"city": city, "name": name, "lat": lat, "lon": lon, "hours": hours, "days": days})
        except Exception as e:
            print(f"Погода: {name}: {e}", file=sys.stderr)
            if name in old:
                points.append(old[name])
    if points:
        os.makedirs(os.path.dirname(WEATHER_OUT), exist_ok=True)
        with open(WEATHER_OUT, "w", encoding="utf-8") as fh:
            json.dump({"updated": now.isoformat(timespec="minutes"), "source": "MET Norway, CC BY 4.0", "points": points}, fh, ensure_ascii=False, separators=(",", ":"))
    print({"weather": len(points)})


def main():
    build_weather()
    data = {"updated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")}
    data["places"] = [map_place(f) for f in airtable_rows(TABLES["places"])]
    data["specialists"] = [map_specialist(f) for f in airtable_rows(TABLES["specialists"]) if consent_ok(f)]
    data["nannies"] = [map_nanny(f) for f in airtable_rows(TABLES["nannies"]) if consent_ok(f)]
    data["tips"] = [map_tip(f) for f in airtable_rows(TABLES["tips"])]
    data["events"] = [map_event(f) for f in airtable_rows(TABLES["events"])] + city_events()
    total = sum(len(v) for v in data.values() if isinstance(v, list))
    if total == 0 and os.path.exists(OUT):
        print("Ничего не получили — оставляем прежние данные.", file=sys.stderr)
        return
    add_images(data["events"] + data["tips"] + data["specialists"] + data["nannies"])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    print({k: len(v) for k, v in data.items() if isinstance(v, list)})


if __name__ == "__main__":
    main()
