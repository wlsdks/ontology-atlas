import { afterEach, expect, it, vi } from 'vitest';

import { openAppDisk } from '../../../../tests/helpers/app-disk';
import { analysisDigest, analysisRecordFileName, serializeAnalysisRecord, type AnalysisRun } from '../model/analysis-record.mts';
import { readAnalyses } from './analysis-store';

afterEach(() => vi.unstubAllGlobals());

/** A run with evidence, a frontmatter whose names sort otherwise in ASCII, and separators in its text. */
async function run(minute: number): Promise<AnalysisRun> {
  const evidence = { frontmatter: { kind: 'capability', Zeta: 1.5, 2: ['é', null], alpha: { b: true } }, body: 'Refund a settled purchase.\n' };
  const digest = await analysisDigest(evidence);
  return {
    schema: 'atlas-analysis/v1', recordType: 'run', id: '95f4ba81-41f7-483b-a617-2a4be815be32', createdAt: `2026-09-05T08:${String(minute).padStart(2, '0')}:00.000Z`,
    mode: 'meaning', scope: { projectSlug: 'store', projectUid: null, targetSlugs: ['capabilities/refund'], profileSlug: null },
    request: { id: 'user-1', text: 'Line one\u2028line two\u2029line three.', parentRunId: null },
    origin: { surface: 'map', runtimeId: 'test', sessionId: 'session-1', userEventId: 'user-1', answerEventId: null, startedAt: '2026-09-05T07:59:00.000Z', stopReason: 'end_turn', outcome: 'completed' },
    basis: { graphHash: null, sourceFingerprint: 'source', profileHash: null, documents: [{ slug: 'capabilities/refund', digest }] },
    evidence: [{ slug: 'capabilities/refund', uid: null, title: 'Refund', kind: 'capability', digest, toolCallId: 'read-1', ...evidence }],
    observations: [], profileSnapshot: null, toolReads: [], sourceAccess: 'unproven', findings: [],
    qualification: { status: 'unverified', reasons: ['no_full_body_read'] },
    answer: '# An answer\r\n\n---\nA delimiter stays in it.\n',
  };
}

const planted = (records: readonly AnalysisRun[]) =>
  Object.fromEntries(records.map((record) => [`.ontology-atlas/analyses/${analysisRecordFileName(record)}`, serializeAnalysisRecord(record)]));

it('reads back what the page wrote, with the digests it stamped', async () => {
  const written = await run(1);
  const told = await readAnalyses(openAppDisk(planted([written])).folder);
  if (told.kind !== 'read') throw new Error(`the archive is ${told.kind}`);
  const { id, createdAt, mode, answer, request, origin } = written;
  expect(told).toMatchObject({
    hasOlder: false, newer: 0, damaged: 0,
    runs: [{ id, createdAt, mode, answer, request: { id: request.id, text: request.text }, origin: { userEventId: origin.userEventId }, basis: { sourceFingerprint: 'source' } }],
  });
});

it('tells the newest thirty and that there are older ones', async () => {
  const files = planted(await Promise.all(Array.from({ length: 31 }, (_, minute) => run(minute))));
  const told = await readAnalyses(openAppDisk(files).folder);
  if (told.kind !== 'read') throw new Error(`the archive is ${told.kind}`);
  expect(told.runs).toHaveLength(30);
  expect([told.runs[0]!.createdAt, told.runs[29]!.createdAt]).toEqual(['2026-09-05T08:30:00.000Z', '2026-09-05T08:01:00.000Z']);
  expect(told.hasOlder).toBe(true);
});

it('tells a folder that was not read apart from one without answers', async () => {
  const disk = openAppDisk();
  expect(await readAnalyses(disk.folder)).toEqual({ kind: 'absent' });
  disk.before(() => {
    throw { code: 'vault-record-unreadable', class: 'outside', retry: { kind: 'ask' } };
  });
  expect(await readAnalyses(disk.folder)).toMatchObject({ kind: 'unreadable' });
});
