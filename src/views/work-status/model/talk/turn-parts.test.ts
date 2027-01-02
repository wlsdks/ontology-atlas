import { describe, expect, it } from 'vitest';

import type { LineBody, TalkLine, TalkTurn } from '@/shared/contract/task-asks';
import { askedOf, lineOf, momentAt, ran, saidOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import { createTalkGroups } from './talk-rows';
import { partsOfTurn } from './turn-parts';

const WHOLE: Partial<TalkTurn> = { endedAt: momentAt(90), ended: { kind: 'whole' } };
const partsOf = (bodies: readonly (LineBody | TalkLine)[], turn: Partial<TalkTurn> = {}) => {
  const lines = bodies.map((body, at) => ('body' in body ? body : lineOf(`l${at}`, body)));
  const { requests, way, gapsBefore, newest, gapsAfter } = partsOfTurn(createTalkGroups()({ lines, turns: [turnOf('one', turn)] })[0]!);
  const ids = (rows: readonly { id: string }[]) => rows.map(({ id }) => id);
  return { requests: ids(requests), way: ids(way), gapsBefore: ids(gapsBefore), newest: ids(newest), gapsAfter: ids(gapsAfter), newestText: newest.map((row) => (row.kind === 'words' ? row.text : '')).join('') };
};
const gap: TalkLine = lineOf('gap', { kind: 'gap', sinceAt: null }, null);

describe('a turn', () => {
  it('has the answer before it and everything on the way behind the line', () => {
    expect(partsOf([askedOf('Fix it'), saidOf('I will look.'), ran('ls'), saidOf('Two\n\nparagraphs'), ran('pwd'), saidOf('Done.')], WHOLE)).toEqual({
      requests: ['l0'], way: ['l1', 'l3', 'l4'], gapsBefore: [], newest: ['l5'], gapsAfter: [], newestText: 'Done.',
    });
  });

  it('keeps its newest message in full as steps follow it, and under the same name once it is the last', () => {
    const [words, step] = [saidOf('I will look.'), ran('ls')];
    const at = (...bodies: LineBody[]) => partsOf([askedOf('Fix it'), ...bodies]);
    expect([at(words), at(words, ran('ls', 'runs')), at(words, step)].map(({ newest, newestText }) => [newest, newestText])).toEqual(Array(3).fill([['l1'], 'I will look.']));
    expect(at(words, step).way, 'and its steps stand without it').toEqual(['l1']);
  });

  it('shows what the person added to it beside the request, and the reason of a refusal on the way', () => {
    const refused: LineBody = { kind: 'answer', step: null, helper: null, asked: { kind: 'leave', step: (ran('rm') as Extract<LineBody, { kind: 'step' }>).step }, answer: { kind: 'refused', reason: 'Not that' } };
    expect(partsOf([askedOf('Fix it'), ran('ls'), askedOf('And the tests'), refused, saidOf('Done.')], WHOLE)).toMatchObject({ requests: ['l0', 'l2'], way: ['l1', 'l3', 'l3 reason'], newest: ['l4'] });
  });

  it('says what is missing outside of the line, on its side of the last words', () => {
    expect(partsOf([askedOf('Fix it'), ran('ls'), gap, saidOf('Done.')], WHOLE)).toMatchObject({ gapsBefore: ['gap'], newest: ['l3'], gapsAfter: [] });
    expect(partsOf([askedOf('Fix it'), saidOf('Done.'), gap])).toMatchObject({ gapsBefore: [], newest: ['l1'], gapsAfter: ['gap'] });
  });

  it('keeps the parts of a message that was not heard whole together', () => {
    const cut: LineBody = { kind: 'words', text: 'Begins', shown: null, told: null, heard: { kind: 'not-whole', behind: ['ends'] } };
    expect(partsOf([askedOf('Fix it'), cut], WHOLE)).toMatchObject({ newest: ['l1', 'l1 gap 0', 'l1 part 0'], newestText: 'Beginsends', way: [] });
  });
});
