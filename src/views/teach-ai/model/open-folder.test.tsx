import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { TeachFolderFollower } from './folder-follower';
import { teachFolderAt } from './open-folder';

const ran = vi.hoisted(() => ({ talk: vi.fn(async (..._asked: unknown[]) => undefined) }));
vi.mock('@/features/acp-session', () => ({ runQuietTalk: ran.talk }));
const vault = vi.hoisted(() => ({ handle: null as string | null }));
const undone = vi.hoisted(() => vi.fn());

vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => vault }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({ getTauriVaultRootPath: (handle: string) => handle }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', () => ({ nativeOrganizationUndoHandWrite: undone }));
vi.mock('@/shared/lib/organization/taught-jobs', () => {
  const ok = (value: unknown) => Promise.resolve({ kind: 'ok', value });
  const rules = (jobPath: string) => ({ jobPath, name: jobPath, rules: [], notRead: [] });
  return {
    firstJobRequest: () => ok({ prompt: 'Make cases up', run: 'r' }),
    jobCasesRequest: vi.fn(),
    readJobAnswer: vi.fn(),
    taughtJobs: () => ok({ jobs: ['Quotes', 'Mail'].map((name) => ({ jobPath: name, name, lastDay: null })), notRead: [] }),
    jobRenamed: () => ok({ name: '', before: '', after: '' }),
    jobLinked: () => ok({ before: '', after: '' }),
    taughtJob: (_: string, jobPath: string) => ok(rules(jobPath)),
    keepJobAnswer: async (_: string, { job }: { job: { jobPath: string } }) => ({ jobPath: job.jobPath, name: job.jobPath, number: 2, receipt: { created: [], changed: [] } }),
  };
});

afterEach(cleanup);

it('keeps the work of a folder while another is open, and an Undo there stays with its job', async () => {
  const { rerender } = render(<TeachFolderFollower />);
  const open = (rootPath: string) => {
    vault.handle = rootPath;
    rerender(<TeachFolderFollower />);
    return teachFolderAt(rootPath);
  };
  const shop = open('/shop');
  await shop.arrive();
  const job = shop.get().works!.find(({ name }) => name === 'Quotes')!;
  shop.typeFirst('Write letters');
  const kept = await shop.keep(job.id, { kind: 'wrong', caseId: 1, about: 'seen', words: 'No greeting' }, { decidedBy: 'Owner', typedBy: 'Owner' });
  shop.update(job.id, (now) => ({ ...now, field: 'a letter' }));

  const other = open('/other');
  await other.arrive();
  const theirs = other.get();

  const back = open('/shop');
  await back.arrive();
  expect(back.get().first.text).toBe('Write letters');
  expect(back.work(job.id)).toMatchObject({ name: 'Quotes', field: 'a letter' });
  await back.undo(kept!);
  expect(undone).toHaveBeenCalledWith('/shop', kept!.receipt);
  expect(back.get().works!.map(({ drafts }) => Object.values(drafts))).toEqual(back.get().works!.map(({ id }) => (id === job.id ? ['No greeting'] : [])));
  expect(other.get()).toBe(theirs);
});

it('asks Claude Code in a terminal', async () => {
  const shop = teachFolderAt('/runs');
  await shop.arrive();
  shop.handTo('claude-acp');
  shop.typeFirst('Write letters');
  void shop.begin();
  await vi.waitFor(() => expect(ran.talk).toHaveBeenCalledOnce());
  expect(ran.talk.mock.calls[0]![0]).toMatchObject({ folder: '/runs', prompt: 'Make cases up' });
});
