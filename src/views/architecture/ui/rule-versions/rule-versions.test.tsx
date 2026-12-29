import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { FolderRules, SavedRules } from '@/shared/contract/new-tasks';
import { useSavedRules } from '@/shared/lib/started-work/saved-rules';
import { twoVersions } from '@/shared/lib/started-work/started-work.fixture';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { rulesOnDisk, type RulesOnDisk } from '@/tests/helpers/saved-rules-on-disk';

import en from '../../../../../messages/en.json';
import { RuleVersionsView } from './RuleVersionsView';
import { SaveRules } from './SaveRules';

const native = vi.hoisted(() => ({ invoke: (() => undefined) as (command: string, input: unknown) => unknown }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, Channel: class { onmessage = () => undefined; }, invoke: (command: string, input: unknown) => native.invoke(command, input) }));

const PROJECT = '/code/shop';
const said = en.ruleVersions;
const readOnly = <Code extends string>(code: Code) => ({ refused: { code, class: 'not-now', retry: { kind: 'ask' } } as const });

const [newest, oldest] = twoVersions.versions;
let disk: RulesOnDisk;
const answer = (instead: Partial<RulesOnDisk['fakes']> = {}) => { native.invoke = invokeOf({ ...disk.fakes, ...instead }); };
const change = (patch: Partial<SavedRules>) => { disk.rules = { ...disk.rules, ...patch }; };

beforeEach(() => {
  disk = rulesOnDisk(twoVersions);
  answer();
});
afterEach(cleanup);

function Harness({ view }: { view: 'save' | 'versions' }) {
  const rules = useSavedRules(PROJECT);
  if (!rules) return null;
  return view === 'save' ? <SaveRules project={PROJECT} rules={rules} /> : <RuleVersionsView project={PROJECT} rules={rules} />;
}
const draw = (view: 'save' | 'versions') => render(<IntlProvider locale="en" messages={en} timeZone="UTC"><Harness view={view} /></IntlProvider>);
const rowOf = (model: string) => document.querySelector<HTMLElement>(`[data-model="${model}"]`)!;
const versionRow = (number: number) => document.querySelector<HTMLElement>(`[data-version="${number}"]`);

it('saves the rules once, and then says which version they are the same as', async () => {
  draw('save');
  fireEvent.click(await screen.findByRole('button', { name: 'Save rules as v3' }));
  expect(await screen.findByTestId('harness-rules-same')).toHaveTextContent('Same as rules v3');
  expect(screen.queryByTestId('harness-rules-save')).toBeNull();
});

it('offers nothing where the folder has no rule file', async () => {
  change({ folder: { kind: 'nothing' } });
  const { container } = draw('save');
  await waitFor(() => expect(disk.reads).toBeGreaterThan(0));
  expect(container).toBeEmptyDOMElement();
});

it.each<[FolderRules, string]>([
  [{ kind: 'not-readable', file: 'CLAUDE.md', line: 12, why: 'leads-outside' }, 'CLAUDE.md, line 12 leads out of the project'],
  [{ kind: 'not-readable', file: '.claude/rules/a.md', line: null, why: 'names-a-secret' }, '.claude/rules/a.md brings in a secret file'],
  [{ kind: 'new' }, said.saveFailed],
])('says after a press that saved nothing why (%o)', async (folder, says) => {
  change({ folder });
  answer({ rule_version_save: { offer: () => ({ shown: null }), press: () => readOnly('rule-version-save-not-saved') } });
  draw('save');
  const button = await screen.findByTestId('harness-rules-save');
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent(says);
});

it('puts a model back one step for each press, and past the oldest version on the rules of the folder', async () => {
  draw('versions');
  fireEvent.click(await screen.findByRole('button', { name: 'Back to v1 for Opus' }), { detail: 1 });
  await waitFor(() => expect(within(rowOf('opus')).getByRole('combobox')).toHaveTextContent('Rules v1'));
  expect(disk.taken).toEqual([['opus', { kind: 'version', number: 1 }]]);
  const further = within(rowOf('opus')).getByRole('button', { name: "Back to my folder's rules for Opus" });
  await waitFor(() => expect(further).toBeEnabled());
  fireEvent.click(further, { detail: 2 });
  expect(disk.taken, 'the second half of a double click').toHaveLength(1);
  fireEvent.click(further, { detail: 1 });
  await waitFor(() => expect(within(rowOf('opus')).getByRole('combobox')).toHaveTextContent(said.folder));
  expect(within(rowOf('opus')).queryByTestId('rule-versions-back'), 'nothing is before them').toBeNull();
  expect(within(rowOf('sonnet')).getByRole('combobox')).toHaveTextContent(said.folder);
});

it('says so where a model could not be changed, and shows what still holds', async () => {
  answer({ rule_version_use: { offer: () => ({ shown: null }), press: () => readOnly('rule-version-use-not-saved') } });
  draw('versions');
  fireEvent.click(await screen.findByTestId('rule-versions-back'));
  expect(await within(rowOf('opus')).findByRole('alert')).toHaveTextContent(said.notSet);
  expect(within(rowOf('opus')).getByRole('combobox')).toHaveTextContent('Rules v2');
});

it('deletes only a version nobody uses, after a question that names it', async () => {
  change({ versions: [{ ...newest!, number: 3, usualOf: [], inUseBy: 'Fix the coupon' }, newest!, oldest!] });
  draw('versions');
  await waitFor(() => expect(versionRow(3)).not.toBeNull());
  expect(within(versionRow(3)!).queryByTestId('rule-versions-delete'), 'a task is on it').toBeNull();
  expect(versionRow(3)).toHaveTextContent('Fix the coupon');
  expect(within(versionRow(2)!).queryByTestId('rule-versions-delete'), 'the usual one of Opus').toBeNull();
  fireEvent.click(within(versionRow(1)!).getByTestId('rule-versions-delete'));
  const question = await screen.findByRole('alertdialog', { name: 'Delete rules v1' });
  expect(versionRow(1)).not.toBeNull();
  fireEvent.click(within(question).getByRole('button', { name: said.delete.press }));
  await waitFor(() => expect(versionRow(1)).toBeNull());
});

it('goes back past a damaged version, and lets it be deleted but not picked', async () => {
  change({ versions: [{ ...newest!, number: 3 }, { ...newest!, usualOf: [], canBeRead: false }, oldest!] });
  draw('versions');
  expect(await screen.findByRole('button', { name: 'Back to v1 for Opus' })).toBeVisible();
  expect(versionRow(2)).toHaveTextContent(said.damaged);
  expect(within(versionRow(2)!).getByTestId('rule-versions-delete')).toBeVisible();
  fireEvent.click(within(rowOf('haiku')).getByRole('combobox'));
  expect(await screen.findByRole('option', { name: new RegExp(said.damaged) })).toHaveAttribute('aria-disabled', 'true');
});

it('lists the versions alone where a task can start with none', async () => {
  change({ canBeUsedHere: false });
  draw('versions');
  await waitFor(() => expect(versionRow(2)).not.toBeNull());
  expect(rowOf('opus')).toBeNull();
});
