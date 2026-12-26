import type { Failed } from '@/shared/lib/atlas-client/call';
import type { CheckStop, GrayAreaLeftOut } from './tauri-gray-area';

/** Every reason a check stops for, and the sentence that says it. The compiler holds the list whole. */
const FAILURE_OF = {
  'binding-missing': 'unconnected',
  'binding-invalid': 'record',
  'binding-ambiguous': 'record',
  'binding-record-invalid': 'recordDamaged',
  'binding-record-newer': 'recordNewer',
  'binding-unreadable': 'recordUnread',
  'binding-identity-changed': 'folderChanged',
  'binding-changed': 'changed',
  'source-rejected': 'folderRefused',
  'source-missing': 'folderGone',
  'source-not-granted': 'codeAccess',
  'source-unavailable': 'code',
  'source-filename-unsupported': 'fileName',
  'source-changed-during-read': 'changed',
  'git-unavailable': 'git',
  'scope-limit': 'scopeTooLarge',
  'scope-no-code': 'noCode',
  'scope-invalid': 'scope',
  'scope-changed': 'changed',
  'changed-during-read': 'changed',
  'unsupported-platform': 'platform',
  'vault-limit': 'tooLarge',
  'graph-limit': 'tooLarge',
  'vault-link': 'link',
  'vault-unavailable': 'ontology',
  'vault-missing': 'ontology',
  'vault-unreadable': 'ontology',
  'vault-root-not-granted': 'ontologyAccess',
  starting: 'ontologyAccess',
  'reader-refused': 'ontology',
  'reader-timeout': 'timeout',
  'deadline-passed': 'late',
  'reader-unavailable': 'program',
  'reader-boundary-unavailable': 'program',
  // The panel says it beside the picker.
  'source-selection-mismatch': 'unknown',
  unexplained: 'unknown',
} as const satisfies Record<Exclude<CheckStop['why'], NotOfACheck>, string>;

/** What the app's door says of any ask: nothing about a folder, so nothing a check could add. */
type NotOfACheck = Exclude<Failed['code'], 'deadline-passed'>;

/** Which sentence says why a check gave no answer. `unknown` claims nothing about any folder. */
export type CheckFailure = 'documents' | (typeof FAILURE_OF)[keyof typeof FAILURE_OF];

const failures: ReadonlyMap<string, CheckFailure> = new Map(Object.entries(FAILURE_OF));

/** The failures that connecting the project's code folder, once or once more, ends. */
const CONNECTED_AWAY: ReadonlySet<CheckFailure> = new Set(['unconnected', 'record', 'folderChanged', 'folderRefused', 'folderGone']);
export const endsByConnecting = (failure: CheckFailure): boolean => CONNECTED_AWAY.has(failure);

/** The failures that another choice of concepts may end. */
const CHOSEN_AWAY: ReadonlySet<CheckFailure> = new Set(['scope', 'scopeTooLarge', 'timeout', 'late']);
export const endsByChoosing = (failure: CheckFailure): boolean => CHOSEN_AWAY.has(failure);

/**
 * The sentence for why a check stopped, beside the documents it left out. A scope that cannot be read
 * once a document is left out fails because of that document.
 */
export function checkFailure(stop: CheckStop | null): { failure: CheckFailure; leftOut: readonly GrayAreaLeftOut[] } {
  const { why, leftOut } = stop ?? { why: 'unexplained', leftOut: [] };
  const failure = failures.get(why) ?? 'unknown';
  return { failure: failure === 'scope' && leftOut.length > 0 ? 'documents' : failure, leftOut };
}
