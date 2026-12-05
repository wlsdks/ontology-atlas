import { proposedPageText } from '@/shared/lib/agent-writes/proposed-page-text';
import type { OrganizationJudgement, OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { PATH_ARGUMENT_KEYS, type AcpPermissionRequest } from './permission-request';
import { foldedSegment, PATH_SEPARATOR, segmentsBelow } from './path-below';

/** The folder whose documents the crate judges; a vault of any kind may hold it. */
export const ORGANIZATION_FOLDER = 'organization';

/** The folder of the documents drafted from it; the crate judges a file directly inside it. */
export const DELIVERABLES_FOLDER = 'deliverables';

/** What the judge reads at the request, injected so the decision stays testable. */
export interface OrganizationWriteJudge {
  /** The file's text, or null when it does not exist. */
  text: (vaultRoot: string, relativePath: string) => Promise<string | null>;
  /** The crate's judgement of leaving `text` at `relativePath`; null when the judge is not here. */
  judge: (vaultRoot: string, relativePath: string, text: string) => Promise<OrganizationJudgement | null>;
}

/** Tool kinds that change no file. */
const READING_KINDS = new Set(['read', 'search', 'fetch', 'think']);

function isAbsolute(path: string): boolean {
  return /^[\\/~]/.test(path) || /^[A-Za-z]:/.test(path);
}

/** `path`'s vault-relative segments with `.` and `..` resolved; null outside the vault. */
function vaultSegments(path: string, vaultRoot: string | null): string[] | null {
  if (!path) return null;
  const raw = isAbsolute(path) ? (vaultRoot ? segmentsBelow(vaultRoot, path) : null) : path.split(PATH_SEPARATOR).filter(Boolean);
  if (raw === null) return null;
  const segments: string[] = [];
  for (const segment of raw) {
    if (segment === '.') continue;
    if (segment === '..') {
      if (segments.length === 0) return null;
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return segments;
}

/**
 * The vault-relative path, `/`-separated, when `path` names the organization folder or a file below
 * it; null otherwise. `.` and `..` are resolved first, so `wiki/../organization/x.md` is caught.
 */
export function organizationPathOf(path: string, vaultRoot: string | null): string | null {
  const segments = vaultSegments(path, vaultRoot);
  if (!segments || segments.length === 0 || foldedSegment(segments[0]) !== ORGANIZATION_FOLDER) return null;
  return segments.join('/');
}

/**
 * The vault-relative path of a deliverable, a Markdown file directly in `deliverables/` whose name
 * starts with neither `_` nor `.`, as the crate reads one; null for any other path, so a folder
 * that only happens to hold `deliverables/` keeps its other files out of the judge.
 */
export function deliverablePathOf(path: string, vaultRoot: string | null): string | null {
  const segments = vaultSegments(path, vaultRoot);
  if (!segments || segments.length !== 2 || foldedSegment(segments[0]) !== DELIVERABLES_FOLDER) return null;
  const name = segments[1];
  if (!name.endsWith('.md') || name.length <= 3 || name.startsWith('_') || name.startsWith('.')) return null;
  return `${DELIVERABLES_FOLDER}/${name}`;
}

/** Every distinct organization or deliverable path the request names, in its file path and its path arguments. */
function organizationPathsNamed(request: AcpPermissionRequest, vaultRoot: string | null): string[] {
  const named = [request.filePath, ...PATH_ARGUMENT_KEYS.map((key) => request.rawInput[key])];
  const found = new Set<string>();
  for (const value of named) {
    if (typeof value !== 'string') continue;
    const relative = organizationPathOf(value, vaultRoot) ?? deliverablePathOf(value, vaultRoot);
    if (relative !== null) found.add(relative);
  }
  return [...found];
}

/** What is wrong with one problem's place and what to do, without naming the place. */
export function problemAdvice({ code, detail }: Pick<OrganizationProblem, 'code' | 'detail'>): string {
  const [base, key] = code.split(':');
  switch (base) {
    case 'kind-present': return `remove the kind key; an organization document never carries kind.`;
    case 'unknown-type': return `type "${detail}" is not one of unit, role, system, work, decision, commitment or goal.`;
    case 'wrong-folder': return `${detail}; move the document there.`;
    case 'unknown-key': return `remove the keys the shape does not list (${detail}).`;
    case 'missing-field': return `add the ${key} key.`;
    case 'claim-shape': return `every claim must be a map of keys (${detail}).`;
    case 'section-order': return `the body must hold ## Summary, ## Open questions and ## My reading, in that order (found ${detail || 'none'}).`;
    case 'unknown-claim-key': return `remove the claim keys the shape does not list (${detail}).`;
    case 'unknown-relation': return `${detail}; use a relation the shape lists for this type.`;
    case 'claim-value': return `${detail}.`;
    case 'target-missing': return `no document ${detail} exists; write it, or link one that exists.`;
    case 'target-type': return `${detail}, which this relation cannot name.`;
    case 'bad-state': return `state "${detail}" must be asked, promised, done or dropped.`;
    case 'bad-date-value': return `"${detail}" must be a date written YYYY-MM-DD.`;
    case 'bad-basis': return `basis "${detail}" must be written, said or seen.`;
    case 'speaker-missing': return `a said claim needs by: naming the speaker's role document (found "${detail}").`;
    case 'speaker-unexpected': return `remove by:; ${detail}.`;
    case 'bad-date': return `${key} "${detail}" must be a date written YYYY-MM-DD.`;
    case 'source-missing': return `the source ${detail} is not a readable file under sources/.`;
    case 'quote-missing': return `add the quote the claim rests on.`;
    case 'quote-too-long': return `the quote has ${detail} characters; keep it to 200.`;
    case 'quote-not-in-source': return `the quote is not in its source word for word ("${detail}"); copy it exactly from the file.`;
    case 'unreadable': return `the document cannot be read (${detail}).`;
    case 'outside-organization': return `${detail}.`;
    case 'ruling-changed': return `do not add or remove ruled_out; only a person does.`;
    case 'reading-changed': return `do not write under ## My reading; it belongs to the person.`;
    case 'deliverable-kind-key': return `a deliverable names its kind under type: (weekly, scope or field-note); rename the kind key to type.`;
    case 'mine-changed': return `do not write under ## Mine; it belongs to the person. Leave it exactly as it is on disk.`;
    case 'current-unreadable': return `the file on disk cannot be read as an organization document, so Atlas cannot tell whether a ruling or the person's reading would be lost; ask the person.`;
    case 'quote-too-short': return `the quote is too short to check; quote at least a phrase.`;
    case 'measure-not-on-goal': return `${detail}; write the measure on the goal document it measures.`;
    case 'measure-value': return `${detail}; put the value under value, and no to.`;
    case 'measure-without-name': return `${detail}; name the measure in 2 to 40 characters, the same name on each of its claims.`;
    case 'measure-too-long': return `${detail}; a measure's name is at most 40 characters, its definition 200 and its unit 12.`;
    case 'measure-value-not-a-number': return `${detail}; write the number alone, quoted (value: "14"), and keep the unit on the measure claim.`;
    case 'unit-not-on-measure': return `${detail}; unit belongs on the measure claim only.`;
    case 'sample-not-on-reading': return `${detail}; sample belongs on a reading only.`;
    case 'judged-not-on-target': return `${detail}; judged belongs on an at_most or at_least claim only.`;
    case 'bad-sample': return `sample "${detail}" must be a whole number of cases, 1 or more, such as 40.`;
    default: return `${code}${detail ? ` (${detail})` : ''}.`;
  }
}

/** One problem as a sentence the agent can act on: where, what is wrong, what to do. */
export function problemSentence(problem: OrganizationProblem): string {
  return `${problem.where}: ${problemAdvice(problem)}`;
}

/**
 * `{ fits }` says nothing in the text is beyond correction, and only that: the write then goes the
 * way of any other vault Markdown write, with or without a card by the person's setting. `{ reject }`
 * refuses before any card, `{ ask }` shows the card, and null means the request names no
 * organization document.
 */
export type OrganizationWriteDecision = { fits: string } | { reject: string } | { ask: true } | null;

/**
 * Atlas's judgement of any write that names a path in the vault's `organization/` folder or a
 * deliverable in `deliverables/`, for every session, before the caller's own rule. A write the crate
 * refuses is refused, each problem a sentence: a changed ruling or reading, a path outside the
 * folder, a file on disk it cannot read, and a measure claim's broken shape the file on disk did not
 * already have, so every reading the write brings can be drawn. Every other problem of the text (its
 * shape, a link to a document not written yet, a quote not in its source) is set aside by the
 * overview after the turn and never stops the write, so the first document into an empty folder can
 * link the next. A delete or a
 * move, a request naming two such files, text that cannot be known and a judge that is absent or
 * fails all ask: nothing here allows a write it has not seen. Null means the request names no
 * organization path.
 */
export async function organizationWriteDecision(
  request: AcpPermissionRequest,
  vaultRoot: string | null,
  judge: OrganizationWriteJudge | null,
): Promise<OrganizationWriteDecision> {
  const paths = organizationPathsNamed(request, vaultRoot);
  if (paths.length === 0) return null;
  if (request.toolKind !== null && request.toolKind !== undefined && READING_KINDS.has(request.toolKind)) return null;
  if (!judge || !vaultRoot || paths.length > 1) return { ask: true };
  if (request.toolKind === 'delete' || request.toolKind === 'move') return { ask: true };
  const [relative] = paths;
  let current: string | null = null;
  if (typeof request.rawInput.content !== 'string') {
    try {
      current = await judge.text(vaultRoot, relative);
    } catch {
      return { ask: true };
    }
  }
  const text = proposedPageText(request.rawInput, current);
  if (text === null) return { ask: true };
  let judgement: OrganizationJudgement | null;
  try {
    judgement = await judge.judge(vaultRoot, relative, text);
  } catch {
    return { ask: true };
  }
  if (judgement === null || !Array.isArray(judgement.refused)) return { ask: true };
  return judgement.refused.length === 0 ? { fits: relative } : { reject: judgement.refused.map(problemSentence).join('\n') };
}
