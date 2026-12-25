import type { ReactNode } from 'react';
import { act, cleanup, renderHook, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it } from 'vitest';

import { documentDraftScope, holdEditorText } from '@/entities/docs-vault';
import { VaultConflictError } from '@/entities/vault-session';
import { pressNewestUndo, ToastProvider } from '@/shared/ui';

import messages from '../../../../messages/ko.json';
import { newCase, newWork } from './job-work';
import { TeachFolder, type TeachCalls } from './teach-folder';
import { useJobActs, type JobFiles } from './use-job-acts';

const words = messages.teachAi;
const PATH = 'organization/rules/quotes.md';
const Around = ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={messages}><ToastProvider>{children}</ToastProvider></IntlProvider>;

let shops = 0;
/** One job in a folder whose files are a map: a write over another text than was read is refused. */
async function shop(text = 'old name') {
  shops += 1;
  const disk = new Map([[PATH, text]]);
  let answers = Promise.resolve();
  const over = (path: string, seen: string) => {
    if (disk.get(path) !== seen) throw new VaultConflictError(path, 1, 2);
  };
  const files: JobFiles = {
    look: async (path) => ({ text: disk.get(path)! }),
    replace: async (path, next, seen) => { over(path, seen); disk.set(path, next); },
    remove: async (path, seen) => { over(path, seen); disk.delete(path); await answers; },
    restore: async (path, back) => { if (disk.has(path)) throw new Error('exists'); disk.set(path, back); },
    isAsLeft: async (path, left) => (disk.get(path) ?? null) === left,
  };
  const ok = <Value,>(value: Value) => Promise.resolve({ kind: 'ok' as const, value });
  const calls = {
    jobs: () => ok({ jobs: [...disk.keys()].map((jobPath) => ({ jobPath, name: disk.get(jobPath)!, lastDay: null, work: null })), notRead: [] }),
    job: (_: string, jobPath: string) => ok({ jobPath, name: disk.get(jobPath)!, rules: [], notRead: [] }),
    linked: (_: string, path: string, work: string | null) => ok({ before: disk.get(path)!, after: `${disk.get(path)!} | ${work}` }),
    renamed: (_: string, path: string, name: string) => ok({ name, before: disk.get(path)!, after: name }),
  } as unknown as TeachCalls;
  const folder = new TeachFolder(`/shop-${shops}`, calls);
  await folder.arrive();
  const { result } = renderHook(() => useJobActs(folder, files), { wrapper: Around });
  const id = folder.get().open!;
  return { disk, folder, result, id, calls, answerAfter: (wait: Promise<void>) => { answers = wait; } };
}
const undoLast = async ({ result }: Awaited<ReturnType<typeof shop>>) => act(async () => void await result.current.undo(result.current.last!));

afterEach(cleanup);

it('gives a job another name and its old one back, byte for byte', async () => {
  const set = await shop();
  await act(async () => expect(await set.result.current.rename(set.id, 'new name')).toBeNull());
  expect(set.disk.get(PATH)).toBe('new name');
  expect(set.folder.work(set.id)!.name).toBe('new name');
  expect(set.result.current.removed).toBeNull();
  // The key takes back what was done last on this page.
  await act(async () => expect(pressNewestUndo()).toBe(true));
  expect(set.disk.get(PATH)).toBe('old name');
  expect(set.folder.work(set.id)!.name).toBe('old name');
  expect(set.result.current.last).toBeNull();
});

it('says which work a job is and takes it back, byte for byte, but not over what came since', async () => {
  const set = await shop('\uFEFFold name\r\n');
  const work = { path: 'organization/work/quotes', title: 'Quotes for shops' };
  await act(async () => expect(await set.result.current.link(set.id, work)).toBeNull());
  expect(set.disk.get(PATH)).toBe(`\uFEFFold name\r\n | ${work.path}`);
  expect(set.folder.work(set.id)!.work).toEqual(work);
  await undoLast(set);
  expect(set.disk.get(PATH)).toBe('\uFEFFold name\r\n');
  expect(set.folder.work(set.id)!.work).toBeNull();

  await act(async () => void await set.result.current.link(set.id, work));
  set.disk.set(PATH, 'a teammate wrote');
  await undoLast(set);
  expect(set.disk.get(PATH)).toBe('a teammate wrote');
  expect(set.folder.work(set.id)!.work).toEqual(work);
});

it('puts the typed words back that a work replaced, with the work they were about and the offer', async () => {
  const set = await shop();
  const said = messages.teachAi.undo;
  const beans = { path: 'organization/work/beans', title: '원두 주문', text: '원두 주문\n도착: 금요일\n', leftOut: null };
  const groups = { ...beans, path: 'organization/work/groups', title: '단체 주문', text: '단체 주문' };
  set.folder.bringWork('one', beans);
  set.folder.typeFirst(`${beans.text}화요일에 넣는`);
  set.folder.bringWork('two', groups);
  const typed = set.folder.get().first;
  expect(typed).toMatchObject({ work: beans, offered: groups });
  act(() => set.result.current.fillFirst());
  expect(set.folder.get().first).toMatchObject({ text: groups.text, work: groups, offered: null });
  expect(await screen.findByText(said.replaced.replace('{work}', groups.title))).toBeTruthy();
  await act(async () => expect(pressNewestUndo()).toBe(true));
  expect(set.folder.get().first).toEqual(typed);
  expect(set.result.current.last).toBeNull();

  // Undone from the job behind it, after more was typed: neither text is lost.
  act(() => set.result.current.fillFirst());
  set.folder.typeFirst('단체 주문은 전화로');
  await act(async () => set.folder.open(set.id));
  await undoLast(set);
  expect(set.folder.get()).toMatchObject({ adding: true, first: typed });
  await undoLast(set);
  expect(set.folder.get().first).toMatchObject({ text: '단체 주문은 전화로', work: groups });
});

it('removes a job with its file, and Undo brings both back', async () => {
  const set = await shop('\uFEFFold name\r\n');
  await act(async () => expect(await set.result.current.remove(set.id, set.result.current.lookAt(set.id))).toBeNull());
  expect(set.disk.size).toBe(0);
  expect(set.folder.get().works).toEqual([]);
  expect(set.result.current.removed).toBe('\uFEFFold name\r\n');
  await undoLast(set);
  expect(set.disk.get(PATH)).toBe('\uFEFFold name\r\n');
  expect(set.folder.get().open).toBe(set.id);
  expect(set.result.current.removed).toBeNull();
});

it('removes nothing that was written since it asked, or that is typed on in the editor', async () => {
  const set = await shop();
  const seen = set.result.current.lookAt(set.id);
  await seen;
  set.disk.set(PATH, 'a teammate wrote');
  await act(async () => expect(await set.result.current.remove(set.id, seen)).toBe(words.remove.changed));
  expect(set.disk.get(PATH)).toBe('a teammate wrote');

  const release = holdEditorText(documentDraftScope(set.folder.rootPath), PATH.replace('.md', ''));
  await act(async () => expect(await set.result.current.remove(set.id, set.result.current.lookAt(set.id))).toBe(words.remove.unsaved));
  release();
  set.folder.update(set.id, (work) => ({ ...work, file: 'unreadable' }));
  await act(async () => expect(await set.result.current.remove(set.id, null)).toBe(words.remove.changed));
  expect(set.disk.size).toBe(1);
  expect(set.folder.work(set.id)).not.toBeNull();
  expect(set.result.current.last).toBeNull();
});

it('writes over nothing that came since when it is undone, and offers that Undo no more', async () => {
  const set = await shop();
  await act(async () => void await set.result.current.remove(set.id, set.result.current.lookAt(set.id)));
  set.disk.set(PATH, 'made anew');
  await undoLast(set);
  expect(set.disk.get(PATH)).toBe('made anew');
  expect(await screen.findByText(words.undo.changedSince)).toBeTruthy();
  expect(set.result.current.last).toBeNull();
});

it('owes the Undo of a deleted file also when a list read meanwhile dropped the job', async () => {
  const set = await shop();
  set.disk.set('organization/rules/b.md', 'other');
  await set.folder.reread();
  let answer = () => {};
  set.answerAfter(new Promise((resolve) => { answer = resolve; }));
  const removing = set.result.current.remove(set.id, set.result.current.lookAt(set.id));
  await waitFor(() => expect(set.disk.has(PATH)).toBe(false));
  await set.folder.open(set.folder.get().works!.find(({ id }) => id !== set.id)!.id);
  await set.folder.reread();
  expect(set.folder.work(set.id)).toBeNull();
  await act(async () => { answer(); expect(await removing).toBeNull(); });
  await undoLast(set);
  expect(set.disk.get(PATH)).toBe('old name');
  expect(set.folder.get().open).toBe(set.id);
});

it('brings back the results of a job whose very file somebody else brought back first', async () => {
  const set = await shop();
  set.folder.update(set.id, (work) => ({ ...work, field: 'half typed', cases: [newCase(1, 'x')] }));
  await act(async () => void await set.result.current.remove(set.id, set.result.current.lookAt(set.id)));
  set.disk.set(PATH, 'old name');
  await set.folder.reread();
  await undoLast(set);
  expect(set.folder.get().works).toHaveLength(1);
  expect(set.folder.work(set.id)).toMatchObject({ field: 'half typed', cases: [{ text: 'x' }] });
});

it('removes a job only once what is being kept in it is kept, and then not over a file nobody was asked about', async () => {
  const set = await shop();
  const work = newWork('new', 'Refunds', null);
  await act(async () => void await set.folder.putBack({ work: { ...work, sentence: 'Answer refunds' }, at: 0 }));
  let land = () => {};
  set.calls.keep = async (_, { job }) => {
    await new Promise<void>((resolve) => { land = resolve; });
    set.disk.set('organization/rules/r.md', 'Refunds');
    return { jobPath: 'organization/rules/r.md', name: job.kind === 'new' ? job.name : '', number: 1, receipt: { created: [], changed: [] } };
  };
  const keeping = set.folder.keep('new', { kind: 'sentence' }, { decidedBy: 'Owner', typedBy: 'Owner' });
  await waitFor(() => expect(land.length).toBe(0));
  const removing = set.result.current.remove('new', set.result.current.lookAt('new'));
  await act(async () => { await Promise.resolve(); land(); await keeping; expect(await removing).toBe(words.remove.changed); });
  expect(set.disk.has('organization/rules/r.md')).toBe(true);
  expect(set.folder.work('new')).toMatchObject({ file: 'there' });
});

it('changes no file for a job nothing is kept of', async () => {
  const set = await shop();
  await act(async () => void await set.result.current.rename(set.id, 'b'));
  const work = newWork('new', 'Refunds', null);
  await act(async () => void await set.folder.putBack({ work, at: 0 }));
  const files = new Map(set.disk);
  await act(async () => expect(await set.result.current.rename('new', 'Letters')).toBeNull());
  await act(async () => expect(await set.result.current.remove('new', set.result.current.lookAt('new'))).toBeNull());
  await undoLast(set);
  expect(set.folder.work('new')!.name).toBe('Letters');
  expect(set.disk).toEqual(files);
});
