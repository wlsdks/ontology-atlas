import { createRef } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it } from 'vitest';

import { ToastProvider } from '@/shared/ui';

import messages from '../../../../messages/ko.json';
import { newWork } from '../model/job-work';
import { NO_FIRST, type FirstScreen } from '../model/teach-folder';
import { JobTabs } from './JobTabs';

afterEach(cleanup);

it('keeps the tab of a new job that failed out of sight, marked, until its trouble is read', () => {
  const show = (isAdding: boolean, trouble: FirstScreen['trouble']) => {
    cleanup();
    render(
      <IntlProvider locale="ko" messages={messages}>
        <ToastProvider><JobTabs works={[newWork('a', 'Quotes', 'q.md')]} open={isAdding ? 'new' : 'a'} isAdding={isAdding} first={{ ...NO_FIRST, text: 'Write letters', trouble }} strip={createRef()} acts={{ rename: async () => null, link: async () => null, lookAt: () => null, remove: async () => null }} onCopy={() => undefined} onOpen={() => undefined} onOpenNew={() => undefined} /></ToastProvider>
      </IntlProvider>,
    );
    const tab = screen.queryByRole('tab', { name: messages.teachAi.jobs.new });
    return tab && { marked: tab.querySelector('[data-tab-warning]') !== null };
  };
  expect(show(false, null)).toBeNull();
  expect(show(false, { kind: 'needs', thing: 'a photo' })).toEqual({ marked: true });
  expect(show(true, { kind: 'needs', thing: 'a photo' })).toEqual({ marked: false });
});
