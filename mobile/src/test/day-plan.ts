import type { Meeting } from '@/features/schedule/meeting';
import { planDay, type Day, type DayPlan } from '@/features/today/day-plan';
import { asyncData, asyncError, asyncLoading, shown, type AsyncValue } from '@/lib/async-value';
import { holidaysOf, type Term } from '@/lib/campus/terms';

/**
 * The plan of a day: worked out on the phone from the saved schedule and the clock. While the schedule is read again,
 * the plan follows what it showed before.
 */
export function dayPlanOf(
  schedule: AsyncValue<readonly Meeting[]>,
  terms: readonly Term[],
  viewDay: Day | null,
  now: number,
): AsyncValue<DayPlan> {
  const s = shown(schedule);
  if (s.kind === 'error') return asyncError(s.error);
  if (s.kind !== 'data') return asyncLoading();
  return asyncData(planDay({ meetings: s.value, now, holidays: holidaysOf(terms), viewDay }));
}
