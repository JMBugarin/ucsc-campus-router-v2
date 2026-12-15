import { testCampus, testHousing } from '@/test/helpers';

import { LocalSearchRepository } from './search-repository';

describe('housing', () => {
  it('mixes with buildings and rooms without pushing them down', async () => {
    const repo = new LocalSearchRepository(
      async () => testCampus,
      async () => testHousing,
    );
    const apt = await repo.search('c9 apt 2');
    expect(apt[0]!.label).toBe('College Nine Apartment Building 2');
    expect(apt[0]!.isHousing).toBe(true);
    expect(apt[0]!.subtitle).toBe('Housing · College Nine');
    expect((await repo.search('BE 152'))[0]!.label).toBe('Jack Baskin Engineering 152');
    expect((await repo.search('crown'))[0]!.isHousing).toBe(false);
    expect((await repo.search('crown galileo'))[0]!.label).toBe('Crown College Galileo House');
  });
});
