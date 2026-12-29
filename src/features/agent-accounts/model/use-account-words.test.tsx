import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import type { AccountRefusal } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { twoAccounts, workAccount } from '@/shared/lib/agent-accounts/agent-accounts.fixture';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { accountsOf, type AccountSignIn, type ShownUsage } from './account-state';
import { useAccountWords } from './use-account-words';

const NOW = Date.UTC(2026, 11, 25, 5, 40);
const wordsIn = (locale: 'en' | 'ko') =>
  renderHook(() => useAccountWords(NOW), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <IntlProvider locale={locale} messages={locale === 'en' ? en : ko} timeZone="Asia/Seoul">{children}</IntlProvider>
    ),
  }).result.current;
const { accounts } = accountsOf(twoAccounts.accounts, {}, NOW);
const [computer, work] = accounts;

it.each<[AccountSignIn, object]>([
  [{ is: 'asking', address: null, late: false }, { text: 'Checking…' }],
  [{ is: 'asking', address: 'a@x', late: false }, { text: 'a@x', note: null }],
  [{ is: 'signedIn', address: 'a@x' }, { text: 'a@x', note: null }],
  [{ is: 'signedIn', address: null }, { text: 'Signed in' }],
  [{ is: 'switched', address: 'b@x', before: 'a@x' }, { text: 'b@x', note: 'It was a@x' }],
  [{ is: 'key', name: 'ANTHROPIC_API_KEY' }, { text: 'ANTHROPIC_API_KEY', note: 'This key is used before the Work account' }],
  [{ is: 'signedOut' }, { text: 'Not signed in' }],
  [{ is: 'shellDecides' }, { text: 'Your shell settings decide the account', note: null }],
  [{ is: 'folderGone' }, { text: 'The folder is not there' }],
  [{ is: 'tooOld', address: 'a@x' }, { text: 'a@x', note: 'Update Claude Code to see the account' }],
  [{ is: 'notRead', address: null }, { text: null, note: "Couldn't check the account" }],
  [{ is: 'noProgram', address: null }, { text: null, note: 'Your shell does not find the command claude.' }],
])('says %j', (state, words) => expect(wordsIn('en').signIn(state, work!, 'claude')).toMatchObject(words));

it('tells the two waits apart, and names the terminal\'s own account', () => {
  const words = wordsIn('ko');
  expect(words.signIn({ is: 'asking', address: null, late: true }, computer!, 'claude').note).toContain('20초');
  expect(words.signIn({ is: 'noShell', address: null }, computer!, 'claude').note).toContain('60초');
  expect(words.nameOf(computer!)).toBe('터미널 계정');
  expect(words.signIn({ is: 'key', name: 'K' }, null, 'codex').note).toBe('이 키가 터미널 계정보다 먼저 쓰여요');
});

it('marks the terminal\'s own account once it has a name', () => {
  const words = wordsIn('ko');
  const named = { ...computer!, name: '개인' };
  expect([words.nameOf(named), words.markOf(named)]).toEqual(['개인', '터미널']);
  expect([words.markOf(computer!), words.markOf(work!)]).toEqual([null, null]);
  expect(words.signIn({ is: 'key', name: 'K' }, named, 'claude').note).toBe('이 키가 개인 계정보다 먼저 쓰여요');
});

it('says each refusal in its own words', () => {
  const words = wordsIn('en');
  const said = (why: AccountRefusal) => words.refusal(why, accounts, 'Claude Code');
  expect(said({ is: 'listed', account: workAccount })).toBe('This account is already on the list: Work');
  expect(said({ is: 'listed', account: 'computer' })).toContain('Terminal account');
  expect(said({ is: 'inUse', count: 2 })).toContain('2 tasks are running');
  expect(said({ is: 'otherAccount', listed: 'b@x', now: 'c@x' })).toContain('c@x');
  expect(said({ is: 'otherAccount', listed: 'b@x', now: null })).toBe('This folder belongs to another account.');
  expect(said({ is: 'shellDecides' })).toBe('Your shell settings decide the account');
  expect(said({ is: 'tooMany', most: 16 })).toContain('16');
  expect(said({ is: 'listLost', why: 'writtenByNewerAtlas' })).toContain('Update Atlas');
});

it('gives each limit its name and reset, and an old one its time', () => {
  const words = wordsIn('ko');
  const shown = work!.usage as Extract<ShownUsage, { is: 'figures' }>;
  expect(words.figures(shown)).toEqual({
    limits: [
      { name: '5시간', resets: '17:40에 초기화', resetsIn: '3시간 뒤 초기화' },
      { name: '주간', resets: expect.stringMatching(/^[일월화수목금토] 09:00에 초기화$/), resetsIn: '2일 18시간 뒤 초기화' },
    ],
    asOf: null,
  });
  expect(words.figures({ ...shown, isOld: true })).toMatchObject({ asOf: '14:20 기준' });
  expect(words.noFigures({ is: 'afterAnswer' }, false)).toBe('작업에서 이 계정으로 일을 시작하면 사용량이 보여요');
  expect(words.noFigures({ is: 'afterAnswer' }, true)).toBe('작업을 한 번 시작하면 5시간과 주간 사용량이 보여요');
});

it.each([
  [26 * 3_600_000, '1일 2시간 뒤 초기화', 'resets in 1 d 2 h'],
  [24 * 3_600_000, '1일 뒤 초기화', 'resets in 1 d'],
  [126 * 60_000, '2시간 6분 뒤 초기화', 'resets in 2 h 6 min'],
  [60 * 60_000, '1시간 뒤 초기화', 'resets in 1 h'],
  [59 * 60_000, '59분 뒤 초기화', 'resets in 59 min'],
  [58 * 60_000 + 1, '59분 뒤 초기화', 'resets in 59 min'],
  [20_000, '1분 뒤 초기화', 'resets in 1 min'],
])('says how long %i ms are until a limit starts anew', (left, inKorean, inEnglish) => {
  const shown: Extract<ShownUsage, { is: 'figures' }> = { is: 'figures', limits: [{ window: 'weekly', percent: 1, level: 'calm', resetsAt: NOW + left, passed: null }], readAt: NOW, isOld: false };
  expect(wordsIn('ko').figures(shown).limits[0]!.resetsIn).toBe(inKorean);
  expect(wordsIn('en').figures(shown).limits[0]!.resetsIn).toBe(inEnglish);
});
