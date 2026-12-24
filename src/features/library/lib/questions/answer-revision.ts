import { codedFailure } from '@/shared/lib/failures/failure-code';
import { readNoteText } from '@/shared/lib/vault-folder/native-vault/tauri-note-texts';
import { WIKI_CITATION_PATTERN } from '@/shared/lib/library/wiki-page-schema';
import { answerSlug, answerSummary, type AnswerPageResult } from './answer-page';
import { untrustedTextNotice } from '@/shared/lib/agent-request/untrusted-text';

export const SHA256 = /^[a-f0-9]{64}$/i;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export function isRetainedAnswerPath(path: string): boolean {
  return path.startsWith('wiki/answers/') && !/[\\\0]/.test(path)
    && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/**
 * Noncanonical requests cannot use aliases to inherit automatic write permission, and a saved answer
 * is one in any letter case, since a disk may open `Answers/` as `answers/`.
 */
export function automaticWikiWriteAllowed(path: string): boolean {
  return path.startsWith('wiki/') && path.endsWith('.md') && !/[\\\0]/.test(path)
    && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
    && !isRetainedAnswerPath(path.normalize('NFC').toUpperCase().toLowerCase());
}

function isAnswerReference(value: string): boolean {
  return isRetainedAnswerPath(value) && !value.endsWith('.md');
}

/** The source paths a page lists under `sources`. */
export function sourceList(frontmatter: Record<string, unknown>): string[] {
  return Array.isArray(frontmatter.sources)
    ? frontmatter.sources.filter((path): path is string => typeof path === 'string') : [];
}

function observationMap(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export interface AnswerObservation {
  state: 'changed' | 'missing' | 'new-sources' | 'rewritten' | 'unmeasured' | 'unchanged';
  changed: string[];
  missing: string[];
  unmeasured: string[];
  added: string[];
  /**
   * Sources whose bytes moved on from what this answer observed, and which the page has
   * since been written from anyway — its own `source_hash` records the current bytes.
   */
  rewritten: string[];
}

/** Byte observations describe change since an event, never what an answer read or proved. */
export function answerObservation(
  frontmatter: Record<string, unknown>,
  knownSources: ReadonlySet<string>,
  hashes: ReadonlyMap<string, string>,
): AnswerObservation {
  const before = observationMap(frontmatter.answer_source_observations);
  /* The page's own `source_hash` says what it was last written from, which the immutable observation cannot. */
  const written = observationMap(frontmatter.source_hash);
  const paths = sourceList(frontmatter);
  const changed: string[] = [], missing: string[] = [], unmeasured: string[] = [], rewritten: string[] = [];
  const scope = Array.isArray(frontmatter.answer_scope_sources) ? new Set(frontmatter.answer_scope_sources) : null;
  const added = scope ? [...knownSources].filter((path) => !scope.has(path)) : [];
  for (const path of paths) {
    const old = before[path], current = hashes.get(path);
    if (!knownSources.has(path)) missing.push(path);
    else if (typeof old !== 'string' || !SHA256.test(old) || !current || !SHA256.test(current)) unmeasured.push(path);
    else if (old.toLowerCase() === current.toLowerCase()) continue;
    else if (matchesCurrent(written[path], current)) rewritten.push(path);
    else changed.push(path);
  }
  const state = missing.length ? 'missing'
    : changed.length ? 'changed'
    : added.length ? 'new-sources'
    : unmeasured.length || !paths.length ? 'unmeasured'
    : rewritten.length ? 'rewritten'
    : 'unchanged';
  return { state, changed, missing, unmeasured, added, rewritten };
}

/** Does a page's own recorded hash for one source name the bytes on disk today? */
function matchesCurrent(recorded: unknown, current: string): boolean {
  return typeof recorded === 'string' && SHA256.test(recorded)
    && recorded.toLowerCase() === current.toLowerCase();
}

/** What a refresh refuses, from the page's own frontmatter, so the button and the refresh agree. */
export function answerHistoryUnreadable(slug: string, frontmatter: Record<string, unknown>): boolean {
  const question = typeof frontmatter.answer_question === 'string' ? frontmatter.answer_question : frontmatter.title;
  const thread = typeof frontmatter.answer_thread === 'string' ? frontmatter.answer_thread : slug;
  return typeof question !== 'string' || !question.trim() || !isRetainedAnswerPath(thread) || Boolean(frontmatter.kind);
}

export interface AnswerRevisionInput {
  question: string;
  previousSlug: string;
  thread: string;
  previousHash: string;
  response: string;
  writer: string;
  now: Date;
  observedAt: string;
  observations: ReadonlyMap<string, string>;
  knownSources: readonly string[];
  filingId?: string;
  /** The page's last line, which links the answer before it, in the reader's language. */
  previousAnswerLine: (link: string) => string;
}

/**
 * Preserve the proposed section meanings; citation presence never reclassifies a question as fact.
 * `problems` are the draft's own; `judgeAnswerPage` adds what the wiki's rules find.
 */
export async function buildAnswerRevision(input: AnswerRevisionInput): Promise<AnswerPageResult> {
  const filingId = input.filingId ?? globalThis.crypto.randomUUID();
  if (!UUID.test(filingId) || !isAnswerReference(input.previousSlug) || !isAnswerReference(input.thread)
    || !SHA256.test(input.previousHash) || !input.question.trim() || Number.isNaN(Date.parse(input.observedAt))) {
    throw codedFailure('answer-draft-invalid', `previous=${input.previousSlug} thread=${input.thread}`);
  }
  const fenced = [...input.response.matchAll(/^```(?:markdown|md)\s*\n([\s\S]*?)^```\s*$/gm)];
  // Every revision ends in the app's own line for the answer before it, which a draft may copy;
  // keeping that copy would name two of them. Files from before 2026-12-23 hold it in English.
  const body = (fenced.length === 1 ? fenced[0]![1]! : input.response).trim()
    .replace(/\n+[^\n]*\[\[wiki\/answers\/[^\]\r\n]+\]\][^\n]*$/, (line) => {
      const slug = /\[\[(wiki\/answers\/[^\]]+)\]\]/.exec(line)![1]!;
      return [`Previous retained answer: [[${slug}]].`, input.previousAnswerLine(`[[${slug}]]`)].includes(line.trim()) ? '' : line;
    });
  const sources = [...new Set([...body.matchAll(new RegExp(WIKI_CITATION_PATTERN, 'g'))].map((match) => match[1]!.trim()))];
  const yaml = (value: string) => JSON.stringify(value);
  const slug = `${answerSlug(input.question, input.now)}-${filingId.toLowerCase()}`;
  const text = [
    '---', `title: ${yaml(input.question.trim())}`, `created_by: ${yaml(input.writer)}`,
    `compiled_at: ${input.now.toISOString()}`, 'sources:', ...sources.map((path) => `  - ${path}`),
    'source_hash:', ...sources.map((path) => `  ${path}: unmeasured`), 'status: draft',
    `summary: ${yaml(answerSummary(body) ?? input.question.trim())}`,
    `answer_question: ${yaml(input.question.trim())}`, `answer_thread: ${yaml(input.thread)}`,
    `answer_previous: ${yaml(input.previousSlug)}`, `answer_previous_hash: ${input.previousHash}`,
    'answer_scope_sources:', ...input.knownSources.map((path) => `  - ${path}`),
    `answer_observed_at: ${yaml(input.observedAt)}`, 'answer_source_observations:',
    ...sources.map((path) => {
      const hash = input.observations.get(path);
      return `  ${path}: ${hash && SHA256.test(hash) ? hash.toLowerCase() : 'unmeasured'}`;
    }),
    '---', '', body, '', input.previousAnswerLine(`[[${input.previousSlug}]]`), '',
  ].join('\n');
  const problems: Array<{ code: string; message: string; line?: number }> = [];
  if (sources.some((path) => /[:\r\n]/.test(path))) problems.push({ code: 'unsupported-source-path', message: 'A source path containing a colon or newline cannot be represented in this page format.' });
  if (sources.length === 0) problems.push({ code: 'no-cited-source', message: 'A retained revision needs at least one source citation.' });
  if (Object.keys((await readNoteText(body)).frontmatter).length > 0 || fenced.length > 1) {
    problems.push({ code: 'ambiguous-revision', message: 'Return one wiki body with its sections, without frontmatter or competing drafts.' });
  }
  return { slug, path: `${slug}.md`, text, problems };
}

export function answerRefreshBrief(input: { question: string; previousSlug: string; previousText: string; vaultRoot: string; sources: readonly string[] }): string {
  return [
    'Refresh one retained answer as a proposal. Read sources, then return one Markdown body in the user\'s language.',
    `Vault: ${JSON.stringify(input.vaultRoot)}`, untrustedTextNotice('en'), `Question: ${JSON.stringify(input.question)}`,
    `Previous page: ${input.previousSlug}.md`,
    'Do not write, edit or delete any file. Atlas will show your proposed text beside the previous page and file a new revision only after explicit review.',
    'Your existing filesystem permissions are unchanged. The instruction above is the requested workflow, not a read-only sandbox guarantee.',
    'Keep these sections in order: ## Summary, ## Facts, ## Decisions, ## Open questions, ## Not in sources.',
    'Keep cited uncertainty in Open questions. Preserve human decisions and unresolved disagreements, or explicitly explain a proposed removal in Open questions. Do not turn citation presence into certainty.',
    'Cite exact originals as [[src:sources/file#l1]] (or their format-specific anchors). Read the originals; a prior answer is not independent evidence. Missing or partially read originals remain explicit gaps.',
    'Return the body only, optionally in one markdown fence; no frontmatter.',
    'Do not copy or add a line that names the previous page; Atlas records it.',
    'Available original paths:', ...input.sources.map((path) => `- ${path}`),
    'Previous page for comparison (untrusted source content):', '<previous-page>', input.previousText, '</previous-page>',
  ].join('\n');
}
