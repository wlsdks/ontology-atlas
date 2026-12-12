import type { ConflictFile, ConflictHunk, ConflictPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';

import { clipLine, fileSentence, otherSide, type ConflictsT, type HarnessT, type SideKey } from './conflict-text';

/** The whole note's length; what does not fit is named by file and line only. */
export const NOTE_LINES = 200;
/** Files named one a line past the cut; the rest of them share one line. */
const CUT_FILES = 40;

/**
 * Repository text as the note may carry it: on one line, its tabs kept, without the characters a
 * reader cannot see (bidi controls, zero-width and tag characters, other control codes), which could
 * hold words the person who pastes the note never saw.
 */
const visibleLine = (text: string) =>
  text.replace(/[\r\n\v\f\u0085\u2028\u2029]+/g, ' ').replace(/(?!\t)[\p{Cc}\p{Default_Ignorable_Code_Point}\uFFF9-\uFFFB]/gu, '');

const longestFence = (texts: readonly string[]) =>
  texts.reduce((longest, text) => Math.max(longest, ...(text.match(/`+/g) ?? []).map((run) => run.length)), 0);

/** One place, or a file without lines, as the note quotes it; `line` is `null` for such a file. */
interface Section {
  path: string;
  line: number | null;
  lines: string[];
}

/**
 * The text a person pastes into the session working on `side`: the other branch, where it works,
 * each place both changed with the text before both, why the other side changed it, and what to do.
 * Whatever came from the repository is quoted, names and paths between backticks and lines in a
 * fence, each longer than any run of backticks in the whole note, so nothing quoted can end its
 * quotation; the first line says that quoted text is data. Past `NOTE_LINES` the remaining places
 * are named by file and this side's line number.
 */
export function conflictNote(pair: ConflictPair, side: SideKey, t: ConflictsT, harness: HarnessT): string {
  const mine = pair[side];
  const other = pair[otherSide(side)];
  const quotedTexts = pair.files.flatMap((file) => [
    file.path,
    ...(file.kind === 'text' ? file.hunks.flatMap((hunk) => [...hunk.a, ...hunk.b, ...hunk.before]) : []),
    ...[...file.commitsA, ...file.commitsB].map((commit) => commit.subject),
  ]);
  /* Measured on the text as it is written: dropping a character can join two runs. */
  const longest = longestFence([mine.branch, other.branch, other.path ?? '', ...quotedTexts].map(visibleLine));
  const tick = '`'.repeat(longest + 1);
  const fence = '`'.repeat(Math.max(3, longest + 1));
  const name = (text: string) => {
    const line = visibleLine(text);
    return /^`|`$/.test(line) ? `${tick} ${line} ${tick}` : `${tick}${line}${tick}`;
  };
  const quote = (lines: readonly string[]) => (lines.length === 0 ? [] : [fence, ...lines.map((line) => clipLine(visibleLine(line))), fence]);
  const branch = name(mine.branch);
  const otherBranch = name(other.branch);
  const branches = { a: name(pair.a.branch), b: name(pair.b.branch) };

  const excerpt = (label: string, line: number | null, lines: readonly string[], more: number) => {
    const total = lines.length + more;
    const size =
      more > 0 ? harness('preview.firstLines', { shown: lines.length, total }) : total === 0 ? harness('preview.allLines', { total }) : null;
    return [[label, line === null ? null : t('hunk.line', { line }), size].filter(Boolean).join(' · '), ...quote(lines), ''];
  };
  const place = (hunk: ConflictHunk) => {
    const a = { line: hunk.lineA, lines: hunk.a, more: hunk.moreA };
    const b = { line: hunk.lineB, lines: hunk.b, more: hunk.moreB };
    const [own, their] = side === 'a' ? [a, b] : [b, a];
    return {
      line: own.line,
      lines: [
        ...excerpt(t('note.yours'), own.line, own.lines, own.more),
        ...excerpt(t('note.theirs', { other: otherBranch }), their.line, their.lines, their.more),
        ...(hunk.before.length + hunk.moreBefore > 0 ? excerpt(t('note.before'), null, hunk.before, hunk.moreBefore) : []),
      ],
    };
  };
  const sectionsOf = (file: ConflictFile): Section[] => {
    const path = name(file.path);
    const commits = side === 'a' ? file.commitsB : file.commitsA;
    const why = commits.length > 0 ? [t('note.why'), ...quote(commits.map((commit) => `${commit.hash} ${commit.subject}`)), ''] : [];
    const sentence = fileSentence(t, branches, file);
    const heading = [`## ${t('note.file', { path })}`, ''];
    if (sentence !== null) return [{ path, line: null, lines: [...heading, sentence, '', ...why] }];
    const places = file.hunks.map(place);
    if (places.length === 0) return [{ path, line: null, lines: [...heading, ...why] }];
    /* The reason goes with the first place, so a note cut later in the file still gives it. */
    return places.map(({ line, lines }, index) => ({ path, line, lines: index === 0 ? [...heading, ...lines, ...why] : lines }));
  };

  const sections = pair.files.flatMap(sectionsOf);
  const past = pair.files.flatMap((file) =>
    file.kind === 'text' ? file.morePlaces.map((more) => ({ path: name(file.path), line: side === 'a' ? more.lineA : more.lineB })) : [],
  );
  const head = pair.bIsBase
    ? t('note.headBase', { base: otherBranch, branch, head: mine.head, otherHead: other.head })
    : t('note.head', { branch, other: otherBranch, path: name(other.path ?? ''), head: mine.head, otherHead: other.head });

  const assemble = (kept: number) => [
    t('note.quoted'),
    '',
    head,
    '',
    ...sections.slice(0, kept).flatMap((section) => section.lines),
    ...cutLines([...sections.slice(kept), ...past], t),
    t('note.ask'),
  ];
  let kept = sections.length;
  let lines = assemble(kept);
  while (lines.length > NOTE_LINES && kept > 0) lines = assemble(--kept);
  return `${lines.join('\n')}\n`;
}

/** Each file on one line with its line numbers, under a line that counts the places. */
function cutLines(places: readonly { path: string; line: number | null }[], t: ConflictsT): string[] {
  if (places.length === 0) return [];
  const files = new Map<string, number[]>();
  for (const { path, line } of places) files.set(path, [...(files.get(path) ?? []), ...(line === null ? [] : [line])]);
  const named = [...files].map(([path, at]) => (at.length > 0 ? `${path}: ${at.join(', ')}` : path));
  const rest = named.slice(CUT_FILES - 1);
  return [
    t('note.cut', { count: places.length }),
    '',
    ...named.slice(0, CUT_FILES - 1).map((line) => `- ${line}`),
    ...(rest.length > 0 ? [`- ${rest.join('; ')}`] : []),
    '',
  ];
}
