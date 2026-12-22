import { parseSearch, stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { harnessSearch } from '@/shared/lib/navigation/screen-searches';
import { describe, expect, it } from 'vitest';

import { resolveAddressView, withExperimentsTesting, withHarnessView } from './harness-view-state';

/** The query as the router hands it to the screen: the raw keys with the route's typed ones laid over them. */
const query = (text: string) => {
  const raw = parseSearch(text);
  return { ...raw, ...harnessSearch(raw) };
};

const WITH_IMPROVE = { drawn: true, empty: false };
const EMPTY_IMPROVE = { drawn: true, empty: true };
const NO_IMPROVE = { drawn: false, empty: false };

describe('resolveAddressView', () => {
  it('reads each view the address names', () => {
    for (const view of ['context', 'guardrails', 'checks'] as const) {
      expect(resolveAddressView(query(`view=${view}`), WITH_IMPROVE)).toBe(view);
      expect(resolveAddressView(query(`view=${view}`), NO_IMPROVE)).toBe(view);
    }
    expect(resolveAddressView(query('view=improve'), WITH_IMPROVE)).toBe('improve');
  });

  it('returns a plain address to the tab the person left, and lets a named view win', () => {
    expect(resolveAddressView(query(''), WITH_IMPROVE, 'checks')).toBe('checks');
    expect(resolveAddressView(query('view=guardrails'), WITH_IMPROVE, 'checks')).toBe('guardrails');
    expect(resolveAddressView(query(''), NO_IMPROVE, 'improve')).toBe('context');
    expect(resolveAddressView(query('role=x'), WITH_IMPROVE, 'checks')).toBe('context');
  });

  it('lands Improve’s address on Context while Improve is not drawn', () => {
    expect(resolveAddressView(query('view=improve'), NO_IMPROVE)).toBe('context');
  });

  it('keeps an address naming Conflicts while a repository is connected, drawn tab or not', () => {
    expect(resolveAddressView(query('view=conflicts'), WITH_IMPROVE)).toBe('conflicts');
    expect(resolveAddressView(query('view=conflicts'), EMPTY_IMPROVE)).toBe('conflicts');
    expect(resolveAddressView(query('view=conflicts'), NO_IMPROVE)).toBe('context');
  });

  it('sends every retired view to Context, and writes it back as Context', () => {
    for (const retired of ['overview', 'architecture', 'sensors', 'structure', 'coverage', 'guides']) {
      expect(resolveAddressView(query(`view=${retired}`), WITH_IMPROVE)).toBe('context');
      expect(stringifySearch(query(`view=${retired}&guides=off`))).toBe('?view=context&guides=off');
    }
  });

  it('lands a retired blueprint link that names only its own parameters on Context', () => {
    expect(resolveAddressView(query('role=views'), WITH_IMPROVE)).toBe('context');
    expect(resolveAddressView(query('stage=plan'), WITH_IMPROVE)).toBe('context');
  });

  it('arrives on Improve when it is drawn and has read something, else on Context', () => {
    expect(resolveAddressView(query(''), WITH_IMPROVE)).toBe('improve');
    expect(resolveAddressView(query('focus=main'), WITH_IMPROVE)).toBe('improve');
    expect(resolveAddressView(query(''), EMPTY_IMPROVE)).toBe('context');
    expect(resolveAddressView(query(''), NO_IMPROVE)).toBe('context');
  });

  it('has no Setup view: an old Setup address that reaches Harness arrives as a plain one', () => {
    expect(resolveAddressView(query('view=setup&tab=models'), WITH_IMPROVE)).toBe('improve');
    expect(resolveAddressView(query('view=setup'), EMPTY_IMPROVE)).toBe('context');
    expect(resolveAddressView(query('view=setup'), NO_IMPROVE)).toBe('context');
  });

  it('treats an unknown or inherited name as no view', () => {
    expect(resolveAddressView(query('view=not-a-view'), WITH_IMPROVE)).toBe('improve');
    expect(resolveAddressView(query('view=constructor'), NO_IMPROVE)).toBe('context');
  });
});

describe('withHarnessView', () => {
  it('names every pressed view in the query, keeping every other parameter', () => {
    expect(stringifySearch(withHarnessView(query(''), 'improve'))).toBe('?view=improve');
    expect(stringifySearch(withHarnessView(query('role=views&guides=off'), 'checks'))).toBe(
      '?role=views&guides=off&view=checks',
    );
    expect(stringifySearch(withHarnessView(query('view=improve&focus=main'), 'context'))).toBe('?view=context&focus=main');
  });
});

describe('withExperimentsTesting', () => {
  it('opens Experiments filtered to the subject as the record spells it, keeping every other parameter', () => {
    expect(stringifySearch(withExperimentsTesting(query('view=context'), 'code-reviewer'))).toBe('?view=experiments&subject=code-reviewer');
    const arrived = query(stringifySearch(withExperimentsTesting(query('view=context&subject=lead&guides=off'), '리뷰')));
    expect(arrived).toMatchObject({ view: 'experiments', subject: '리뷰', guides: 'off' });
  });
});
