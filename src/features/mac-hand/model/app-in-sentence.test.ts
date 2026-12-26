import { expect, it } from 'vitest';

import { appInSentence } from './app-in-sentence';

it.each([
  ['미리 알림', '미리 알림을', '미리 알림이', '미리 알림으로'],
  ['메모', '메모를', '메모가', '메모로'],
  ['메모'.normalize('NFD'), '메모를', '메모가', '메모로'],
  ['Mail', 'Mail 앱을', 'Mail 앱이', 'Mail 앱으로'],
  ['Slack', 'Slack 앱을', 'Slack 앱이', 'Slack 앱으로'],
  ['DB Browser for SQLite', 'DB Browser for SQLite 앱을', 'DB Browser for SQLite 앱이', 'DB Browser for SQLite 앱으로'],
  ['1Password 7', '1Password 7 앱을', '1Password 7 앱이', '1Password 7 앱으로'],
  ['우리 회사 앱', '우리 회사 앱을', '우리 회사 앱이', '우리 회사 앱으로'],
  ['Cash App', 'Cash App을', 'Cash App이', 'Cash App으로'],
  ['WhatsApp', 'WhatsApp을', 'WhatsApp이', 'WhatsApp으로'],
])('says %s in a Korean sentence', (name, object, subject, direction) => {
  const said = appInSentence(name, 'ko');
  expect([said.app + said.object, said.app + said.subject, said.app + said.direction]).toEqual([object, subject, direction]);
});

it.each(['ko', 'en'])('writes out a character that would turn or hide a name, in %s', (locale) => {
  expect(appInSentence('Mail\u202Egpj', locale).app).toContain('Mail\\u{202e}gpj');
});

it('leaves a name as it is in a language without particles', () => {
  expect(appInSentence('Mail', 'en')).toEqual({ app: 'Mail', object: '', subject: '', direction: '' });
});
