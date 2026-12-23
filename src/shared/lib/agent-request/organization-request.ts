import { dataBlock, oneLine } from './data-block';
import type { OrganizationMeasures } from '../vault-folder/native-vault/tauri-organization';
import { ORGANIZATION_TEMPLATE_PATH } from '../vault-folder/organization-template';

/*
 * What every request into an organization folder shares, whichever screen sends it: Organization's
 * read and repair, Measures' find, Deliverables' writes. The request texts stay with their screens.
 */

/** One turn reads at most this many source files: the probe read seven and kept every quote exact. */
export const READ_SOURCES_LIMIT = 8;

/** The shape file every writer is handed, inside the open folder. */
export const ORGANIZATION_SHAPE_PATH = ORGANIZATION_TEMPLATE_PATH;

/** The rules every request into the folder carries, the first and the repair alike. */
export const WHAT_NOT_TO_DO: Readonly<Record<'en' | 'ko', readonly string[]>> = {
  en: [
    '## What not to do',
    '',
    '- Do not write a claim without a quote from a file under `sources/`.',
    '- Do not record an opinion about a person, anything about a person\'s health or private life, or a rumour with no speaker.',
    '- Do not write outside `organization/`, and do not change any file under `sources/`. Never add or remove `ruled_out`.',
    '- Do not add keys, types or relations the shape file does not list. If something important does not fit, leave it out of the documents and list it in your reply to me, with the file it came from.',
  ],
  ko: [
    '## 하지 말 것',
    '',
    '- `sources/` 아래 파일에서 가져온 인용 없이 주장을 쓰지 마.',
    '- 사람에 대한 의견, 사람의 건강이나 사생활, 말한 사람이 없는 소문을 적지 마.',
    '- `organization/` 밖에 쓰지 말고, `sources/` 아래 파일은 바꾸지 마. `ruled_out` 은 더하지도 지우지도 마.',
    '- 모양 파일에 없는 키, 종류, 관계를 더하지 마. 중요한데 맞지 않으면 문서에는 넣지 말고, 나에게 보내는 답에 그것이 나온 파일과 함께 적어.',
  ],
};

/** How every request into the folder asks the agent to read: each shell command stops the turn on a card. */
export const HOW_TO_READ: Readonly<Record<'en' | 'ko', string>> = {
  en: 'Read each file with your file-reading tool, one file at a time. Run no shell command, not `cat`, `ls`, `grep` or `cd`: each command waits for my approval.',
  ko: '파일은 파일 읽기 도구로 한 번에 하나씩 읽어. `cat`, `ls`, `grep`, `cd` 같은 셸 명령은 실행하지 마. 명령마다 내 승인을 기다려야 해.',
};

/** Every value from the folder sits inside a fence: a file name or a title can hold backticks or a line break. */
export function folderBlock(vaultRoot: string): string {
  return dataBlock([oneLine(vaultRoot)]);
}

/** One table row's cell: on one line, and never a column separator. */
export function tableCell(text: string): string {
  return oneLine(text).replace(/\|/g, '/');
}

/** How a number a goal is judged by is written as a measure on the goal; each request ends it with what to do with any other number. */
const MEASURE_RULE: Readonly<Record<'en' | 'ko', string>> = {
  en: 'When a source gives the number a goal is judged by, write it on that goal\'s document as a measure, all under one `name`: `says: measure` with what is counted in `value` and its `unit`; `says: reading` for each value, with the day it was read in `when` and, when the source gives it, how many cases it rests on in `sample`; `says: at_most` or `says: at_least` for the number to reach, with `judged` when the source names the day it is judged. A reading\'s and a target\'s `value` is the plain number alone (`14`, `11.2`): no unit, no words, no thousands separator. A value said with words around it is a reading only when the source gives the number itself: "about 14 days" is the reading `14`, its words kept in the quote; "about two weeks" is no reading. When the source does not say what is counted, write the reading and ask what is counted under the goal\'s `## Open questions`. Use a measure name the goal already has when it is the same number.',
  ko: '목표를 판단하는 숫자를 원자료가 말하면 그 목표의 문서에 지표로 적어. 모두 `name` 하나 아래에: 무엇을 세는지는 `says: measure` 의 `value` 에, 단위는 `unit` 에. 값마다 `says: reading` 을 쓰고, 읽은 날은 `when` 에, 원자료가 몇 건에 바탕을 두는지 말하면 그 수는 `sample` 에. 도달할 숫자는 `says: at_most` 나 `says: at_least` 로 쓰고, 원자료가 판단하는 날을 말하면 `judged` 에. 값과 목표의 `value` 는 숫자만 적어(`14`, `11.2`). 단위도, 말도, 천 단위 쉼표도 붙이지 마. 말이 붙은 값은 원자료가 숫자 자체를 말할 때만 값이야: "14일쯤" 은 값 `14` 이고 그 말은 인용에 남아. "2주쯤" 은 값이 아니야. 무엇을 세는지 원자료가 말하지 않으면 값은 적고, 무엇을 세는지는 그 목표의 `## Open questions` 에 질문으로 적어. 같은 숫자면 그 목표에 이미 있는 지표 이름을 그대로 써.',
};

/** Reading the sources: the step after the facts, where a number that is not a goal's measure stays a fact. */
export const READ_MEASURE_STEP: Readonly<Record<'en' | 'ko', string>> = {
  en: `${MEASURE_RULE.en} Any other number stays a fact.`,
  ko: `${MEASURE_RULE.ko} 다른 숫자는 사실로 남겨.`,
};

/** Finding measures: the turn writes only measures and open questions, so any other number is left out. */
export const FIND_MEASURE_STEP: Readonly<Record<'en' | 'ko', string>> = {
  en: `${MEASURE_RULE.en} Leave any other number out.`,
  ko: `${MEASURE_RULE.ko} 다른 숫자는 빼.`,
};

/**
 * The four rules a `then` and a step's doer keep, each a sentence of its own so a request can be
 * held to carry every one: a `then` joins two steps, never the process; its quote gives the order;
 * a step whose place the source does not give gets a question, not a `then`; a doer only where a
 * source names one for that step.
 */
export const FLOW_ORDER_RULES: Readonly<Record<'stepToStep' | 'orderQuote' | 'placeUnknown' | 'doerStated', Readonly<Record<'en' | 'ko', string>>>> = {
  stepToStep: {
    en: 'A `then` goes from one step to the next step. It never starts or ends at the process itself.',
    ko: '`then` 은 한 단계에서 다음 단계로 가. 업무 자체에서 시작하거나 업무 자체로 끝나면 안 돼.',
  },
  orderQuote: {
    en: 'The quote of a `then` gives the order: an arrow such as "A → B", a sentence with then, after or next, or, in a numbered list the source introduces as an order, the numbered line of the step the case goes to.',
    ko: '`then` 의 인용은 순서를 말하는 말이어야 해. "A → B" 같은 화살표, "다음에", "그 뒤", "이어서" 같은 문장, 또는 원자료가 순서라고 소개한 번호 목록에서 건이 가는 단계의 번호 줄이야.',
  },
  placeUnknown: {
    en: 'When a source says a step happens only in some cases, or is skipped, but not after which step, write no `then`. Add an open question on that step: after which step does it happen? Name the seat to ask when the source names one.',
    ko: '원자료가 어떤 단계가 일부 경우에만 있거나 건너뛴다고 하면서 어느 단계 다음인지 말하지 않으면 `then` 을 적지 마. 그 단계에 "어느 단계 다음에 하나요?" 라는 열린 질문을 적고, 원자료가 물어볼 자리를 말하면 그 자리도 적어.',
  },
  doerStated: {
    en: 'Write who does a step (`done_by`) only when a source says it for that step.',
    ko: '단계를 누가 하는지(`done_by`)는 원자료가 그 단계에 대해 말할 때만 적어.',
  },
};

const ORDER_RULES = (locale: 'en' | 'ko') => Object.values(FLOW_ORDER_RULES).map((rule) => rule[locale]).join(' ');

/** How the steps of a piece of recurring work and their order are written, for the read and for Find the flow in the sources. */
export const FLOW_RULE: Readonly<Record<'en' | 'ko', string>> = {
  en: `When a source describes a piece of recurring work in order, write its steps: each step is a \`work\` document that says \`part_of\` the work it is a step of, and each step says \`then\` of the step a case goes to next. ${ORDER_RULES('en')} When the source gives the condition under which a case goes that way, write it in \`if\`, one line, as the source gives it. Keep the paths apart: what a manual or a policy says is one set of \`then\` claims with \`basis: written\`, and what someone said or what the engineer watched is another, each with its own basis, even where they agree. Write only the steps a source names, never one inferred to join two others; keep a source's own steps, and put them under another step with \`part_of\` only when the source itself does. When the order is unclear, write an open question on the work instead of guessing.`,
  ko: `원자료가 되풀이되는 업무를 순서대로 설명하면 그 단계를 적어. 단계 하나가 \`work\` 문서 하나고, 자기가 속한 업무를 \`part_of\` 로 가리켜. 단계마다 건이 다음에 가는 단계를 \`then\` 으로 적어. ${ORDER_RULES('ko')} 어떤 조건일 때 그쪽으로 가는지 원자료가 말하면 \`if\` 에 한 줄로, 원자료가 말한 그대로 적어. 길은 섞지 마: 매뉴얼이나 규정이 말하는 것은 \`basis: written\` 인 \`then\` 주장 한 벌이고, 누가 말한 것이나 엔지니어가 지켜본 것은 각자의 basis 를 가진 다른 한 벌이야. 둘이 같더라도 따로 적어. 원자료가 이름을 댄 단계만 적고, 두 단계를 잇느라 짐작한 단계는 만들지 마. 원자료의 단계는 그대로 두고, 원자료가 직접 그렇게 말할 때만 \`part_of\` 로 다른 단계 아래에 넣어. 순서가 분명하지 않으면 짐작하지 말고 그 업무에 열린 질문을 적어.`,
};

/** Where a note typed by hand through Atlas lands, one file per note: `<date>-<n>.md`. */
export const NOTES_FOLDER = 'sources/notes';

const HAND_NOTE = new RegExp(`^${NOTES_FOLDER}/(\\d{4}-\\d{2}-\\d{2})-(\\d+)\\.md$`, 'u');
const LEADING_DAY = /^\d{4}-\d{2}-\d{2}/u;

/** Whether `path` is a note typed by hand through Atlas, whose words a read or Add a value already wrote as claims. */
export function isHandNote(path: string): boolean {
  return HAND_NOTE.test(path);
}

/** The day a hand-typed note was written and its number that day, or null for any other source. */
export function handNoteDay(path: string): { day: string; n: number } | null {
  const named = HAND_NOTE.exec(path);
  return named ? { day: named[1], n: Number(named[2]) } : null;
}

/** The day a source's file name starts with (`2026-11-09-kickoff.md`), or null when it names none. */
function sourceDay(path: string): string | null {
  return LEADING_DAY.exec(path.slice(path.lastIndexOf('/') + 1))?.[0] ?? null;
}

/**
 * Sources by the day their file name starts with, then by path, in `order`, each once; a name
 * with no day comes after every dated one either way. O(n log n). The whole path would put a
 * `sources/notes/` file after every `sources/2026-...` one, whatever its day.
 */
export function sourcesByDay(files: Iterable<string>, order: 'oldest-first' | 'newest-first'): string[] {
  const direction = order === 'oldest-first' ? 1 : -1;
  const keyed = [...new Set(files)].map((path) => ({ path, day: sourceDay(path) }));
  keyed.sort((a, b) => {
    if (a.day !== b.day) {
      if (a.day === null) return 1;
      if (b.day === null) return -1;
      return (a.day < b.day ? -1 : 1) * direction;
    }
    return a.path === b.path ? 0 : (a.path < b.path ? -1 : 1) * direction;
  });
  return keyed.map(({ path }) => path);
}

/** Each goal's measure names by its slug, in the command's order, so a request asks the agent to reuse them. */
export function measureNamesByGoal(measures: OrganizationMeasures | null): ReadonlyMap<string, readonly string[]> {
  return new Map((measures?.goals ?? []).map((goal) => [goal.slug, goal.measures.map((measure) => measure.name)]));
}
