import type { OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { foldedSegment, PATH_SEPARATOR, segmentsBelow } from './path-below';

/** The folder whose documents the crate judges; a vault of any kind may hold it. */
const ORGANIZATION_FOLDER = 'organization';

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
