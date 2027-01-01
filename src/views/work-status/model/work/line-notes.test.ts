import { expect, it } from 'vitest';

import { linesIn } from '@/widgets/work-monitor';
import { rowsOf, same } from '@/widgets/work-monitor/model/ask/file-lines.fixture';

import { inOrder, isTooLong, keptNotes, lineId, linesBetween, messageOf, NO_NOTES, numbersOf, reachingTo, remove, reread, rewrite, settle, standsUnder, type TaskNotes, unchangedNow, withoutSent, write } from './line-notes';

const PATH = 'src/price.ts';
const read = (...drawing: string[]) => linesIn(rowsOf(drawing));
const OLD = read(' const net = 100;', '-  const tax = 0;', '+  const tax = 0.1;', ' return net;');
let made = 0;
const newId = () => `note-${(made += 1)}`;
const notedOn = (one: string, other = one, words = 'why?', from: TaskNotes = NO_NOTES, lines = OLD, path = PATH) => settle({ ...write(from, path, linesBetween(lines, one, other), newId), writing: { ...write(from, path, linesBetween(lines, one, other), newId).writing!, words } }, newId);
const WORDS = { intro: 'Notes:', removed: 'removed line', changed: 'changed since' };
const whole = { isPartial: false };

it('keeps the words of a field as a note, and an empty field leaves nothing', () => {
  const opened = write(NO_NOTES, PATH, linesBetween(OLD, ':2', ':2'), newId);
  expect(settle(opened, newId)).toEqual(NO_NOTES);
  const kept = settle({ ...opened, writing: { ...opened.writing!, words: ' why? \n' } }, newId);
  expect(kept.notes.map(({ words }) => words)).toEqual(['why?']);
  expect(settle(kept, newId), 'a second leaving changes nothing').toBe(kept);
});

it('opens the note a line already has, and emptying it deletes it', () => {
  const kept = notedOn('2:', ':2');
  const again = write(kept, PATH, linesBetween(OLD, '2:', '2:'), newId);
  expect(again.writing).toMatchObject({ note: kept.notes[0]!.id, words: 'why?' });
  expect(again.writing!.lines).toHaveLength(2);
  expect(settle({ ...again, writing: { ...again.writing!, words: '' } }, newId).notes).toEqual([]);
});

it('keeps the words of one field when another opens', () => {
  const first = write(NO_NOTES, PATH, linesBetween(OLD, '1:1', '1:1'), newId);
  const second = write({ ...first, writing: { ...first.writing!, words: 'one' } }, PATH, linesBetween(OLD, ':2', ':2'), newId);
  expect(second.notes.map(({ words }) => words)).toEqual(['one']);
  const back = rewrite({ ...second, writing: { ...second.writing!, words: 'two' } }, second.notes[0]!.id, newId);
  expect(back.notes.map(({ words }) => words)).toEqual(['one', 'two']);
  expect(back.writing!.words).toBe('one');
});

it('reaches up and down from the lines it holds, and gives lines back', () => {
  const held = linesBetween(OLD, '2:', '2:');
  const ids = (id: string, from = held) => reachingTo(OLD, from, id).map(lineId);
  expect(ids('3:3')).toEqual(['2:', ':2', '3:3']);
  expect(ids('1:1')).toEqual(['1:1', '2:']);
  expect(ids(':2', reachingTo(OLD, held, '3:3'))).toEqual(['2:', ':2']);
});

it('goes with its lines when the file is read again, to the nearest of several alike', () => {
  const kept = notedOn('3:3');
  const now = reread(kept, PATH, read(' return net;', ' const net = 100;', '+  const fee = 1;', ' return net;', ' }'), whole);
  expect(now.notes[0]).toMatchObject({ isChanged: false, lines: [{ before: 3, after: 4 }] });
  expect(reread(now, 'src/other.ts', [], whole)).toBe(now);
  expect(reread(kept, PATH, OLD, whole), 'an unmoved note is the same').toBe(kept);
});

it('stays at its old number and quotes what it was about once those lines are gone, and recovers with them', () => {
  const kept = notedOn(':2', ':2', 'Put it back.');
  const reverted = read(' const net = 100;', '   const tax = 0;', ' return net;');
  const now = reread(kept, PATH, reverted, whole);
  expect(now.notes[0]!.isChanged).toBe(true);
  expect(standsUnder(reverted, now.notes[0]!)).toBe('2:2');
  expect(messageOf(now.notes, WORDS)).toBe('Notes:\n\n1. src/price.ts:2 (changed since)\n> const tax = 0.1;\nPut it back.');
  expect(reread(now, PATH, OLD, whole).notes[0]!.isChanged).toBe(false);
});

it('calls no line changed that a partial read only left out', () => {
  const long = read(...same(20), '+new');
  const kept = notedOn('5:5', '5:5', 'why?', NO_NOTES, long);
  expect(reread(kept, PATH, long.slice(-4), { isPartial: true })).toBe(kept);
  const other = long.map((line) => (line.after === 5 ? { ...line, text: 'other' } : line));
  expect(reread(kept, PATH, other, { isPartial: true }).notes[0]!.isChanged).toBe(true);
});

it('says of an added line that it changed once the file differs from its start no more, and not of one that was there', () => {
  const both = notedOn('1:1', '1:1', 'same', notedOn(':2'));
  expect(unchangedNow(both, PATH).notes.map(({ isChanged }) => isChanged)).toEqual([true, false]);
});

it('numbers lines by the file as it is, and a removed one by the file as it was', () => {
  const at = (one: string, other: string) => numbersOf(linesBetween(OLD, one, other));
  expect([at('2:', '2:'), at('2:', ':2'), at('1:1', '3:3')]).toEqual(['2', '2', '1–3']);
});

it('writes one message in the order of the panel, with a removed line named and old beside new signed', () => {
  const notes = notedOn('2:', '2:', 'Keep this.', notedOn('1:1', '1:1', 'Gross?', notedOn('1:1', '1:1', 'First.', NO_NOTES, read(' # Title'), 'README.md'))).notes;
  const ordered = inOrder(notes, [PATH, 'README.md']);
  expect(messageOf(ordered, WORDS)).toBe(['Notes:', '1. src/price.ts:1\n> const net = 100;\nGross?', '2. src/price.ts:2 (removed line)\n> const tax = 0;\nKeep this.', '3. README.md:1\n> # Title\nFirst.'].join('\n\n'));
  expect(messageOf(notedOn('2:', ':2').notes, WORDS)).toContain('1. src/price.ts:2\n> - const tax = 0;\n> + const tax = 0.1;\nwhy?');
});

it('quotes the first three of more than six lines, each without the indent they share', () => {
  const lines = read(...Array.from({ length: 7 }, (_, index) => `+    step(${index});`));
  const of = (to: string) => messageOf(notedOn(':1', to, 'why?', NO_NOTES, lines).notes, WORDS).split('\n').filter((line) => line.startsWith('>'));
  expect(of(':7')).toEqual(['> step(0);', '> step(1);', '> step(2);', '> …']);
  expect(of(':6')).toHaveLength(6);
});

it('clears what was sent and keeps what was written or rewritten meanwhile', () => {
  const sent = notedOn(':2', ':2', 'two', notedOn('1:1', '1:1', 'one'));
  const meanwhile = notedOn('1:1', '1:1', 'one, rather', notedOn('3:3', '3:3', 'three', sent));
  expect(withoutSent(meanwhile, sent.notes).notes.map(({ words }) => words)).toEqual(['one, rather', 'three']);
  expect(remove(sent, sent.notes[0]!.id).notes.map(({ words }) => words)).toEqual(['two']);
  expect([isTooLong('가'.repeat(20_000)), isTooLong('가'.repeat(20_001))]).toEqual([false, true]);
});

it('reads back what an earlier run kept, and leaves out what is no note', () => {
  const held = write(notedOn('1:1', '1:1', 'Why net?'), PATH, linesBetween(OLD, '2:', '2:'), newId);
  const kept = { ...held, writing: { ...held.writing!, words: 'Half a' } };
  expect(keptNotes(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
  expect(keptNotes({ notes: [{ id: 'a', path: PATH, words: 'x', lines: [] }, 7], writing: { words: 'y' } })).toBe(NO_NOTES);
  expect(keptNotes(null)).toBe(NO_NOTES);
});
