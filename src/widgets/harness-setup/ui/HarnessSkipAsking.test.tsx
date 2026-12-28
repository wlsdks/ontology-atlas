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
 * The payloads below have the shape `src-tauri/crates/agent-harness/src/harness_scopes/skip_asking/` returns; the Rust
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

beforeAll(async () => {
  report = await reportOf({
    '.claude/settings.json': JSON.stringify({ permissions: { deny: ['Read(./.env)'] } }),
  });
});

const MESSAGES = { en: enMessages, ko: koMessages, ja: jaMessages, zh: zhMessages } as const;

function Guardrails({ scopes, given }: { scopes: HarnessScopes | null; given: HarnessReport }) {
  const model = useHarnessSetupModel(given, scopes, null);
  return (
    <HarnessSectionView tab="guardrails" model={model} report={given} filter={null} scopes={scopes} renderDocument={() => null} onResetFilter={() => undefined} />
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

describe('Settings that skip asking', () => {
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
});
