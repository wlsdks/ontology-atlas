import { keptPanels } from '../kept-panels';
import { createAnswerTurns } from './answer-turns';
import { questionAnswer } from './question-answer';

/** The app session's answers, one state for Needs you and Unverified; memory only. */
export const answerTurns = createAnswerTurns(questionAnswer, keptPanels);
