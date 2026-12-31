"""Refresh the public campus hours snapshot. A source that cannot be read keeps its last good entries, and the exit code is 1."""
import base64
import calendar
import csv
from datetime import date, datetime, timedelta
import functools
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from urllib.parse import quote
from zoneinfo import ZoneInfo

OUTPUT = Path(__file__).resolve().parents[1] / 'web/public/data/hours.json'
DINING = 'https://dining.ucsc.edu/locations-hours/'
AJAX = 'https://dining.ucsc.edu/wp-admin/admin-ajax.php'
IVETA = 'https://iveta.com/pages/iveta-campus'
IVETA_MENU = 'https://order.toasttab.com/online/iveta-campus-llc-1156-high-st'
MENUS = 'https://nutrition.sa.ucsc.edu/'
GRID = 'https://calendar.library.ucsc.edu/widget/hours/grid?iid=181&format=json&weeks=2&systemTime=0'
# Each building and its dining marker can both appear in search.
LOCATIONS = {
    'nine-jrl': 'nine-and-ten-dining-commons-n497392046',
    'cowell-stevenson': 'stevenson-cowell-dining-hall-w68148717',
    'crown-merrill': 'crown-merrill-dining-hall-n1951380221 crown-merrill-dining-commons',
    'porter-kresge': 'porter-kresge-dining-hall-n1951380224 porter-c-building-dining-commons',
    'rcc-oakes': 'rachel-carson-oakes-dining-hall-n1951380220 rachel-carson-college-dining-commons',
    'banana-joes': 'banana-joe-s-n497392843',
    'global-village': 'global-village-caf-by-amazon-juices-n2364340621',
    'oakes-cafe': 'oakes-caf-n2187585342',
    'owls-nest': 'owls-nest',
    'stevenson-coffee': 'stevenson-coffee-house-n496255823',
    'ucen-cafe': 'university-center-cafe',
    'ucen-bistro': 'university-center-bistro',
    'perk-baskin': 'perk-coffee-bar-at-baskin-n2315312282',
    'perk-earth-marine': 'perk-coffee-bar-n2315312284',
    'perk-physical-sciences': 'perk-coffee-bar-at-physical-sciences-n2315312286',
    'merrill-market': 'merrill-market',
    'porter-market': 'porter-market',
    'slug-stop': 'slug-stop',
}
# Names on the menu site. Its deep links need a session, so every link goes to its start page.
MENU_NAMES = {
    'John R. Lewis & College Nine Dining Hall': ['nine-jrl'],
    'Cowell & Stevenson Dining Hall': ['cowell-stevenson'],
    'Crown & Merrill Dining Hall': ['crown-merrill'],
    'Porter & Kresge Dining Hall': ['porter-kresge'],
    'Rachel Carson & Oakes Dining Hall': ['rcc-oakes'],
    "Banana Joe's": ['banana-joes'],
    'Oakes Cafe': ['oakes-cafe'],
    'Global Village Cafe': ['global-village'],
    "Owl's Nest Cafe": ['owls-nest'],
    'UCen Coffee Bar': ['ucen-cafe'],
    'Stevenson Coffee House': ['stevenson-coffee'],
    'Perk Coffee Bar': ['perk-baskin', 'perk-earth-marine', 'perk-physical-sciences'],
    'Porter Market': ['porter-market'],
    'Merrill Market': ['merrill-market'],
}
# These pages carry their own menu.
OWN_MENU = {'ucen-cafe': 'Pizza Menu', 'ucen-bistro': 'id="menu"'}


def fetch(url):
    time.sleep(1.05)
    return subprocess.check_output(['curl', '-fsSL', '--max-time', '35', '-A', 'CampusHours',
                                    '--proto', '=https', url]).decode('utf8', errors='replace')


def plain(s):
    return ' '.join(unescape(re.sub('<[^>]*>', ' ', s)).split())


def period(start, end):
    if start == end:
        raise ValueError('ambiguous zero-length period')
    return [start, end + 1440 if end < start else end]


def minutes(value, fmt):
    parsed = datetime.strptime(value, fmt)
    return parsed.hour * 60 + parsed.minute


def ranges(value):
    if value == 'Closed':
        return []
    def clock(t):
        return minutes(t, '%I:%M %p' if ':' in t else '%I %p')
    result = []
    for pair in value.split(', '):
        start, end = pair.split(' - ')
        result.append(period(clock(start), clock(end)))
    return result


def rows(page):
    table = re.search(r'<table class="mabel-bhi-businesshours"><tbody>(.*?)</tbody></table>', page, re.S)
    if not table:
        raise ValueError('missing business hours')
    pairs = re.findall(r'<tr[^>]*><td[^>]*>(.*?)</td><td>(.*?)</td></tr>', table[1], re.S)
    if len(pairs) != table[1].count('<tr'):
        raise ValueError('invalid business hours row')
    return [(plain(k), ranges(plain(v))) for k, v in pairs]


def schedule(page, get):
    options = re.findall('data-code="mbhi_hours" data-arguments="([^"]+)"', page)
    if len(options) != 3 or AJAX not in page:
        raise ValueError('unexpected shortcode layout')
    feeds = []
    location = None
    modes = [('false', 'false'), ('true', 'false'), ('false', 'true')]
    for option, (holidays, vacations) in zip(options, modes):
        args = base64.b64decode(option, validate=True).decode()
        name = re.search(r'location="([^"]+)"', args)
        if not name or (location and location != name[1]):
            raise ValueError('missing or mismatched location')
        location = name[1]
        if f'includeholidays="{holidays}"' not in args or f'includevacations="{vacations}"' not in args:
            raise ValueError('unexpected order of hours tables')
        feeds.append(get(f'{AJAX}?t={int(time.time()*1000)}&action=mb-bhipro-fetch-shortcode'
                         f'&code=mbhi_hours&options={quote(option, safe="")}'))
    week = rows(feeds[0])
    if [k for k, _ in week] != list(calendar.day_name):
        raise ValueError('expected Monday through Sunday')
    exceptions = {}
    # The visible holiday table omits years and past dates. Use its dated markup.
    for spec in feeds[1].split('itemprop="openingHoursSpecification"')[1:]:
        fields = re.findall(r'<time itemprop="([^"]+)" datetime="([^"]+)">', spec.split('</div>')[0])
        if not fields or fields[0][0] != 'validFrom validThrough':
            raise ValueError('unknown exception date')
        day = date.fromisoformat(fields[0][1]).isoformat()
        values = exceptions.setdefault(day, [])
        for i in range(1, len(fields), 2):
            a, b = fields[i:i+2]
            if (a[0], b[0]) != ('opens', 'closes'):
                raise ValueError('invalid special hours')
            values.append(period(minutes(a[1], '%H:%M:%S'), minutes(b[1], '%H:%M:%S')))
    for label, times in rows(feeds[1]):
        if not any(date.fromisoformat(d).strftime('%d %b').lstrip('0') == label.lstrip('0')
                   and v == times for d, v in exceptions.items()):
            raise ValueError('unmatched holiday hours')
    if 'itemprop="name"' not in feeds[1] or feeds[1].count('itemprop="openingHoursSpecification"') != len(re.findall('itemprop="validFrom validThrough"', feeds[1])):
        raise ValueError('damaged holiday feed')
    if rows(feeds[2]):
        raise ValueError('new vacation format requires review')
    return [v for _, v in week], exceptions


def holidays(year):
    """The days on which UCSC observes a holiday."""
    def on(month, weekday, n):
        days = [d for d in calendar.Calendar().itermonthdates(year, month) if d.month == month and d.weekday() == weekday]
        return days[n]
    thanksgiving = on(11, 3, 3)
    days = {on(1, 0, 2), on(2, 0, 2), on(3, 4, -1), on(5, 0, -1), on(9, 0, 0), thanksgiving, thanksgiving + timedelta(days=1)}
    for month, day in [(1, 1), (6, 19), (7, 4), (11, 11), (12, 24), (12, 25), (12, 31)]:
        fixed = date(year, month, day)
        days |= {fixed, fixed + timedelta(days={5: -1, 6: 1}.get(fixed.weekday(), 0))}
    return days


SPAN = r'([A-Za-z]+ \d+(?:, \d{4})?)(?: [–-] ([A-Za-z]+ \d+, \d{4}))?'


BANNER_WORDS = set('all and at be below check details dining during find for from full halls have home hours in information is learn '
                   'locations more of on operate our page please schedule see special the these through to visit will'.split())


def span(start, end):
    end = datetime.strptime(end or start, '%B %d, %Y').date()
    start = datetime.strptime(start if ',' in start else f'{start}, {end.year}', '%B %d, %Y').date()
    if start > end:
        raise ValueError('special hours end before they start')
    return str(start), str(end)


def announcement(index, today):
    found = []
    banners = []
    for section in re.split(r'<h[1-6]\b[^>]*>', index, flags=re.I)[1:]:
        heading = plain(re.split(r'</h[1-6]\s*>', section, maxsplit=1, flags=re.I)[0])
        if 'special hours' not in heading.lower():
            continue
        text = plain(section)
        dated = re.match(rf'(.{{1,60}}?) special hours \({SPAN}\)', text, re.I)
        if not dated:
            # The banner on top can say the dates in a sentence. A notice below has the same ones.
            banner = re.fullmatch(r'(.+?) special hours', heading, re.I)
            rest = text[len(heading):].strip()
            dates = re.search(SPAN, rest)
            if not banner or (dates is None and not re.fullmatch(r'(see below[.:!]?)?', rest, re.I)):
                raise ValueError('unreadable special hours notice')
            # Any other word can be news about one place, which no date here explains.
            words = re.findall(r'\w+', (rest.replace(dates[0], '', 1) if dates else '').lower())
            if rest.startswith('(') or set(words) - BANNER_WORDS - set(re.findall(r'\w+', banner[1].lower())):
                raise ValueError('unreadable special hours notice')
            banners.append((banner[1].lower(), dates and span(*dates.groups())))
            continue
        name = dated[1]
        start, end = span(*dated.groups()[1:])
        name = re.sub(r'\b(Winter|Spring|Summer|Fall|Finals|Week|Weekend|Break|Quarter|Holidays?)\b', lambda m: m[0].lower(), name)
        found.append(dict(name=name, start=start, end=end))
    current = [n for n in found if n['end'] >= str(today)]
    unmatched = [name for name, dates in banners if not any(
        name in (n['name'].lower(), 'check', 'upcoming') and dates in (None, (n['start'], n['end']))
        for n in (found if dates else current))]
    if unmatched or (not found and 'special hours' in plain(index).lower()):
        raise ValueError('unreadable special hours notice')
    if not found:
        return None
    if len(current) > 1:
        raise ValueError('more than one special hours notice')
    return (current or found)[-1]


SEASON = '(fall|winter|spring|summer)'
CLOSED = re.compile(r'(?:we are |this (?:caf[eé]|location|venue|dining hall) is )?'
                    r'(?:temporarily closed|closed (?:due to (?:construction|maintenance|renovations) )?'
                    rf'until (?:further notice|{SEASON} (quarter )?\d{{4}})|'
                    rf'closed for (the )?({SEASON} )?(quarter|term|season|summer|year))[.!]?', re.I)


def is_closed(page):
    """Closed until further notice. Raise on any other closure, because the hours table would still say open."""
    page = re.sub(r'<(script|style)\b.*?</\1>', ' ', page, flags=re.S | re.I)
    blocks = re.split(r'</?(?:p|div|h[1-6]|li|section|article|aside)\b[^>]*>', page, flags=re.I)
    if any(CLOSED.fullmatch(plain(block)) for block in blocks):
        return True
    text = plain(page)
    if re.search(r'\bclosed\b', text, re.I):
        raise ValueError('review closure text')
    return False


def menu_slugs(page):
    """The places on the menu site, and the names that are new there."""
    names = [plain(n) for n in re.findall(r'<a href="shortmenu\.aspx[^"]*">(.*?)</a>', page, re.S)]
    if not names:
        raise ValueError('missing menu list')
    return {slug for n in names for slug in MENU_NAMES.get(n, [])}, set(names) - MENU_NAMES.keys()


def libraries(get, today):
    winter = today <= date(2027, 1, 3)
    if winter and 'December 24th through Sunday January 3rd' not in plain(get('https://library.ucsc.edu/news')):
        raise ValueError('review library closure')
    locations = {entry['lid']: entry for entry in json.loads(get(GRID))['locations']}
    for lid, key in [(724, 'mchenry-library'), (5612, 'science-engineering-library')]:
        days = {}
        for week in locations[lid]['weeks']:
            for row in week.values():
                times = row['times']
                day = date.fromisoformat(row['date']).isoformat()
                if times['status'] == 'open':
                    days[day] = [period(*[minutes(pair[k], '%I:%M%p' if ':' in pair[k] else '%I%p')
                                          for k in ('from', 'to')]) for pair in times['hours']]
                    if not days[day]:
                        raise ValueError('empty library hours')
                elif times['status'] == 'closed':
                    days[day] = []
                elif times['status'] == '24hours':
                    days[day] = [[0, 1440]]
                elif times['status'] in ('text', 'ByApp'):
                    days[day] = None
                elif times['status'] != 'not-set':
                    raise ValueError('unexpected library hours')
        if len(locations[lid]['weeks']) != 2 or len(week) != 7 or not any(today.isoformat() == r['date'] for r in locations[lid]['weeks'][0].values()):
            raise ValueError('outdated library calendar')
        notice = None
        if winter:
            notice = dict(name='winter break', start='2026-12-24', end='2027-01-03')
            for day in date_span('December 24, 2026 - January 3, 2027'):
                days[str(day)] = []
        yield key, dict(notice=notice, source='https://library.ucsc.edu/hours', provider='UCSC Library',
                        exceptions=days, week=[None]*7, through=max(week[d]['date'] for d in week))


SPORT = 'https://goslugs.com/sports/2026/7/30/facility-hours-2627'


def sport_hours(value):
    if re.match(r'closed($| [–-])', value.strip(), re.I):
        return []
    a, b = [t.strip() for t in value.split('-')]
    if not a.endswith(('am', 'pm')):
        a += b[-2:]
    return [period(minutes(a, '%I:%M%p'), minutes(b, '%I:%M%p'))]


def changed_hours(value):
    try:
        return sport_hours(value)
    except ValueError:
        return None


def date_span(label):
    label = re.sub(r'^(\w+) (\d+)-(\d+), (\d+)$', r'\1 \2, \4 - \1 \3, \4', label)
    dates = [datetime.strptime(v, '%B %d, %Y').date() for v in label.split(' - ')]
    for i in range((dates[-1]-dates[0]).days+1):
        yield dates[0]+timedelta(days=i)


def athletics(get, today):
    page = get(SPORT)
    tables = {}
    for name, url in re.findall(r"var (\w+)CsvUrl = '(https://docs.google.com/spreadsheets/d/e/[^']+)'", page):
        tables[name] = list(csv.reader(get(url).splitlines()))
    if tables['adjusted'][0] != ['Date(s)', 'Facility', 'Change'] or len(tables['adjusted']) < 2:
        raise ValueError('missing athletics exceptions')
    for name, key in [('East Field House Complex', 'east-field-house'), ('West Field House', 'west-field-house')]:
        _, sun, *rest = next(row for row in tables['facility'] if row[0] == name)
        week = [sport_hours(v) for v in rest + [sun]]
        if len(week) != 7:
            raise ValueError('missing facility hours')
        days = {}
        # A row for one facility wins over a row for all of them.
        for scope in ('ALL', name):
            for label, facility, change in tables['adjusted'][1:]:
                if facility != scope:
                    continue
                for day in date_span(label):
                    if today <= day <= today + timedelta(days=13):
                        days[str(day)] = changed_hours(change)
        yield key, dict(week=week, exceptions=days, provider='UCSC Athletics', source=SPORT)
    closures = {}
    for label, facility, change in tables['adjusted'][1:]:
        if facility == 'ALL' and changed_hours(change) == []:
            for day in date_span(label):
                closures[str(day)] = []
    # The complex around the gym is open for a part of such a day.
    for label, facility, _ in tables['adjusted'][1:]:
        if facility == 'East Field House Complex':
            closures |= {str(day): None for day in date_span(label) if str(day) in closures}
    for key in ('east-gym', 'athletics-and-recreation-fitness-center'):
        yield key, dict(week=[None]*7, exceptions=closures, provider='UCSC Athletics', source=SPORT)


BASIC = 'https://basicneeds.ucsc.edu/food-security/on-campus/'


WEEKDAY = [[540, 780], [840, 1020]]
BASIC_NEEDS = {
    'cowell-coffee-shop': (
        'cowell-coffee-shop-n821295759', '2027-01-07',
        'Beginning Thursday, January 7 Monday-Friday: 10 a.m. – 3:30 p.m.',
        [[[600, 930]]]*5 + [[], []]),
    # Wednesday stays unknown, because its afternoon is for graduate students only.
    'redwood-free-market': (
        'redwood-free-market-n1951380222', '2027-01-11',
        'Beginning Monday, January 11 Monday – Thursday: 9 a.m. – 1 p.m. and 2 p.m. – 5 p.m. '
        'Wednesday afternoons are graduate student hours Friday : 9 a.m. – noon',
        [WEEKDAY, WEEKDAY, None, WEEKDAY, [[540, 720]], [], []]),
}


def basic_needs(get, today, anchor):
    key, start, description, week = BASIC_NEEDS[anchor]
    if today > date(2027, 3, 12):
        raise ValueError('add the hours after the winter quarter')
    section = plain(get(BASIC).split(f'id="{anchor}"')[1].split('<h3')[0])
    if description not in section or 'Winter Quarter hours' not in section:
        raise ValueError('review quarter hours')
    if str(today) < start and 'closed for winter break' not in section.lower():
        raise ValueError('review winter closure')
    end = date.fromisoformat(start) - timedelta(days=1)
    days = {str(today + timedelta(days=n)): [] for n in range((end - today).days + 1)}
    return {key: dict(source=BASIC+'#'+anchor, provider='UCSC Basic Needs', week=week, through='2027-03-12',
                      exceptions=days, notice=dict(name='winter break', start='2026-12-24', end=str(end)))}


def kept(entry, snapshot):
    """An entry of an older snapshot, with the read date and the end it had there."""
    return {**entry, 'read': entry.get('read', snapshot['read']),
            'through': min(entry.get('through') or snapshot['through'], snapshot['through'])}


def build(get, today, last):
    get = functools.cache(get)
    places, failed = {}, []

    def attempt(name, action, otherwise=None):
        try:
            return action()
        except Exception as error:
            failed.append(f'{name}: {type(error).__name__} {error}')
            return otherwise

    def read(name, ids, source):
        def complete():
            fresh = dict(source())
            if fresh.keys() != set(ids):
                raise ValueError('incomplete source')
            return fresh
        old = {key: kept(last['places'][key], last) for key in ids if key in last['places']}
        places.update(attempt(name, complete, old))

    def dining_index():
        index = get(DINING)
        found = set(re.findall(re.escape(DINING) + r'([a-z-]+)/', index))
        if found != set(LOCATIONS):
            failed.append(f'dining locations changed: {sorted(found ^ set(LOCATIONS))}')
        if not found:
            raise ValueError('missing dining locations')
        return announcement(index, today), True

    def menu_index():
        slugs, new = menu_slugs(get(MENUS))
        if new:
            failed.append(f'new places on the menu site: {sorted(new)}')
        return slugs

    notice, announced = attempt('dining index', dining_index, (None, False))
    listed = attempt('menu site', menu_index)

    def dining(slug, ids):
        if not announced:
            raise ValueError('special hours are unknown')
        url = DINING + slug + '/'
        page = get(url)
        item = dict(source=url, provider='UCSC Dining', week=[None]*7, exceptions={})
        if is_closed(page):
            item['closed'] = True
        else:
            item['week'], item['exceptions'] = schedule(page, get)
            if not notice and 'special hours' in plain(page).lower():
                raise ValueError('missing notice dates')
            if notice:
                item['notice'] = notice
        if slug in OWN_MENU:
            if OWN_MENU[slug] in page:
                item['menu'] = url
            else:
                failed.append(f'{slug}: missing menu')
        elif listed is None:
            if menu := last['places'].get(ids[0], {}).get('menu'):
                item['menu'] = menu
        elif slug in listed:
            item['menu'] = MENUS
        return dict.fromkeys(ids, item)

    def iveta():
        if not announced:
            raise ValueError('special hours are unknown')
        page = get(IVETA)
        if is_closed(page) or 'Monday - Friday 8a-7p Saturdays 9a-3p' not in plain(page):
            raise ValueError('review hours')
        item = dict(source=IVETA, provider='Ivéta', exceptions={}, week=[[[480, 1140]]]*5 + [[[540, 900]], None], notice=notice)
        if f'href="{IVETA_MENU}"' in page:
            item['menu'] = IVETA_MENU
        else:
            failed.append('Ivéta: missing or new menu link')
        return {'cafe-iveta-n395037306': item}

    for slug, ids in LOCATIONS.items():
        read(slug, ids.split(), lambda: dining(slug, ids.split()))
    read('Ivéta', ['cafe-iveta-n395037306'], iveta)
    read('library', ['mchenry-library', 'science-engineering-library'], lambda: libraries(get, today))
    read('athletics', ['east-field-house', 'west-field-house', 'east-gym', 'athletics-and-recreation-fitness-center'],
         lambda: athletics(get, today))
    for anchor, (key, *_) in BASIC_NEEDS.items():
        read(anchor, [key], lambda: basic_needs(get, today, anchor))

    mapped = {p['id'] for p in json.loads(OUTPUT.with_name('places.json').read_text())['places']}
    if missing := places.keys() - mapped:
        raise ValueError(f'unknown place ids: {missing}')
    if all('read' in item for item in places.values()):
        raise ValueError('no source could be read: ' + '; '.join(failed))
    # Regular hours say nothing about a holiday that the source does not name.
    for day in (today + timedelta(days=n) for n in range(14)):
        if day in holidays(day.year):
            for item in places.values():
                if item['week'][day.weekday()] and 'read' not in item:
                    item['exceptions'].setdefault(str(day), None)
    return dict(read=str(today), through=str(today + timedelta(days=13)), places=places), failed


def refresh(output=OUTPUT, get=fetch, today=None):
    today = today or datetime.now(ZoneInfo('America/Los_Angeles')).date()
    data, failed = build(get, today, json.loads(output.read_text()))
    with tempfile.NamedTemporaryFile('w', dir=output.parent, delete=False) as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    Path(f.name).chmod(0o644)
    Path(f.name).replace(output)
    return failed


if __name__ == '__main__':
    problems = refresh()
    for problem in problems:
        print(f'::warning::Campus hours: {problem}')
    sys.exit(1 if problems else 0)
