/**
 * The note-vault confirm: which rows start ticked and which files a press sends to Rust. Rust
 * walked the vault and compared it with its copy folder; the page only chooses among the offers.
 */
import type {
  NoteVaultFile,
  NoteVaultRow,
  NoteVaultScan,
} from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import type { DiscoverySkipReason } from '@/shared/lib/vault-folder/native-vault/source-discovery-protocol';

/** A row's key: its folder name, or the empty string for the notes at the top of the vault. */
export function noteVaultRowKey(row: NoteVaultRow): string {
  return row.folder ?? '';
}

/**
 * Rows brought before start ticked; on a first bring nothing is, whatever a row says, so a whole
 * vault of journals never leaves by one press.
 */
export function initialNoteVaultTicks(scan: NoteVaultScan): Set<string> {
  if (!scan.broughtBefore) return new Set();
  return new Set(scan.rows.filter((row) => row.broughtBefore).map(noteVaultRowKey));
}

/** A vault whose copy folder exists already: the confirm counts changes instead of notes. */
export function isBringAgain(scan: NoteVaultScan): boolean {
  return scan.broughtBefore;
}

function tickedRows(scan: NoteVaultScan, ticked: ReadonlySet<string>): NoteVaultRow[] {
  return scan.rows.filter((row) => ticked.has(noteVaultRowKey(row)));
}

/** What the person ticked: the rows, and whether copies nothing is recorded of take the vault's version. */
export interface NoteVaultChoice {
  ticked: ReadonlySet<string>;
  replaceUnrecorded: boolean;
}

/**
 * What the press copies: every new or changed file of the ticked rows, and an unrecorded one under
 * its own offer once the person chose the vault's version. An unchanged copy is not sent again, nor
 * is one both sides edited, which Rust would refuse to replace; and a file of an unticked row never
 * reaches Rust.
 */
export function noteVaultFilesToCopy(scan: NoteVaultScan, { ticked, replaceUnrecorded }: NoteVaultChoice): NoteVaultFile[] {
  return tickedRows(scan, ticked).flatMap((row) => row.files.flatMap((file) => {
    if (file.change === 'new' || file.change === 'changed') return [file];
    return replaceUnrecorded && file.replacePath !== null ? [{ ...file, path: file.replacePath }] : [];
  }));
}

/** The ticked rows' files by how each stands against its copy, for the bring-again summary. */
export function noteVaultChangeCounts(
  scan: NoteVaultScan,
  { ticked, replaceUnrecorded }: NoteVaultChoice,
): Record<'new' | 'changed' | 'same' | 'kept', number> {
  const counts = { new: 0, changed: 0, same: 0, edited: 0, unrecorded: 0 };
  for (const row of tickedRows(scan, ticked)) for (const file of row.files) counts[file.change] += 1;
  const { edited, unrecorded, changed, ...rest } = counts;
  return replaceUnrecorded ? { ...rest, changed: changed + unrecorded, kept: edited } : { ...rest, changed, kept: edited + unrecorded };
}

/** New and changed files in the rows left unticked, which a "nothing new" must not deny. */
export function noteVaultWaiting(scan: NoteVaultScan, ticked: ReadonlySet<string>): Record<'new' | 'changed', number> {
  const left = new Set(scan.rows.map(noteVaultRowKey).filter((key) => !ticked.has(key)));
  const { new: fresh, changed } = noteVaultChangeCounts(scan, { ticked: left, replaceUnrecorded: false });
  return { new: fresh, changed };
}

/**
 * The person's choice with other rows ticked. Replacing copies nothing is recorded of was chosen over
 * the names listed then, so it ends once the list names another.
 */
export function withNoteVaultTicks(scan: NoteVaultScan, choice: NoteVaultChoice, ticked: ReadonlySet<string>): NoteVaultChoice {
  const named = new Set(noteVaultCopiesThat(scan, choice.ticked, 'unrecorded'));
  return { ticked, replaceUnrecorded: choice.replaceUnrecorded && noteVaultCopiesThat(scan, ticked, 'unrecorded').every((name) => named.has(name)) };
}

/** Nothing of the row was ever copied here. */
export const isNewNoteVaultRow = (row: NoteVaultRow): boolean => row.files.every((file) => file.change === 'new');

/** Whether every one is a note; a bring takes PDFs and other documents too, and the count then says so. */
export const areAllNotes = (files: readonly NoteVaultFile[]): boolean => files.every((file) => /\.(md|markdown)$/i.test(file.relativePath));

/** Copies of the ticked rows that stand as `change`, by their paths below the copy folder. */
export function noteVaultCopiesThat(scan: NoteVaultScan, ticked: ReadonlySet<string>, change: 'edited' | 'unrecorded'): string[] {
  return tickedRows(scan, ticked)
    .flatMap((row) => row.files)
    .filter((file) => file.change === change)
    .map((file) => file.relativePath.split('/').slice(2).join('/'));
}

const LEFT_OUT_REASONS = ['secretName', 'agentInstructions', 'unread'] as const satisfies readonly DiscoverySkipReason[];

/**
 * What the walk left out that the person may have meant to bring, by reason. Images and other
 * files that are no document have their own sentence.
 */
export function noteVaultLeftOut(scan: NoteVaultScan) {
  return LEFT_OUT_REASONS.map((reason) => ({
    reason,
    count: scan.skippedCounts[reason],
    names: scan.skipped.filter((file) => file.reason === reason).map((file) => file.relativePath),
  })).filter((row) => row.count > 0);
}

const NAMES_SHOWN = 5;

/** The first names, then how many more there are: `total` counts those the walk did not name. */
export function namesShown(names: readonly string[], total = names.length): string {
  const shown = names.slice(0, NAMES_SHOWN).map((name) => name.trim().normalize('NFC'));
  const more = total - shown.length;
  return shown.join(', ') + (more > 0 && shown.length > 0 ? ` +${more}` : '');
}

/** Ticks every row, or none when every row is ticked already. */
export function toggleAllNoteVaultRows(scan: NoteVaultScan, ticked: ReadonlySet<string>): Set<string> {
  return allNoteVaultRowsTicked(scan, ticked) ? new Set() : new Set(scan.rows.map(noteVaultRowKey));
}

export function allNoteVaultRowsTicked(scan: NoteVaultScan, ticked: ReadonlySet<string>): boolean {
  return scan.rows.length > 0 && scan.rows.every((row) => ticked.has(noteVaultRowKey(row)));
}
