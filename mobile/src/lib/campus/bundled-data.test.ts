import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../../../..');

describe('bundled campus data', () => {
  it.each(['buildings', 'rooms', 'floors', 'housing', 'search_aliases', 'holidays'])(
    '%s.json in the app is the one in data/ (run scripts/sync_app_data.sh)',
    (name) => {
      expect(readFileSync(join(root, 'mobile/assets/data', `${name}.json`), 'utf8')).toBe(
        readFileSync(join(root, 'data', `${name}.json`), 'utf8'),
      );
    },
  );

  it('the terms cover the next two years of classes', () => {
    const { terms } = JSON.parse(readFileSync(join(root, 'mobile/assets/data/holidays.json'), 'utf8')) as {
      terms: { end: string }[];
    };
    expect(terms.at(-1)!.end > '2027-06-01').toBe(true);
  });
});
