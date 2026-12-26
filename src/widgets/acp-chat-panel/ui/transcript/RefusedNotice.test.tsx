// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import type { AcpRefusalReason } from '@/features/acp-session';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import { FailureNotice, GuardNotice, RefusedNotice } from './RefusedNotice';

const LOCALES = { en, ko };
const said = (locale: keyof typeof LOCALES, what: string, because?: AcpRefusalReason) =>
  render(<IntlProvider locale={locale} messages={LOCALES[locale]}><RefusedNotice what={what} because={because} /></IntlProvider>).container.textContent;

const problem = (code: string, claim = 1) => ({ where: `organization/roles/lead claim ${claim}`, code, detail: 'only a person adds or removes ruled_out' });

it('says the folder a request may write in, in the language of the screen', () => {
  expect(said('ko', 'sources/standup.md', { only: 'organization' }))
    .toBe('묻지 않고 거절했어요 · sources/standup.md. 이 요청에서 에이전트는 organization 폴더에만 쓸 수 있어요.');
  expect(said('en', 'sources/standup.md', { only: 'deliverables' }))
    .toBe('Denied without asking · sources/standup.md. In this request the agent may write only in the deliverables folder, in a file named by date and kind.');
});

it('says each problem of a refused document once, never the English detail Atlas judged it with', () => {
  expect(said('ko', 'organization/roles/lead.md', { problems: [problem('ruling-changed'), problem('ruling-changed', 2), problem('reading-changed')] }))
    .toBe('묻지 않고 거절했어요 · organization/roles/lead.md. 답을 제외하거나 제외를 푸는 일은 사람만 할 수 있어요 · My reading 아래는 사람만 쓸 수 있어요.');
});

it('names what was refused when no rule of its own says why', () => {
  expect(said('ko', 'wiki/out-of-scope.md')).toBe('묻지 않고 거절했어요 · wiki/out-of-scope.md. 이 대화에 허용된 범위 밖이라서요.');
});

it('drops the characters that would hide or reorder the name the agent gave', () => {
  expect(said('en', 'sources/a\u202Edm.md', { only: 'organization' })).toContain('· sources/adm.md. ');
});

it.each([['answer-may-not-have-arrived', '제때 닿았는지 알 수 없어요: rm a.md. 결과를 확인해 보세요.'], ['not-seen-by-the-guard', 'Claude Code가 대신 물었어요: rm a.md.']] as const)('says what its check missed: %s', (code, words) => {
  const { container } = render(<IntlProvider locale="ko" messages={ko}><GuardNotice what={'rm a\u202E.md'} code={code} /></IntlProvider>);
  expect(container.textContent).toContain(words);
});

it('says something of a written file whose problem it has no words for', () => {
  const { container } = render(<IntlProvider locale="ko" messages={ko}><RefusedNotice what="a.md" because={{ problems: [problem('no-such-code')] }} written /></IntlProvider>);
  expect(container.textContent).toBe('썼지만 확인이 필요해요 · a.md. 모양에 맞지 않아요.');
});

it('says why a step failed, without characters that hide or reorder text', () => {
  const { container } = render(<IntlProvider locale="ko" messages={ko}><FailureNotice reason={'Blocked\u202E here'} /></IntlProvider>);
  expect(container.textContent).toBe('이유: Blocked here');
});
