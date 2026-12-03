import { proposedPageText } from '@/shared/lib/agent-writes/proposed-page-text';
import type { OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { PATH_ARGUMENT_KEYS, type AcpPermissionRequest } from './permission-request';
import { foldedSegment, PATH_SEPARATOR, segmentsBelow } from './path-below';

/** The folder whose documents the crate judges; a vault of any kind may hold it. */
export const ORGANIZATION_FOLDER = 'organization';

/** What the judge reads at the request, injected so the decision stays testable. */
export interface OrganizationWriteJudge {
  /** The file's text, or null when it does not exist. */
  text: (vaultRoot: string, relativePath: string) => Promise<string | null>;
  /** The crate's problems with leaving `text` at `relativePath`; null when the judge is not here. */
  judge: (vaultRoot: string, relativePath: string, text: string) => Promise<OrganizationProblem[] | null>;
}

/** Tool kinds that change no file. */
const READING_KINDS = new Set(['read', 'search', 'fetch', 'think']);

function isAbsolute(path: string): boolean {
  return /^[\\/~]/.test(path) || /^[A-Za-z]:/.test(path);
}

/**
 * The vault-relative path, `/`-separated, when `path` names the organization folder or a file below
 * it; null otherwise. `.` and `..` are resolved first, so `wiki/../organization/x.md` is caught.
 */
export function organizationPathOf(path: string, vaultRoot: string | null): string | null {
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
  if (segments.length === 0 || foldedSegment(segments[0]) !== ORGANIZATION_FOLDER) return null;
  return segments.join('/');
}

/** Every distinct organization path the request names, in its file path and its path arguments. */
function organizationPathsNamed(request: AcpPermissionRequest, vaultRoot: string | null): string[] {
  const named = [request.filePath, ...PATH_ARGUMENT_KEYS.map((key) => request.rawInput[key])];
  const found = new Set<string>();
  for (const value of named) {
    if (typeof value !== 'string') continue;
    const relative = organizationPathOf(value, vaultRoot);
    if (relative !== null) found.add(relative);
  }
  return [...found];
}

/** One problem as a sentence the agent can act on: where, what is wrong, what to do. */
export function problemSentence({ where, code, detail }: OrganizationProblem): string {
  const [base, key] = code.split(':');
  switch (base) {
    case 'kind-present': return `${where}: remove the kind key; an organization document never carries kind.`;
    case 'unknown-type': return `${where}: type "${detail}" is not one of unit, role, system, work, decision, commitment or goal.`;
    case 'wrong-folder': return `${where}: ${detail}; move the document there.`;
    case 'unknown-key': return `${where}: remove the keys the shape does not list (${detail}).`;
    case 'missing-field': return `${where}: add the ${key} key.`;
    case 'claim-shape': return `${where}: every claim must be a map of keys (${detail}).`;
    case 'section-order': return `${where}: the body must hold ## Summary, ## Open questions and ## My reading, in that order (found ${detail || 'none'}).`;
    case 'unknown-claim-key': return `${where}: remove the claim keys the shape does not list (${detail}).`;
    case 'unknown-relation': return `${where}: ${detail}; use a relation the shape lists for this type.`;
    case 'claim-value': return `${where}: ${detail}.`;
    case 'target-missing': return `${where}: no document ${detail} exists; write it, or link one that exists.`;
    case 'target-type': return `${where}: ${detail}, which this relation cannot name.`;
    case 'bad-state': return `${where}: state "${detail}" must be asked, promised, done or dropped.`;
    case 'bad-date-value': return `${where}: "${detail}" must be a date written YYYY-MM-DD.`;
    case 'bad-basis': return `${where}: basis "${detail}" must be written, said or seen.`;
    case 'speaker-missing': return `${where}: a said claim needs by: naming the speaker's role document (found "${detail}").`;
    case 'speaker-unexpected': return `${where}: remove by:; ${detail}.`;
    case 'bad-date': return `${where}: ${key} "${detail}" must be a date written YYYY-MM-DD.`;
    case 'source-missing': return `${where}: the source ${detail} is not a readable file under sources/.`;
    case 'quote-missing': return `${where}: add the quote the claim rests on.`;
    case 'quote-too-long': return `${where}: the quote has ${detail} characters; keep it to 200.`;
    case 'quote-not-in-source': return `${where}: the quote is not in its source word for word ("${detail}"); copy it exactly from the file.`;
    case 'unreadable': return `${where}: the document cannot be read (${detail}).`;
    case 'outside-organization': return `${where}: ${detail}.`;
    case 'ruling-changed': return `${where}: do not add or remove ruled_out; only a person does.`;
    case 'reading-changed': return `${where}: do not write under ## My reading; it belongs to the person.`;
    default: return `${where}: ${code}${detail ? ` (${detail})` : ''}.`;
  }
}

/**
 * `{ fits }` says the text fits the shape, and only that: the write then goes the way of any other
 * vault Markdown write, with or without a card by the person's setting. `{ reject }` refuses before
 * any card, `{ ask }` shows the card, and null means the request names no organization document.
 */
export type OrganizationWriteDecision = { fits: string } | { reject: string } | { ask: true } | null;

/**
 * Atlas's judgement of any write that names a path in the vault's `organization/` folder, for every
 * session, before the caller's own rule. The crate judges the text the tool would leave: with
 * problems the write is refused, each problem a sentence; with none it fits, which is not leave to
 * apply it unasked. A delete or a move, a request naming two such files, text that cannot be
 * known and a judge that is absent or fails all ask: nothing here allows a write it has not seen.
 * Null means the request names no organization path.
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
  let problems: OrganizationProblem[] | null;
  try {
    problems = await judge.judge(vaultRoot, relative, text);
  } catch {
    return { ask: true };
  }
  if (problems === null) return { ask: true };
  return problems.length === 0 ? { fits: relative } : { reject: problems.map(problemSentence).join('\n') };
}
