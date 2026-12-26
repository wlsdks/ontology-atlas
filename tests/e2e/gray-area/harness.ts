import { expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { EvidenceRead, GrayAreaEvidenceInput, GrayAreaScopeInput, GrayAreaStandingInput, GrayAreaStop, ScopeRead } from '../../../src/features/gray-area/contract';
import { answeredEvidence } from '../../../src/features/gray-area/model/answered-evidence.fixture';
import type { GrayAreaLines, GrayAreaSnapshot } from '../../../src/features/gray-area/model/tauri-gray-area';
import { serveProjectSource } from '../../../scripts/design/look/project-source-program.mjs';
import { recordFakes } from '../../helpers/record-fakes';
import { fakeOperations } from '../fake-operations';
import { installLibraryWorkHarness, type LibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';
import { waitForAnimationsDone } from '../settle';
import evidence from './fixtures/evidence.json' with { type: 'json' };

const FIXTURE = join(process.cwd(), 'tests/e2e/gray-area/fixtures/vault');
export const CONNECTED_CODE = '/fixture/connected-code';

/** What changed in the fixture's code after its document. */
const CHANGE: GrayAreaLines = {
  kind: 'lines',
  isCut: false,
  parts: [{
    within: 'export function retryRequest(request: Request) {',
    lines: [
      { isAdded: false, text: '  return { canWrite: true, request };' },
      { isAdded: true, text: '  return { canWrite: canWrite(request), request };' },
    ],
  }],
};

export function folderFiles(directory: string, prefix = ''): Record<string, string> {
  return Object.fromEntries(readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory()
      ? Object.entries(folderFiles(path, `${prefix}${entry.name}/`))
      : [[prefix + entry.name, readFileSync(path, 'utf8')]];
  }));
}

/** What a spec turns on the check that answers the page. */
export interface GrayAreaBridge {
  /** False once the code or the folder moved on after the check read them. */
  current: boolean;
  /** Reads wait until this is false again. */
  held: boolean;
  /** What the next preview or read stops for, and what the next saved answer is refused with. */
  refusal: { preview?: GrayAreaStop; read?: GrayAreaStop; record?: unknown };
  /** Notes gone from the folder that the watcher has not told the page of. */
  vanished: string[];
  change: GrayAreaLines;
  calls: { command: string; args: unknown }[];
}
type GrayAreaWindow = Window & { __gray: GrayAreaBridge };

export const setGrayArea = (page: Page, next: Partial<Omit<GrayAreaBridge, 'calls'>>) =>
  page.evaluate((value) => { Object.assign((window as unknown as GrayAreaWindow).__gray, value); }, next);
export const grayAreaCalls = (page: Page, command: string) =>
  page.evaluate((name) => (window as unknown as GrayAreaWindow).__gray.calls.filter((call) => call.command === name).length, command);

type Runtimes = NonNullable<Parameters<typeof installLibraryWorkHarness>[1]>;
export interface GrayAreaHarnessOptions extends Pick<Runtimes, 'runtimeIds' | 'localTurn' | 'listsConversations'> {
  locale?: 'en' | 'ko';
  /** The concept whose panel stands open; `null` opens the map alone. */
  concept?: string | null;
  files?: Record<string, string>;
  snapshot?: GrayAreaSnapshot;
  change?: GrayAreaLines;
  sourcePath?: string;
  /** The Git repository around the folder. With one, the check reads the code folder the record names. */
  repository?: string;
}

/**
 * The installed app over a faked folder and a faked check. The check answers as the app's own does:
 * it reads the documents that stand in the folder now, leaves out a change a person's review
 * answered, and holds no longer once a document changed after it was read.
 */
export async function installGrayAreaHarness(page: Page, options: GrayAreaHarnessOptions = {}): Promise<LibraryWorkHarness> {
  const { locale = 'en', concept = 'elements/retry-dispatch', files = folderFiles(FIXTURE), snapshot = evidence as unknown as GrayAreaSnapshot, change = CHANGE, sourcePath = CONNECTED_CODE, repository = null, ...runtimes } = options;
  const work = await installLibraryWorkHarness(page, { files, writesNow: true, ...runtimes });
  const answered = answeredEvidence(snapshot) as Extract<EvidenceRead, { kind: 'read' }>;
  await page.addInitScript(({ evidence, change, sourcePath, repository }) => {
    type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
    const host = window as unknown as {
      __TAURI_INTERNALS__?: { invoke: Invoke };
      __gray: GrayAreaBridge;
      __atlasLibraryWorkHarness?: { snapshot(): { files: Record<string, string>; writes: { relativePath: string }[] } };
    };
    const COLLECTIONS = '.ontology-atlas/library-collections.json';
    const ANALYSES = '.ontology-atlas/analyses';
    const gray: GrayAreaBridge = { current: true, held: false, refusal: {}, vanished: [], change, calls: [] };
    host.__gray = gray;
    const documents = () => {
      const all = host.__atlasLibraryWorkHarness?.snapshot().files ?? {};
      return Object.fromEntries(Object.entries(all).filter(([path]) => path.endsWith('.md') && !path.startsWith('.') && !gray.vanished.includes(path)));
    };
    /** Tells two states of the folder apart, an undone one too: a note written back is a new file. */
    const digestOf = (standing: Record<string, string>) => {
      const written = (host.__atlasLibraryWorkHarness?.snapshot().writes ?? []).filter(({ relativePath }) => relativePath in standing).length;
      let hash = 5381;
      for (const letter of JSON.stringify([standing, written])) hash = (hash * 33 + letter.codePointAt(0)!) % 4_294_967_291;
      return `sha256:${hash}`;
    };
    let read = 0;
    const release = async () => { while (gray.held) await new Promise((resolve) => setTimeout(resolve, 20)); };
    // `never`, as each answer names the input of its own command.
    const answers: Record<string, (args: never) => Promise<unknown>> = {
      async gray_area_scope({ projectSlug }: GrayAreaScopeInput): Promise<ScopeRead> {
        if (gray.refusal.preview) return { kind: 'stopped', why: gray.refusal.preview };
        const { sourceId, bindingDigest } = evidence.basis;
        const ready = (path: string) => ({ kind: 'ready', sourcePath: path, sourceId, bindingDigest, maxFiles: 2000 }) as const;
        if (!repository) return ready(sourcePath);
        const record = JSON.parse(host.__atlasLibraryWorkHarness?.snapshot().files['.ontology-atlas/project-sources.json'] ?? '{"bindings":[]}') as { bindings: { projectSlug: string; rootPath: string }[] };
        const bound = record.bindings.filter((binding) => binding.projectSlug === projectSlug);
        if (bound.length !== 1) return { kind: 'stopped', why: bound.length ? 'binding-ambiguous' : 'binding-missing' };
        return ready(bound[0]!.rootPath);
      },
      async inspect_project_source() {
        if (!repository) return null;
        return { rootPath: repository, sourceId: evidence.basis.sourceId, kind: 'git', revision: 'a'.repeat(40), fingerprint: 'b'.repeat(64), dirty: false, truncated: false, files: ['src/coupon.ts'] };
      },
      async gray_area_evidence({ selectedUids }: GrayAreaEvidenceInput): Promise<EvidenceRead> {
        const standing = documents();
        await release();
        const stopped = (why: GrayAreaStop): EvidenceRead => ({ kind: 'stopped', why, leftOut: [] });
        if (gray.refusal.read) return stopped(gray.refusal.read);
        const nodes = evidence.nodes.filter((node) => `${node.slug}.md` in standing);
        if (selectedUids.some((uid) => !Object.values(standing).some((text) => text.includes(uid)))) return stopped('scope-invalid');
        const has = (slug: string) => nodes.some((node) => node.slug === slug);
        read += 1;
        return { kind: 'read', evidence: {
          ...evidence, snapshotId: `${evidence.snapshotId}-${read}`, measuredAt: new Date().toISOString(), nodes,
          basis: { ...evidence.basis, selectedUids, bodyDigest: digestOf(standing) },
          drift: evidence.drift.filter((row) => has(row.slug) && !/^reviewed_at:/m.test(standing[`${row.slug}.md`]!)),
          recordedReads: evidence.recordedReads.filter((row) => has(row.slug)),
        } };
      },
      async gray_area_standing({ basis }: GrayAreaStandingInput) {
        return gray.current && basis.bodyDigest === digestOf(documents());
      },
      // The app writes these itself, beside the notes and outside the page's checked saves.
      async append_analysis_record({ fileName, content }: Record<string, unknown>) {
        if (gray.refusal.record) throw gray.refusal.record;
        await host.__TAURI_INTERNALS__!.invoke('write_vault_text_file', { relativePath: `${ANALYSES}/${String(fileName)}`, content, over: 'uncheckedAppRecord' });
        return { fileName, created: true };
      },
      async write_library_collections({ content }: Record<string, unknown>) {
        await host.__TAURI_INTERNALS__!.invoke('write_vault_text_file', { relativePath: COLLECTIONS, content, over: 'uncheckedAppRecord' });
        return true;
      },
    };
    const wrap = (internals: { invoke: Invoke }) => {
      const { invoke } = internals;
      internals.invoke = (command, args = {}) => {
        const answer = answers[command];
        if (!answer) return invoke(command, args);
        gray.calls.push({ command, args });
        return answer(args as never);
      };
      return internals;
    };
    let internals = host.__TAURI_INTERNALS__;
    if (internals) internals = wrap(internals);
    Object.defineProperty(host, '__TAURI_INTERNALS__', { configurable: true, get: () => internals, set: (value) => { internals = wrap(value); } });
  }, { evidence: answered.evidence, change, sourcePath, repository });
  if (repository) await serveProjectSource(page);
  await fakeOperations(page, {
    vault_analyses: async (input) => {
      const { files: held } = await work.snapshot(page);
      return recordFakes((path) => held[path], () => Object.keys(held)).vault_analyses!(input);
    },
    gray_area_change: (input) => page.evaluate(async (args) => {
      const { __gray: gray } = window as unknown as GrayAreaWindow;
      gray.calls.push({ command: 'gray_area_change', args });
      while (gray.held) await new Promise((resolve) => setTimeout(resolve, 20));
      return gray.change;
    }, input),
  });
  await openFolderFromFirstRun(page, locale);
  if (concept === null) return work;
  await page.goto(`/${locale}/topology/?p=${concept}&guides=off&e2e=1`);
  await expect(page.getByTestId('map-detail-panel')).toBeVisible();
  return work;
}

export const grayAreaPanel = (page: Page) => page.getByTestId('gray-area-inspector');

/** Opens the check from the concept's own menu, up to its first step. */
export async function openGrayAreaPreview(page: Page) {
  await page.getByTestId('map-detail-panel-more-menu-trigger').click();
  await page.getByTestId('map-detail-panel-action-gray-area').click();
  await expect(page.getByTestId('gray-area-scope-preview')).toBeVisible();
}

/** Runs the check and waits for its list. */
export async function checkGrayArea(page: Page) {
  await openGrayAreaPreview(page);
  await page.getByTestId('gray-area-scope-preview').getByRole('button').click();
  await expect(page.getByTestId('gray-area-evidence')).toBeVisible();
  await waitForAnimationsDone(grayAreaPanel(page));
}

/** Opens the page of the concept's changed code. */
export async function openChangedPage(page: Page) {
  await page.getByTestId('gray-area-changed-source').first().click();
  await expect(page.getByTestId('gray-area-changed-code')).toBeVisible();
}

/** Saves the named concepts as a set through the map's own list, and leaves it chosen on the map. */
export async function chooseConceptSet(page: Page, words: { name: string; nameLabel: string; save: string }, members: readonly string[]) {
  await page.getByTestId('topology-view-3d').click();
  await page.getByTestId('saved-constellations-open').click();
  await page.getByTestId('saved-constellations-create').click();
  await page.getByLabel(words.nameLabel).fill(words.name);
  for (const member of members) await page.getByTestId('constellation-member-picker').getByRole('checkbox', { name: member }).check({ force: true });
  await page.getByRole('button', { name: words.save, exact: true }).click();
  const chip = page.getByTestId('saved-constellation-active');
  const row = page.getByTestId('saved-constellations-list').getByRole('button', { name: words.name });
  await expect(chip.or(row).first()).toBeVisible();
  if (!(await chip.isVisible())) await row.first().click();
  await expect(chip).toBeVisible();
}
