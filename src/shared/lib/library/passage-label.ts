import type { useTranslations } from 'use-intl';

import { textStart } from '@/shared/lib/library/drawn-part';
import type { SourceUnit } from '@/shared/lib/library/source-text-client';

/** The Library's translator, which every place name and citation is worded by. */
export type LibraryTranslate = ReturnType<typeof useTranslations<'library'>>;

/** Never more precise than the reader: a DOCX heading anchor names a heading, not a line. */
export type PassageLabel =
  | { kind: 'line'; number: number }
  | { kind: 'record'; number: number }
  | { kind: 'heading'; title: string }
  | { kind: 'sheet-row'; sheet: string; row: number }
  | { kind: 'page'; number: number }
  | { kind: 'unheaded' }
  | { kind: 'anchor' };

/**
 * `l14` → line 14, `s1r3` → sheet 1 row 3, `h:records` → the heading it names. Shared so a search
 * hit's caption and the passage section name a place the same way. `p1` is a page only outside DOCX,
 * where it holds every paragraph before the first heading.
 */
export function passageLabelFor(anchor: string, cited: readonly SourceUnit[], path: string): PassageLabel {
  const first = cited[0];
  if (first?.kind === 'heading' || (first && anchor.startsWith('h:'))) {
    return { kind: 'heading', title: textStart(first.heading ?? first.text) };
  }
  const sheetRow = /^s(\d+)r(\d+)$/.exec(anchor);
  if (sheetRow) {
    return {
      kind: 'sheet-row',
      sheet: first?.sheet ?? sheetRow[1]!,
      row: Number(sheetRow[2]),
    };
  }
  const line = /^l(\d+)$/.exec(anchor);
  if (line) return { kind: 'line', number: Number(line[1]) };
  const record = /^r(\d+)$/.exec(anchor);
  if (record) return { kind: 'record', number: Number(record[1]) };
  const page = /^p(\d+)$/.exec(anchor);
  if (page && /\.docx$/i.test(path)) return { kind: 'unheaded' };
  if (page) return { kind: 'page', number: Number(page[1]) };
  return { kind: 'anchor' };
}

/**
 * The place an anchor names, in words, no finer than the extractor knows: a DOCX heading is
 * not a line, and a workbook row names its sheet. Shared by the pane, search captions and
 * page citations so they say one thing one way.
 */
export function passageLabelText(label: PassageLabel, anchor: string, t: LibraryTranslate): string {
  switch (label.kind) {
    case 'line':
      return t('source.passage.label.line', { number: label.number });
    case 'record':
      return t('source.passage.label.record', { number: label.number });
    case 'heading':
      return t('source.passage.label.heading', { title: label.title });
    case 'sheet-row':
      return t('source.passage.label.sheetRow', { sheet: label.sheet, row: label.row });
    case 'page':
      return t('source.passage.label.page', { number: label.number });
    case 'unheaded':
      return t('source.passage.label.unheaded');
    default:
      return t('source.passage.label.anchor', { anchor });
  }
}

interface SourceCitationWords {
  /** What the citation shows: the place, preceded by the file's name when it is needed. */
  text: string;
  /** The place alone, or `null` for a citation of a whole file. Accessible names carry it. */
  place: string | null;
}

/** Words for a label-less `[[src:…]]` citation, from the anchor alone; `nameFile` drops a name the header already shows. */
export function sourceCitationWords(
  citation: { path: string; anchor?: string },
  { nameFile }: { nameFile: boolean },
  t: LibraryTranslate,
): SourceCitationWords {
  const file = citation.path.split('/').pop() || citation.path;
  if (!citation.anchor) return { text: file, place: null };
  const place = passageLabelText(passageLabelFor(citation.anchor, [], citation.path), citation.anchor, t);
  return { text: nameFile ? `${file} · ${place}` : place, place };
}
