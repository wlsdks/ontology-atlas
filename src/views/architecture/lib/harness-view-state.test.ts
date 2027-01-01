import { parseSearch, stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { harnessSearch } from '@/shared/lib/navigation/screen-searches';
import { describe, expect, it } from 'vitest';

import { resolveAddressView, withExperimentsTesting, withHarnessView } from './harness-view-state';

/** The query as the router hands it to the screen: the raw keys with the route's typed ones laid over them. */
const query = (text: string) => {
  const raw = parseSearch(text);
  return { ...raw, ...harnessSearch(raw) };
};

describe('resolveAddressView', () => {
  it('reads each view the address names, with a repository or without one', () => {
    for (const view of ['start', 'context', 'guardrails', 'checks'] as const) {
      expect(resolveAddressView(query(`view=${view}`), true)).toBe(view);
      expect(resolveAddressView(query(`view=${view}`), false)).toBe(view);
    }
  });

  it('arrives on Start here, an unknown, inherited or Setup name included', () => {
    for (const text of ['', 'focus=main', 'view=not-a-view', 'view=constructor', 'view=setup&tab=models']) {
      expect(resolveAddressView(query(text), true), text).toBe('start');
      expect(resolveAddressView(query(text), false), text).toBe('start');
    }
  });

  it('returns a plain address to the tab the person left, and lets a named view win', () => {
    expect(resolveAddressView(query(''), true, 'checks')).toBe('checks');
    expect(resolveAddressView(query('view=guardrails'), true, 'checks')).toBe('guardrails');
    expect(resolveAddressView(query('role=x'), true, 'checks')).toBe('context');
  });

  it('lands a view that reads a connected repository on Start here without one', () => {
    for (const view of ['improve', 'conflicts'] as const) {
      expect(resolveAddressView(query(`view=${view}`), true)).toBe(view);
      expect(resolveAddressView(query(`view=${view}`), false)).toBe('start');
      expect(resolveAddressView(query(''), false, view)).toBe('start');
    }
  });

  it('writes every retired view back as the one that replaced it', () => {
    expect(stringifySearch(query('view=overview&guides=off'))).toBe('?view=start&guides=off');
    for (const retired of ['architecture', 'sensors', 'structure', 'coverage', 'guides']) {
      expect(stringifySearch(query(`view=${retired}&guides=off`))).toBe('?view=context&guides=off');
    }
  });

  it('lands a retired blueprint link that names only its own parameters on Context', () => {
    expect(resolveAddressView(query('role=views'), true)).toBe('context');
    expect(resolveAddressView(query('stage=plan'), true)).toBe('context');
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
