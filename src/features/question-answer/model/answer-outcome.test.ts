import { describe, expect, it } from 'vitest';

import { answerOutcome } from './answer-outcome';
import type { AnswerPassage, DocumentAnswers } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';

const ASKED = 'Does a declined card retry once?';
const OTHER = 'Who signs the invoice?';
const TODAY = "(a person's answer, 2026-12-22)";
const EARLIER = "(a person's answer, 2026-12-01)";

const passage = (text: string, extra: Partial<AnswerPassage> = {}): AnswerPassage => ({ line: 12, text, marks: [], stamp: TODAY, under: null, ...extra });
const doc = (questions: string[], passages: AnswerPassage[] = []): DocumentAnswers => ({
  questions: questions.map((statement, index) => ({ line: 30 + index, statement })),
  passages,
});
const outcome = (before: DocumentAnswers, after: DocumentAnswers, turn: Partial<Parameters<typeof answerOutcome>[0]> = {}) =>
  answerOutcome({ before, after, statement: ASKED, ended: 'completed', wrote: true, ...turn });

const RETRY = passage('A declined card is retried once.');

describe('answerOutcome', () => {
  it('is written when the question is gone and a new dated answer stands in the document', () => {
    expect(outcome(doc([ASKED, OTHER]), doc([OTHER], [RETRY]))).toEqual({ outcome: 'written', passage: RETRY });
  });

  it('is kept open when the question stays with the new answer beneath it', () => {
    const beneath = { ...RETRY, under: ASKED };
    expect(outcome(doc([ASKED]), doc([ASKED], [beneath]))).toEqual({ outcome: 'keptOpen', passage: beneath });
  });

  it.each([true, false])('is not written when the agent claims success and the question stays unanswered (wrote: %s)', (wrote) => {
    expect(outcome(doc([ASKED]), doc([ASKED]), { wrote })).toEqual({ outcome: 'notWritten', passage: null });
  });

  it('is lost when the question is gone and no dated answer arrived', () => {
    expect(outcome(doc([ASKED]), doc([]))).toEqual({ outcome: 'lost', passage: null });
  });

  it.each(['cancelled', 'failed'] as const)('is unchanged when a %s turn left the document as it was', (ended) => {
    expect(outcome(doc([ASKED]), doc([ASKED]), { ended, wrote: false })).toEqual({ outcome: 'unchanged', passage: null });
  });

  it.each(['cancelled', 'failed'] as const)('is partly changed when a %s turn wrote, whole answer or not', (ended) => {
    expect(outcome(doc([ASKED]), doc([ASKED]), { ended })).toEqual({ outcome: 'partly', passage: null });
    expect(outcome(doc([ASKED]), doc([], [RETRY]), { ended })).toEqual({ outcome: 'partly', passage: RETRY });
    expect(outcome(doc([ASKED]), doc([]), { ended, wrote: false }).outcome).toBe('partly');
  });

  it('is partly changed when the answer landed in the body and the question was left open', () => {
    expect(outcome(doc([ASKED]), doc([ASKED], [RETRY]))).toEqual({ outcome: 'partly', passage: RETRY });
  });

  describe('with another answer already in the document', () => {
    const signer = passage('The finance lead signs.', { line: 8 });

    it("shows the second of one day's two answers, though the first moved", () => {
      const moved = { ...signer, line: 14 };
      expect(outcome(doc([ASKED], [signer]), doc([], [moved, RETRY]))).toEqual({ outcome: 'written', passage: RETRY });
    });

    it("never takes the day's first answer for the second", () => {
      expect(outcome(doc([ASKED], [signer]), doc([], [signer])).outcome).toBe('lost');
      expect(outcome(doc([ASKED], [signer]), doc([ASKED], [signer])).outcome).toBe('notWritten');
      const reworded = passage('The finance lead signs it.');
      expect(outcome(doc([ASKED], [signer]), doc([], [reworded]))).toEqual({ outcome: 'lost', passage: null });
    });

    it('names no passage when the first was reworded in the same turn, and names it across days', () => {
      const reworded = passage('The finance lead signs it.');
      expect(outcome(doc([ASKED], [signer]), doc([], [reworded, RETRY]))).toEqual({ outcome: 'written', passage: null });
      const old = { ...signer, stamp: EARLIER };
      expect(outcome(doc([ASKED], [old]), doc([], [{ ...reworded, stamp: EARLIER }, RETRY]))).toEqual({ outcome: 'written', passage: RETRY });
    });

    it('sees a second answer replace the one kept beneath the question the same day', () => {
      const kept = passage('It never retries.', { under: ASKED });
      expect(outcome(doc([ASKED], [kept]), doc([], [RETRY]))).toEqual({ outcome: 'written', passage: RETRY });
      const again = { ...RETRY, under: ASKED };
      expect(outcome(doc([ASKED], [kept]), doc([ASKED], [again]))).toEqual({ outcome: 'keptOpen', passage: again });
    });

    it('takes no kept answer for a new one when only its question was removed', () => {
      const kept = passage('It never retries.', { under: ASKED });
      expect(outcome(doc([ASKED], [kept]), doc([], [{ ...kept, under: null }])).outcome).toBe('lost');
    });
  });

  it('is never written when the agent only reworded the question and answered beneath it', () => {
    const beneath = { ...RETRY, under: 'Does a declined card retry?' };
    expect(outcome(doc([ASKED]), doc(['Does a declined card retry?'], [beneath]))).toEqual({ outcome: 'keptOpen', passage: beneath });
  });

  it('is partly changed, not written, when the answer was added on the question\'s own line', () => {
    const joined = passage(`${ASKED} Yes, once.`);
    expect(outcome(doc([ASKED, OTHER]), doc([OTHER], [joined]))).toEqual({ outcome: 'partly', passage: joined });
  });

  it('is never written while another copy of the question is still asked', () => {
    expect(outcome(doc([ASKED, ASKED]), doc([ASKED], [RETRY]))).toEqual({ outcome: 'partly', passage: RETRY });
    expect(outcome(doc([ASKED, ASKED]), doc([ASKED], [{ ...RETRY, under: ASKED }])).outcome).toBe('partly');
    expect(outcome(doc([ASKED, ASKED]), doc([ASKED])).outcome).toBe('notWritten');
  });

  it.each(['', '  '])('takes a stamp with no words beside it (%j) for no answer', (text) => {
    const bare = passage(text);
    expect(outcome(doc([ASKED]), doc([], [bare]))).toEqual({ outcome: 'lost', passage: null });
    expect(outcome(doc([ASKED]), doc([ASKED], [bare]))).toEqual({ outcome: 'notWritten', passage: null });
    expect(outcome(doc([ASKED]), doc([ASKED], [{ ...bare, under: ASKED }])).outcome).toBe('notWritten');
    expect(outcome(doc([ASKED]), doc([ASKED], [bare]), { ended: 'failed', wrote: false })).toEqual({ outcome: 'partly', passage: null });
    expect(outcome(doc([ASKED], [bare]), doc([], [RETRY]))).toEqual({ outcome: 'written', passage: RETRY });
  });

  describe('for a correction, which answers no question', () => {
    const correct = (after: DocumentAnswers, turn = {}) => outcome(doc([OTHER]), after, { subject: 'correction', statement: 'Pay', ...turn });

    it('is written only with the corrected passage in the document', () => {
      expect(correct(doc([OTHER], [RETRY]))).toEqual({ outcome: 'written', passage: RETRY });
      expect(correct(doc([OTHER]))).toEqual({ outcome: 'partly', passage: null });
      expect(correct(doc([OTHER]), { wrote: false })).toEqual({ outcome: 'notWritten', passage: null });
    });

    it.each(['cancelled', 'failed'] as const)('is never written by a %s turn', (ended) => {
      expect(correct(doc([OTHER], [RETRY]), { ended })).toEqual({ outcome: 'partly', passage: RETRY });
      expect(correct(doc([OTHER]), { ended, wrote: false })).toEqual({ outcome: 'unchanged', passage: null });
    });
  });
});
