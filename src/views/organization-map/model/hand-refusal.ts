/**
 * A hand write's refusal, read for a person. Each command refuses with the string
 * `organization-hand-<code>` or `organization-hand-<code>: <detail>` (`docs/features/organization.md`,
 * "Making by hand"); `organization-file-changed` means the folder moved under the write and the call
 * may be made again. Every code maps to one sentence in the message files; a code this map does not
 * know, and the judge's own codes, read as the general sentence with the raw code beside it.
 */

/** Where in a form a refusal is shown: beside the field it is about, or under the whole form. */
export type RefusalField = 'type' | 'title' | 'relation' | 'basis' | 'by' | 'when' | 'sentence' | 'general';

/** The key under `organization.map.hand.refusal` for each code a person can be told about. */
const SENTENCES = {
  type: 'type',
  title: 'title',
  'title-taken': 'titleTaken',
  basis: 'basis',
  'written-by-hand': 'writtenByHand',
  speaker: 'speaker',
  when: 'when',
  sentence: 'sentence',
  'not-a-document': 'notADocument',
  relation: 'relation',
  same: 'same',
  'claims-layout': 'claimsLayout',
  'no-free-name': 'noFreeName',
  'changed-since': 'changedSince',
  'undo-linked': 'undoLinked',
} as const satisfies Record<string, string>;

export type RefusalSentence = (typeof SENTENCES)[keyof typeof SENTENCES] | 'fileChanged' | 'general' | 'undoGeneral';

const FIELDS: Partial<Record<string, RefusalField>> = {
  type: 'type',
  title: 'title',
  'title-taken': 'title',
  'no-free-name': 'title',
  basis: 'basis',
  'written-by-hand': 'basis',
  speaker: 'by',
  when: 'when',
  sentence: 'sentence',
  'not-a-document': 'relation',
  relation: 'relation',
  same: 'relation',
};

export interface HandRefusal {
  /** The sentence's key under `organization.map.hand.refusal`. */
  sentence: RefusalSentence;
  field: RefusalField;
  /** The raw refusal, shown in small text under a general sentence so a report carries it. */
  code: string | null;
  /** For `title-taken`: the slug of the document already carrying the title. */
  taken: string | null;
}

const HAND_PREFIX = 'organization-hand-';
export const FILE_CHANGED = 'organization-file-changed';

function rawOf(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Whether the folder moved under the write: the call may be made again. */
export function isFileChanged(error: unknown): boolean {
  const raw = rawOf(error);
  return raw === FILE_CHANGED || raw.startsWith(`${FILE_CHANGED}:`);
}

/**
 * The sentence, field and code a refusal shows. `undo`: the refusal came from Undo, whose general
 * sentence says nothing was changed rather than nothing was written.
 */
export function readHandRefusal(error: unknown, options: { undo?: boolean } = {}): HandRefusal {
  const raw = rawOf(error);
  const general: RefusalSentence = options.undo ? 'undoGeneral' : 'general';
  if (isFileChanged(error)) return { sentence: 'fileChanged', field: 'general', code: null, taken: null };
  if (!raw.startsWith(HAND_PREFIX)) return { sentence: general, field: 'general', code: raw, taken: null };
  const rest = raw.slice(HAND_PREFIX.length);
  const split = rest.indexOf(':');
  const code = split < 0 ? rest : rest.slice(0, split);
  const detail = split < 0 ? '' : rest.slice(split + 1).trim();
  const sentence = (SENTENCES as Record<string, RefusalSentence>)[code];
  if (!sentence) return { sentence: general, field: 'general', code: raw, taken: null };
  return { sentence, field: FIELDS[code] ?? 'general', code: null, taken: code === 'title-taken' && detail ? detail : null };
}

/**
 * Runs a hand write, and once more if the folder changed under the first call: a change that
 * lands between the read and the write is not the person's to resolve. A second change refuses.
 */
export async function withOneRetry<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (!isFileChanged(error)) throw error;
    return write();
  }
}
