import { afterEach, describe, expect, it, vi } from 'vitest';

import { openAppDisk } from '@/tests/helpers/app-disk';

import { type FinishedMapCheck, MAP_CHECK_RESULT_PATH, openFinishedMapCheckFile } from './map-check-result';

const RULES = ['codeChanged', 'citedFileGone', 'namesGoneFile', 'descriptionBehind'] as const satisfies readonly FinishedMapCheck['findings'][number]['rule'][];
const check: FinishedMapCheck = {
  id: 'run-1', endedAt: '2026-12-17T03:00:02.000Z', branch: 'main', otherBranch: null,
  concepts: 3, compared: 2, notDated: 1, leftOut: ['capabilities/ship'], partlyListed: false, hasCode: true, totalFindings: RULES.length, tooMany: false, isFirst: false, newKnown: true,
  findings: RULES.map((rule, index) => ({ conceptId: '__proto__', rule, path: 'src/old.ts', date: index ? null : '2026-12-01T00:00:00.000Z', daysBehind: index ? 3 : null, isNew: true })),
};

afterEach(() => vi.unstubAllGlobals());

describe('the last finished map check', () => {
  it('reads back what was written, and nothing before that', async () => {
    const disk = openAppDisk();
    const file = openFinishedMapCheckFile(disk.folder);
    expect(await file.read()).toEqual({ status: 'none' });
    await file.replace(check);
    expect(disk.text(MAP_CHECK_RESULT_PATH)!.startsWith('{"v":1,')).toBe(true);
    expect(await file.read()).toEqual({ status: 'ok', check });
  });

  it('tells a damaged file from a newer one, and replaces only the first', async () => {
    const newer = JSON.stringify({ v: 2, findings: 'another shape' });
    const disk = openAppDisk({ [MAP_CHECK_RESULT_PATH]: '{"v":1,"findings":' });
    const file = openFinishedMapCheckFile(disk.folder);
    expect(await file.read()).toEqual({ status: 'unreadable' });
    await file.replace(check);
    disk.write(MAP_CHECK_RESULT_PATH, newer);
    expect(await file.read()).toEqual({ status: 'newer' });
    await expect(file.replace(check)).rejects.toContain('written-by-newer-atlas');
    expect(disk.text(MAP_CHECK_RESULT_PATH)).toBe(newer);
  });

  it('says so when the system refuses the read', async () => {
    const disk = openAppDisk();
    disk.before(() => {
      throw { code: 'finished-check-unreadable', class: 'outside', retry: { kind: 'ask' } };
    });
    expect(await openFinishedMapCheckFile(disk.folder).read()).toEqual({ status: 'unreadable' });
  });
});
