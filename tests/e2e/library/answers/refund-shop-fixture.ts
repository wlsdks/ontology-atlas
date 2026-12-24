import { digest } from './library-question-desk-harness';

/** A small shop's folder: a saved answer that found nothing decided, and the decision that came after it. */
export interface RefundShop {
  files: Record<string, string>;
  answer: string;
  /** The decision, which is not in `files`: writing it is what asks for a new answer. */
  decision: { path: string; text: string };
  /** What the agent answers once it has read the decision. */
  rewritten: string;
}

const uid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const project = (title: string) => `---\nuid: ${uid(1)}\nkind: project\ntitle: ${title}\nslug: shop\n---\n# ${title}\n`;

function page(title: string, summary: string, sources: Record<string, string>, body: string, extra: string[] = []) {
  return [
    '---', `title: ${title}`, 'created_by: agent:claude-acp', 'compiled_at: 2026-10-21T01:00:00Z', 'sources:',
    ...Object.keys(sources).map((path) => `  - ${path}`), 'source_hash:',
    ...Object.entries(sources).map(([path, text]) => `  ${path}: ${digest(text)}`),
    'status: draft', `summary: ${summary}`, ...extra, '---', body,
  ].join('\n');
}

function saved(slug: string, question: string, summary: string, cited: Record<string, string>, scope: readonly string[], body: string) {
  return page(question, summary, cited, body, [
    `answer_thread: ${slug}`, 'answer_observed_at: 2026-10-21T01:00:00Z', 'answer_scope_sources:', ...scope.map((path) => `  - ${path}`),
    'answer_source_observations:', ...Object.entries(cited).map(([path, text]) => `  ${path}: ${digest(text)}`),
  ]);
}

function korean(): RefundShop {
  const rule = 'sources/환불-규정-2026-09.md';
  const minutes = 'sources/고객지원-회의록-2026-10-06.md';
  const interview = 'sources/창고-인터뷰-2026-10-20.md';
  const decision = 'sources/환불-결정-2026-11-03.md';
  const sources: Record<string, string> = {
    [rule]: '# 온라인 주문 환불 규정 (2026년 9월 개정)\n\n승인일: 2026-09-15\n이 규정은 2026년 3월 규정을 대신한다.\n\n- 환불 신청은 상품을 받은 날부터 14일 안에 받는다.\n- 환불 신청을 확인한 날부터 영업일 3일 안에 돌려준다.\n',
    [minutes]: '# 고객지원 주간 회의 2026-10-06\n\n참석: 오지안, 윤하람, 배도윤\n\n- 9월 환불 41건 가운데 9건이 영업일 3일을 넘겼다.\n- 그중 7건은 창고 확인을 기다리느라 늦었다.\n- 윤하람: 20만 원이 넘는 환불은 창고 확인 전에 먼저 돌려주면 안 되나? 오지안이 재무와 이야기해 보기로 했다.\n',
    [interview]: '# 창고 담당 배도윤 인터뷰\n\n반품 상자는 하루에 열 개쯤 온다.\n오전에는 출고가 많아서 상자를 오후에 연다.\n저울이 하나라서 상자가 몰리면 다음 날로 넘어간다.\n',
  };
  const answer = 'wiki/answers/large-refunds';
  const question = '20만 원 넘는 환불은 창고 확인 전에 먼저 돌려줘도 되나요?';
  return {
    files: {
      'project.md': project('달빛 원두'),
      ...sources,
      'wiki/refund-rule.md': page('환불 규정 2026-09 (개정)', '14일 안에 받고 영업일 3일 안에 돌려줘요.', { [rule]: sources[rule]! }, `## Summary\n\n14일 안에 받고 영업일 3일 안에 돌려줘요. [[src:${rule}#l7]]\n\n## Facts\n\n- 신청은 14일 안에 받아요. [[src:${rule}#l6]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`),
      'wiki/support-minutes.md': page('고객지원 회의록 2026-10-06', '9월 환불 41건 가운데 9건이 늦었어요.', { [minutes]: sources[minutes]! }, `## Summary\n\n9건이 늦었어요. [[src:${minutes}#l5]]\n\n## Facts\n\n- 7건은 창고 확인을 기다렸어요. [[src:${minutes}#l6]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`),
      'wiki/warehouse.md': page('창고 인터뷰 2026-10-20', '반품 상자는 오후에 열어요.', { [interview]: sources[interview]! }, `## Summary\n\n반품 상자는 오후에 열어요. [[src:${interview}#l4]]\n\n## Facts\n\n- 저울이 하나예요. [[src:${interview}#l5]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`),
      [`${answer}.md`]: saved(answer, question, '아직 된다고 할 근거가 없어요. 10월 6일 회의에서 나온 제안일 뿐, 정해진 것은 없어요.', { [minutes]: sources[minutes]!, [rule]: sources[rule]!, [interview]: sources[interview]! }, Object.keys(sources),
        `## Summary\n\n아직 된다고 할 근거가 없어요. 10월 6일 회의에서 나온 제안일 뿐, 정해진 것은 없어요. [[src:${minutes}#l7]] 지금 규정은 신청을 확인한 날부터 영업일 3일 안에 돌려주라고만 해요. [[src:${rule}#l7]]\n\n## Facts\n\n- 10월 6일 회의에서 윤하람이 20만 원이 넘는 환불을 먼저 돌려주면 안 되는지 물었고, 오지안이 재무와 이야기해 보기로 했어요. [[src:${minutes}#l7]]\n- 9월 환불 41건 가운데 9건이 영업일 3일을 넘겼고, 7건은 창고 확인을 기다리느라 늦었어요. [[src:${minutes}#l5]] [[src:${minutes}#l6]]\n- 창고는 반품 상자를 오후에 열고, 상자가 몰리면 다음 날로 넘어가요. [[src:${interview}#l4]] [[src:${interview}#l5]]\n\n## Decisions\n\n- 정해진 것이 없어요.\n\n## Open questions\n\n- 재무와 이야기한 결과가 무엇인가요?\n\n## Not in sources\n\n- 20만 원이라는 기준을 누가 정했는지 나와 있지 않아요.\n`),
    },
    answer,
    decision: {
      path: decision,
      text: '# 환불 결정 2026-11-03 (20만 원이 넘는 환불)\n\n승인: 대표 한서윤, 2026-11-03\n재무 임도현과 협의했다.\n\n- 20만 원이 넘는 환불도 창고 확인 뒤에 돌려준다.\n- 창고는 2026-11-10부터 20만 원이 넘는 상자를 온 날 먼저 확인한다.\n',
    },
    rewritten: `## Summary\n\n안 돼요. 20만 원이 넘는 환불도 창고 확인 뒤에 돌려줘야 해요. [[src:${decision}#l6]] 대표 한서윤이 2026-11-03에 승인한 결정이에요. [[src:${decision}#l3]] 이전 답은 10월 6일 회의록을 근거로 정해진 것이 없다고 했지만, 그 뒤 나온 이 결정이 질문에 답했어요. [[src:${minutes}#l7]] 대신 창고는 11월 10일부터 20만 원이 넘는 상자를 온 날 먼저 확인해요. [[src:${decision}#l7]]\n\n## Facts\n\n- 10월 6일 회의에서 윤하람이 20만 원이 넘는 환불을 먼저 돌려주면 안 되는지 물었고, 오지안이 재무와 이야기해 보기로 했어요. [[src:${minutes}#l7]]\n- 11월 3일 결정 문서에는 재무 임도현과 협의했다고 적혀 있어요. [[src:${decision}#l4]]\n- 지금 온라인 주문 환불 규정은 2026-09-15에 승인됐어요. [[src:${rule}#l3]]\n- 이 규정의 처리 기한은 신청을 확인한 날부터 영업일 3일이에요. [[src:${rule}#l7]]\n- 창고는 반품 상자를 오후에 열어요. [[src:${interview}#l4]]\n\n## Decisions\n\n- 20만 원이 넘는 환불도 창고 확인 뒤에 돌려줘요. [[src:${decision}#l6]]\n\n## Open questions\n\n- 11월 10일 전에 온 상자는 어떻게 하나요?\n\n## Not in sources\n\n- 20만 원이라는 기준을 누가 정했는지 나와 있지 않아요.\n`,
  };
}

function english(): RefundShop {
  const rule = 'sources/refund-rule-2026-09.md';
  const minutes = 'sources/support-minutes-2026-10-06.md';
  const interview = 'sources/warehouse-interview-2026-10-20.md';
  const decision = 'sources/refund-decision-2026-11-03.md';
  const sources: Record<string, string> = {
    [rule]: '# Refund rule for online orders (September 2026)\n\nApproved: 2026-09-15\nThis rule replaces the one of March 2026.\n\n- A refund is asked for within 14 days of delivery.\n- The money goes back within 3 working days of the request.\n',
    [minutes]: '# Weekly support meeting 2026-10-06\n\nPresent: Jian, Haram, Doyun\n\n- 9 of the 41 refunds in September took longer than 3 working days.\n- 7 of them waited for the warehouse check.\n- Haram: could a refund over $200 be paid before the warehouse check? Jian will talk to finance.\n',
    [interview]: '# Interview with Doyun, warehouse\n\nAbout ten returned boxes come in each day.\nMornings are for shipping, so boxes are opened in the afternoon.\nThere is one scale, so on a busy day boxes wait for the next day.\n',
  };
  const answer = 'wiki/answers/large-refunds';
  const question = 'Can a refund over $200 be paid before the warehouse check?';
  return {
    files: {
      'project.md': project('Moonlight Coffee'),
      ...sources,
      'wiki/refund-rule.md': page('Refund rule 2026-09', 'Asked for within 14 days, paid within 3 working days.', { [rule]: sources[rule]! }, `## Summary\n\nPaid within 3 working days. [[src:${rule}#l7]]\n\n## Facts\n\n- Asked for within 14 days. [[src:${rule}#l6]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`),
      'wiki/support-minutes.md': page('Support meeting 2026-10-06', '9 of 41 September refunds were late.', { [minutes]: sources[minutes]! }, `## Summary\n\n9 refunds were late. [[src:${minutes}#l5]]\n\n## Facts\n\n- 7 waited for the warehouse. [[src:${minutes}#l6]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n`),
      [`${answer}.md`]: saved(answer, question, 'Nothing says it can yet. It was only a suggestion at the meeting of October 6.', { [minutes]: sources[minutes]!, [rule]: sources[rule]!, [interview]: sources[interview]! }, Object.keys(sources),
        `## Summary\n\nNothing says it can yet. It was only a suggestion at the meeting of October 6, and nothing was decided. [[src:${minutes}#l7]] The rule only says the money goes back within 3 working days. [[src:${rule}#l7]]\n\n## Facts\n\n- At the October 6 meeting Haram asked whether a refund over $200 could be paid first, and Jian said they would talk to finance. [[src:${minutes}#l7]]\n- 9 of the 41 refunds in September were late, 7 of them because of the warehouse check. [[src:${minutes}#l5]] [[src:${minutes}#l6]]\n- The warehouse opens returned boxes in the afternoon. [[src:${interview}#l4]]\n\n## Decisions\n\n- Nothing was decided.\n\n## Open questions\n\n- What did finance say?\n\n## Not in sources\n\n- Who set the limit of $200.\n`),
    },
    answer,
    decision: {
      path: decision,
      text: '# Refund decision 2026-11-03 (refunds over $200)\n\nApproved by Seoyun, owner, 2026-11-03\nFinance (Dohyun) was asked.\n\n- A refund over $200 is also paid after the warehouse check.\n- From 2026-11-10 the warehouse checks boxes over $200 first, on the day they come.\n',
    },
    rewritten: `## Summary\n\nNo. A refund over $200 is also paid after the warehouse check. [[src:${decision}#l6]] Seoyun approved this on 2026-11-03. [[src:${decision}#l3]] The earlier answer found nothing decided at the October 6 meeting; this decision came after it. [[src:${minutes}#l7]] In return the warehouse checks boxes over $200 first from November 10. [[src:${decision}#l7]]\n\n## Facts\n\n- At the October 6 meeting Haram asked whether a refund over $200 could be paid first. [[src:${minutes}#l7]]\n- The decision says finance was asked. [[src:${decision}#l4]]\n- The rule for online orders was approved on 2026-09-15. [[src:${rule}#l3]]\n- It gives 3 working days from the request. [[src:${rule}#l7]]\n- The warehouse opens returned boxes in the afternoon. [[src:${interview}#l4]]\n\n## Decisions\n\n- A refund over $200 waits for the warehouse check. [[src:${decision}#l6]]\n\n## Open questions\n\n- What about boxes that came before November 10?\n\n## Not in sources\n\n- Who set the limit of $200.\n`,
  };
}

export const refundShop = (locale: 'ko' | 'en'): RefundShop => (locale === 'ko' ? korean() : english());
