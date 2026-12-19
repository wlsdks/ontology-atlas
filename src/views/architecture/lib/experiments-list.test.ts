import { describe, expect, it } from 'vitest';

import type { ExperimentRecord } from '@/shared/lib/project-source/tauri-harness-experiments';

import { recordsTesting, subjectOptions } from './experiments-list';

const record = (file: string, subjects: string[]): ExperimentRecord => ({
  file,
  title: file,
  date: '2026-12-19',
  verdict: { kind: 'none' },
  subjects,
  metrics: [],
  links: [],
  followedUp: null,
  cites: [],
  citedBy: [],
});

describe('the Tested filter', () => {
  const records = [record('c', ['implementer', 'code-reviewer']), record('b', ['code-reviewer']), record('a', ['lead'])];

  it('offers the most-tested names first, then by name', () => {
    expect(subjectOptions(records)).toEqual([
      { subject: 'code-reviewer', count: 2 },
      { subject: 'implementer', count: 1 },
      { subject: 'lead', count: 1 },
    ]);
  });

  it('keeps the records that name the subject, in order, and all without one', () => {
    expect(recordsTesting(records, 'code-reviewer').map((r) => r.file)).toEqual(['c', 'b']);
    expect(recordsTesting(records, undefined)).toBe(records);
    expect(recordsTesting(records, 'nobody')).toEqual([]);
  });
});
