import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { IntlProvider } from 'use-intl';

import { keepLastWrite } from '@/shared/lib/organization/last-hand-write';

import messages from '../../../../messages/ko.json';
import type { KeptWrite, TeachFolder } from './teach-folder';
import { RULES_PRESS_ID, useKeepRules } from './use-keep-rules';

const folder = { rootPath: '/shop', undo: async () => undefined } as unknown as TeachFolder;

/** The page around the line of the last kept rule, which goes with its Undo. */
function Page() {
  const { last, undo, letGo } = useKeepRules(folder);
  return (
    <>
      <button type="button" id={RULES_PRESS_ID}>rules</button>
      <textarea aria-label="case" />
      {last ? <><button type="button" onClick={() => void undo(last)}>undo</button><button type="button" onClick={letGo}>close</button></> : null}
    </>
  );
}

function show() {
  const write: KeptWrite = { workId: 'job-1', receipt: { created: [], changed: [] }, words: 'w', madeFile: false, sentence: '', typed: null, before: null, rule: 1 };
  keepLastWrite('/shop:teach-last-write', write);
  render(<IntlProvider locale="ko" messages={messages}><Page /></IntlProvider>);
}
const press = async (name: string, focus = name) => {
  const button = screen.getByRole('button', { name });
  (focus === name ? button : screen.getByLabelText(focus)).focus();
  await act(async () => button.click());
  expect(screen.queryByRole('button', { name })).toBeNull();
};

afterEach(cleanup);

it.each(['undo', 'close'])('puts the focus on the rules when the line goes by its %s', async (name) => {
  show();
  await press(name);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'rules' }));
});

it('leaves the focus with a person who is typing', async () => {
  show();
  await press('undo', 'case');
  expect(document.activeElement).toBe(screen.getByLabelText('case'));
});

it.each([
  ['organization-file-changed: p', 'organization-file-changed'],
  ['organization-not-utf8: p', 'organization-job-not-readable'],
] as const)('says beside the words why %s kept nothing', async (refusal, code) => {
  const refusing = { rootPath: '/shop', keep: () => Promise.reject(refusal) } as unknown as TeachFolder;
  const { result } = renderHook(() => useKeepRules(refusing), {
    wrapper: ({ children }) => <IntlProvider locale="ko" messages={messages}>{children}</IntlProvider>,
  });
  const why = await result.current.keep('job-1', { kind: 'wrong', caseId: 1, about: 'a', words: 'w' }, 'O');
  expect(why).toBe(messages.teachAi.keepFailed.replace('{reason}', messages.failures[code]));
});
