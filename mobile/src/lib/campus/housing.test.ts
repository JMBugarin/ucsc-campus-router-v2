import { testHousing } from '@/test/helpers';

describe('housing', () => {
  const first = (q: string) => testHousing.search(q)[0]?.[0].name;

  it('is found by the names students use', () => {
    expect(first('c9 apt 2')).toBe('College Nine Apartment Building 2');
    expect(first('college 9 apartment building 2')).toBe('College Nine Apartment Building 2');
    expect(first('galileo')).toBe('Crown College Galileo House');
    expect(first('casa primera')).toBe('Stevenson College House 1');
    expect(first('merrill dubois')).toBe('Merrill College House D');
    expect(first('village b1')).toBe('Village Housing B1');
    expect(first('rcc a building')).toBe('Rachel Carson College Dorm A-L-Building');
    expect(testHousing.search('zzzz')).toEqual([]);
  });

  it('every building has a point on campus and a unique id', () => {
    const ids = new Set(testHousing.all.map((h) => h.id));
    expect(ids.size).toBe(testHousing.all.length);
    expect(testHousing.all.length).toBeGreaterThan(150);
    for (const h of testHousing.all) {
      if (h.area !== 'Off campus') expect([h.name, h.point.lat >= 36.97 && h.point.lat <= 37.01]).toEqual([h.name, true]);
      expect([h.name, h.point.lon >= -122.075 && h.point.lon <= -122.04]).toEqual([h.name, true]);
    }
    expect(testHousing.byId('crown-college-galileo-house')?.short).toBe('Galileo House');
    expect(testHousing.byId(null)).toBeNull();
  });
});
