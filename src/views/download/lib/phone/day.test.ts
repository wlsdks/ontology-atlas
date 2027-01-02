import { describe, expect, it } from 'vitest';
import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import { CHAPTERS } from '../play/chapters';
import { countOf, DAY_STEPS, rowsAt, toldIn } from './day';
import { windowWords } from './window-words';

describe("a phone's day with five tasks", () => {
  it('keeps the same five tasks from the moment the last one is handed over', () => {
    const tasks = rowsAt('handOff', null).map(({ task }) => task).sort();
    expect(tasks).toHaveLength(5);
    for (const step of DAY_STEPS) expect(rowsAt(step, null).map(({ task }) => task).sort()).toEqual(tasks);
  });

  it('has one task waiting until it is answered, and on top where it is asked about', () => {
    expect(countOf(rowsAt('answer', null), 'asks')).toBe(1);
    expect(rowsAt('answer', null)[0]).toEqual({ task: 'refund', is: 'asks', isLit: true });
    expect(countOf(rowsAt('answer', 'allowed'), 'asks')).toBe(0);
    for (const step of ['check', 'overlap', 'merge'] as const) expect(countOf(rowsAt(step, null), 'asks')).toBe(0);
  });

  it('tells every address of a chapter and of a step, and no other', () => {
    for (const id of [...CHAPTERS, 'step-1', 'step-6']) expect(toldIn(id), id).not.toBeNull();
    expect(toldIn('rest')).toBeNull();
    expect(toldIn('toString')).toBeNull();
  });

  it.each([['ko', ko], ['en', en]] as const)('says what the app says in %s', (locale, app) => {
    const { words } = windowWords(locale);
    const { permission } = app.agentTalk;
    expect([words.command, words.allow, words.deny]).toEqual([permission.commandTitle, permission.allowOnce, permission.reject]);
    const { mergeAsk, merged } = app.atlasGit.act;
    expect([words.clean, words.here, words.merge, words.merged]).toEqual([mergeAsk.clean, mergeAsk.here, mergeAsk.go, merged.here]);
  });
});
