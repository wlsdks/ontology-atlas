import { expect, it } from 'vitest';

import { textOfAddress } from '@/shared/lib/navigation/app-address';
import { parseSearch } from '@/shared/lib/navigation/atlas-search';
import { monitorSearch } from '@/shared/lib/navigation/screen-searches';

import { retiredWorkChartTarget } from './retired-work-chart';

const at = (query: string) => {
  // As the router hands it over: with the keys Work reads already checked.
  const given = parseSearch(query);
  const target = retiredWorkChartTarget({ ...given, view: undefined, ...monitorSearch(given) });
  return target ? textOfAddress(target) : null;
};

it("opens Work's old chart in This computer with what it held, and leaves every other Work address", () => {
  expect(at('view=timeline&session=k12&unit=memory&span=5&at=1766400000000')).toBe('/this-computer/?view=chart&session=k12&unit=memory&span=5&at=1766400000000');
  expect(at('view=timeline')).toBe('/this-computer/?view=chart&unit=cpu');
  expect(at('view=worktrees&session=k12')).toBeNull();
  expect(at('')).toBeNull();
});
