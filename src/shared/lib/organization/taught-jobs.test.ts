import { invoke } from '@tauri-apps/api/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { invokeOf } from '../../../../tests/helpers/fake-operations';

import { jobCasesRequest, jobKeepFailureOf, keepJobAnswer, readJobAnswer, taughtJobs, type JobAnswerToKeep } from './taught-jobs';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => true }));

const KEEP: JobAnswerToKeep = {
  job: { kind: 'kept', jobPath: 'organization/rules/quotes.md', answer: { about: 'Tax', question: null, words: 'Extra' }, replaces: 2 },
  decidedBy: 'Owner',
  typedBy: 'Kim',
};

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.stubGlobal('window', {});
});

describe('the calls of the taught jobs', () => {
  it('ask Rust with what the page holds and hand its answer or its code on', async () => {
    const asked = vi.fn();
    vi.mocked(invoke).mockImplementation(
      invokeOf({
        organization_jobs: () => ({ refused: { code: 'jobs-unreadable', class: 'outside', retry: { kind: 'ask' } } }),
        organization_job_request: (input) => {
          asked(input);
          return { prompt: 'p', run: 'r', cases: [], total: 0, rest: '' };
        },
        organization_job_answer: (input) => {
          asked(input);
          return { job: null, cases: [], questions: [], refusedLines: [], missing: [1] };
        },
      }) as typeof invoke,
    );
    await expect(taughtJobs('/v')).resolves.toMatchObject({ kind: 'failed', failure: { code: 'jobs-unreadable' } });
    await expect(
      jobCasesRequest('/v', { kind: 'new', name: 'Quotes', sentence: 's' }, { kind: 'again', cases: [{ number: 3, text: 'a' }] }),
    ).resolves.toMatchObject({ kind: 'ok', value: { run: 'r' } });
    await expect(readJobAnswer('r', ['x'])).resolves.toMatchObject({ kind: 'ok', value: { missing: [1] } });
    expect(asked.mock.calls).toEqual([
      [
        {
          vaultPath: '/v',
          ask: { kind: 'cases', job: { kind: 'new', name: 'Quotes', sentence: 's' }, cases: { kind: 'again', cases: [{ number: 3, text: 'a' }] } },
        },
      ],
      [{ run: 'r', lines: ['x'] }],
    ]);
  });
});

describe('keeping an answer', () => {
  it('writes once more when the folder moved under it, and hands every other refusal on', async () => {
    const kept = { jobPath: 'p', name: 'Quotes', number: 3, receipt: { created: [], changed: [] } };
    vi.mocked(invoke).mockRejectedValueOnce('organization-file-changed: p').mockResolvedValueOnce(kept);
    await expect(keepJobAnswer('/v', KEEP, '2026-12-24')).resolves.toEqual(kept);
    expect(invoke).toHaveBeenLastCalledWith('organization_keep_job_answer', { rootPath: '/v', keep: KEEP, today: '2026-12-24' });
    vi.mocked(invoke).mockClear().mockRejectedValue('organization-job-replaces');
    await expect(keepJobAnswer('/v', KEEP, '2026-12-24')).rejects.toBe('organization-job-replaces');
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('reads a refusal by its whole code and nothing from another failure', () => {
    expect(jobKeepFailureOf('organization-job-name')).toBe('organization-job-name');
    expect(jobKeepFailureOf('organization-file-changed: p')).toBe('organization-file-changed');
    expect(jobKeepFailureOf(new Error('organization-job-words'))).toBe('organization-job-words');
    expect(jobKeepFailureOf('organization-job-names')).toBeNull();
    expect(jobKeepFailureOf('disk full')).toBeNull();
  });
});
