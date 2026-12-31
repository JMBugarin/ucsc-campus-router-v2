from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build_hours import announcement, ranges, refresh, rows


class HoursTest(unittest.TestCase):
    def test_split_and_overnight(self):
        self.assertEqual(ranges('8 AM - 1:30 PM, 8 PM - 1 AM'), [[480, 810], [1200, 1500]])

    def test_cross_year_break(self):
        notice = announcement('<h2>Winter Break special hours</h2> (December 11, 2026 &#8211; January 3, 2027)')
        self.assertEqual(notice, dict(name='winter break', start='2026-12-11', end='2027-01-03'))
        with self.assertRaises(ValueError):
            announcement('<h2>Winter Break special hours</h2> (dates pending)')

    def test_changed_markup_keeps_snapshot(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / 'hours.json'
            file.write_text('last good')
            with self.assertRaises(ValueError):
                refresh(file, lambda url: 'error page')
            self.assertEqual(file.read_text(), 'last good')
        with self.assertRaises(ValueError):
            rows('<table></table>')
