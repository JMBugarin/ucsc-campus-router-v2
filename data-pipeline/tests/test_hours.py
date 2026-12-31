import base64
from datetime import date
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_hours
from build_hours import (AJAX, BASIC, DINING, GRID, IVETA, LOCATIONS, MENUS, SPORT, announcement, holidays, is_closed,
                         menu_slugs, ranges, refresh, rows)

TODAY = date(2027, 1, 12)
DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']


def shortcode(slug, holiday, vacation):
    args = f'location="{slug}" includeholidays="{holiday}" includevacations="{vacation}"'
    return f'<span data-code="mbhi_hours" data-arguments="{base64.b64encode(args.encode()).decode()}"></span>'


def table(pairs):
    body = ''.join(f'<tr><td>{k}</td><td>{v}</td></tr>' for k, v in pairs)
    return f'<table class="mabel-bhi-businesshours"><tbody>{body}</tbody></table>'


class Site:
    """Every source as it stands on a day in the winter quarter. A changed page replaces one of them."""

    def __init__(self, **changed):
        self.changed = changed
        self.feed = 0

    def __call__(self, url):
        name, page = self.page(url)
        page = self.changed.get(name, page)
        if isinstance(page, Exception):
            raise page
        return page

    def page(self, url):
        if url == DINING:
            return 'index', ''.join(f'<a href="{DINING}{slug}/">' for slug in LOCATIONS)
        if url.startswith(AJAX):
            self.feed += 1
            return 'feed', [table((day, '8 AM - 10 PM') for day in DAYS),
                            table([]) + '<meta itemprop="name" content="x">', table([])][(self.feed - 1) % 3]
        if url.startswith(DINING):
            slug = url.split('/')[-2]
            return slug.replace('-', '_'), (AJAX + shortcode(slug, 'false', 'false') + shortcode(slug, 'true', 'false')
                                            + shortcode(slug, 'false', 'true') + '<p>Pizza Menu</p><h2 id="menu">Menu</h2>')
        if url == MENUS:
            return 'menus', ''.join(f'<a href="shortmenu.aspx?locationNum=1">{name.replace("&", "&amp;")}</a>'
                                    for name in build_hours.MENU_NAMES)
        if url == IVETA:
            return 'iveta', ('<p>Monday - Friday 8a-7p</p><p>Saturdays 9a-3p</p>'
                             '<a href="https://order.toasttab.com/online/iveta-campus-llc-1156-high-st">Order Online</a>')
        if url == GRID:
            week = [{d: dict(date=str(date.fromordinal(date(2027, 1, 10).toordinal() + 7*w + n)),
                             times=dict(status='24hours' if w else 'open', hours=[{'from': '7:30am', 'to': '11:30pm'}]))
                     for n, d in enumerate(DAYS[-1:] + DAYS[:-1])} for w in range(2)]
            return 'library', json.dumps(dict(locations=[dict(lid=lid, weeks=week) for lid in (724, 5612)]))
        if url == BASIC:
            return 'basic', ''.join(f'<h3 id="{anchor}">Winter Quarter hours {row[2]}</h3>'
                                    for anchor, row in build_hours.BASIC_NEEDS.items())
        if url == SPORT:
            sheet = 'https://docs.google.com/spreadsheets/d/e/x?gid='
            return 'sport', f"var adjustedCsvUrl = '{sheet}0' var facilityCsvUrl = '{sheet}1'"
        if url.endswith('gid=0'):
            return 'adjusted', ('Date(s),Facility,Change\n"January 15, 2027",East Field House Complex,6:00am - 5:00pm\n'
                                '"January 15-16, 2027",ALL,Closed – Event\n"January 20, 2027",ALL,Closing at 8:00pm\n')
        week = ','.join(['6:00am-11:00pm'] * 7)
        return 'facility', f'Facility,Sunday\nEast Field House Complex,{week}\nWest Field House,{week}\n'


class HoursTest(unittest.TestCase):
    def run_refresh(self, site, last=None, today=TODAY):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / 'hours.json'
            file.write_text(json.dumps(last or dict(read='2027-01-05', through='2027-01-18', places={})))
            failed = refresh(file, site, today)
            return json.loads(file.read_text()), failed

    def test_split_and_overnight(self):
        self.assertEqual(ranges('8 AM - 1:30 PM, 8 PM - 1 AM'), [[480, 810], [1200, 1500]])

    def test_notice(self):
        def read(heading, dates, today=date(2026, 12, 30)):
            return announcement(f'<h2><strong>{heading}</strong></h2> ({dates})<h2>Dining halls</h2>', today)
        self.assertEqual(read('Winter Break special hours', 'December 11, 2026 &#8211; January 3, 2027'),
                         dict(name='winter break', start='2026-12-11', end='2027-01-03'))
        self.assertEqual(read('Presidents’ Day Weekend Special Hours', 'February 13 – February 15, 2027'),
                         dict(name='Presidents’ Day weekend', start='2027-02-13', end='2027-02-15'))
        self.assertEqual(read('Veterans Day special hours', 'November 11, 2027')['start'], '2027-11-11')
        self.assertIsNone(announcement('<h2>Dining halls</h2>', TODAY))
        for heading, dates in [('Winter Break special hours', 'dates pending'), ('Finals Week Special Hours', 'soon')]:
            with self.assertRaises(ValueError):
                read(heading, dates)
        two = ('<h2>Finals Week special hours</h2> (March 15, 2027 – March 19, 2027)'
               '<h2>Spring Break special hours</h2> (March 20, 2027 – March 28, 2027)')
        self.assertEqual(announcement(two, date(2027, 3, 20))['name'], 'spring break')
        with self.assertRaises(ValueError):
            announcement(two, date(2027, 3, 16))
        # The banner on top of the page has the heading without its dates.
        self.assertEqual(announcement('<h2>Spring Break special hours</h2><p>See below.</p><h3>Check special hours</h3>' + two,
                                      date(2027, 3, 20))['name'], 'spring break')

    def test_notice_with_another_heading_level(self):
        dated = '<H3>Winter Break special hours</H3> (January 10, 2027 – January 15, 2027)'
        data, failed = self.run_refresh(Site(index=Site().page(DINING)[1] + dated))
        self.assertEqual(failed, [])
        self.assertEqual(data['places']['oakes-caf-n2187585342']['notice']['name'], 'winter break')
        banner = ('<h2><strong>Winter Break special hours</strong></h2><p>Dining locations will operate special hours during '
                  'Winter Break, January 10, 2027 – January 15, 2027.</p>')
        self.assertEqual(announcement(banner + dated, TODAY)['end'], '2027-01-15')
        for index in [banner, banner + dated.replace('January 10', 'January 13'), banner + dated.replace('January 15', 'January 14'),
                      banner.replace('January 10, 2027 – ', 'January 10 to ') + dated,
                      banner.replace('January 15, 2027.', 'January 15, 2027 and January 20, 2027.') + dated,
                      banner.replace('Winter', 'Spring') + dated]:
            with self.subTest(index=index), self.assertRaises(ValueError):
                announcement(index, TODAY)
        self.assertEqual(announcement(banner + dated, date(2027, 1, 20))['end'], '2027-01-15')
        visit = banner.replace('</p>', ' Please visit <a href="#special-hours">Dining Special Hours</a> to learn more.</p><a>Home</a> Locations and hours')
        self.assertEqual(announcement(visit + dated, TODAY)['end'], '2027-01-15')
        for news in ['Oakes Cafe is closed today through Friday.', 'Oakes Cafe will not serve today.', 'Oakes is unavailable this week.']:
            for index in [banner.replace('</p>', f' {news}</p>') + dated, f'<h3>Upcoming special hours</h3><p>{news}</p>' + dated,
                          f'<h3>Winter Break special hours</h3><p>See below. {news}</p>' + dated]:
                with self.subTest(index=index), self.assertRaises(ValueError):
                    announcement(index, TODAY)
        expired = '<h2>Fall Break special hours</h2> (November 25, 2026 – November 29, 2026)'
        for undated in ['<h2>Storm special hours</h2>', '<h4>Special hours for the storm</h4>',
                        '<h3>Upcoming special hours</h3>', '<H2>Fall Break special hours</H2>']:
            with self.assertRaises(ValueError):
                announcement(expired + undated, TODAY)

    def test_closed_for_the_quarter(self):
        for text in ['Temporarily closed', 'Closed due to construction until further notice', 'Closed until Fall 2027',
                     'This cafe is closed for the Winter Quarter.']:
            self.assertTrue(is_closed(f'<p>{text}</p>'))
        self.assertFalse(is_closed('<p>Regular hours</p><script>"closed"</script>'))
        for text in ['We are closed on Friday for an event.', 'We will be closed due to maintenance on Friday.',
                     'Temporarily closed on Friday', 'The patio is temporarily closed.', 'Closed due to maintenance',
                     'On Friday we are temporarily closed.', 'The grill is closed until further notice.']:
            with self.subTest(text=text), self.assertRaises(ValueError):
                is_closed(f'<p>{text}</p>')
        self.assertTrue(is_closed('<p>Patio closed on Friday.</p><p>Temporarily closed</p>'))

    def test_closure_of_one_day_keeps_the_last_entry(self):
        last, _ = self.run_refresh(Site(), today=date(2027, 1, 11))
        page = Site().page(DINING + 'oakes-cafe/')[1]
        for text in ['We will be closed due to maintenance on Friday.', 'Temporarily closed January 15 only.',
                     'Temporarily closed for lunch.', 'Lunch service is temporarily closed.',
                     'Closed until further notice <strong>for repairs on Friday</strong>.',
                     'Closed due to lunch until further notice.']:
            with self.subTest(text=text):
                data, failed = self.run_refresh(Site(oakes_cafe=f'<p>{text}</p>' + page), last)
                self.assertEqual(len(failed), 1)
                cafe = data['places']['oakes-caf-n2187585342']
                self.assertNotIn('closed', cafe)
                self.assertEqual((cafe['read'], cafe['week']), ('2027-01-11', last['places']['oakes-caf-n2187585342']['week']))

    def test_iveta_closure_overrides_regular_text(self):
        last, _ = self.run_refresh(Site(), today=date(2027, 1, 11))
        data, failed = self.run_refresh(Site(iveta='<p>Temporarily closed for lunch.</p>' + Site().page(IVETA)[1]), last)
        self.assertTrue(failed)
        self.assertEqual(data['places']['cafe-iveta-n395037306']['read'], '2027-01-11')

    def test_holidays_match_the_campus_calendar(self):
        for day in ['2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06']:
            self.assertIn(date.fromisoformat(day), holidays(2027))
        for day in ['2026-09-07', '2026-11-11', '2026-11-26', '2026-11-27', '2026-12-24', '2026-12-25', '2026-12-31']:
            self.assertIn(date.fromisoformat(day), holidays(2026))

    def test_every_source(self):
        data, failed = self.run_refresh(Site())
        self.assertEqual(failed, [])
        self.assertEqual((data['read'], data['through']), ('2027-01-12', '2027-01-25'))
        places = data['places']
        self.assertEqual(len(places), 30)
        self.assertFalse(any('read' in item for item in places.values()))
        # January 18 is a holiday that only the library covers.
        self.assertIsNone(places['oakes-caf-n2187585342']['exceptions']['2027-01-18'])
        self.assertIsNone(places['cafe-iveta-n395037306']['exceptions']['2027-01-18'])
        self.assertEqual(places['mchenry-library']['exceptions']['2027-01-18'], [[0, 1440]])
        gym = places['east-field-house']['exceptions']
        self.assertEqual((gym['2027-01-15'], gym['2027-01-16'], gym['2027-01-20']), ([[360, 1020]], [], None))
        self.assertEqual(places['west-field-house']['exceptions']['2027-01-15'], [])

    def test_failed_source_keeps_its_last_entries(self):
        last, _ = self.run_refresh(Site(), today=date(2027, 1, 11))
        for changed, kept in [
            (dict(basic='Spring Quarter hours'), {'cowell-coffee-shop-n821295759', 'redwood-free-market-n1951380222'}),
            (dict(oakes_cafe='<p>New page</p>'), {'oakes-caf-n2187585342'}),
            (dict(library='{"locations": []}'), {'mchenry-library', 'science-engineering-library'}),
            (dict(sport=OSError('offline')), {'east-field-house', 'west-field-house', 'east-gym', 'athletics-and-recreation-fitness-center'}),
            (dict(iveta='<p>Closed Mondays</p>'), {'cafe-iveta-n395037306'}),
        ]:
            with self.subTest(changed=changed):
                data, failed = self.run_refresh(Site(**changed), last)
                self.assertTrue(failed)
                self.assertEqual({key for key, item in data['places'].items() if 'read' in item}, kept)
                self.assertEqual(data['read'], '2027-01-12')
                for key in kept:
                    old = last['places'][key]
                    self.assertEqual(data['places'][key], {**old, 'read': '2027-01-11', 'through': min(old.get('through', '2027-01-24'), '2027-01-24')})
                again, _ = self.run_refresh(Site(**changed), data, date(2027, 1, 14))
                self.assertEqual({key: again['places'][key] for key in kept}, {key: data['places'][key] for key in kept})

    def test_unreadable_notice_keeps_all_dining_hours(self):
        last, _ = self.run_refresh(Site(), today=date(2027, 1, 11))
        dated = '<h2>Winter Break special hours</h2> (January 10, 2027 – January 15, 2027)'
        for notice in ['<h2>Spring Break special hours</h2> (dates pending)',
                       '<h3>Upcoming special hours</h3> (Jan 10–15, 2027)', '<H4>Check special hours</h4>',
                       dated + '<h3>Upcoming special hours</h3> (Jan 20–25, 2027)',
                       dated + '<h3>Winter Break special hours</h3> (dates pending)',
                       '<p>We OPERATE <b>special hours</b> during breaks.</p>']:
            with self.subTest(notice=notice):
                data, failed = self.run_refresh(Site(index=Site().page(DINING)[1] + notice), last)
                self.assertTrue(failed)
                for key, item in data['places'].items():
                    self.assertEqual('read' in item, item['provider'] in ('UCSC Dining', 'Ivéta'), key)

    def test_a_future_notice_does_not_hide_a_closure_now(self):
        last, _ = self.run_refresh(Site(), today=date(2027, 1, 11))
        news = ('<h3>Upcoming special hours</h3><p>Oakes Cafe is closed today through Friday.</p>'
                '<h3>Spring Break special hours</h3> (March 20, 2027 – March 28, 2027)')
        data, failed = self.run_refresh(Site(index=Site().page(DINING)[1] + news), last)
        self.assertTrue(failed)
        self.assertEqual(data['places']['oakes-caf-n2187585342']['read'], '2027-01-11')
        self.assertNotEqual((data['places']['oakes-caf-n2187585342'].get('notice') or {}).get('name'), 'spring break')

    def test_nothing_readable_keeps_the_file(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / 'hours.json'
            text = json.dumps(self.run_refresh(Site())[0])
            file.write_text(text)
            with self.assertRaises(ValueError):
                refresh(file, lambda url: 'error page', TODAY)
            self.assertEqual(file.read_text(), text)
        with self.assertRaises(ValueError):
            rows('<table></table>')

    def test_menu_links(self):
        data, _ = self.run_refresh(Site())
        menu = {key: item.get('menu') for key, item in data['places'].items() if item['provider'] in ('UCSC Dining', 'Ivéta')}
        own = {'university-center-cafe': DINING + 'ucen-cafe/', 'university-center-bistro': DINING + 'ucen-bistro/',
               'cafe-iveta-n395037306': 'https://order.toasttab.com/online/iveta-campus-llc-1156-high-st', 'slug-stop': None}
        self.assertEqual(menu, {key: own.get(key, MENUS) for key in menu})
        kept, failed = self.run_refresh(Site(menus='error page'), data)
        self.assertEqual(len(failed), 1)
        self.assertEqual({key: item.get('menu') for key, item in kept['places'].items() if key in menu}, menu)
        for changed, key in [(dict(iveta=Site().page(IVETA)[1].replace('1156', 'other')), 'cafe-iveta-n395037306'),
                             (dict(ucen_bistro=Site().page(DINING + 'ucen-bistro/')[1].replace('id="menu"', 'id="new"')), 'university-center-bistro')]:
            data, failed = self.run_refresh(Site(**changed))
            self.assertEqual(len(failed), 1)
            self.assertNotIn('menu', data['places'][key])
            self.assertNotIn('read', data['places'][key])
        self.assertEqual(menu_slugs('<a href="shortmenu.aspx?x">Oakes Cafe</a><a href="shortmenu.aspx?y">Slug Stop</a>'),
                         ({'oakes-cafe'}, {'Slug Stop'}))


if __name__ == '__main__':
    unittest.main()
