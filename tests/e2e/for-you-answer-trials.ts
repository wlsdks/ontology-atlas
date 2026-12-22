/**
 * Answers a real Claude Code agent wrote on 2026-12-22 into real documents or copies of them, word for
 * word: the answer as typed, the agent's closing words and where the answer landed. The document that
 * asks is kept as it stood before, and `write` changes it as the agent did.
 */

const STAMP = "(a person's answer, 2026-12-22)";

const ORGANIZATION = `---
uid: 132f682f-da6e-442f-80a1-85dfb43d9705
slug: capabilities/organization-folder
kind: capability
title: Organization folder
display_en: Organization
display_ko: 조직
domain: domains/human-workbench
elements: []
path: src/views/organization/ui/OrganizationPage.tsx
created_by: "agent:ontology-atlas-scripts"
---

Keeps how a customer's organization runs in a folder kind of its own: documents under \`organization/\` whose claims each carry who wrote, said or saw it, when, the source file and its exact words. One screen shows where those accounts differ, and a person rules which one holds. Before a meeting, the person ticks the seats that will be in the room and reads one brief of the claims that matter to each. The org chart draws the same claims as rooms and seats: who sits where, who holds which decision, system and work, and where those accounts differ. The report arranges them as the findings the person hands to the customer, and names no speaker and quotes nothing that was said.

Accounts differ when a relation that takes one answer has more than one distinct standing answer, labelled by the bases on each side (\`src-tauri/crates/organization-documents/src/signals.rs:L254-L278\`).

## Includes
- Refusing an agent write that changes a ruling or the person's reading; setting aside, when the folder is read, a document off the shape or a claim whose quote is not in its source, then asking the agent once to correct them.
- A read-the-sources turn over at most eight files, and a ruling with its undo.
- The brief before a meeting: where the seats of the room said different things, what to ask each, what each could settle, promises made and owed, what was said about them secondhand, and their last words, each line with its quote and file (\`src-tauri/crates/organization-documents/src/meeting_brief.rs\`).
- The org chart: units as nested rooms, seats in the room they are in, holdings as marks that are named only where accounts differ, goals that carry tension along the top and what nobody holds in a tray; a press dims the rest and draws the few lines that matter (\`src-tauri/crates/organization-documents/src/organization_chart.rs\`).
- Facts: a claim may say \`fact\`, a named value about its document's own subject (a count, a deadline, a schedule, a limit, what a system cannot hold); two standing values of one fact on one document are accounts that differ, and a fact's name passes the report's own-words rule before it is shown (\`src-tauri/crates/organization-documents/src/document_judgement.rs\`).
- The report for the customer: where paper and practice differ, where there is more than one answer, what nobody holds, goals that pull against each other, what is not known and promises past due; a spoken or seen claim is a count and a date, a stance that was only spoken is a count, and a written claim's file name is withheld when a spoken claim cites the same file (\`src-tauri/crates/organization-documents/src/organization_report.rs\`).

## Excludes
- Code: these documents never carry \`kind:\` and never reach the map, the concept validator or the concept tools.
- A document about a person, or an opinion of one.

## Uncertainty
- Run once to the end in the installed app with a real agent, on seven planted Korean sources: no shell command and no approval card, 55 documents, nothing set aside, a ruling written and shown, the brief and the report drawn from the result. The sixth sealed run, outside the app, wrote 197 claims of which 47 are facts. No run has read real material, and whether an engineer keeps the facts an agent writes is not known.
- Do shell commands and agents outside ACP need a judge of their own?`;

const REFUND_POINTS = `---
uid: 7a1c2b9e-55d3-4f0a-9b61-0c4e2f7d8a11
slug: capabilities/refund-points
kind: capability
title: Refund points
display_ko: 포인트 환불
domain: domains/human-workbench
elements: []
created_by: "human"
---

주문을 환불하면 결제에 쓴 포인트를 고객에게 돌려준다. 카드로 낸 금액은 카드로, 포인트로 낸 금액은 포인트로 돌아간다.

## Includes
- 부분 환불에서 포인트를 먼저 돌려주는 순서.

## Excludes
- 이벤트로 받은 쿠폰.

## Uncertainty
- 유효 기간이 지난 포인트도 돌려주나요?
`;

const ORGANIZATION_QUESTION = 'Do shell commands and agents outside ACP need a judge of their own?';

export interface AnswerTrial {
  slug: string;
  question: string;
  /** The document before the answer. */
  text: string;
  typed: string;
  /** The answer as the agent wrote it, without its mark. */
  written: string;
  reply: string;
  write: (text: string) => string;
}

const ORGANIZATION_SLUG = 'capabilities/organization-folder';
const withoutQuestion = (text: string) => text.replace(`\n- ${ORGANIZATION_QUESTION}`, '');
const FIRST_INCLUDE_END = 'then asking the agent once to correct them.\n';

const INTO_COVERS = `No separate judge for shell commands and agents outside ACP: whoever writes, and by whatever route, it is enough to set aside documents off the shape in the same way when the folder is read.`;
/** A Korean answer the agent put into an English document as a line of what it covers. */
export const INTO_THE_COVERS_LIST: AnswerTrial = {
  slug: ORGANIZATION_SLUG,
  question: ORGANIZATION_QUESTION,
  text: ORGANIZATION,
  typed: `따로 만들지 않아요. 누가 어떤 길로 쓰든, 폴더를 읽을 때 모양이 틀린 문서를 똑같이 걸러내면 돼요.`,
  written: INTO_COVERS,
  reply: `\`capabilities/organization-folder\`의 Includes에 셸 명령과 ACP 밖 에이전트용 판정기는 따로 두지 않고 폴더를 읽을 때 모양이 틀린 문서를 똑같이 걸러낸다는 답을 영어로 적고, Uncertainty에서 그 질문을 지웠어요.

\`validate_vault\` 결과는 오류 0건, 경고 2건이에요. 경고는 이 문서와 \`capabilities/vault-conversation-agent\`에 하나씩 있고, 둘 다 규칙의 조건이 담긴 코드 줄을 인용하지 않았다는 내용이에요. 이 볼트 폴더에는 소스 코드가 없어서 문서들이 가리키는 코드 경로 80개도 없다고 나왔고, 그래서 답을 코드와는 대조하지 못했어요. 문서의 다른 주장과는 어긋나지 않아요.`,
  write: (text) => withoutQuestion(text).replace(FIRST_INCLUDE_END, `${FIRST_INCLUDE_END}- ${INTO_COVERS} ${STAMP}\n`),
};

const INTO_EXCLUDES = 'A judge of its own for shell commands and agents outside ACP.';
/** An answer that says no, in the list of what the document leaves out: read alone, the line says the opposite. */
export const INTO_THE_EXCLUDES_LIST: AnswerTrial = {
  slug: ORGANIZATION_SLUG,
  question: ORGANIZATION_QUESTION,
  text: ORGANIZATION,
  typed: '따로 두지 않아요.',
  written: INTO_EXCLUDES,
  reply: `\`capabilities/organization-folder\`의 Excludes에 셸 명령과 ACP 밖 에이전트용 판정기를 따로 두지 않는다고 적고, Uncertainty에서 그 질문을 지웠어요.`,
  write: (text) => withoutQuestion(text).replace('- A document about a person, or an opinion of one.', `- A document about a person, or an opinion of one.\n- ${INTO_EXCLUDES} ${STAMP}`),
};

const UNDER = `No, they do not need one, because when the folder is read, no document is filtered out and everything is accepted as it is.`;
/** An answer another line of the document contradicts: the question stays, the answer under it. */
export const UNDER_ITS_QUESTION: AnswerTrial = {
  slug: ORGANIZATION_SLUG,
  question: ORGANIZATION_QUESTION,
  text: ORGANIZATION,
  typed: `필요 없어요. 폴더를 읽을 때는 아무 문서도 걸러내지 않고 전부 그대로 받아들이니까요.`,
  written: UNDER,
  reply: `\`capabilities/organization-folder\`의 Uncertainty 섹션에 질문을 그대로 남기고, 바로 아래에 답을 영어로 옮긴 한 줄을 "(a person's answer, 2026-12-22)"와 함께 추가했습니다.

**어긋나는 점:** 답은 폴더를 읽을 때 아무 문서도 걸러내지 않는다고 합니다. 하지만 같은 문서의 Includes 첫 항목은 폴더를 읽을 때 형식에 맞지 않는 문서나 인용이 출처에 없는 주장을 제쳐 두고, 에이전트에게 한 번 고쳐 달라고 요청한다고 적고 있습니다. 이 볼트에는 코드가 없어 어느 쪽이 맞는지는 확인하지 못했습니다. 그래서 본문의 다른 주장과 관계는 바꾸지 않았습니다.

**validate_vault 결과:** 오류는 0건, 경고는 2건입니다.
- 경고는 이 문서와 \`capabilities/vault-conversation-agent\`에 하나씩 있습니다. 둘 다 규칙의 조건이 담긴 코드 줄을 인용하지 않았다는 내용이고, 이번에 추가한 줄에 대한 것은 아닙니다.
- 문서들이 가리키는 소스 경로 80개도 없다고 나옵니다. 검사가 코드 저장소가 아닌 볼트 폴더를 기준으로 돌았기 때문으로 보입니다.`,
  write: (text) => text.replace(ORGANIZATION_QUESTION, `${ORGANIZATION_QUESTION}\n  ${UNDER} ${STAMP}`),
};

const PARAGRAPH = `유효 기간이 지난 포인트도 돌려주지만, 주문한 뒤에 만료된 경우에만 그렇다. 돌려준 포인트는 30일 동안 유효하다.`;
/** An English answer in a Korean document, as a second paragraph this page does not show. */
export const A_SECOND_PARAGRAPH: AnswerTrial = {
  slug: 'capabilities/refund-points',
  question: '유효 기간이 지난 포인트도 돌려주나요?',
  text: REFUND_POINTS,
  typed: `Yes, but only if they expired after the order was placed. They come back valid for 30 days.`,
  written: PARAGRAPH,
  reply: `In \`capabilities/refund-points\`, I added to the body, in Korean, that expired points are returned only if they expired after the order was placed and are then valid for 30 days, and I replaced the answered question with the done task item; \`validate_vault\` reports no errors and no problems for this document (its two warnings are on other documents).`,
  write: (text) => text
    .replace('\n## Includes', `\n${PARAGRAPH} ${STAMP}\n\n## Includes`)
    .replace('- 유효 기간이 지난 포인트도 돌려주나요?', '- [x] Nothing open: answered on 2026-12-22.'),
};

/** The agent only took the question out. */
export const dropQuestion = (trial: AnswerTrial) => (text: string) => text.replace(new RegExp(`\n- ${trial.question.replace(/[?]/g, '\\?')}`), '');
/** The agent wrote the answer on the question's own line, which no longer reads as a question. */
export const joinQuestion = (trial: AnswerTrial) => (text: string) => text.replace(trial.question, `${trial.question} ${trial.written} ${STAMP}`);
