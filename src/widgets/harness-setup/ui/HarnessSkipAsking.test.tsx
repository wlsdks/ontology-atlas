import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../messages/en.json';
import jaMessages from '../../../../messages/ja.json';
import koMessages from '../../../../messages/ko.json';
import zhMessages from '../../../../messages/zh.json';
import type { HarnessReport } from '@/entities/agent-files';
import type {
  HarnessScopes,
  ScopeFile,
  SkipAsking,
  SkipFileLine,
  SkipFolderAnswer,
  SkipRow,
  SkipRowKey,
} from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import { HarnessSectionView } from './HarnessSectionView';
import { useHarnessSetupModel } from './use-harness-setup-model';

import { reportOf } from '../../../../tests/helpers/agent-file-scan-program';

/*
 * The payloads below have the shape `src-tauri/src/harness_scopes/skip_asking/` returns; the Rust
 * tests own what each rule resolves to. These tests hold what the group draws for it.
 */

const HOME = '/Users/me';
const PROFILE = `${HOME}/Library/Application Support/orca/claude-profiles/work/home`;

function file(id: string, scope: ScopeFile['scope'], path: string, extra: Partial<ScopeFile> = {}): ScopeFile {
  return {
    id, tool: 'claude-code', scope, path, realPath: path, picked: false, status: 'read', failure: null, bytes: 2, modifiedMs: Date.UTC(2026, 11, 20),
    hooks: [], hooksTruncated: 0, unknownEvents: 0, disableAllHooks: null, allowManagedHooksOnly: null, permissionCounts: null, ...extra,
  };
}

const BASE_FILES: ScopeFile[] = [
  file('claude-project', 'project', '/repo/.claude/settings.json', { status: 'missing', bytes: null, modifiedMs: null }),
  file('claude-local', 'local', '/repo/.claude/settings.local.json', { status: 'missing', bytes: null, modifiedMs: null }),
  file('claude-user', 'user', `${HOME}/.claude/settings.json`),
  file('claude-managed', 'managed', '/Library/Application Support/ClaudeCode/managed-settings.json', { status: 'missing', bytes: null, modifiedMs: null }),
];

const FIELDS: Record<SkipRowKey, string[]> = {
  mode: ['permissions.defaultMode', 'disableAutoMode', 'skipDangerousModePermissionPrompt'],
  sandbox: ['sandbox.autoAllowBashIfSandboxed', 'sandbox.enabled'],
  projectMcp: ['enableAllProjectMcpServers'],
  inbound: ['crossSessionInbound'],
};

const DEFAULTS: Record<SkipRowKey, Pick<SkipFolderAnswer, 'value' | 'skips'>> = {
  mode: { value: 'auto', skips: true },
  sandbox: { value: 'off', skips: false },
  projectMcp: { value: 'off', skips: false },
  inbound: { value: 'accept', skips: true },
};

function builtIn(key: SkipRowKey, folderId: string): SkipFolderAnswer {
  return {
    folderId, ...DEFAULTS[key], unset: true, unknown: null, unknownType: null, source: null,
    ...(key === 'mode' ? { bypassWarning: { skippedBy: null } } : {}),
  };
}

interface Plan {
  folders?: { id: string; path: string }[];
  answers?: Partial<Record<SkipRowKey, SkipFolderAnswer[]>>;
  lines?: Partial<Record<SkipRowKey, SkipFileLine[]>>;
  leftOut?: string[];
  homesNotRead?: number;
  files?: ScopeFile[];
}

function scopesOf(plan: Plan = {}): HarnessScopes {
  const folders = plan.folders ?? [{ id: 'claude-user', path: `${HOME}/.claude` }];
  const files = plan.files ?? BASE_FILES;
  const rows: SkipRow[] = (['mode', 'sandbox', 'projectMcp', 'inbound'] as const).map((key) => {
    const answers = plan.answers?.[key] ?? folders.map((folder) => builtIn(key, folder.id));
    const first = answers[0]!;
    const agree = answers.every(
      (answer) => answer.value === first.value && answer.unset === first.unset && answer.source?.scope === first.source?.scope,
    );
    return {
      key,
      fields: FIELDS[key],
      docs: 'https://code.claude.com/docs/en/settings-reference',
      order: key === 'inbound' ? ['managed', 'user'] : ['managed', 'local', 'project', 'user'],
      skips: answers.some((answer) => answer.skips),
      agree,
      folders: answers,
      files:
        plan.lines?.[key] ??
        [...['claude-managed', 'claude-local', 'claude-project'], ...folders.map((folder) => folder.id)].map((fileId) => ({
          fileId,
          values: FIELDS[key].map((field) => ({ field, literal: null, wrongType: null, unknown: null })),
          ignored: [],
        })),
      leftOut: plan.leftOut ?? [],
    };
  });
  const skipAsking: SkipAsking = {
    folders,
    homesNotRead: plan.homesNotRead ?? 0,
    count: rows.length,
    on: rows.filter((row) => row.skips).length,
    unresolved: rows.filter((row) => row.leftOut.length > 0).length,
    hooksOff: [],
    rulesReadOn: '2026-12-20',
    rows,
  };
  return {
    platform: 'macos',
    repository: '/repo',
    files,
    inlineHooks: [],
    worktree: { linked: false, unusedLocalFile: null },
    localFileGit: null,
    skipAsking,
  };
}

function inbound(value: string, folderId: string, source: { scope: ScopeFile['scope']; fileId: string } | null, skips: boolean): SkipFolderAnswer {
  return { folderId, value, unset: source === null, unknown: null, unknownType: null, source, skips };
}

let report: HarnessReport;
let emptyReport: HarnessReport;

beforeAll(async () => {
  report = await reportOf({
    '.claude/settings.json': JSON.stringify({ permissions: { deny: ['Read(./.env)'] } }),
  });
  emptyReport = await reportOf({ 'README.md': '# Shop\n' });
});

const MESSAGES = { en: enMessages, ko: koMessages, ja: jaMessages, zh: zhMessages } as const;

function Guardrails({ scopes, given }: { scopes: HarnessScopes | null; given: HarnessReport }) {
  const model = useHarnessSetupModel(given, scopes, null);
  return (
    <HarnessSectionView tab="guardrails" model={model} report={given} filter={null} scopes={scopes} onResetFilter={() => undefined} />
  );
}

function renderGuardrails(scopes: HarnessScopes | null, { locale = 'ko', given = report }: { locale?: keyof typeof MESSAGES; given?: HarnessReport } = {}) {
  const view = render(
    <IntlProvider locale={locale} messages={MESSAGES[locale]} timeZone="UTC">
      <Guardrails scopes={scopes} given={given} />
    </IntlProvider>,
  );
  const rerender = (next: HarnessScopes) =>
    view.rerender(
      <IntlProvider locale={locale} messages={MESSAGES[locale]} timeZone="UTC">
        <Guardrails scopes={next} given={given} />
      </IntlProvider>,
    );
  return { ...view, rerender };
}

const group = () => screen.getByTestId('harness-skip-asking');
const rowOf = (key: SkipRowKey) => group().querySelector<HTMLElement>(`[data-skip-row="${key}"]`)!;
const ko = koMessages.harnessSkipAsking;

describe('Settings that skip asking', () => {
  it('comes first on Guardrails and selects its first row on arrival', () => {
    renderGuardrails(scopesOf());
    const pane = screen.getByTestId('harness-section');
    const groups = [...pane.querySelectorAll('[data-harness-group]')].map((node) => node.getAttribute('data-harness-group'));
    expect(groups[0]).toBe('skipAsking');
    expect(rowOf('mode')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('harness-skip-detail')).toHaveAttribute('data-skip-detail', 'mode');
  });

  const FORBIDDEN: Record<keyof typeof MESSAGES, string[]> = {
    en: ['safe', 'all clear', 'nothing risky', 'no risk'],
    ko: ['\uC548\uC804', '\uC704\uD5D8 \uC5C6\uC74C', '\uBB38\uC81C \uC5C6\uC74C'],
    ja: ['\u5B89\u5168', '\u554F\u984C\u306A\u3057'],
    zh: ['\u5B89\u5168', '\u65E0\u98CE\u9669'],
  };

  for (const locale of ['en', 'ko', 'ja', 'zh'] as const) {
    it(`with every key unset reads 2 of 4, lists 4 rows and says nothing is safe (${locale})`, () => {
      const { unmount } = renderGuardrails(scopesOf(), { locale });
      const heading = MESSAGES[locale].harnessSkipAsking.heading.replace('{on}', '2').replace('{count}', '4');
      expect(group().querySelector('[data-skip-heading]')).toHaveTextContent(heading);
      expect(group().querySelectorAll('[role="option"]')).toHaveLength(4);
      for (const key of ['mode', 'sandbox', 'projectMcp', 'inbound'] as const) {
        expect(rowOf(key).querySelector('[data-skip-source]')).toHaveTextContent(MESSAGES[locale].harnessSkipAsking.builtIn);
      }
      const shown = `${group().textContent} ${screen.getByTestId('harness-skip-detail').textContent}`.toLowerCase();
      for (const word of FORBIDDEN[locale]) expect(shown).not.toContain(word);
      expect(group().querySelector('[data-skip-lead]')?.textContent).toBe(
        MESSAGES[locale].harnessSkipAsking.lead.replace('{count}', '4'),
      );
      unmount();
    });
  }

  it('reads every value and changes none: no input, toggle or edit control in the group or its inspector', () => {
    renderGuardrails(scopesOf());
    for (const key of ['mode', 'sandbox', 'projectMcp', 'inbound'] as const) {
      fireEvent.click(rowOf(key));
      const detail = screen.getByTestId('harness-skip-detail');
      for (const region of [group(), detail]) {
        expect(region.querySelectorAll('input, textarea, select, [contenteditable="true"]')).toHaveLength(0);
        expect(within(region).queryAllByRole('switch')).toHaveLength(0);
        expect(within(region).queryAllByRole('checkbox')).toHaveLength(0);
        expect(within(region).queryAllByRole('radio')).toHaveLength(0);
      }
      expect(group().querySelectorAll('button:not([role="option"])')).toHaveLength(0);
      const buttons = within(detail).queryAllByRole('button').map((button) => button.getAttribute('data-testid'));
      expect(buttons).toEqual(['harness-copy-path']);
    }
  });

  it('shows one value for folders that agree and lists every folder when they differ', () => {
    const folders = [
      { id: 'claude-user', path: `${HOME}/.claude` },
      { id: 'claude-home-1', path: PROFILE },
      { id: 'claude-home-2', path: `${HOME}/Library/Application Support/orca/claude-profiles/play/home` },
    ];
    const files = [
      ...BASE_FILES,
      file('claude-home-1', 'user', `${PROFILE}/settings.json`),
      file('claude-home-2', 'user', `${folders[2]!.path}/settings.json`),
    ];
    const user = (fileId: string) => ({ scope: 'user' as const, fileId });
    const { rerender } = renderGuardrails(
      scopesOf({ folders, files, answers: { inbound: folders.map((folder) => inbound('accept', folder.id, user(folder.id), true)) } }),
    );
    expect(rowOf('inbound').querySelector('[data-skip-source]')).toHaveTextContent('User · 설정 폴더 3개');
    expect(rowOf('inbound').querySelector('[data-skip-value]')).toHaveTextContent(ko.value.inbound.accept);

    rerender(
      scopesOf({
        folders,
        files,
        answers: {
          inbound: [
            inbound('accept', 'claude-user', user('claude-user'), true),
            inbound('accept', 'claude-home-1', user('claude-home-1'), true),
            inbound('hold', 'claude-home-2', user('claude-home-2'), false),
          ],
        },
      }),
    );
    expect(rowOf('inbound').querySelector('[data-skip-source]')).toHaveTextContent(ko.homes.differ);
    expect(rowOf('inbound')).toHaveAttribute('data-skips', 'true');
    fireEvent.click(rowOf('inbound'));
    const detail = screen.getByTestId('harness-skip-detail');
    expect(detail.querySelectorAll('[data-skip-home]')).toHaveLength(3);
    expect(detail).toHaveTextContent('설정 폴더 3개');
    expect(detail).toHaveTextContent(ko.homes.which);
    expect(detail).toHaveTextContent('~/Library/Application Support/orca/claude-profiles/play/home');
    expect(detail).toHaveTextContent(ko.value.inbound.hold);
  });

  it('copies a profile folder as it is on disk and shows it without bidirectional or format characters', async () => {
    const real = `${HOME}/Library/Application Support/orca/claude-profiles/a\u202Eemoh\u200B/home`;
    const shown = `${HOME}/Library/Application Support/orca/claude-profiles/aemoh/home`;
    const folders = [
      { id: 'claude-user', path: `${HOME}/.claude` },
      { id: 'claude-home-1', path: shown },
    ];
    const files = [
      ...BASE_FILES,
      file('claude-home-1', 'user', `${shown}/settings.json`, { realPath: `${real}/settings.json` }),
    ];
    const answers = { inbound: folders.map((folder) => inbound('hold', folder.id, { scope: 'user' as const, fileId: 'claude-home-1' }, false)) };
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      renderGuardrails(scopesOf({ folders, files, answers }));
      fireEvent.click(rowOf('inbound'));
      const detail = screen.getByTestId('harness-skip-detail');
      expect(detail).toHaveTextContent('claude-profiles/aemoh/home');
      for (const region of [group(), detail]) {
        expect(region.textContent).not.toMatch(/[\u202E\u200B]/);
      }
      fireEvent.click(within(detail).getByTestId('harness-copy-path'));
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(`${real}/settings.json`));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('offers no Copy path for a file whose path on disk holds a control character', () => {
    const folders = [
      { id: 'claude-user', path: `${HOME}/.claude` },
      { id: 'claude-home-1', path: PROFILE },
    ];
    const files = [...BASE_FILES, file('claude-home-1', 'user', `${PROFILE}/settings.json`, { realPath: null })];
    const answers = { inbound: folders.map((folder) => inbound('hold', folder.id, { scope: 'user' as const, fileId: 'claude-home-1' }, false)) };
    renderGuardrails(scopesOf({ folders, files, answers }));
    fireEvent.click(rowOf('inbound'));
    expect(within(screen.getByTestId('harness-skip-detail')).queryByTestId('harness-copy-path')).toBeNull();
  });

  it('names the terminal profiles past sixteen, and with ~/.claude alone says how to add another folder', () => {
    const { rerender } = renderGuardrails(scopesOf());
    expect(screen.getByTestId('harness-skip-detail').querySelector('[data-skip-only-default]')).toHaveTextContent(ko.homes.onlyDefault);
    rerender(scopesOf({ homesNotRead: 1 }));
    expect(screen.getByTestId('harness-skip-detail').querySelector('[data-skip-capped]')).toHaveTextContent(
      '터미널 프로필 1개는 읽지 않았어요. Atlas는 16개까지 읽어요.',
    );
  });

  it('says once under the lead which file a linked ~/.claude/settings.json left out, and marks each row briefly', () => {
    const files = BASE_FILES.map((entry) =>
      entry.id === 'claude-user' ? { ...entry, status: 'unreadable' as const, failure: 'link' as const, bytes: null } : entry,
    );
    renderGuardrails(scopesOf({ files, leftOut: ['claude-user'] }));
    const once = group().querySelector('[data-skip-unresolved]');
    expect(once).toHaveTextContent('4개는 빠진 값이 있을 수 있어요');
    expect(once).toHaveTextContent('~/.claude/settings.json');
    expect(once).toHaveTextContent(koMessages.harness.scopes.reason.link);
    for (const key of ['mode', 'sandbox', 'projectMcp', 'inbound'] as const) {
      expect(rowOf(key)).toHaveAttribute('data-skip-left-out', 'true');
      expect(rowOf(key).querySelector('[data-skip-source]')).toHaveTextContent(ko.incomplete);
      expect(rowOf(key)).not.toHaveTextContent('~/.claude/settings.json');
    }
  });

  it('after a broken User file is fixed and read again, the value returns', () => {
    const broken = BASE_FILES.map((entry) => (entry.id === 'claude-user' ? { ...entry, status: 'invalid' as const } : entry));
    const { rerender } = renderGuardrails(scopesOf({ files: broken, leftOut: ['claude-user'] }));
    expect(group().querySelector('[data-skip-unresolved]')).toHaveTextContent(koMessages.harness.scopes.reason.invalid);

    rerender(scopesOf({ answers: { inbound: [inbound('hold', 'claude-user', { scope: 'user', fileId: 'claude-user' }, false)] } }));
    expect(rowOf('inbound')).not.toHaveAttribute('data-skip-left-out');
    expect(group().querySelector('[data-skip-unresolved]')).toBeNull();
    expect(rowOf('inbound').querySelector('[data-skip-value]')).toHaveTextContent(ko.value.inbound.hold);
  });

  it('lists the delivered-by-default row by its first half and keeps the whole sentence for the inspector', () => {
    renderGuardrails(scopesOf());
    expect(rowOf('inbound').querySelector('[data-skip-value]')).toHaveTextContent(ko.unsetRow.inbound);
    expect(rowOf('inbound')).not.toHaveTextContent(ko.unset.inbound);
    fireEvent.click(rowOf('inbound'));
    expect(screen.getByTestId('harness-skip-detail')).toHaveTextContent(ko.unset.inbound);
  });

  it('dates each folder\'s deciding file when folders differ, and puts the effect right after what decides', () => {
    const folders = [
      { id: 'claude-user', path: `${HOME}/.claude` },
      { id: 'claude-home-1', path: PROFILE },
    ];
    const files = [
      ...BASE_FILES.map((entry) => (entry.id === 'claude-user' ? { ...entry, modifiedMs: Date.UTC(2026, 10, 2) } : entry)),
      file('claude-home-1', 'user', `${PROFILE}/settings.json`, { modifiedMs: Date.UTC(2026, 11, 19) }),
    ];
    renderGuardrails(
      scopesOf({
        folders,
        files,
        answers: {
          inbound: [
            inbound('hold', 'claude-user', { scope: 'user', fileId: 'claude-user' }, false),
            inbound('accept', 'claude-home-1', { scope: 'user', fileId: 'claude-home-1' }, true),
          ],
        },
      }),
      { locale: 'en' },
    );
    fireEvent.click(rowOf('inbound'));
    const detail = screen.getByTestId('harness-skip-detail');
    const dates = [...detail.querySelectorAll('[data-skip-home]')].map((home) => home.querySelector('[data-skip-changed]')?.textContent);
    expect(dates).toEqual(['Changed Nov 2, 2026', 'Changed Dec 19, 2026']);
    const labels = [...detail.querySelectorAll('dt')].map((label) => label.textContent);
    const en = enMessages.harnessSkipAsking.label;
    expect(labels.slice(0, 4)).toEqual([en.setting, en.decidedBy, en.effect, en.files]);
  });

  it('shows a wrong-typed value by its JSON type only, with what Claude Code does with it', () => {
    const values = (field: string, wrongType: SkipFileLine['values'][number]['wrongType'], unknown: SkipFileLine['values'][number]['unknown']) => [
      { field, literal: null, wrongType, unknown },
    ];
    renderGuardrails(
      scopesOf({
        answers: { inbound: [{ ...inbound('hold', 'claude-user', { scope: 'user', fileId: 'claude-user' }, false), unknownType: 'boolean' }] },
        lines: { inbound: [{ fileId: 'claude-user', values: values('crossSessionInbound', 'boolean', 'held'), ignored: [] }] },
      }),
      { locale: 'en' },
    );
    const en = enMessages.harnessSkipAsking;
    expect(rowOf('inbound').querySelector('[data-skip-value]')).toHaveTextContent(en.wrongType.held.replace('{type}', 'boolean'));
    fireEvent.click(rowOf('inbound'));
    const line = screen.getByTestId('harness-skip-detail').querySelector('[data-skip-file="claude-user"]')!;
    expect(line).toHaveTextContent('crossSessionInbound: (boolean)');
    expect(line.querySelector('[data-skip-unknown="held"]')).toHaveTextContent(en.wrongType.held.replace('{type}', 'boolean'));
  });

  it('stays above the empty lower groups, which say what still decides', () => {
    renderGuardrails(scopesOf(), { given: emptyReport });
    expect(group()).toBeInTheDocument();
    expect(screen.getByText(koMessages.harness.guardrails.empty.title)).toBeInTheDocument();
    expect(screen.getByTestId('harness-skip-detail')).toBeInTheDocument();
  });

  it('says it is reading until the first read answers', () => {
    render(
      <IntlProvider locale="ko" messages={koMessages}>
        <ReadingGuardrails />
      </IntlProvider>,
    );
    expect(screen.getByTestId('harness-skip-reading')).toHaveTextContent(ko.reading);
  });
});

function ReadingGuardrails() {
  const model = useHarnessSetupModel(report, null, null);
  return (
    <HarnessSectionView tab="guardrails" model={model} report={report} filter={null} scopes={null} scopesReading onResetFilter={() => undefined} />
  );
}
