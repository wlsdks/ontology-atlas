import { describe, expect, it } from 'vitest';

import { type FinishedMapCheck, type MapCheckReading, MAX_KEPT_FINDINGS, finishedMapCheckText } from '@/entities/library-round';
import type { MapCheckFinding, MapCheckResult } from '@/shared/lib/automations/tauri-map-check';
import { checkThroughRust } from '@/tests/helpers/round-files';

import { finishMapCheck, mapCheckCounts, newMapCheckIdentities } from './map-check-delta';

const changed: MapCheckFinding = { conceptId: 'capabilities/pay', rule: 'codeChanged', path: 'src/pay.ts', date: '2026-12-01T00:00:00Z', daysBehind: null };
const gone: MapCheckFinding = { conceptId: 'elements/memory', rule: 'namesGoneFile', path: 'src/old.ts', date: '2026-11-02T00:00:00Z', daysBehind: null };
const behind: MapCheckFinding = { conceptId: 'domains/shop', rule: 'descriptionBehind', path: '', date: null, daysBehind: 19 };

const result = (findings: MapCheckFinding[], overrides: Partial<MapCheckResult> = {}): MapCheckResult => ({
  outcome: 'checked', branch: 'main', concepts: 87, compared: 87, notDated: 0, leftOut: [], partlyListed: false, hasCode: true,
  findings, totalFindings: findings.length, wallMs: 2_000, cpuMs: 6_000, ...overrides,
});

const finish = (answer: MapCheckResult, previous: MapCheckReading, id = 'run') =>
  finishMapCheck({ result: answer, previous, id, endedAt: new Date('2026-12-17T03:00:02Z') });
/** As the next check finds it: written to the file and read back. */
const kept = (check: FinishedMapCheck) => checkThroughRust(finishedMapCheckText(check));

describe('what a map check finds new', () => {
  it('marks nothing new in a first check, which has nothing to compare with', async () => {
    const first = finish(result([changed, gone, behind]), { status: 'none' });
    expect(first.findings.map((finding) => finding.isNew)).toEqual([false, false, false]);
    expect(mapCheckCounts(first)).toMatchObject({ isFirst: true, newKnown: false, newConcepts: 0, foundConcepts: 3 });
    expect(mapCheckCounts(finish(result([changed, gone, behind]), await kept(first)))).toMatchObject({ isFirst: false, newKnown: true });
  });

  it('finds nothing new in the same findings at later commits and dates', async () => {
    const first = await kept(finish(result([changed, gone, behind]), { status: 'none' }));
    const later = [{ ...changed, date: '2026-12-16T00:00:00Z' }, gone, { ...behind, daysBehind: 20 }];
    const second = finish(result(later), first);
    expect(newMapCheckIdentities(second)).toEqual([]);
    expect(mapCheckCounts(second)).toMatchObject({ newFindings: 0, newConcepts: 0, foundConcepts: 3, totalFindings: 3 });
  });

  it('finds exactly the one finding that was added, and one whose rule or path differs', async () => {
    const first = await kept(finish(result([changed]), { status: 'none' }));
    const otherPath = { ...changed, path: 'src/refund.ts' };
    const otherRule = { ...changed, rule: 'citedFileGone' as const };
    expect(newMapCheckIdentities(finish(result([changed, gone]), first))).toEqual([['elements/memory', 'namesGoneFile', 'src/old.ts']]);
    const both = finish(result([changed, otherPath, otherRule]), first);
    expect(both.findings.map((finding) => finding.isNew)).toEqual([false, true, true]);
    expect(mapCheckCounts(both)).toMatchObject({ newFindings: 2, newConcepts: 1, foundConcepts: 1 });
  });

  it('keeps the first 5,000 of 5,001 findings with their true number, and calls nothing new', async () => {
    const many = Array.from({ length: MAX_KEPT_FINDINGS }, (_, index) => ({ ...changed, conceptId: `capabilities/c${index}` }));
    const check = finish(result(many, { totalFindings: MAX_KEPT_FINDINGS + 1 }), { status: 'none' });
    expect(check).toMatchObject({ tooMany: true, totalFindings: 5_001, newKnown: false });
    expect(check.findings).toHaveLength(5_000);
    expect(newMapCheckIdentities(check)).toEqual([]);
    expect(mapCheckCounts(check)).toMatchObject({ tooMany: true, foundConcepts: null, newFindings: 0 });
    // Nor does the check after it, which has no whole list to compare with.
    const next = finish(result([gone]), await kept(check));
    expect(newMapCheckIdentities(next)).toEqual([]);
    expect(next).toMatchObject({ tooMany: false, newKnown: false });
  });

  it('keeps the file under 2 MB when ids and paths are long', async () => {
    const long = Array.from({ length: MAX_KEPT_FINDINGS }, (_, index) => ({ ...changed, conceptId: `capabilities/${'가'.repeat(80)}${index}`, path: `${'a/'.repeat(120)}x${index}.ts` }));
    const check = finish(result(long), { status: 'none' });
    expect(new TextEncoder().encode(JSON.stringify(check)).length).toBeLessThan(2_000_000);
    expect(check).toMatchObject({ tooMany: true, totalFindings: MAX_KEPT_FINDINGS });
    expect((await kept(check)).status).toBe('ok');
  });

  it('names the branch the check before ran on when it was another one', async () => {
    const onMain = await kept(finish(result([changed]), { status: 'none' }));
    expect(finish(result([changed, gone], { branch: 'feat/shop' }), onMain)).toMatchObject({ branch: 'feat/shop', otherBranch: 'main' });
    expect(finish(result([changed]), onMain).otherBranch).toBeNull();
    expect(finish(result([changed], { branch: null }), onMain).otherBranch).toBe('main');
  });

  it('calls nothing new after a result file that could not be read', () => {
    const check = finish(result([changed, gone]), { status: 'unreadable' });
    expect(newMapCheckIdentities(check)).toEqual([]);
    expect(check).toMatchObject({ newKnown: false, totalFindings: 2 });
  });

  describe('after a check that did not compare every concept', () => {
    const before = { ...changed, conceptId: 'capabilities/ship', path: 'src/ship.ts', date: '2026-12-10T00:00:00Z' };
    const after = { ...changed, conceptId: 'capabilities/refund', path: 'src/refund.ts', date: '2026-12-18T00:00:00Z' };
    const undated = { ...gone, date: null };
    const leaving = (...leftOut: string[]) => ({ leftOut, notDated: leftOut.length, compared: 87 - leftOut.length });
    const previous = (overrides: Partial<MapCheckResult>) => kept(finish(result([changed], overrides), { status: 'none' }));
    const newIn = (check: FinishedMapCheck) => newMapCheckIdentities(check).map(([, , path]) => path);

    it('calls new what it finds in a concept that check compared, whatever the date', async () => {
      const check = finish(result([changed, before, undated]), await previous(leaving('capabilities/never-dated')));
      expect(newIn(check)).toEqual(['src/ship.ts', 'src/old.ts']);
      expect(check.newKnown).toBe(true);
    });

    it('calls a concept that check left out new only when its change is dated after it', async () => {
      const check = finish(result([changed, before, undated, after]), await previous(leaving(before.conceptId, undated.conceptId, after.conceptId)));
      expect(newIn(check)).toEqual(['src/refund.ts']);
      const nothing = finish(result([changed, before]), await previous(leaving(before.conceptId)));
      expect(newIn(nothing)).toEqual([]);
      expect(nothing.newKnown).toBe(true);
    });

    it('takes a concept for left out even where that check found something in it', async () => {
      expect(newIn(finish(result([changed, { ...changed, path: 'src/pay-old.ts' }]), await previous(leaving(changed.conceptId))))).toEqual([]);
    });

    it.each<[string, Partial<MapCheckResult>]>([
      ['was given only part of the folder', { partlyListed: true }],
      ['left out more concepts than it names', { notDated: 2, leftOut: ['capabilities/never-dated'] }],
    ])('cannot say what is new in a concept that check does not mention when it %s', async (_name, overrides) => {
      const check = finish(result([changed, before]), await previous(overrides));
      expect(newIn(check)).toEqual([]);
      expect(check.newKnown).toBe(false);
      expect(newIn(finish(result([changed, before, after]), await previous(overrides)))).toEqual(['src/refund.ts']);
      expect(newIn(finish(result([changed, { ...changed, path: 'src/pay-old.ts' }]), await previous(overrides)))).toEqual(['src/pay-old.ts']);
      expect(finish(result([changed]), await previous(overrides)).newKnown).toBe(true);
    });
  });

  it('keeps the file under 2 MB when the concepts left out have long ids, and then names fewer', async () => {
    const leftOut = Array.from({ length: 5_000 }, (_, index) => `capabilities/${'가'.repeat(200)}${index}`);
    const check = finish(result([changed], { leftOut, notDated: 5_000 }), { status: 'none' });
    expect(new TextEncoder().encode(JSON.stringify(check)).length).toBeLessThan(2_000_000);
    expect(check.leftOut.length).toBeGreaterThan(1_000);
    expect(check.leftOut.length).toBeLessThan(5_000);
    expect(check.tooMany).toBe(false);
    expect((await kept(check)).status).toBe('ok');
  });

  it('writes a file it can read again when Git answers a date nobody can read', async () => {
    expect(await kept(finish(result([{ ...gone, date: 'yesterday' }]), { status: 'none' }))).toMatchObject({ status: 'ok', check: { findings: [{ date: null }] } });
  });
});
