import { describe, expect, it } from 'vitest';

import { permissionIntent } from './permission-intent';

describe('says what it is about to do', () => {
  it.each(['read', 'edit', 'delete', 'execute'])('keeps %s apart from the other acts', (kind) => {
    expect(permissionIntent(kind)).toBe(kind);
  });

  it('is not shaken by letter case or surrounding whitespace', () => {
    expect(permissionIntent(' Edit ')).toBe('edit');
    expect(permissionIntent('DELETE')).toBe('delete');
  });

  it('reads the same meaning the same when an adapter uses a different word', () => {
    // Variants the agent programs actually use. Not invented — the table was widened from measurement.
    expect(permissionIntent('write')).toBe('edit');
    expect(permissionIntent('move')).toBe('edit');
    expect(permissionIntent('fetch')).toBe('read');
    expect(permissionIntent('search')).toBe('read');
  });

  it('**says it does not know** what it does not know; guessing read would err on the most dangerous side', () => {
    expect(permissionIntent('something-new')).toBe('unknown');
    expect(permissionIntent('constructor')).toBe('unknown');
    expect(permissionIntent(null)).toBe('unknown');
    expect(permissionIntent(undefined)).toBe('unknown');
    expect(permissionIntent('')).toBe('unknown');
  });

  it('does not fold the "other" branch into read', () => {
    // The adapter failing to classify is not the same statement as "read".
    expect(permissionIntent('other')).toBe('unknown');
  });
});
