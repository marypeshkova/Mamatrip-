#!/usr/bin/env python3
"""Собирает data/data.json для мини-приложения MamaTrip.

Источники:
  1. Airtable (места, события, специалисты, няни, советы) — только записи со статусом «Опубликовано».
  2. Открытый API событий Хельсинки и Эспоо (Linked Events) — детские события на 14 дней вперёд.

Переменные окружения:
  AIRTABLE_TOKEN    — личный токен Airtable только на чтение (data.records:read)
  AIRTABLE_BASE_ID  — id базы, начинается с app...
Без них скрипт соберёт только события города.
"""
import datetime as dt
import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request

OUT = os.path.join(os.path.dirname(__file__), "..", "data", "data.json")
TABLES = {
    "places": os.getenv("T_PLACES", "Места"),
    "events": os.getenv("T_EVENTS", "События"),
    "specialists": os.getenv("T_SPECIALISTS", "Специалисты"),
    "nannies": os.getenv("T_NANNIES", "Няни"),
    "tips": os.getenv("T_TIPS", "Советы"),
}
PUBLISHED = "Опубликовано"
DAYS_AHEAD = 14
LE_URL = "https://api.hel.fi/linkedevents/v1/event/"
LE_KEYWORD = "yso:p4354"  # «lapset» — дети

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
    }


def map_event(f):
    return {
        "id": f["_id"], "city": cities(f.get("Город")), "title": text(f.get("Название")), "description": text(f.get("Описание"))[:300],
        "start": f.get("Начало"), "end": f.get("Конец"), "place": text(f.get("Место")),
        "district": first(f.get("Район")), "free": yes(f.get("Бесплатно")), "price": text(f.get("Цена")),
        "ageMin": num(f.get("Возраст от")), "ageMax": num(f.get("Возраст до")),
        "langs": langs(f.get("Язык события")), "where": WHERE.get(first(f.get("Где")).lower(), ""),
        "url": text(f.get("Ссылка")), "amenities": as_list(f.get("Удобства")), "source": "manual",
    }


def map_specialist(f):
    return {
        "id": f["_id"], "city": cities(f.get("Город")), "name": text(f.get("Имя")), "specialty": first(f.get("Специальность")),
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
        "experience": text(f.get("Опыт (лет)")), "childAges": ages,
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
        "season": first(f.get("Сезон")), "tMin": num(f.get("Температура от")), "tMax": num(f.get("Температура до")),
        "example": text(f.get("Пример (бренд/товар)")), "url": text(f.get("Ссылка")), "ad": yes(f.get("Реклама")),
        "short": text(f.get("Кратко")), "todo": text(f.get("Что делать")), "author": text(f.get("Автор")), "authorRole": text(f.get("Кто автор")),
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


def city_events():
    today = dt.date.today()
    params = {
        "keyword": LE_KEYWORD, "start": today.isoformat(),
        "end": (today + dt.timedelta(days=DAYS_AHEAD)).isoformat(),
        "include": "location", "page_size": "100", "sort": "start_time",
        "super_event_type": "none",
    }
    url, out, pages = f"{LE_URL}?{urllib.parse.urlencode(params)}", [], 0
    while url and pages < 15:
        try:
            data = get_json(url)
        except Exception as e:
            print(f"Linked Events недоступен: {e}", file=sys.stderr)
            break
        for e in data.get("data", []):
            name = pick(e.get("name"), "en", "fi", "sv")
            if e.get("event_status") != "EventScheduled" or re.match(r"(PERUTTU|CANCELLED|INSTÄLLT)", name, re.I):
                continue
            loc = e.get("location") or {}
            offers = e.get("offers") or [{}]
            hood = next((pick(x.get("name"), "fi") for x in loc.get("divisions", []) if x.get("type") == "neighborhood"), "")
            pos = (loc.get("position") or {}).get("coordinates") or [None, None]
            out.append({
                "id": e.get("id"), "title": name,
                "city": cities(pick(loc.get("address_locality"), "fi", "sv")),
                "description": strip_html(pick(e.get("short_description"), "en", "fi", "sv"))[:300],
                "start": e.get("start_time"), "end": e.get("end_time"),
                "place": pick(loc.get("name"), "en", "fi", "sv"),
                "address": pick(loc.get("street_address"), "fi", "sv"),
                "district": hood or pick(loc.get("address_locality"), "fi", "sv"),
                "lat": pos[1], "lon": pos[0],
                "free": bool(offers[0].get("is_free")),
                "price": pick(offers[0].get("price"), "en", "fi") if not offers[0].get("is_free") else "",
                "ageMin": e.get("audience_min_age"), "ageMax": e.get("audience_max_age"),
                "langs": [x["@id"].rstrip("/").split("/")[-1].split("?")[0] for x in e.get("in_language", []) if "@id" in x],
                "where": "", "url": pick(e.get("info_url"), "en", "fi", "sv"), "amenities": [], "source": "linkedevents",
            })
        url, pages = data.get("meta", {}).get("next"), pages + 1
    return out


def main():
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
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    print({k: len(v) for k, v in data.items() if isinstance(v, list)})


if __name__ == "__main__":
    main()
