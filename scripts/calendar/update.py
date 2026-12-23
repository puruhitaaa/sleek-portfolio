"""Refresh local projections from the Indonesian BMKG annual almanac."""

import argparse
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

from pypdf import PdfReader
from pypdf.errors import PdfReadError

CACHE = (
    Path(__file__).resolve().parents[2] / "src/components/seasonal/calendar-cache.json"
)
INDEX = "https://www.bmkg.go.id/tanda-waktu/almanak"
ROOT = "https://content.bmkg.go.id/wp-content/uploads/"
MONTHS = [
    "januari",
    "februari",
    "maret",
    "april",
    "mei",
    "juni",
    "juli",
    "agustus",
    "september",
    "oktober",
    "november",
    "desember",
]
DATE = r"(\d{1,2})(" + "|".join(MONTHS) + r")(\d{4})(?!\d{4})"
LABELS = {
    "imlek": r"tahunbaru(?:imlek)?:",
    "nyepi": r"nyepi:",
    "waisak": r"waisak:",
    "ramadan": r"1ramadh?an(?:\d{4}h)?(?:i{1,2})?:?",
    "idulfitri": r"idulfitri(?:\d{4}h)?(?:i{1,2})?:?",
}


def parse_table(text, year):
    # Layout mode keeps the Hisab date next to its label, before Urfi and Jawa.
    lines = ["".join(line.lower().split()) for line in text.splitlines()]
    if not any("harirayationghoa" in line for line in lines):
        raise ValueError("Missing Tionghoa section")
    dates = {}
    for name, label in LABELS.items():
        found = []
        for line in lines:
            match = re.search(label + DATE, line)
            if not match:
                continue
            day, month, printed_year = match.groups()
            if int(printed_year) != year:
                raise ValueError(f"Wrong year for {name}: {printed_year}")
            found.append(date(year, MONTHS.index(month) + 1, int(day)))
        found.sort()
        multiple = name in ("ramadan", "idulfitri")
        if len(found) != 1 and not (
            multiple and len(found) == 2 and 353 <= (found[1] - found[0]).days <= 355
        ):
            raise ValueError(f"Missing or ambiguous {name} for {year}")
        dates[name] = found

    for name, months in {"imlek": (1, 2), "nyepi": (3, 4), "waisak": (4, 5, 6)}.items():
        if dates[name][0].month not in months:
            raise ValueError(f"Unexpected month for {name}")
    for start in dates["ramadan"]:
        if start + timedelta(days=30) <= date(year, 12, 31) and not any(
            (eid - start).days in (29, 30) for eid in dates["idulfitri"]
        ):
            raise ValueError("Ramadan and Idulfitri disagree")
    return {key: [d.strftime("%m-%d") for d in values] for key, values in dates.items()}


def parse_pdf(data, year):
    if not data.startswith(b"%PDF-"):
        raise ValueError("Expected a PDF")
    reader = PdfReader(BytesIO(data))
    for page in reader.pages[:30]:
        text = page.extract_text(extraction_mode="layout")
        compact = "".join(text.lower().split())
        if "harirayationghoa" in compact and "waisak:" in compact:
            return parse_table(text, year)
    raise ValueError("No holiday table in the first 30 pages")


def download(url):
    with urlopen(url, timeout=25) as response:
        if not response.url.startswith((ROOT, INDEX)):
            raise ValueError("Unexpected source redirect")
        data = response.read(25_000_001)
        if len(data) > 25_000_000:
            raise ValueError("Source too large")
        return data


def fetch_year(year):
    url = f"{ROOT}Almanak_{year}.pdf"
    try:
        data = download(url)
    except HTTPError as error:
        if error.code != 404:
            raise
        # Sometimes the publication uses a different filename.
        index = download(INDEX).decode("utf-8").replace(r"\/", "/")
        links = set(
            re.findall(
                re.escape(ROOT) + rf"[\w./-]*[Aa]lmanak[\w.-]*{year}[\w.-]*\.pdf", index
            )
        )
        if not links:
            return None
        if len(links) != 1:
            raise ValueError("Ambiguous almanac links")
        url = links.pop()
        data = download(url)
    return {"source": url, "dates": parse_pdf(data, year)}


def refresh(years, today, cache_file=CACHE):
    cache = json.loads(cache_file.read_text(encoding="utf-8"))
    changed = False
    failed = False
    for year in years:
        key = str(year)
        previous = cache.get(key)
        if previous and not previous["source"].startswith(ROOT):
            print(f"{year}: retained reviewed decree dates")
            continue
        try:
            record = fetch_year(year)
            if not record:
                raise ValueError("No published almanac found")
        except (URLError, OSError, PdfReadError, ValueError) as error:
            print(
                f"{year}: {error or type(error).__name__}. Keeping local dates.",
                file=sys.stderr,
            )
            if (
                year <= today.year
                or previous
                or (year == today.year + 1 and today.month >= 11)
            ):
                failed = True
            continue
        if previous != record:
            changed = True
            cache[key] = record
            print(f"{year}: updated from {record['source']}")
        else:
            print(f"{year}: unchanged")

    payload = json.dumps(dict(sorted(cache.items())), indent=2) + "\n"
    if changed:
        temp = cache_file.with_suffix(".tmp")
        temp.write_text(payload, encoding="utf-8", newline="\n")
        temp.replace(cache_file)
    return failed


JAKARTA = timezone(timedelta(hours=7))

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("years", nargs="*", type=int)
    args = parser.parse_args()
    today = datetime.now(JAKARTA).date()
    sys.exit(refresh(args.years or [today.year, today.year + 1], today))
