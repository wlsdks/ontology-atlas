import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ANY_NAMESPACE, namespacesRead } from './message-readers.mjs';

const read = (text) => [...namespacesRead(text)].sort();
const HOOK = "import { useTranslations } from 'use-intl';\n";
const TRANSLATOR = "import { createTranslator } from 'use-intl';\nimport en from '../messages/en.json';\n";
const TWO = "import en from '../messages/en.json';\nimport ko from '../messages/ko.json';\n";

test('a translator names its namespace, by a literal or the fixed head of a template', () => {
  assert.deepEqual(read(`${HOOK}const t = useTranslations('library');\nconst d = useTranslations("nav.tabs");`), ['library', 'nav']);
  assert.deepEqual(read(`${HOOK}const t = useTranslations<'agents'>(\n  'agents',\n);`), ['agents']);
  assert.deepEqual(read(`${HOOK}const t = useTranslations(\`topology.\${view}\`);`), ['topology']);
  assert.deepEqual(read(`${TRANSLATOR}const t = createTranslator({ locale: pick('en'), messages: en, namespace: 'harness.checks' as never });`), ['harness']);
});

test('a namespace that is not written down is any of them', () => {
  for (const call of ['useTranslations()', 'useTranslations(namespace)', 'useTranslations(`${name}.title`)', 'useTranslations(`nav${name}`)', "useTranslations(wide ? 'a' : 'b')", 'wrap(useTranslations)', 'useMessages()']) {
    assert.deepEqual(read(`${HOOK}const t = ${call};`), [ANY_NAMESPACE], call);
  }
  assert.deepEqual(read(`${TRANSLATOR}const t = createTranslator({ locale: 'en', messages: en });`), [ANY_NAMESPACE]);
  assert.deepEqual(read(`${TRANSLATOR}const t = createTranslator({ locale: 'en', messages: en, namespace });`), [ANY_NAMESPACE]);
});

test('the library under another name is followed nowhere, so it reads all', () => {
  assert.deepEqual(read("import { useTranslations as useWords } from 'use-intl';\nconst t = useWords('nav');"), [ANY_NAMESPACE]);
  assert.deepEqual(read("import * as intl from 'use-intl';\n"), [ANY_NAMESPACE]);
});

test('a type and a mock read nothing', () => {
  assert.deepEqual(read("import type { useTranslations } from 'use-intl';\ntype T = ReturnType<typeof useTranslations<'library'>>;"), []);
  assert.deepEqual(read("vi.mock('use-intl', () => ({ useTranslations: () => (key) => key }));"), []);
  assert.deepEqual(read("import type en from '../messages/en.json';\ntype Messages = typeof en;"), []);
});

test('a catalogue handed to the provider is read by what stands below it, not by the module', () => {
  assert.deepEqual(read(`${TWO}const view = <IntlProvider locale="en" messages={en}><Page /></IntlProvider>;`), []);
  assert.deepEqual(read(`${TWO}const view = <IntlProvider locale={locale} messages={locale === 'ko' ? ko : en} timeZone="UTC">`), []);
  assert.deepEqual(read("import messages from '../messages/en.json';\n<IntlProvider locale=\"en\" messages={messages}>"), []);
  assert.deepEqual(read(`${TWO}const ALL = { en, ko: ko } as const;\n<IntlProvider messages={ALL[locale]}>\nALL.ko.library.title; ALL[locale].nav;`), ['library', 'nav']);
});

test('a word picked out of a catalogue names its namespace', () => {
  assert.deepEqual(read(`${TWO}expect(en.library.title).toBe(ko['nav'].title);`), ['library', 'nav']);
  assert.deepEqual(read("import { navRail, agents as words } from '@/messages/en.json';\nwords.title;"), ['agents', 'navRail']);
  assert.deepEqual(read(`${TWO}open('/en/topology/'); const locale = 'ko'; const other = { en: 1 };`), []);
});

test('a catalogue that goes anywhere else is read whole', () => {
  for (const use of [
    'show(en)', 'Object.keys(en)', '<Other messages={en} />', '<IntlProvider messages={wrap(en)}>', 'en[name].title', "it.each([['en', en]])('%s', check)",
    'const { library } = en;', 'export { en };', 'const ALL = { en, ko };\nshow(ALL)', 'const ALL = { en, ko };\nshow(ALL[locale])', 'const held = { messages: en };\ncreateTranslator(held);',
  ]) assert.deepEqual(read(`${TWO}${use}`), [ANY_NAMESPACE], use);
  for (const load of ["await import('../messages/en.json')", 'await import(`../messages/${locale}.json`)', "readFileSync('messages/ko.json')", "export { default as en } from '../messages/en.json';"]) {
    assert.deepEqual(read(load), [ANY_NAMESPACE], load);
  }
});
