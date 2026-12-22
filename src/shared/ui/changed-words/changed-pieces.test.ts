import { describe, expect, it } from 'vitest';
import { changedStretches, type ChangedWordsSegment } from './changed-pieces';

const kept = (text: string): ChangedWordsSegment => ({ kind: 'kept', text });
const removed = (text: string): ChangedWordsSegment => ({ kind: 'removed', text });
const added = (text: string): ChangedWordsSegment => ({ kind: 'added', text });

/** `[code]` in brackets, so an expectation reads as one line. */
const drawn = (segments: ChangedWordsSegment[]) =>
  changedStretches(segments).map(({ kind, pieces }) => `${kind}: ${pieces.map((p) => (p.code ? `[${p.text}]` : p.text)).join('')}`);

describe('code inside changed words', () => {
  it('draws text in backquotes as code and drops the backquotes', () => {
    expect(drawn([kept('Open `src/a.ts` first')])).toEqual(['kept: Open [src/a.ts] first']);
  });

  it('follows a span whose backquotes are kept while the text between them changed', () => {
    expect(drawn([kept('See `'), removed('old.rs'), added('new.rs'), kept('` for it')]))
      .toEqual(['kept: See ', 'removed: [old.rs]', 'added: [new.rs]', 'kept:  for it']);
  });

  it('reads the text before and the text after apart, so a change that adds the quotes shifts nothing', () => {
    expect(drawn([kept('Run '), removed('build'), added('`build`'), kept(' and `test`')]))
      .toEqual(['kept: Run ', 'removed: build', 'added: [build]', 'kept:  and [test]']);
  });

  it('leaves a backquote that never closes as written, and closes a run only at its own length', () => {
    expect(drawn([kept('a ` b')])).toEqual(['kept: a ` b']);
    expect(drawn([kept('``a ` b`` c')])).toEqual(['kept: [a ` b] c']);
  });

  it('draws no stretch that held only backquotes', () => {
    expect(drawn([added('`'), kept('name'), added('`')])).toEqual(['kept: [name]']);
  });
});

describe('spaces at the ends of a changed phrase', () => {
  it('stand outside it, so neither the strike nor the ground runs into a space', () => {
    const [, stretch] = changedStretches([kept('question.'), added(' The old `/unknowns` address\n')]);
    expect(stretch).toMatchObject({ lead: ' ', trail: '\n' });
    expect(stretch!.pieces.map((piece) => piece.text)).toEqual(['The old ', '/unknowns', ' address']);
  });

  it('stay when the change was a space alone, with nothing marked', () => {
    expect(changedStretches([kept('a'), added(' '), kept('b')])[1]).toMatchObject({ pieces: [], lead: ' ' });
  });
});

describe('what separates a removed phrase from the added one', () => {
  const before = (segments: ChangedWordsSegment[]) => changedStretches(segments).map((stretch) => stretch.before);

  it('is a gap inside a sentence, and nothing before a mark that closes up or after a space', () => {
    expect(before([kept('is '), removed('onto one'), added('into the tab'), kept(' now')])).toEqual(['', '', 'gap', '']);
    expect(before([kept('is '), removed('pausing'), added('. In a turn'), kept(' now')])).toEqual(['', '', '', '']);
    expect(before([kept('is '), removed('pausing '), added('in'), kept(' now')])).toEqual(['', '', '', '']);
  });

  it('is a new line when the whole passage was replaced', () => {
    expect(before([removed('Old text.'), added('New text.')])).toEqual(['', 'line']);
  });
});
