import type { AcpAutoDecision } from '@/features/acp-session';
import { proposedPageText } from '@/features/library';
import type { OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

export interface OrganizationWriteRequest {
  filePath: string | null;
  rawInput: Record<string, unknown>;
  toolKind: string | null;
}

/** What the decision reads at the request; a read that fails means Atlas asks. */
export interface OrganizationWriteReads {
  /** The file's text, or null when it does not exist. */
  text: (vaultRoot: string, relativePath: string) => Promise<string | null>;
  /** The crate's problems with leaving `text` at `relativePath`; null when the judge is not here. */
  judge: (vaultRoot: string, relativePath: string, text: string) => Promise<OrganizationProblem[] | null>;
}

/** Tool kinds that change no file. */
const READING_KINDS = new Set(['read', 'search', 'fetch', 'think']);

export const OUTSIDE_ORGANIZATION = 'This turn writes only under organization/.';

/** The path inside the folder, or null for a path outside it. */
function insideFolder(filePath: string, vaultRoot: string): string | null {
  const root = vaultRoot.replace(/\/+$/, '');
  return filePath.startsWith(`${root}/`) ? filePath.slice(root.length + 1) : null;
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
 * Atlas's judgement of one write in a read-the-sources turn, before any card. A write under
 * `organization/` is allowed, with its path as the note, only when the crate finds no problem in
 * the text the tool would leave; otherwise it is refused with each problem as a sentence. Any other
 * write inside the folder is refused; a write outside it is left to the app's own rules. When the
 * text or the judge cannot be had, Atlas asks rather than allow a write it has not seen.
 */
export async function organizationWriteDecision(
  request: OrganizationWriteRequest,
  vaultRoot: string,
  reads: OrganizationWriteReads,
): Promise<AcpAutoDecision> {
  if (!request.filePath || (request.toolKind !== null && READING_KINDS.has(request.toolKind))) return null;
  const relative = insideFolder(request.filePath, vaultRoot);
  if (relative === null) return null;
  if (!relative.startsWith('organization/')) return { reject: OUTSIDE_ORGANIZATION };
  if (request.toolKind === 'delete' || request.toolKind === 'move') return { ask: true };
  let current: string | null = null;
  if (typeof request.rawInput.content !== 'string') {
    try {
      current = await reads.text(vaultRoot, relative);
    } catch {
      return { ask: true };
    }
  }
  const text = proposedPageText(request.rawInput, current);
  if (text === null) return { ask: true };
  let problems: OrganizationProblem[] | null;
  try {
    problems = await reads.judge(vaultRoot, relative, text);
  } catch {
    return { ask: true };
  }
  if (problems === null) return { ask: true };
  return problems.length === 0 ? relative : { reject: problems.map(problemSentence).join('\n') };
}
