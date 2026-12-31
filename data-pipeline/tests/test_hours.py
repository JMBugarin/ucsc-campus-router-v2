from pathlib import Path
import tempfile
import unittest

from build_hours import ranges, refresh, rows


class HoursTest(unittest.TestCase):
    def test_split_and_overnight(self):
        self.assertEqual(ranges('8 AM - 1:30 PM, 8 PM - 1 AM'), [[480, 810], [1200, 1500]])

    def test_changed_markup_keeps_snapshot(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / 'hours.json'
            file.write_text('last good')
            with self.assertRaises(ValueError):
                refresh(file, lambda url: 'error page')
            self.assertEqual(file.read_text(), 'last good')
        with self.assertRaises(ValueError):
            rows('<table></table>')
