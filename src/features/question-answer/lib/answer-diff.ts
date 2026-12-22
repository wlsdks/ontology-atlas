import { answerDoneLine, answerStamp, type AnswerSubject } from './answer-request';

/** The document change an answer request asks the agent to make, before it is sent. */
export interface AnswerDiff {
  /** The concept document, folder-relative. */
  path: string;
  /** The line the agent removes from the uncertainty section, as the reader folded it. */
  removed: string;
  /** The answer exactly as typed; empty while nothing is typed. */
  answer: string;
  /** What follows the answer in the document's body (`answerStamp`). */
  stamp: string;
  /** The done item that keeps the section from emptying, when this is its last open line. */
  done: string | null;
}

/**
 * The change `buildAnswerRequest` asks the agent to make: remove the line, write the answer
 * followed by its stamp, and leave the done item when nothing else stays open. The agent places
 * the answer where it belongs in the body; the words, the stamp and the item are the request's own.
 */
export function answerDiff(input: {
  slug: string;
  statement: string;
  answer: string;
  subject: AnswerSubject;
  today: string;
  /** No other line of the concept stays in its uncertainty section. */
  lastOpen: boolean;
}): AnswerDiff {
  return {
    path: `${input.slug}.md`,
    removed: input.statement,
    answer: input.answer.trim() === '' ? '' : input.answer,
    stamp: answerStamp(input.subject, input.today),
    done: input.lastOpen ? answerDoneLine(input.subject, input.today) : null,
  };
}
