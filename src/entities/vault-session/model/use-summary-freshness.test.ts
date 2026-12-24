import { beforeEach, describe, expect, it, vi } from 'vitest';

import { gitSummaryFreshness, type GitSummaryVerdict } from '@/shared/lib/git/tauri-git';
import { readSummaryFreshness } from './use-summary-freshness';

vi.mock('@/shared/lib/git/tauri-git', () => ({ gitSummaryFreshness: vi.fn() }));

const verdict: GitSummaryVerdict = {
  slug: 'domains/probe',
  bodyChangedAt: '2026-09-03T00:00:00.000Z',
  membershipChangedAt: '2026-09-04T00:00:00.000Z',
  behindByMs: 86_400_000,
  daysBehind: 1,
  childCount: 2,
};

beforeEach(() => vi.resetAllMocks());

describe('summary freshness from one native call', () => {
  it('keys the verdicts by slug and keeps the slugs Git could not read or tell', async () => {
    vi.mocked(gitSummaryFreshness).mockResolvedValue({ checked: true, verdicts: [verdict], unavailable: ['domains/failed'], cutShort: ['domains/old'] });
    const result = await readSummaryFreshness('/vault', ['domains/failed', 'domains/probe']);
    expect(result?.verdicts.get('domains/probe')).toEqual(verdict);
    expect([...(result?.unavailable ?? [])]).toEqual(['domains/failed']);
    expect([...(result?.cutShort ?? [])]).toEqual(['domains/old']);
    expect(gitSummaryFreshness).toHaveBeenCalledOnce();
    expect(gitSummaryFreshness).toHaveBeenCalledWith('/vault', ['domains/failed', 'domains/probe'], expect.any(Number));
  });

  it('numbers each read above the last, so Rust can stop the one a newer read replaced', async () => {
    vi.mocked(gitSummaryFreshness).mockResolvedValue({ checked: true, verdicts: [], unavailable: [], cutShort: [] });
    await readSummaryFreshness('/vault', ['domains/a']);
    await readSummaryFreshness('/vault', ['domains/a']);
    const [first, second] = vi.mocked(gitSummaryFreshness).mock.calls.map((call) => call[2]);
    expect(second).toBeGreaterThan(first);
  });

  it('shows nothing from a read Rust cancelled, rather than calling its summaries unjudged', async () => {
    vi.mocked(gitSummaryFreshness).mockRejectedValue('cancelled');
    expect(await readSummaryFreshness('/vault', ['domains/a'])).toBeNull();
  });

  it('asks about at most 64 summaries in one request', async () => {
    vi.mocked(gitSummaryFreshness).mockResolvedValue({ checked: true, verdicts: [], unavailable: [], cutShort: [] });
    const slugs = Array.from({ length: 70 }, (_, index) => `domains/d${index}`);
    await readSummaryFreshness('/vault', slugs);
    expect(vi.mocked(gitSummaryFreshness).mock.calls[0][1]).toEqual(slugs.slice(0, 64));
  });

  it('shows nothing for a folder outside Git or without the app runtime', async () => {
    vi.mocked(gitSummaryFreshness).mockResolvedValueOnce({ checked: false, verdicts: [], unavailable: [], cutShort: [] });
    const outside = await readSummaryFreshness('/vault', ['domains/probe']);
    expect([outside?.verdicts.size, outside?.unavailable.size]).toEqual([0, 0]);
    vi.mocked(gitSummaryFreshness).mockResolvedValueOnce(null);
    const browser = await readSummaryFreshness('/vault', ['domains/probe']);
    expect([browser?.verdicts.size, browser?.unavailable.size]).toEqual([0, 0]);
  });

  it('leaves every asked summary unjudged when the call fails', async () => {
    vi.mocked(gitSummaryFreshness).mockRejectedValue('vault-root-not-granted');
    const result = await readSummaryFreshness('/vault', ['domains/a', 'domains/b']);
    expect(result?.verdicts.size).toBe(0);
    expect([...(result?.unavailable ?? [])]).toEqual(['domains/a', 'domains/b']);
  });
});
