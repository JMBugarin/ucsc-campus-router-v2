"""Refresh the public campus hours snapshot. Only replace it after all reads succeed."""
import base64
import calendar
import csv
from datetime import date, datetime, timedelta
from html import unescape
import json
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.parse import quote
from zoneinfo import ZoneInfo

OUTPUT = Path(__file__).resolve().parents[1] / 'web/public/data/hours.json'
DINING = 'https://dining.ucsc.edu/locations-hours/'
AJAX = 'https://dining.ucsc.edu/wp-admin/admin-ajax.php'
IVETA = 'https://iveta.com/pages/iveta-campus'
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


def announcement(index):
    match = re.search(r'([A-Za-z ]+?) special hours \(([A-Za-z]+ \d+, \d{4}) – ([A-Za-z]+ \d+, \d{4})\)', plain(re.sub(r'<h2[^>]*>', '|', index)))
    if not match:
        if re.search(r'\w+ special hours \(|operate special hours during', plain(index)):
            raise ValueError('unreadable special hours notice')
        return None
    start, end = [datetime.strptime(d, '%B %d, %Y').date() for d in match.groups()[1:]]
    return dict(name=match[1].strip().lower(), start=str(start), end=str(end))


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
    if value.upper().startswith('CLOSED'):
        return []
    a, b = [t.strip() for t in value.split('-')]
    if not a.endswith(('am', 'pm')):
        a += b[-2:]
    return [period(minutes(a, '%I:%M%p'), minutes(b, '%I:%M%p'))]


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
        for label, facility, change in tables['adjusted'][1:]:
            if facility not in ('ALL', name):
                continue
            for day in date_span(label):
                if today <= day <= today + timedelta(days=13):
                    days[str(day)] = sport_hours(change)
        yield key, dict(week=week, exceptions=days, provider='UCSC Athletics', source=SPORT)
    closures = {}
    for label, facility, change in tables['adjusted'][1:]:
        if facility == 'ALL' and change.startswith('Closed'):
            for day in date_span(label):
                closures[str(day)] = []
    for key in ('east-gym', 'athletics-and-recreation-fitness-center'):
        yield key, dict(week=[None]*7, exceptions=closures, provider='UCSC Athletics', source=SPORT)


BASIC = 'https://basicneeds.ucsc.edu/food-security/on-campus/'


def basic_needs(get, today):
    page = get(BASIC)
    weekday = [[540, 780], [840, 1020]]
    for anchor, key, start, description, week in [
        ('cowell-coffee-shop', 'cowell-coffee-shop-n821295759', '2027-01-07',
         'Beginning Thursday, January 7 Monday-Friday: 10 a.m. – 3:30 p.m.',
         [[[600, 930]]]*5 + [[], []]),
        ('redwood-free-market', 'redwood-free-market-n1951380222', '2027-01-11',
         'Beginning Monday, January 11 Monday – Thursday: 9 a.m. – 1 p.m. and 2 p.m. – 5 p.m. '
         'Wednesday afternoons are graduate student hours Friday : 9 a.m. – noon',
         [weekday, weekday, None, weekday, [[540, 720]], [], []]),
    ]:
        if today > date(2027, 3, 12):
            yield key, dict(source=BASIC+'#'+anchor, provider='UCSC Basic Needs', week=[None]*7, exceptions={})
            continue
        section = plain(page.split(f'id="{anchor}"')[1].split('<h3')[0])
        if description not in section or 'Winter Quarter hours' not in section:
            raise ValueError(f'review {anchor} quarter hours')
        if str(today) < start and 'closed for winter break' not in section.lower():
            raise ValueError(f'review {anchor} winter closure')
        end = date.fromisoformat(start) - timedelta(days=1)
        days = {str(today + timedelta(days=n)): [] for n in range((end - today).days + 1)}
        # Do not advertise regular hours on campus holidays or restricted Wednesdays.
        for holiday in ['2027-01-18', '2027-02-15']:
            if today <= date.fromisoformat(holiday) <= today + timedelta(days=13):
                days[holiday] = None
        yield key, dict(source=BASIC+'#'+anchor, provider='UCSC Basic Needs', week=week,
                        through='2027-03-12', exceptions=days,
                        notice=dict(name='winter break', start='2026-12-24', end=str(end)))


def build(get, today):
    index = get(DINING)
    if set(re.findall(re.escape(DINING) + r'([a-z-]+)/', index)) != set(LOCATIONS):
        raise ValueError('review dining locations')
    notice = announcement(index)
    places = {}
    for slug, ids in LOCATIONS.items():
        url = DINING + slug + '/'
        page = get(url)
        item = dict(source=url, provider='UCSC Dining', week=[None]*7, exceptions={})
        if 'Temporarily closed' in page or 'Closed due to construction until further notice' in page:
            item['closed'] = True
        else:
            item['week'], item['exceptions'] = schedule(page, get)
            if not notice and 'operate special hours during' in page:
                raise ValueError('missing notice dates')
            if notice:
                item['notice'] = notice
        if slug in ('ucen-cafe', 'ucen-bistro'):
            if ('Pizza Menu' if slug == 'ucen-cafe' else 'SANDWICH | BURGERS') not in page:
                raise ValueError(f'missing menu at {url}')
            item['menu'] = url
        for key in ids.split():
            places[key] = item
    iveta = plain(get(IVETA))
    if 'Monday - Friday 8a-7p Saturdays 9a-3p' not in iveta:
        raise ValueError('review Ivéta hours')
    places['cafe-iveta-n395037306'] = dict(source=IVETA, provider='Ivéta', exceptions={},
        week=[[[480, 1140]]]*5 + [[[540, 900]], None], notice=notice)
    places.update(libraries(get, today))
    places.update(athletics(get, today))
    places.update(basic_needs(get, today))
    mapped = {p['id'] for p in json.loads(OUTPUT.with_name('places.json').read_text())['places']}
    if missing := places.keys() - mapped:
        raise ValueError(f'unknown place ids: {missing}')
    return dict(read=str(today), through=str(today + timedelta(days=13)), places=places)


def refresh(output=OUTPUT, get=fetch):
    data = build(get, datetime.now(ZoneInfo('America/Los_Angeles')).date())
    with tempfile.NamedTemporaryFile('w', dir=output.parent, delete=False) as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    Path(f.name).chmod(0o644)
    Path(f.name).replace(output)


if __name__ == '__main__':
    refresh()
