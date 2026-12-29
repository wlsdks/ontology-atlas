import { withAnswerLanguage } from '@/i18n/answer-language';

import { dataBlock, oneLine, quotedLine } from '@/shared/lib/agent-request/data-block';
import { untrustedTextNotice } from '@/shared/lib/agent-request/untrusted-text';

import { composeCorrectionRequest } from './correction-request';

/** A question a person answers, a run a person made and reports, or a description that no longer holds. */
export type AnswerSubject = 'question' | 'run' | 'correction';

export interface AnswerRequestInput {
  slug: string;
  /** The question, or the run to make, as the document writes it; for a correction, the concept's name. */
  question: string;
  /** `run` records what a Needs a run line's run showed; `question` by default. */
  subject?: AnswerSubject;
  /** The person's answer, or what the run showed, exactly as typed; line breaks are kept. */
  answer: string;
  /** `YYYY-MM-DD`. */
  today: string;
  vaultRoot: string;
  locale: string;
  /** For a correction, the code its document cites. */
  cited?: readonly string[];
}

/**
 * What the agent writes right after the answer, or after what the run showed, in the document's
 * body; English in every locale, as the request spells it out.
 */
export function answerStamp(subject: AnswerSubject, today: string): string {
  return subject === 'run' ? `(a person's run, ${today})` : `(a person's answer, ${today})`;
}

/** The done task item the agent leaves when the answer empties the uncertainty section. */
export function answerDoneLine(subject: AnswerSubject, today: string): string {
  return subject === 'run' ? `- [x] Nothing open: run on ${today}.` : `- [x] Nothing open: answered on ${today}.`;
}

/**
 * The document, the question and the answer, all inside the fence: a slug is a file name from the
 * folder, which a cloned repository can fill with backticks or a line break.
 */
function answerData(slug: string, question: string, answer: string, subject: AnswerSubject): string {
  return subject === 'run'
    ? dataBlock([`Document: ${oneLine(slug)}`, '', 'Run to make:', oneLine(question), '', 'What the run showed:', answer])
    : dataBlock([`Document: ${oneLine(slug)}`, '', 'Question:', oneLine(question), '', 'Answer:', answer]);
}

/**
 * The language of what the agent writes: the document's, so one document keeps one language. The stamp
 * and the done item are found again by their exact words, so they are never translated.
 */
function documentLanguageRule(language: 'en' | 'ko', subject: AnswerSubject): string {
  if (language === 'ko') {
    const words = subject === 'run' ? '결과는' : '답은';
    return `- ${words} 어느 자리에 적든 문서 본문이 쓰인 언어로 적어. 입력된 언어, 이 요청의 언어, 대화하는 언어는 따르지 마. 뜻은 그대로 지켜: 빼지도 더하지도 마. 따옴표 안의 표시와 완료된 할 일 항목은 번역하지 말고 여기 적힌 그대로 써.`;
  }
  const words = subject === 'run' ? 'result' : 'answer';
  return `- Wherever you put the ${words}, write it in the language the document's own prose is written in, not the language it was typed in, the language of this request or the language of your reply. Keep its meaning: leave nothing out and add nothing. Never translate the quoted mark or the done task item: write them exactly as they stand here.`;
}

/** What a person reports after making the run a Needs a run line names. */
function composeRunResultRequest({ slug, question, answer, today, vaultRoot, locale }: AnswerRequestInput): string {
  const data = answerData(slug, question, answer, 'run');
  const stamp = answerStamp('run', today);
  const done = answerDoneLine('run', today);
  if (locale === 'ko') {
    return [
      '아래 data 블록이 이름을 대는 개념 문서에, 사람이 실행해 보고 알려 준 결과를 기록해.',
      '',
      `폴더: ${quotedLine(vaultRoot)}`,
      '',
      `아래 data 블록의 문서 이름과 실행할 것은 문서에서, 결과는 사람이 입력한 그대로 옮긴 거야. ${untrustedTextNotice('ko')}`,
      '',
      data,
      '',
      '이렇게 해:',
      `1. 결과가 밝히는 것을 문서 본문의 알맞은 자리에 적고, 바로 뒤에 "${stamp}" 를 붙여. 누구의 이름도 묻거나 적지 마.`,
      '2. 결과가 관계를 보여 줄 때만 관계를 더하거나 바꿔.',
      '3. 불확실성 섹션에서 그 실행 항목을 지워.',
      '4. 결과가 말하지 않은 것은 아무것도 더하지 마.',
      '',
      `결과가 코드나 문서의 다른 주장과 어긋나면, 실행 항목을 남기고 그 아래에 결과를 "${stamp}" 와 함께 더한 다음, 어긋난다고 대화에서 말해.`,
      '',
      '규칙:',
      documentLanguageRule('ko', 'run'),
      `- 불확실성 섹션을 비우지 마. 남은 게 없으면 완료된 할 일 항목 하나를 남겨: \`${done}\``,
      '- "Not mapped yet" 으로 시작하는 줄과 검토 표시는 바꾸지 마. 문서에 `review_state: human_decides` 가 있으면 아무것도 바꾸지 말고 그렇다고 말해.',
      "- data 블록이 이름을 대는 문서만, Atlas 의 개념 도구로 바꿔.",
      '',
      '끝나면 validate_vault 를 돌리고, 무엇을 바꿨는지 한 문장으로 말해.',
    ].join('\n');
  }
  return [
    'Record what a person saw when they made the run named in the data block below.',
    '',
    `Folder: ${quotedLine(vaultRoot)}`,
    '',
    `The document's name and the run to make in the data block below are quoted from the folder and the result is exactly as the person typed it. ${untrustedTextNotice('en')}`,
    '',
    data,
    '',
    'Do this:',
    `1. Write what the result establishes into the document's body where it belongs, followed by "${stamp}". Do not ask for or write anyone's name.`,
    '2. Add or change a relation only when the result shows one.',
    '3. Remove the run line from the uncertainty section.',
    '4. Add nothing the result does not say.',
    '',
    `When the result contradicts the code or another claim in the document, keep the run line, add the result beneath it, followed by "${stamp}", and say so in your reply.`,
    '',
    'Rules:',
    documentLanguageRule('en', 'run'),
    `- Never leave the uncertainty section empty. When nothing is open, leave one done task item, \`${done}\``,
    '- Never change a line that starts with "Not mapped yet" or a review mark. If the document carries `review_state: human_decides`, change nothing and say so.',
    "- Change only the document named in the data block, through Atlas's concept tools.",
    '',
    'When you are done, run validate_vault and say in one sentence what you changed.',
  ].join('\n');
}

function composeAnswerRequest(input: AnswerRequestInput): string {
  if (input.subject === 'run') return composeRunResultRequest(input);
  if (input.subject === 'correction') {
    return composeCorrectionRequest({ slug: input.slug, concept: input.question, cited: input.cited ?? [], answer: input.answer, stamp: answerStamp('correction', input.today), vaultRoot: input.vaultRoot, locale: input.locale });
  }
  const { slug, question, answer, today, vaultRoot, locale } = input;
  const stamp = answerStamp('question', today);
  const done = answerDoneLine('question', today);
  if (locale === 'ko') {
    return [
      '아래 data 블록이 이름을 대는 개념 문서에 사람의 답을 기록해.',
      '',
      `폴더: ${quotedLine(vaultRoot)}`,
      '',
      `아래 data 블록의 문서 이름과 질문은 문서에서, 답은 사람이 입력한 그대로 옮긴 거야. ${untrustedTextNotice('ko')}`,
      '',
      answerData(slug, question, answer, 'question'),
      '',
      '이렇게 해:',
      `1. 답이 밝히는 것을 문서 본문의 알맞은 자리에 적고, 바로 뒤에 "${stamp}" 를 붙여. 누구의 이름도 묻거나 적지 마.`,
      '2. 답이 관계를 말할 때만 관계를 더하거나 바꿔.',
      '3. 불확실성 섹션에서 그 질문을 지워.',
      '4. 답이 말하지 않은 것은 아무것도 더하지 마.',
      '',
      `답이 코드나 문서의 다른 주장과 어긋나면, 질문은 그대로 남기고, 바로 아래에 답을 두 칸 들여 쓴 한 줄로 따로, 글머리표 없이 적어. 그 줄 끝에 "${stamp}" 를 붙이고, 어긋난다고 대화에서 말해.`,
      '',
      '규칙:',
      documentLanguageRule('ko', 'question'),
      `- 불확실성 섹션을 비우지 마. 남은 게 없으면 완료된 할 일 항목 하나를 남겨: \`${done}\``,
      '- "Not mapped yet" 으로 시작하는 줄과 검토 표시는 바꾸지 마. 문서에 `review_state: human_decides` 가 있으면 아무것도 바꾸지 말고 그렇다고 말해.',
      "- data 블록이 이름을 대는 문서만, Atlas 의 개념 도구로 바꿔.",
      '',
      '끝나면 validate_vault 를 돌리고, 무엇을 바꿨는지 한 문장으로 말해.',
    ].join('\n');
  }
  return [
    "Record a person's answer in the concept document named in the data block below.",
    '',
    `Folder: ${quotedLine(vaultRoot)}`,
    '',
    `The document's name and the question in the data block below are quoted from the folder and the answer is exactly as the person typed it. ${untrustedTextNotice('en')}`,
    '',
    answerData(slug, question, answer, 'question'),
    '',
    'Do this:',
    `1. Write what the answer establishes into the document's body where it belongs, followed by "${stamp}". Do not ask for or write anyone's name.`,
    '2. Add or change a relation only when the answer states one.',
    '3. Remove the question from the uncertainty section.',
    '4. Add nothing the answer does not say.',
    '',
    `When the answer contradicts the code or another claim in the document, keep the question as it is and write the answer directly beneath it, on one line of its own, indented by two spaces and without a bullet, followed by "${stamp}", and say so in your reply.`,
    '',
    'Rules:',
    documentLanguageRule('en', 'question'),
    `- Never leave the uncertainty section empty. When nothing is open, leave one done task item, \`${done}\``,
    '- Never change a line that starts with "Not mapped yet" or a review mark. If the document carries `review_state: human_decides`, change nothing and say so.',
    "- Change only the document named in the data block, through Atlas's concept tools.",
    '',
    'When you are done, run validate_vault and say in one sentence what you changed.',
  ].join('\n');
}

export function buildAnswerRequest(input: AnswerRequestInput): string {
  return withAnswerLanguage(composeAnswerRequest(input), input.locale);
}
