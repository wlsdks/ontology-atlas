import { describe, expect, it } from 'vitest';

import { parsePushTimes, pushTimesTable } from '../../model/checks-path/push-times';
import { pushChart } from './push-chart';

const chartOf = (...lines: string[]) => pushChart(pushTimesTable(parsePushTimes(`${lines.join('\n')}\n`)));

describe('pushChart', () => {
  it('draws the whole push, then what ran from the longest, then what was skipped, and only names what never passed', () => {
    const chart = chartOf(
      'lane\tunit\tpass\t50', 'lane\tlint\tpass\t9', 'push\t100\tpass\t59\tfeat/a\t90',
      'lane\tlint\tpass\t7', 'lane\ttypes\tpass\t22', 'lane\tunit\tskip\t0\tproven', 'lane\trust\tskip\t0', 'push\t200\tpass\t24\tfeat/a\t90',
    );
    expect(chart.rows.map((row) => row.lane)).toEqual([null, 'types', 'lint', 'unit']);
    expect(chart.rows.at(-1)).toMatchObject({ seconds: null, passes: { low: 50, high: 50 } });
    expect(chart.neverPassed).toEqual(['rust']);
    expect(chart).toMatchObject({ goal: 90, end: 90, overGoalBy: null });
  });

  it('ends its axis at the longest time once that passes the goal, and says by how much', () => {
    expect(chartOf('push\t100\tpass\t130\t-\t90')).toMatchObject({ goal: 90, end: 130, overGoalBy: 40 });
  });

  it('keeps a lane that failed and never passed as a bar', () => {
    const chart = chartOf('lane\tlint\tfail\t4', 'push\t100\tfail\t95\t-\t90');
    expect(chart.rows.map((row) => row.lane)).toEqual([null, 'lint']);
    expect(chart.overGoalBy, 'a push that failed is not said to be late').toBeNull();
  });
});
