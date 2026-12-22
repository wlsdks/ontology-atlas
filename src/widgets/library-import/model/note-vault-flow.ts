/**
 * The note-vault confirm: which rows start ticked and which files a press sends to Rust. Rust
 * walked the vault and compared it with its copy folder; the page only chooses among the offers.
 */
import type {
  NoteVaultFile,
  NoteVaultRow,
  NoteVaultScan,
} from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';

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

/**
 * What the press copies: every new or changed file of the ticked rows. An unchanged copy is not
 * sent again, nor is one somebody edited here, which Rust would refuse to replace; and a file of an
 * unticked row never reaches Rust.
 */
export function noteVaultFilesToCopy(scan: NoteVaultScan, ticked: ReadonlySet<string>): NoteVaultFile[] {
  return tickedRows(scan, ticked).flatMap((row) => row.files.filter((file) => file.change === 'new' || file.change === 'changed'));
}

/** New, changed, unchanged and edited files of the ticked rows, for the bring-again summary. */
export function noteVaultChangeCounts(
  scan: NoteVaultScan,
  ticked: ReadonlySet<string>,
): Record<NoteVaultFile['change'], number> {
  const counts = { new: 0, changed: 0, same: 0, edited: 0 };
  for (const row of tickedRows(scan, ticked)) for (const file of row.files) counts[file.change] += 1;
  return counts;
}

/** Ticks every row, or none when every row is ticked already. */
export function toggleAllNoteVaultRows(scan: NoteVaultScan, ticked: ReadonlySet<string>): Set<string> {
  return allNoteVaultRowsTicked(scan, ticked) ? new Set() : new Set(scan.rows.map(noteVaultRowKey));
}

export function allNoteVaultRowsTicked(scan: NoteVaultScan, ticked: ReadonlySet<string>): boolean {
  return scan.rows.length > 0 && scan.rows.every((row) => ticked.has(noteVaultRowKey(row)));
}
