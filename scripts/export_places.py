#!/usr/bin/env python3
"""Выгружает места для детей из открытой базы мест города (Linked Events / TPREK)
в data/places_import.csv — готовый файл для импорта в таблицу «Места» в Airtable.
Все строки идут со статусом «Черновик»: ты просматриваешь и публикуешь нужные."""
import csv, json, os, urllib.parse, urllib.request

URL = "https://api.hel.fi/linkedevents/v1/place/"
QUERIES = {  # что ищем → тип в таблице, бесплатно ли, где
    "leikkipuisto": ("Leikkipuisto", True, "Оба"),
    "kirjasto": ("Библиотека", True, "Помещение"),
    "uimahalli": ("Бассейн", False, "Помещение"),
    "perhekahvila": ("Семейное кафе", True, "Помещение"),
    "museo": ("Музей", False, "Помещение"),
    "kulttuurikeskus": ("Культурный центр", False, "Помещение"),
}
CITIES = {"helsinki": "Helsinki", "espoo": "Espoo", "helsingfors": "Helsinki", "esbo": "Espoo"}
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "places_import.csv")


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "mamatrip"}), timeout=60) as r:
        return json.load(r)


def pick(d, *ls):
    d = d or {}
    for l in ls:
        if d.get(l):
            return d[l]
    return ""


rows, seen = [], set()
for q, (typ, free, where) in QUERIES.items():
    url, pages = f"{URL}?{urllib.parse.urlencode({'text': q, 'page_size': 100})}", 0
    while url and pages < 10:
        data = get(url)
        for p in data.get("data", []):
            city = CITIES.get(pick(p.get("address_locality"), "fi", "sv").strip().lower())
            if not city or p.get("deleted") or p["id"] in seen:
                continue
            name = pick(p.get("name"), "fi", "sv", "en")
            if q not in name.lower():
                continue
            seen.add(p["id"])
            hood = next((pick(x.get("name"), "fi") for x in p.get("divisions", []) if x.get("type") == "neighborhood"), "")
            pos = (p.get("position") or {}).get("coordinates") or ["", ""]
            rows.append({
                "Название": name, "Город": city, "Тип": typ, "Район": hood or city,
                "Адрес": f"{pick(p.get('street_address'), 'fi', 'sv')}, {city}".strip(", "),
                "Сайт": pick(p.get("info_url"), "fi", "en", "sv"), "Бесплатно": "да" if free else "нет",
                "Цена": "", "Где": where, "Возраст от": 0, "Возраст до": 12, "Удобства": "",
                "Языки персонала": "", "Часы работы": "", "Широта": pos[1], "Долгота": pos[0],
                "Статус": "Черновик", "Проверено": "", "Заметки": f"Из городской базы ({p['id']})",
            })
        url, pages = data.get("meta", {}).get("next"), pages + 1

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", newline="", encoding="utf-8-sig") as fh:
    w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()) if rows else ["Название"])
    w.writeheader()
    w.writerows(sorted(rows, key=lambda r: (r["Тип"], r["Район"], r["Название"])))
print(f"Мест: {len(rows)}")
