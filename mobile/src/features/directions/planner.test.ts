import { loadPlanner } from './planner';

const oakes = { name: 'Oakes College', lat: 36.990054, lon: -122.062971 };
const crown = { name: 'Crown College', lat: 37.000273, lon: -122.054696 };
const noon = Date.parse('2027-01-11T12:00:00-08:00');

test('plans Oakes to Crown on the bundled network', () => {
  const plan = loadPlanner();
  for (const run of ['cold', 'warm']) {
    const start = performance.now();
    const work = plan(oakes, crown, noon);
    let longest = 0;
    while (true) {
      const before = performance.now();
      const answer = work.next();
      longest = Math.max(longest, performance.now() - before);
      if (answer.done) {
        const { walk, bus } = answer.value;
        console.info(run, performance.now() - start, longest, walk?.arrive, bus?.arrive);
        expect(walk?.steps.length).toBeGreaterThan(0);
        expect(bus?.steps.some(step => step.color)).toBe(true);
        break;
      }
    }
  }
});

test.each(['2027-01-11T03:00:00-08:00', '2027-01-12T04:00:00-08:00'])('shows the next useful bus overnight at %s', (iso) => {
  const at = Date.parse(iso);
  const work = loadPlanner()(oakes, crown, at);
  let result = work.next();
  while (!result.done) result = work.next();
  expect(result.value.walk).toBeDefined();
  expect(result.value.bus).toBeUndefined();
  expect(result.value.nextBus).toBeGreaterThan(at);
});
