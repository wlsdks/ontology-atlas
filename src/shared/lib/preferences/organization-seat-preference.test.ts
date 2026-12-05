import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { parseSeats, useOrganizationSeat, writeOrganizationSeat } from './organization-seat-preference';

describe('the seat that is the person’s, per folder', () => {
  afterEach(() => window.localStorage.clear());

  it('keeps one seat per folder root and forgets it on null', () => {
    const first = renderHook(() => useOrganizationSeat('/folders/acme'));
    const second = renderHook(() => useOrganizationSeat('/folders/globex'));
    expect(first.result.current).toBeNull();
    act(() => writeOrganizationSeat('/folders/acme', 'organization/roles/engineer'));
    expect(first.result.current).toBe('organization/roles/engineer');
    expect(second.result.current).toBeNull();
    act(() => writeOrganizationSeat('/folders/acme', null));
    expect(first.result.current).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it('reads an entry that names no role document as no seat', () => {
    expect(parseSeats(JSON.stringify({ '/a': 'organization/units/finance', '/b': 'organization/roles/lead', '/c': 7 }))).toEqual({ '/b': 'organization/roles/lead' });
    expect(parseSeats('not json')).toEqual({});
    expect(parseSeats(JSON.stringify(['organization/roles/lead']))).toEqual({});
    // The folder allows a space in a role's file name, so the seat it names is kept.
    expect(parseSeats(JSON.stringify({ '/a': 'organization/roles/claims lead', '/b': 'organization/roles/lead/deputy' }))).toEqual({ '/a': 'organization/roles/claims lead' });
  });
});
