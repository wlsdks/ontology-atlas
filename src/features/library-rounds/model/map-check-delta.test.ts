import { describe, expect, it } from 'vitest';

import { type FinishedMapCheck, type MapCheckReading, MAX_KEPT_FINDINGS, parseFinishedMapCheck } from '@/entities/library-round';
import type { MapCheckFinding, MapCheckResult } from '@/shared/lib/automations/tauri-map-check';

import { finishMapCheck, mapCheckCounts, newMapCheckIdentities } from './map-check-delta';

const changed: MapCheckFinding = { conceptId: 'capabilities/pay', rule: 'codeChanged', path: 'src/pay.ts', date: '2026-12-01T00:00:00Z', daysBehind: null };
const gone: MapCheckFinding = { conceptId: 'elements/memory', rule: 'namesGoneFile', path: 'src/old.ts', date: '2026-11-02T00:00:00Z', daysBehind: null };
const behind: MapCheckFinding = { conceptId: 'domains/shop', rule: 'descriptionBehind', path: '', date: null, daysBehind: 19 };

const result = (findings: MapCheckFinding[], overrides: Partial<MapCheckResult> = {}): MapCheckResult => ({
  outcome: 'checked', branch: 'main', concepts: 87, compared: 87, notDated: 0, partlyListed: false, hasCode: true,
  findings, totalFindings: findings.length, wallMs: 2_000, cpuMs: 6_000, ...overrides,
});

const finish = (answer: MapCheckResult, previous: MapCheckReading, id = 'run') =>
  finishMapCheck({ result: answer, previous, id, endedAt: new Date('2026-12-17T03:00:02Z') });
/** As the next check finds it: written to the file and read back. */
const kept = (check: FinishedMapCheck) => parseFinishedMapCheck(JSON.stringify(check));

describe('what a map check finds new', () => {
  it('calls every finding of a first check new', () => {
    const first = finish(result([changed, gone, behind]), { status: 'none' });
    expect(first.findings.map((finding) => finding.isNew)).toEqual([true, true, true]);
    expect(first.newKnown).toBe(true);
  });

  it('finds nothing new in the same findings at later commits and dates', () => {
    const first = kept(finish(result([changed, gone, behind]), { status: 'none' }));
    const later = [{ ...changed, date: '2026-12-16T00:00:00Z' }, gone, { ...behind, daysBehind: 20 }];
    const second = finish(result(later), first);
    expect(newMapCheckIdentities(second)).toEqual([]);
    expect(mapCheckCounts(second)).toMatchObject({ newFindings: 0, newConcepts: 0, foundConcepts: 3, totalFindings: 3 });
  });

  it('finds exactly the one finding that was added, and one whose rule or path differs', () => {
    const first = kept(finish(result([changed]), { status: 'none' }));
    const otherPath = { ...changed, path: 'src/refund.ts' };
    const otherRule = { ...changed, rule: 'citedFileGone' as const };
    expect(newMapCheckIdentities(finish(result([changed, gone]), first))).toEqual([['elements/memory', 'namesGoneFile', 'src/old.ts']]);
    const both = finish(result([changed, otherPath, otherRule]), first);
    expect(both.findings.map((finding) => finding.isNew)).toEqual([false, true, true]);
    expect(mapCheckCounts(both)).toMatchObject({ newFindings: 2, newConcepts: 1, foundConcepts: 1 });
  });

  it('keeps the first 5,000 of 5,001 findings with their true number, and calls nothing new', () => {
    const many = Array.from({ length: MAX_KEPT_FINDINGS }, (_, index) => ({ ...changed, conceptId: `capabilities/c${index}` }));
    const check = finish(result(many, { totalFindings: MAX_KEPT_FINDINGS + 1 }), { status: 'none' });
    expect(check).toMatchObject({ tooMany: true, totalFindings: 5_001, newKnown: false });
    expect(check.findings).toHaveLength(5_000);
    expect(newMapCheckIdentities(check)).toEqual([]);
    expect(mapCheckCounts(check)).toMatchObject({ tooMany: true, foundConcepts: null, newFindings: 0 });
    // Nor does the check after it, which has no whole list to compare with.
    const next = finish(result([gone]), kept(check));
    expect(newMapCheckIdentities(next)).toEqual([]);
    expect(next).toMatchObject({ tooMany: false, newKnown: false });
  });

  it('keeps the file under 2 MB when ids and paths are long', () => {
    const long = Array.from({ length: MAX_KEPT_FINDINGS }, (_, index) => ({ ...changed, conceptId: `capabilities/${'가'.repeat(80)}${index}`, path: `${'a/'.repeat(120)}x${index}.ts` }));
    const check = finish(result(long), { status: 'none' });
    expect(new TextEncoder().encode(JSON.stringify(check)).length).toBeLessThan(2_000_000);
    expect(check).toMatchObject({ tooMany: true, totalFindings: MAX_KEPT_FINDINGS });
    expect(kept(check).status).toBe('ok');
  });

  it('names the branch the check before ran on when it was another one', () => {
    const onMain = kept(finish(result([changed]), { status: 'none' }));
    expect(finish(result([changed, gone], { branch: 'feat/shop' }), onMain)).toMatchObject({ branch: 'feat/shop', otherBranch: 'main' });
    expect(finish(result([changed]), onMain).otherBranch).toBeNull();
    expect(finish(result([changed], { branch: null }), onMain).otherBranch).toBe('main');
  });

  it('calls nothing new after a result file that could not be read', () => {
    const check = finish(result([changed, gone]), { status: 'unreadable' });
    expect(newMapCheckIdentities(check)).toEqual([]);
    expect(check).toMatchObject({ newKnown: false, totalFindings: 2 });
  });

  describe('after a check that left some concepts out', () => {
    const before = { ...changed, conceptId: 'capabilities/ship', path: 'src/ship.ts', date: '2026-12-10T00:00:00Z' };
    const after = { ...changed, conceptId: 'capabilities/refund', path: 'src/refund.ts', date: '2026-12-18T00:00:00Z' };
    const undated = { ...gone, date: null };
    const previous = (overrides: Partial<MapCheckResult>) => kept(finish(result([changed], overrides), { status: 'none' }));
    const newIn = (check: FinishedMapCheck) => newMapCheckIdentities(check).map(([, , path]) => path);

    it('calls a concept it may have left out new only when its change is dated after that check', () => {
      const check = finish(result([changed, before, undated, after]), previous({ notDated: 3 }));
      expect(newIn(check)).toEqual(['src/refund.ts']);
      expect(check.newKnown).toBe(true);
    });

    it('still calls new what it did not find in a concept it had compared', () => {
      expect(newIn(finish(result([changed, { ...changed, path: 'src/pay-old.ts' }]), previous({ notDated: 3 })))).toEqual(['src/pay-old.ts']);
    });

    it('says it cannot tell instead of nothing new', () => {
      const check = finish(result([changed, before]), previous({ partlyListed: true, notDated: 0 }));
      expect(newIn(check)).toEqual([]);
      expect(check.newKnown).toBe(false);
      expect(finish(result([changed]), previous({ notDated: 3 })).newKnown).toBe(true);
    });

    it('doubts nothing after a check that compared every concept', () => {
      expect(newIn(finish(result([changed, before]), previous({ notDated: 0 })))).toEqual(['src/ship.ts']);
    });
  });

  it('writes a file it can read again when Git answers a date nobody can read', () => {
    expect(kept(finish(result([{ ...gone, date: 'yesterday' }]), { status: 'none' }))).toMatchObject({ status: 'ok', check: { findings: [{ date: null }] } });
  });
});
