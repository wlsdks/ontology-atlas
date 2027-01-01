import { describe, expect, it } from 'vitest';

import { EMPTY_BOX, outlivesScreen, ownWords, seatRequest, takeWordsBack, writeIn, type SeatedRequest } from './message-box';

const HALF = 'half of my own message';
const asked = (lead: string, detail: string | null = null): SeatedRequest => ({ lead, detail, full: detail ? `${lead}\n\n${detail}` : lead });
const typed = (draft: string) => writeIn(EMPTY_BOX, draft);
const FIND_X = asked('Find x.\nAnswer in one line.', 'Scope:\nall of it');

describe('a request in a message box', () => {
  it('sets the person’s own words aside, and they return once it is sent or removed', () => {
    const box = seatRequest(typed(HALF), FIND_X);
    expect(box).toEqual({ draft: FIND_X.lead, request: FIND_X, aside: HALF, isReturned: false });
    expect(writeIn(box, '')).toEqual({ ...typed(HALF), isReturned: true });
    expect(writeIn(writeIn(box, ''), `${HALF}?`), 'theirs again once they write on').toEqual(typed(`${HALF}?`));
    expect(writeIn(writeIn(box, ''), ''), 'cleared by the person, they stay cleared').toEqual(EMPTY_BOX);
  });

  it('gives way to the next one, which the person’s words wait for too', () => {
    const next = asked('Find y.');
    expect(seatRequest(seatRequest(EMPTY_BOX, FIND_X), next)).toEqual({ ...EMPTY_BOX, draft: next.lead, request: next });
    const written = writeIn(seatRequest(typed(HALF), FIND_X), `${FIND_X.lead}\nAnd test it.`);
    expect(seatRequest(written, next).aside).toBe(`${HALF}\n\nAnd test it.`);
  });

  it('keeps the words set aside when the same sentence is asked again on another basis', () => {
    const [cart, order] = ['Scope:\nthe cart', 'Scope:\nthe order'].map((basis) => asked('Is anything missing here?', basis));
    const box = seatRequest(seatRequest(typed(HALF), cart!), order!);
    expect(box).toMatchObject({ draft: order!.lead, request: order, aside: HALF });
    expect(writeIn(box, '').draft).toBe(HALF);
  });

  it('is not written a second time over what the person made of it', () => {
    const edited = writeIn(seatRequest(typed(HALF), FIND_X), 'Find x, please.');
    expect(seatRequest(edited, FIND_X)).toBe(edited);
    expect(seatRequest(typed(FIND_X.lead), FIND_X).aside, 'the same words are not two').toBe('');
  });

  it('that the person rewrote is set aside whole for the next one, and outlives its screen so', () => {
    const edited = 'Find x and y.\nAnswer in one line.';
    const box = writeIn(seatRequest(typed(HALF), FIND_X), edited);
    expect(outlivesScreen(box)).toEqual(typed(`${HALF}\n\n${edited}`));
    expect(seatRequest(box, asked('Find z.')).aside).toBe(`${HALF}\n\n${edited}`);
    expect(outlivesScreen(writeIn(box, FIND_X.lead)), 'put back as it was, it goes as it came').toEqual(typed(HALF));
  });

  it('keeps the words after it when the person takes them back, and none are then left aside', () => {
    const both = takeWordsBack(seatRequest(typed(HALF), FIND_X));
    expect(both).toEqual({ ...EMPTY_BOX, draft: `${FIND_X.lead}\n\n${HALF}`, request: FIND_X });
    expect(ownWords(both)).toBe(HALF);
  });
});

describe('the words of a box that are the person’s own', () => {
  const inBox = (draft: string) => ownWords(writeIn(seatRequest(EMPTY_BOX, FIND_X), draft));

  it.each([
    ['nothing of an untouched request', FIND_X.lead, ''],
    ['what follows its last line', `${FIND_X.lead} And test it.`, 'And test it.'],
    ['paragraphs around it', `Hello.\n\n${FIND_X.lead}\n\nAnd\n\ntest it.`, 'Hello.\n\nAnd\n\ntest it.'],
    ['the whole text once they rewrote a line', 'Find x and y.\nAnswer in one line.', 'Find x and y.\nAnswer in one line.'],
    ['the whole text once they took a line out', 'Find x.\n\nAnd test it.', 'Find x.\n\nAnd test it.'],
    ['all of it, once they wrote another', 'Something else.', 'Something else.'],
  ])('are %s', (_what, draft, own) => {
    expect(inBox(draft)).toBe(own);
  });

  it('are all of a box without a request', () => {
    expect(ownWords(typed(HALF))).toBe(HALF);
  });
});
