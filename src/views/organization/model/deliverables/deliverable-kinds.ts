import type { DeliverableKind, DeliverableMark } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The kinds in the order the menu offers them: scope and the note first, by the evidence for each. */
export const DELIVERABLE_KINDS: readonly DeliverableKind[] = ['scope', 'field-note', 'weekly'];

/** The kinds that go to the customer: their copy is held while a line carries a speaker's words. */
export function isForCustomer(kind: DeliverableKind | null): boolean {
  return kind === 'weekly' || kind === 'scope';
}

/** The seven marks, weakest first: the order the counts line and the legend read in. */
export const DELIVERABLE_MARKS: readonly DeliverableMark[] = ['unsupported', 'gone', 'unknown', 'unsettled', 'said', 'seen', 'paper'];

/** A section of a kind: whether it states or proposes, and one sentence on what goes in it. */
export interface KindSection {
  title: string;
  states: boolean;
  guide: string;
}

interface KindWords {
  name: string;
  reader: string;
  sections: readonly KindSection[];
}

/** What the write request says of each kind, in the two languages it is written in. */
export const KIND_REQUEST_WORDS: Readonly<Record<'ko' | 'en', Readonly<Record<DeliverableKind, KindWords>>>> = {
  ko: {
    weekly: {
      name: '주간 보고',
      reader: '고객사 임원(이 일을 맡긴 사람)',
      sections: [
        { title: '지금 상태', states: true, guide: '무엇이 확인됐고 무엇이 막혀 있는지 두세 줄' },
        { title: '이번 주에 알게 된 것', states: true, guide: '새로 확인한 것, 문서와 실제가 다른 곳' },
        { title: '정해 주셔야 할 것', states: true, guide: '줄마다 결정 문서 하나, 누가 정하는 자리인지' },
        { title: '기다리는 것', states: true, guide: '줄마다 약속 문서 하나, 기한과 함께' },
        { title: '다음 주', states: false, guide: '다음 주에 할 일' },
      ],
    },
    scope: {
      name: '범위 제안서',
      reader: '고객사 임원(이 일을 맡긴 사람)',
      sections: [
        { title: '문제', states: true, guide: '고객이 풀려는 문제' },
        { title: '확인한 것', states: true, guide: '문서와 실제가 다른 곳, 규모를 정하는 수치' },
        { title: '제안하는 범위', states: false, guide: '이번에 할 것' },
        { title: '범위 밖', states: false, guide: '이번에 하지 않을 것' },
        { title: '고객이 해 주실 것', states: false, guide: '접근, 결정, 자료' },
        { title: '성공을 어떻게 확인할지', states: false, guide: '끝났을 때 무엇을 재서 판단할지' },
        { title: '아직 모르는 것', states: true, guide: '폴더에서 답이 없거나 어긋난 채인 것' },
      ],
    },
    'field-note': {
      name: '제품팀 메모',
      reader: '우리 회사 제품팀',
      sections: [
        { title: '고객', states: true, guide: '어떤 고객이고 무엇을 하려는지' },
        { title: '관찰한 것', states: true, guide: '현장에서 확인한 일하는 방식, 문서와 실제가 다른 곳' },
        { title: '고객이 요청한 것', states: true, guide: '고객이 요청한 것, 누가 요청했는지의 자리' },
        { title: '지금 어떻게 버티는지', states: true, guide: '제품이 없어서 지금 어떻게 일하고 있는지' },
        { title: '권고', states: false, guide: '제품팀이 할 일, 요청 목록이 아니라 권고로' },
      ],
    },
  },
  en: {
    weekly: {
      name: 'Weekly update',
      reader: "the customer's sponsor (who commissioned this work)",
      sections: [
        { title: 'Where things stand', states: true, guide: 'what is confirmed and what is blocked, in two or three lines' },
        { title: 'What we learned', states: true, guide: 'what was newly confirmed, where paper and practice differ' },
        { title: 'Decisions needed', states: true, guide: 'one decision document per line, and which seat decides it' },
        { title: 'Waiting on', states: true, guide: 'one commitment document per line, with its due date' },
        { title: 'Next week', states: false, guide: 'what happens next week' },
      ],
    },
    scope: {
      name: 'Scope',
      reader: "the customer's sponsor (who commissioned this work)",
      sections: [
        { title: 'The problem', states: true, guide: 'the problem the customer wants solved' },
        { title: 'What we found', states: true, guide: 'where paper and practice differ, the figures the work is sized by' },
        { title: 'Proposed scope', states: false, guide: 'what this work does' },
        { title: 'Out of scope', states: false, guide: 'what this work does not do' },
        { title: 'What we need from you', states: false, guide: 'access, decisions, material' },
        { title: 'How we will know it worked', states: false, guide: 'what is measured at the end to judge it' },
        { title: 'Open questions', states: true, guide: 'what the folder has no answer to, or still two answers' },
      ],
    },
    'field-note': {
      name: 'Note to the product team',
      reader: "your own company's product team",
      sections: [
        { title: 'The customer', states: true, guide: 'who the customer is and what they are trying to do' },
        { title: 'What we observed', states: true, guide: 'how the work is really done, where paper and practice differ' },
        { title: 'What they asked for', states: true, guide: 'what the customer asked for, and the seat that asked' },
        { title: 'How they cope today', states: true, guide: 'how they work today without the product' },
        { title: 'What we recommend', states: false, guide: 'what the product team should do, as a recommendation, not a list of requests' },
      ],
    },
  },
};
