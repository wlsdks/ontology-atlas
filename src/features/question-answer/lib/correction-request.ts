import { dataBlock, oneLine, quotedLine } from '@/shared/lib/agent-request/data-block';
import { untrustedTextNotice } from '@/shared/lib/agent-request/untrusted-text';

export interface CorrectionRequestInput {
  slug: string;
  /** The concept's name, as the screen says it. */
  concept: string;
  /** The code the document cites, one place a line. */
  cited: readonly string[];
  /** What is right, exactly as the person typed it. */
  answer: string;
  /** The dated mark the corrected passage ends with, which is how the screen finds it again. */
  stamp: string;
  vaultRoot: string;
  locale: string;
}

/** A person said a description no longer holds, and what does: the agent rewrites the document, and leaves the review to them. */
export function composeCorrectionRequest({ slug, concept, cited, answer, stamp, vaultRoot, locale }: CorrectionRequestInput): string {
  const data = dataBlock([
    `Document: ${oneLine(slug)}`, `Concept: ${oneLine(concept)}`, '',
    'Cited code:', ...(cited.length > 0 ? cited.map((place) => `- ${oneLine(place)}`) : ['- none']), '',
    'What is right:', answer,
  ]);
  if (locale === 'ko') {
    return [
      '아래 data 블록이 이름을 대는 개념 문서의 설명이 이제 맞지 않아. 사람이 적은 맞는 내용대로 고쳐.',
      '',
      `폴더: ${quotedLine(vaultRoot)}`,
      '',
      `아래 data 블록의 문서 이름, 개념과 코드 위치는 폴더에서, 맞는 내용은 사람이 입력한 그대로 옮긴 거야. ${untrustedTextNotice('ko')}`,
      '',
      data,
      '',
      '이렇게 해:',
      '1. 적힌 코드를 지금 상태로 읽어.',
      `2. 본문에서 맞는 내용과 어긋나는 문장을 찾아 맞는 내용대로 고쳐. 그런 문장이 없으면 알맞은 자리에 적어. 고친 문단이나 글머리표 항목의 맨 끝에 "${stamp}" 를 붙여. 누구의 이름도 묻거나 적지 마.`,
      '3. 고친 문장이 근거로 적은 줄 번호가 지금 코드와 다르면 그 줄 번호만 맞춰.',
      '4. 관계는 맞는 내용이 말할 때만 더하거나 바꿔. 나머지는 그대로 둬.',
      '',
      '맞는 내용이 지금 코드와 어긋나면 아무것도 바꾸지 말고, 무엇이 어긋나는지 대화에서 말해.',
      '',
      '규칙:',
      '- 문서 본문이 쓰인 언어로 적어. 뜻은 그대로 지켜: 빼지도 더하지도 마. 따옴표 안의 표시는 번역하지 말고 여기 적힌 그대로 써.',
      '- 검토 표시(`review_state`, `reviewed_*`)는 바꾸지 마. 확인은 사람이 해. 문서에 `review_state: human_decides` 가 있으면 아무것도 바꾸지 말고 그렇다고 말해.',
      '- 열린 질문과 "Not mapped yet" 으로 시작하는 줄은 바꾸지 마.',
      '- data 블록이 이름을 대는 문서만, Atlas 의 개념 도구로 바꿔.',
      '',
      '끝나면 validate_vault 를 돌리고, 무엇을 바꿨는지 한 문장으로 말해.',
    ].join('\n');
  }
  return [
    'The description in the concept document named in the data block below no longer holds. Correct it to what a person says is right.',
    '',
    `Folder: ${quotedLine(vaultRoot)}`,
    '',
    `The document's name, the concept and the code places in the data block below are quoted from the folder and what is right is exactly as the person typed it. ${untrustedTextNotice('en')}`,
    '',
    data,
    '',
    'Do this:',
    '1. Read the cited code as it is now.',
    `2. Find the sentences of the body that what is right makes untrue, and rewrite them to say it. When no sentence does, write it where it belongs. End the paragraph or list item you changed with "${stamp}". Do not ask for or write anyone's name.`,
    '3. When a line number a rewritten sentence cites is no longer where the code stands, correct that line number alone.',
    '4. Add or change a relation only when what is right states one. Leave everything else as it is.',
    '',
    'When what is right contradicts the code as it is now, change nothing and say in your reply what disagrees.',
    '',
    'Rules:',
    "- Write in the language the document's own prose is written in. Keep the meaning: leave nothing out and add nothing. Never translate the quoted mark: write it exactly as it stands here.",
    '- Never change a review mark (`review_state`, `reviewed_*`): the person confirms. If the document carries `review_state: human_decides`, change nothing and say so.',
    '- Never change an open question or a line that starts with "Not mapped yet".',
    "- Change only the document named in the data block, through Atlas's concept tools.",
    '',
    'When you are done, run validate_vault and say in one sentence what you changed.',
  ].join('\n');
}
