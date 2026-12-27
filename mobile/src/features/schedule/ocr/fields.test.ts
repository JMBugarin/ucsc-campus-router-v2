import {
  cleanRoom,
  closestComponent,
  type DayStyle,
  findComponent,
  findCourse,
  findDates,
  findDays,
  findDaysWithLostF,
  findLoneTime,
  findSection,
  findTimeRange,
  isNoRoom,
  looksLikeRoom,
  sectionOfCell,
} from './fields';

const range = (text: string) => {
  const r = findTimeRange(text);
  return r === null ? null : [r.start, r.end];
};
const lone = (text: string) => findLoneTime(text)?.time ?? null;
const days = (text: string) => findDays(text)?.days ?? null;

describe('a time with no partner', () => {
  it('is read when its end was lost, with the meridiem it has', () => {
    expect(lone('MWF 1:20 PM -')).toBe('13:20');
    expect(lone('Th 8:30 AM –')).toBe('08:30');
    expect(lone('12:05 PM')).toBe('12:05');
    expect(lone('12:05 AM')).toBe('00:05');
    expect(lone('9am')).toBe('09:00');
  });

  it('is guessed from school hours when no meridiem was read, and 24 hour times are taken as they are', () => {
    expect(lone('MWF 9:00')).toBe('09:00');
    expect(lone('MWF 1:20')).toBe('13:20');
    expect(lone('MWF 13:20')).toBe('13:20');
    expect(lone('MWF 08:30')).toBe('08:30');
  });

  it('is not read when there are two times, none, or an impossible one', () => {
    for (const text of ['1:20 PM - 2:25 PM', 'MWF', '', '13:20 PM', '25:10', 'price 5.50']) {
      expect([text, lone(text)]).toEqual([text, null]);
    }
  });

  it('says where it was found', () => {
    const found = findLoneTime('MWF 1:20 PM -')!;
    expect('MWF 1:20 PM -'.substring(found.from, found.to)).toBe('1:20 PM');
  });
});

describe('times', () => {
  it('12 hour times with a meridiem on each, in the forms schedules use', () => {
    expect(range('Mo 8:00AM - 9:05AM')).toEqual(['08:00', '09:05']);
    expect(range('1:20pm-2:25pm')).toEqual(['13:20', '14:25']);
    expect(range('10:40 AM – 11:45 AM')).toEqual(['10:40', '11:45']);
    expect(range('9:50 a.m. - 11:25 a.m.')).toEqual(['09:50', '11:25']);
    expect(range('12:00pm-1:05pm')).toEqual(['12:00', '13:05']);
    expect(range('12:00 AM - 12:30 AM')).toEqual(['00:00', '00:30']);
    expect(range('9am-10:30am')).toEqual(['09:00', '10:30']);
  });

  it('different dashes and words between the times', () => {
    for (const sep of ['-', '–', '—', '−', ' - ', ' to ', ' until ', '--']) {
      expect([sep, range(`1:20PM${sep}2:25PM`)]).toEqual([sep, ['13:20', '14:25']]);
    }
  });

  it('a meridiem shown once covers both times, and an earlier start is put in the morning', () => {
    expect(range('1:20 - 2:25 PM')).toEqual(['13:20', '14:25']);
    expect(range('9:50 - 11:25 AM')).toEqual(['09:50', '11:25']);
    expect(range('11:40 - 1:15 PM')).toEqual(['11:40', '13:15']);
    expect(findTimeRange('1:20 - 2:25 PM')?.certainty).toBe('repaired');
  });

  it('24 hour times need no meridiem', () => {
    expect(range('13:20 - 14:25')).toEqual(['13:20', '14:25']);
    expect(range('08:00 – 09:35')).toEqual(['08:00', '09:35']);
    expect(range('17:20-18:55')).toEqual(['17:20', '18:55']);
    expect(findTimeRange('13:20 - 14:25')?.certainty).toBe('exact');
  });

  it('times with no meridiem and no sign of a 24 hour clock are guessed from school hours', () => {
    expect(range('1:20 - 2:25')).toEqual(['13:20', '14:25']);
    expect(range('8:00 - 9:05')).toEqual(['08:00', '09:05']);
    expect(range('11:40 - 12:35')).toEqual(['11:40', '12:35']);
    expect(findTimeRange('1:20 - 2:25')?.certainty).toBe('guessed');
  });

  it('letters read for digits are repaired', () => {
    expect(range('Mo 8:OOAM - 9:O5am')).toEqual(['08:00', '09:05']);
    expect(range('TuTh 1l:40AM - l:15PM')).toEqual(['11:40', '13:15']);
    expect(range('8.00AM - 9;05AM')).toEqual(['08:00', '09:05']);
    expect(findTimeRange('8:OOAM - 9:05AM')?.certainty).toBe('repaired');
    expect(findTimeRange('8:00AM - 9:05AM')?.certainty).toBe('exact');
  });

  it('a stray bar or comma between the times does not break the range', () => {
    expect(range('Th 5:20PM - | 6:25PM')).toEqual(['17:20', '18:25']);
    expect(range('8:00AM , 9:05AM')).toEqual(['08:00', '09:05']);
  });

  it('two times with the dash lost still make a range', () => {
    expect(range('09:50 11:25')).toEqual(['09:50', '11:25']);
    expect(range('9:50AM 11:25AM')).toEqual(['09:50', '11:25']);
  });

  it.each([
    ['8:00AM', 'one time'],
    ['Mo :05PM - 9:00AM', 'a time with no hour is not guessed'],
    ['13:00AM - 2:00PM', 'impossible hour'],
    ['9:75AM - 10:00AM', 'impossible minute'],
    ['2:25PM - 1:20PM', 'ends before it starts'],
    ['8:00AM - 8:05AM', 'too short to be a class'],
    ['8:00AM - 11:30PM', 'too long to be a class'],
    ['Enrolled 5.00 Graded', 'units'],
    ['Soup 5.50 - 6.50', 'prices are not times'],
    ['8.00 - 9.05', 'a dot for the colon is only believed beside AM or PM'],
    ['09/24/2026 - 12/04/2026', 'dates'],
    ['', 'nothing'],
  ])('what is not a time range is left alone: %s (%s)', (text) => {
    expect(range(text)).toBeNull();
  });

  it('says where the range is in the text', () => {
    const text = 'MWF 1:20 PM - 2:25 PM Kresge Acad 3201';
    const r = findTimeRange(text)!;
    expect(text.substring(r.from, r.to)).toBe('1:20 PM - 2:25 PM');
  });
});

describe('days', () => {
  it('the abbreviations schedules use', () => {
    expect(days('MWF')).toEqual([0, 2, 4]);
    expect(days('TuTh')).toEqual([1, 3]);
    expect(days('MoWeFr')).toEqual([0, 2, 4]);
    expect(days('Mo')).toEqual([0]);
    expect(days('Th')).toEqual([3]);
    expect(days('M')).toEqual([0]);
    expect(days('W')).toEqual([2]);
    expect(days('F')).toEqual([4]);
    expect(days('TTh')).toEqual([1, 3]);
    expect(days('TR')).toEqual([1, 3]);
    expect(days('MTWRF')).toEqual([0, 1, 2, 3, 4]);
    expect(days('MoTuWeThFr')).toEqual([0, 1, 2, 3, 4]);
    expect(days('SaSu')).toEqual([5, 6]);
  });

  it('days written out or spaced apart', () => {
    expect(days('M W F')).toEqual([0, 2, 4]);
    expect(days('Tu Th')).toEqual([1, 3]);
    expect(days('Mon, Wed, Fri')).toEqual([0, 2, 4]);
    expect(days('Mon/Wed/Fri')).toEqual([0, 2, 4]);
    expect(days('Tue & Thu')).toEqual([1, 3]);
    expect(days('Mon and Wed')).toEqual([0, 2]);
    expect(days('Tuesday')).toEqual([1]);
    expect(days('Thursday, Tuesday')).toEqual([1, 3]);
    expect(days('TUTH')).toEqual([1, 3]);
    expect(days('MON WED')).toEqual([0, 2]);
  });

  it('found among other words, and the group nearest a place is the one chosen', () => {
    expect(days('ART 20 MWF 1:20pm-2:25pm Thimann Lec 001')).toEqual([0, 2, 4]);
    expect(days('Tue, Thu 9:50am-11:25am')).toEqual([1, 3]);
    const text = 'Th 8:30AM - 9:35AM then MWF';
    expect(findDays(text, 2)?.days).toEqual([3]);
    expect(findDays(text, text.length)?.days).toEqual([0, 2, 4]);
  });

  it('mistakes in the codes are repaired or guessed, and say so', () => {
    expect(days('M0WeFr')).toEqual([0, 2, 4]);
    expect(findDays('M0WeFr')?.certainty).toBe('repaired');
    expect(days('TuTn')).toEqual([1, 3]);
    expect(days('MoWer')).toEqual([0, 2, 4]);
    expect(findDays('MoWer')?.certainty).toBe('guessed');
    expect(findDays('MoWeFr')?.certainty).toBe('exact');
  });

  it('a code with a lower case letter is read but guessed', () => {
    expect(days('Mowe')).toEqual([0, 2]);
    expect(findDays('Mowe')?.certainty).toBe('guessed');
  });

  it.each(['Hello', 'MUSC', 'Lecture', 'BIOL', '8:00AM', 'MM', 'Kresge', ''])('words that are not days: %s', (text) => {
    expect(findDays(text)).toBeNull();
  });

  it.each([
    ['MWE', [0, 2, 4]],
    ['MTWE', [0, 1, 2, 4]],
    ['MTUWE', [0, 1, 2, 4]],
    ['TWE.', [1, 2, 4]],
    ['MOWER', [0, 2, 4]],
    ['WER', [2, 4]],
    ['TUWER', [1, 2, 4]],
  ])('a word of letters or of pairs whose last one is another kind lost its Friday: %s', (text, expected) => {
    expect(findDays(text)).toMatchObject({ days: expected, certainty: 'guessed' });
  });

  it.each([
    ['WE', [2]],
    ['MOWE', [0, 2]],
    ['TUWE', [1, 2]],
    ['MWe', [0, 2]],
    ['MWR', [0, 2, 3]],
    ['MTWR', [0, 1, 2, 3]],
  ])('%s has no lost Friday', (text, expected) => {
    expect(findDays(text)).toMatchObject({ days: expected, certainty: 'exact' });
  });

  it('says where the days are in the text', () => {
    const text = 'ART 20 TuTh 9:50';
    const m = findDays(text)!;
    expect(text.substring(m.from, m.to)).toBe('TuTh');
  });
});

describe('days beside a name or a room', () => {
  const read = (text: string) => {
    const m = findDays(text, findTimeRange(text)?.from);
    return m && [m.days, m.certainty];
  };
  const time = '9:20 AM - 10:25 AM';

  it.each([
    [`FR. Smith MW ${time}`, [0, 2]],
    [`MWF ${time} WE 120`, [0, 2, 4]],
    [`RM 120 TuTh ${time}`, [1, 3]],
  ])('%s', (text, expected) => {
    expect(read(text)).toEqual([expected, 'exact']);
  });

  it.each([
    [`SU, T. M ${time}`, [0]],
    [`M SU, T. ${time}`, [0]],
    [`Lee, J. M. TuTh ${time}`, [1, 3]],
    [`Y. MO TuTh ${time}`, [1, 3]],
    [`T. Su MWF ${time}`, [0, 2, 4]],
    [`E&MS MW ${time}`, [0, 2]],
    [`MW R Carson Acad 240 ${time}`, [0, 2]],
    [`M WE 120 ${time}`, [0]],
    [`MO TuTh ${time}`, [1, 3]],
    [`MO WF ${time}`, [2, 4]],
    [`MO MWF ${time}`, [0, 2, 4]],
    [`WHO ARE WE TuTh ${time}`, [1, 3]],
    [`FR. MW ${time}`, [0, 2]],
    [`Su M ${time}`, [0]],
    [`W - M ${time}`, [0]],
  ])('%s is the days next to the time, to be checked', (text, expected) => {
    expect(read(text)).toEqual([expected, 'guessed']);
  });

  it.each([
    [`M WF ${time}`, [0, 2, 4]],
    [`MW F ${time}`, [0, 2, 4]],
    [`MO TUTH ${time}`, [0, 1, 3]],
    [`M Tue ${time}`, [0, 1]],
  ])('%s is written in two ways, so it is read whole, to be checked', (text, expected) => {
    expect(read(text)).toEqual([expected, 'guessed']);
  });

  it.each([
    [`M Su ${time}`, [0, 6]],
    [`Fr Sa ${time}`, [4, 5]],
  ])('%s has a weekend day that is more often a name, so it is to be checked', (text, expected) => {
    expect(read(text)).toEqual([expected, 'guessed']);
  });

  it.each([
    [`M - F ${time}`, [0, 1, 2, 3, 4]],
    [`Tu -Th ${time}`, [1, 2, 3]],
    [`Tue- Thu ${time}`, [1, 2, 3]],
    [`Mon to Wed ${time}`, [0, 1, 2]],
    [`MON THRU FRI ${time}`, [0, 1, 2, 3, 4]],
  ])('%s is a range, to be checked', (text, expected) => {
    expect(read(text)).toEqual([expected, 'guessed']);
  });

  it.each([
    ['E&MS', [0, 5]],
    ['TU, W.', [1, 2]],
    ['Tu, F', [1, 4]],
  ])('%s with no other days may be the days after all', (text, expected) => {
    expect(read(text)).toEqual([expected, 'guessed']);
  });

  it.each([
    ['M&W', [0, 2]],
    ['Tu&Th', [1, 3]],
    ['M, W.', [0, 2]],
    ['T/Thu', [1, 3]],
    ['Tues & Th', [1, 3]],
    ['M/W/Fr', [0, 2, 4]],
    ['M Tu W Th F', [0, 1, 2, 3, 4]],
    ['T TH', [1, 3]],
    ['M0 We Fr', [0, 2, 4]],
    ['SuTuTh', [1, 3, 6]],
    ['Sun, Tue, Thu', [1, 3, 6]],
  ])('%s is a list', (text, expected) => {
    expect(findDays(text)).toMatchObject({ days: expected });
    expect(findDays(text)?.certainty).not.toBe('guessed');
  });
});

describe('days with bars or bullets between them', () => {
  const read = (text: string) => {
    const m = findDays(text, text.length);
    return m && [m.days, m.certainty];
  };

  it.each([
    ['M | W | F |', [0, 2, 4]],
    ['M • W • F •', [0, 2, 4]],
    ['Tu | Th |', [1, 3]],
    ['Mon | Wed | Fri', [0, 2, 4]],
  ])('%s is one list', (text, expected) => {
    expect(read(text)).toEqual([expected, 'exact']);
  });

  it.each([
    ['MO | TU |', [0, 1]],
    ['Mo | We | Fr', [0, 2, 4]],
    ['MW | F', [0, 2, 4]],
    ['Tue | Th', [1, 3]],
    ['M | We', [0, 2]],
    ['M | Su', [0, 6]],
  ])('%s may be one list', (text, expected) => {
    expect(read(text)).toEqual([expected, 'guessed']);
  });

  it.each([
    ['MO | WF |', [2, 4]],
    ['MO | W |', [2]],
    ['MO | TUTH |', [1, 3]],
    ['MW | TTh', [1, 3]],
    ['S&E | M', [0]],
  ])('%s is two columns', (text, expected) => {
    expect(read(text)).toEqual([expected, 'exact']);
  });
});

describe('days misread', () => {
  it('a word one letter off a short day name, in a list of day names, is that day, and is guessed', () => {
    const m = findDays('Mon, Wea, Fri 3:20 - 4:55 PM')!;
    expect(m.days).toEqual([0, 2, 4]);
    expect(m.certainty).toBe('guessed');
    expect(days('Tue, Thu')).toEqual([1, 3]);
    expect(findDays('Tue, Thu')?.certainty).toBe('exact');
    expect(days('Mon, Wed, Fri')).toEqual([0, 2, 4]);
  });

  it('that guess is only made beside day names, so codes are read as before', () => {
    expect(days('MoWer')).toEqual([0, 2, 4]);
    expect(findDays('MoWer')?.certainty).toBe('guessed');
    expect(days('Wea')).toEqual([2, 5]);
  });

  it('a bullet stuck to a day is not part of the day', () => {
    expect(days('W• 1:20pm-2:25pm')).toEqual([2]);
    expect(days('MWF • 12:00pm')).toEqual([0, 2, 4]);
    expect(days('TuTh•')).toEqual([1, 3]);
  });
});

describe('days whose F may be read as an E', () => {
  const near = (text: string) => findTimeRange(text)?.from;
  const read = (text: string, style: DayStyle = null) => findDaysWithLostF(text, near(text), style);

  it.each([
    ['MWE', [0, 2, 4]],
    ['WE', [2, 4]],
    ['E', [4]],
    ['ME', [0, 4]],
    ['TuE', [1, 4]],
    ['ThE', [3, 4]],
    ['MTWE', [0, 1, 2, 4]],
    ['MTuWE', [0, 1, 2, 4]],
    ['MTWRE', [0, 1, 2, 3, 4]],
    ['MTUE', [0, 1, 4]],
    ['MWE.', [0, 2, 4]],
    ['M W E', [0, 2, 4]],
    ['M, W, E', [0, 2, 4]],
    ['T/Th/E', [1, 3, 4]],
    ['W & E', [2, 4]],
    ['M, W, and E', [0, 2, 4]],
    ['Mo We Er', [0, 2, 4]],
    ['WE 9:20 AM - 10:25 AM', [2, 4]],
    ['WE 9: 20 AM - 10:25 AM', [2, 4]],
    ['WE 9;20 AM - 10:25 AM', [2, 4]],
    ['WE • 9:20 AM - 10:25 AM', [2, 4]],
    ['WE Lec 9:20 AM - 10:25 AM', [2, 4]],
    ['9:20 AM - 10:25 AM WE', [2, 4]],
    ['HOW WE LEARN MWE 9:20 AM - 10:25 AM', [0, 2, 4]],
    ['VITAMIN E MWE 9:20 AM - 10:25 AM', [0, 2, 4]],
    ['VITAMIN E WE 9:20 AM - 10:25 AM', [2, 4]],
    ['VITAMIN E, MWE 9:20 AM - 10:25 AM', [0, 2, 4]],
    ['VITAMIN E ME 9:20 AM - 10:25 AM', [0, 4]],
    ['MWE E Baskin', [0, 2, 4]],
    ['M W E E Baskin', [0, 2, 4]],
    ['MWF E Baskin', [0, 2, 4]],
  ])('%s gets its Friday back, as a guess', (text, days) => {
    expect(read(text)).toMatchObject({ days, certainty: 'guessed' });
  });

  it.each([
    'WETH', 'WE TH', 'WE, TH', 'WE/TH', 'WE & TH', 'WE and TH', 'MOWE', 'E / M', 'M and ET', 'E & W and ET', 'WEE TH',
  ])('%s needs review even when the days stay the same', (text) => {
    expect(read(text)).toEqual({ ...findDays(text, near(text)), certainty: 'guessed' });
  });

  it.each([
    'MWF', 'MW', 'W', 'F', 'M W F', 'TuTh', 'TUTH', 'We', 'MoWe', 'MoWeFr', 'MOWEFR', 'Tue', 'Tue Thu', 'WED', 'MON WED FRI',
    'Tue, Thu', 'TUES. THU', 'TUES', 'TUESDAY', 'WEDNESDAY', 'THE BODY TuTh 9:20 AM - 10:25 AM', 'MWF 9:20 AM - 10:25 AM Theater Arts E 100', 'Room 12',
    'ET | MW', 'MW • ET', 'MO WE FR', 'WE TH FR', 'VITAMIN E MWF 9:20 AM - 10:25 AM',
  ])('%s is read as before', (text) => {
    expect(read(text)).toEqual(findDays(text, near(text)));
  });

  it.each([
    ['WE', null, [2, 4], 'guessed'],
    ['WE', 'codes', [2], 'guessed'],
    ['WE', 'names', [2], 'guessed'],
    ['TUWE', 'codes', [1, 2], 'guessed'],
    ['MO WE', null, [0, 2], 'guessed'],
    ['MO WE', 'codes', [0, 2], 'guessed'],
    ['MWE', 'codes', [0, 2, 4], 'guessed'],
    ['TWE', 'codes', [1, 2, 4], 'guessed'],
    ['W E', 'codes', [2, 4], 'guessed'],
    ['TUE', null, [1], 'guessed'],
    ['TUE', 'codes', [1], 'guessed'],
    ['TUE', 'names', [1], 'exact'],
  ] as const)('%s on a page with %s is %j, %s', (text, style, days, certainty) => {
    expect(read(text, style)).toMatchObject({ days, certainty });
  });

  it('says where it was found', () => {
    const text = 'ART 20 MWE 9:20 AM - 10:25 AM';
    const m = read(text)!;
    expect(text.substring(m.from, m.to)).toBe('MWE');
  });
});

describe('courses, sections and components', () => {
  it('course codes', () => {
    expect(findCourse('ART 20')?.code).toBe('ART 20');
    expect(findCourse('BIOL 194')?.code).toBe('BIOL 194');
    expect(findCourse('MATH 19A')?.code).toBe('MATH 19A');
    expect(findCourse('BME 160L')?.code).toBe('BME 160L');
    expect(findCourse('HIS10')?.code).toBe('HIS 10');
    expect(findCourse('A&H 10')?.code).toBe('A&H 10');
    expect(findCourse('XYZ 10 - Sample Calculus III')?.code).toBe('XYZ 10');
    expect(findCourse('Lecture CSE 101 Algorithms')?.code).toBe('CSE 101');
    expect(findCourse('Introduction to Syntax')).toBeNull();
    expect(findCourse('1:20pm')).toBeNull();
  });

  it('a course number ending in the letter O is the number with a zero, as no course number ends in O', () => {
    const m = findCourse('HIS 2O')!;
    expect(m.code).toBe('HIS 20');
    expect(m.certainty).toBe('repaired');
    expect(findCourse('CSE 1OO')?.code).toBe('CSE 100');
    expect(findCourse('HIS2O Introduction')?.code).toBe('HIS 20');
    expect(findCourse('MATH 19A')?.certainty).toBe('exact');
    expect(findCourse('ART 20')?.certainty).toBe('exact');
    expect(findCourse('BME 160L')?.code).toBe('BME 160L');
  });

  it('the name of a day is no subject', () => {
    expect(findCourse('FRI ')).toBeNull();
  });

  it('a trailing capital I read for a 1 is guessed', () => {
    const m = findCourse('BIOLI')!;
    expect(m.code).toBe('BIOL 1');
    expect(m.certainty).toBe('guessed');
    expect(findCourse('Introduction I')).toBeNull();
  });

  it('components, in the words MyUCSC uses', () => {
    expect(findComponent('Lecture')).toBe('Lecture');
    expect(findComponent('Lec')).toBe('Lecture');
    expect(findComponent('Disc')).toBe('Discussion');
    expect(findComponent('Lab')).toBe('Laboratory');
    expect(findComponent('Seminar')).toBe('Seminar');
    expect(findComponent('Lecture · Section 01')).toBe('Lecture');
    expect(findComponent('Seminar in Ecology')).toBe('Seminar');
    expect(findComponent('Kresge')).toBeNull();
  });

  it('a component with a letter misread is still found for a table cell', () => {
    expect(closestComponent('Lectre')).toBe('Lecture');
    expect(closestComponent('Discusion')).toBe('Discussion');
    expect(closestComponent('Laboratary')).toBe('Laboratory');
    expect(closestComponent('Lab')).toBe('Laboratory');
    expect(closestComponent('Xyzzy')).toBeNull();
    expect(closestComponent('Le')).toBeNull();
  });

  it('a section that is a whole cell', () => {
    expect(sectionOfCell('01')).toBe('01');
    expect(sectionOfCell('01A')).toBe('01A');
    expect(sectionOfCell('O1A')).toBe('01A');
    expect(sectionOfCell('0lb')).toBe('01B');
    expect(sectionOfCell('Lecture')).toBeNull();
    expect(sectionOfCell('1')).toBeNull();
    expect(sectionOfCell('20002')).toBeNull();
  });

  it('a section named in running text', () => {
    expect(findSection('Lecture · Section 01A')).toBe('01A');
    expect(findSection('Sec 02')).toBe('02');
    expect(findSection('Discussion (01B)')).toBe('01B');
    expect(findSection('Lecture 1:20 PM')).toBeNull();
  });
});

describe('dates and rooms', () => {
  it('dates as MyUCSC writes them', () => {
    expect(findDates('09/24/2026 - 12/04/2026')).toEqual(['2026-09-24', '2026-12-04']);
    expect(findDates('O9/24/2O26 - l2/O4/2026')).toEqual(['2026-09-24', '2026-12-04']);
    expect(findDates('13/01/2026 02/30/2026 1/5/1999 nothing')).toEqual([]);
    expect(findDates('5.00')).toEqual([]);
  });

  it('a room without the pin or label drawn before it', () => {
    expect(cleanRoom('• Stevenson Academic 151')).toBe('Stevenson Academic 151');
    expect(cleanRoom('O Jack Baskin Engr 372')).toBe('Jack Baskin Engr 372');
    expect(cleanRoom('Room: BE 152')).toBe('BE 152');
    expect(cleanRoom('| Kresge Acad 3201')).toBe('Kresge Acad 3201');
    expect(cleanRoom('(Thimann 101)')).toBe('Thimann 101');
    expect(cleanRoom('Location:   Kresge Acad 3201,')).toBe('Kresge Acad 3201');
    expect(cleanRoom('  Soc Sci 2    075 ')).toBe('Soc Sci 2 075');
    expect(cleanRoom('Oakes Acad 222')).toBe('Oakes Acad 222');
  });

  it('a capital I between letters in a room is the lowercase l it was read for', () => {
    expect(cleanRoom('Crown CIrm 105')).toBe('Crown Clrm 105');
    expect(cleanRoom('Cowell CIrm 131')).toBe('Cowell Clrm 131');
    for (const room of ['Crown Clrm 105', 'Kresge Acad 3201', 'McHenry Lib 1350', 'Hum & Soc Sci 250', 'Info Desk 1']) {
      expect(cleanRoom(room)).toBe(room);
    }
  });

  it('what could be a room', () => {
    for (const room of ['BE 152', 'Kresge Acad 3201', 'Thimann 101', 'Baskin Engineering 152', 'Soc Sci 2 075']) {
      expect([room, looksLikeRoom(room)]).toEqual([room, true]);
    }
    expect(isNoRoom('Web Design 101')).toBe(false);
    expect(isNoRoom('Web')).toBe(true);
    for (const room of ['Online', 'TBA', 'Remote Instruction', 'To be Announced']) {
      expect([room, looksLikeRoom(room), isNoRoom(room)]).toEqual([room, true, true]);
    }
    for (const text of ['Seminar in Ecology', '1:20 PM - 2:25 PM', '09/24/2026', '', 'x'.repeat(60), '152']) {
      expect([text, looksLikeRoom(text)]).toEqual([text, false]);
    }
    expect(isNoRoom('BE 152')).toBe(false);
  });
});
