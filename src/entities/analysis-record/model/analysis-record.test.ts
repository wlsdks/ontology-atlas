import { describe, expect, it } from 'vitest';

import {
  analysisRecordFileName,
  compareAnalysisBasis,
  serializeAnalysisRecord,
  type AnalysisRun,
} from './analysis-record.mts';

const HASH = `sha256:${'a'.repeat(64)}`;

function run(): AnalysisRun {
  return {
    schema: 'atlas-analysis/v1',
    recordType: 'run',
    id: '95f4ba81-41f7-483b-a617-2a4be815be32',
    createdAt: '2026-09-05T08:00:00.000Z',
    mode: 'meaning',
    scope: { projectSlug: 'store', projectUid: null, targetSlugs: ['capabilities/refund'], profileSlug: null },
    request: { id: 'user-1', text: 'Explain this boundary.\nKeep unknowns visible.', parentRunId: null },
    origin: { surface: 'map', runtimeId: 'test', sessionId: 'session-1', userEventId: 'user-1', answerEventId: 'agent-1', startedAt: '2026-09-05T07:59:00.000Z', stopReason: 'end_turn', outcome: 'completed' },
    basis: { graphHash: HASH, sourceFingerprint: null, profileHash: null, documents: [{ slug: 'capabilities/refund', digest: HASH }] },
    evidence: [{ slug: 'capabilities/refund', uid: null, title: 'Refund', kind: 'capability', body: '\n## Definition\nRefund a settled purchase.\n', frontmatter: { kind: 'capability' }, digest: HASH, toolCallId: 'read-1' }],
    observations: [], profileSnapshot: null,
    toolReads: [{ id: 'read-1', name: 'get_concept', status: 'completed' }],
    sourceAccess: 'atlas-only',
    findings: [{ id: 'finding-1', category: 'boundary', title: 'Check the time boundary', detail: 'The requested behavior may cross the recorded limit.', targetSlugs: ['capabilities/refund'], evidenceSlugs: ['capabilities/refund'], roleIds: [], relation: null, suggestedAction: 'Check the recorded policy.' }],
    qualification: { status: 'grounded', reasons: [] },
    answer: '# A useful answer\n\nUnknown: downstream effects.\n\n---\nLiteral delimiter stays in the answer.\n',
  };
}

describe('immutable analysis record format', () => {
  it('writes the exact raw answer and request without a kind', () => {
    const value = run();
    const markdown = serializeAnalysisRecord(value);
    expect(markdown).not.toMatch(/^kind:/m);
    expect(markdown.endsWith(`\n---\n${value.answer}`)).toBe(true);
    expect(markdown).toContain(`request: ${JSON.stringify(value.request)}\n`);
  });

  it('retains an unstructured answer even when there is no qualified finding', () => {
    const value = { ...run(), answer: 'No headings or citations.\r\nA useful but unverified answer.', evidence: [], findings: [], qualification: { status: 'unverified' as const, reasons: ['no_full_body_evidence'] } };
    expect(serializeAnalysisRecord(value).endsWith(`\n---\n${value.answer}`)).toBe(true);
  });

  it('uses a timestamp and immutable id so same-second analyses are different files', () => {
    const first = run();
    const second = { ...first, id: '24e7bc39-013c-46e7-86b2-ff2f3aeab58c' };
    expect(analysisRecordFileName(first)).not.toBe(analysisRecordFileName(second));
    expect(analysisRecordFileName(first)).toBe('2026-09-05T08-00-00-000Z-95f4ba81-41f7-483b-a617-2a4be815be32.md');
  });

  it('refuses path-shaped ids and untrusted record discriminators', () => {
    expect(() => serializeAnalysisRecord({ ...run(), id: '../other' })).toThrow();
    expect(() => serializeAnalysisRecord({ ...run(), schema: 'future/v9' } as unknown as AnalysisRun)).toThrow();
  });

  it('refuses a forged qualified unread finding', () => {
    expect(() => serializeAnalysisRecord({ ...run(), evidence: [] })).toThrow(/evidence/i);
  });

  it('refuses half of a surrogate pair, which the reader does', () => {
    expect(() => serializeAnalysisRecord({ ...run(), request: { ...run().request, text: '\ud83d' } })).toThrow(/bounded string/);
  });

  it('retains a review as a separate immutable document', () => {
    const review = { schema: 'atlas-analysis/v1' as const, recordType: 'review' as const, id: '24e7bc39-013c-46e7-86b2-ff2f3aeab58c', createdAt: '2026-09-05T08:05:00.000Z', runId: run().id, findingId: 'finding-1', disposition: 'dismiss' as const, actor: 'user-action' as const, rationale: 'The policy permits this case.\nKeep the original analysis.' };
    expect(serializeAnalysisRecord(review).endsWith(`\n---\n${review.rationale}`)).toBe(true);
  });
});

describe('analysis basis compatibility', () => {
  it('detects body-only changes even when the graph is unchanged', () => {
    const value = run();
    expect(compareAnalysisBasis(value.basis, value.basis).status).toBe('current');
    const changed = { ...value.basis, documents: [{ slug: 'capabilities/refund', digest: `sha256:${'b'.repeat(64)}` }] };
    expect(compareAnalysisBasis(value.basis, changed)).toEqual({ status: 'stale', reasons: ['document_changed:capabilities/refund'] });
  });

  it('keeps missing current evidence unknown and does not infer resolution', () => {
    const value = run();
    expect(compareAnalysisBasis(value.basis, { ...value.basis, documents: [] })).toEqual({ status: 'unknown', reasons: ['document_unavailable:capabilities/refund'] });
    expect(compareAnalysisBasis(value.basis, { ...value.basis, graphHash: null }).status).toBe('unknown');
  });

  it('invalidates changed source or architecture profile evidence', () => {
    const basis = { ...run().basis, sourceFingerprint: 'source-v1', profileHash: HASH };
    expect(compareAnalysisBasis(basis, { ...basis, sourceFingerprint: 'source-v2' }).status).toBe('stale');
    expect(compareAnalysisBasis(basis, { ...basis, profileHash: null }).status).toBe('unknown');
    expect(compareAnalysisBasis(run().basis, basis).status).toBe('unknown');
  });
});
