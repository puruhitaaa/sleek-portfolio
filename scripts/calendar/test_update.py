import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

import update

TABLE = """
HARI RAYA TIONGHOA
Hari Pahlawan : 10 November 2027       Tahun Baru : 6 Februari 2027
1 Ramadan 1448 H     8 Februari 2027   9 Februari   8 Februari
Idul Fitri 1448 H   10 M a r e t 2027 10 Maret   10 Maret
1 Muharam 1449 H    6 Juni 2027        Waisak : 20 M e i 2027
P a s k a h : 28 Maret 2027            Nyepi : 8 Maret 2027
"""


class CalendarTests(unittest.TestCase):
    def test_hisab_dates_and_spaced_months(self):
        self.assertEqual(
            update.parse_table(TABLE, 2027),
            {
                "imlek": ["02-06"],
                "nyepi": ["03-08"],
                "waisak": ["05-20"],
                "idulfitri": ["03-10"],
                "ramadan": ["02-08"],
            },
        )

    def test_reject_wrong_year_incomplete_ambiguous_and_impossible(self):
        for table in [
            TABLE.replace("2027", "2028"),
            TABLE.replace("Nyepi", "Other"),
            TABLE + "Nyepi : 9 Maret 2027",
            TABLE.replace("6 Februari", "31 Februari"),
            TABLE.replace("8 Februari 2027", "5 Februari 2027"),
        ]:
            with self.assertRaises(ValueError):
                update.parse_table(table, 2027)
        with self.assertRaises(ValueError):
            update.parse_pdf(b"<html>unavailable</html>", 2027)

    def test_discover_alternate_filename_in_official_index(self):
        url = update.ROOT + "Almanak-Tahun-2031.pdf"
        with (
            patch.object(
                update,
                "download",
                side_effect=[
                    HTTPError(url, 404, "unpublished", {}, None),
                    f'<a href="{url}">Almanak</a>'.encode(),
                    b"%PDF-",
                ],
            ),
            patch.object(update, "parse_pdf", return_value={}),
        ):
            self.assertEqual(update.fetch_year(2031)["source"], url)

    def test_future_year_and_idempotent_cache(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "cache.json"
            path.write_text("{}")
            with (
                patch.object(update, "download", return_value=b"%PDF-"),
                patch.object(
                    update,
                    "parse_pdf",
                    return_value=update.parse_table(
                        TABLE.replace("2027", "2031"), 2031
                    ),
                ),
            ):
                self.assertFalse(update.refresh([2031], date(2030, 10, 1), path))
                first = path.read_bytes()
                self.assertIn("2031", json.loads(first))
                self.assertFalse(update.refresh([2031], date(2030, 10, 1), path))
                self.assertEqual(path.read_bytes(), first)
            with patch.object(update, "download", side_effect=TimeoutError()):
                self.assertTrue(update.refresh([2031], date(2031, 1, 1), path))
                self.assertEqual(path.read_bytes(), first)

    def test_unpublished_next_year_warns_before_deadline(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "cache.json"
            path.write_text("{}")
            with patch.object(update, "fetch_year", return_value=None):
                self.assertFalse(update.refresh([2032], date(2031, 8, 1), path))
                self.assertTrue(update.refresh([2032], date(2031, 11, 1), path))
                self.assertEqual(path.read_text(), "{}")
