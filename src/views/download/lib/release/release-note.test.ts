import { describe, expect, it } from 'vitest';
import { readReleaseRecord } from './release-note';

describe('readReleaseRecord', () => {
  it('reads the date and the title, unquoting a quoted title', () => {
    expect(readReleaseRecord('---\nversion: v1.0.0\ndate: 2026-12-11\ntitle: "Atlas: runs on Linux"\n---\n- id\n')).toEqual({
      date: '2026-12-11',
      title: 'Atlas: runs on Linux',
    });
  });

  it('answers null for a record without a title', () => {
    expect(readReleaseRecord('---\nversion: v1.0.0\ndate: 2026-12-11\n---\n')).toBeNull();
  });
});
