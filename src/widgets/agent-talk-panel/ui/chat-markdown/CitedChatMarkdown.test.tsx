import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import { chatMarkdownComponents } from './chat-markdown-components';
import { CHAT_OPENED_WIKI } from './ChatLink';
import { CitedChatMarkdown } from './CitedChatMarkdown';

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  vault: { handle: null, manifest: {
    sources: [{ path: 'sources/refund-policy.md', name: 'refund-policy.md', format: 'md', bytes: 10, mtime: 1 }],
    docs: [{ slug: 'wiki/refunds', title: 'Refund rules' }],
  } as unknown },
}));
vi.mock('@tanstack/react-router', async (original) => ({ ...await original<object>(), useNavigate: () => mocks.navigate }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => mocks.vault }));

const components = chatMarkdownComponents(undefined, undefined, { copy: 'Copy', copied: 'Copied' });

function say(text: string, isStreaming = false, locale: 'en' | 'ko' = 'en') {
  return render(<IntlProvider locale={locale} messages={locale === 'ko' ? ko : en}>
    <CitedChatMarkdown text={text} components={components} isStreaming={isStreaming} />
  </IntlProvider>).container;
}

afterEach(() => {
  cleanup();
  mocks.navigate.mockReset();
});

describe("the sources and pages an agent's message names", () => {
  it('reads a citation as its file and place, and marks a file the folder lacks', () => {
    const said = say('It takes three days. [[src:sources/refund-policy.md#l7]] [[src:sources/refund-policy.md#l8]]\n\nOr not. [[src:sources/gone.md#l1]]');
    expect(said).toHaveTextContent('It takes three days.refund policy, line 7 line 8 Or not.gone, line 1');
    expect(screen.getByRole('button', { name: 'Open original source sources/refund-policy.md · line 7' })).toHaveAttribute('data-citation-state', 'known');
    expect(screen.getByRole('button', { name: /gone/u })).toHaveAttribute('data-citation-state', 'missing');
  });

  it('leaves an address inside code, and any other double brackets, as written', () => {
    const said = say('Write `[[src:sources/refund-policy.md#l7]]` or [[refund]].\n\n```\n[[src:sources/refund-policy.md#l7]]\n```');
    expect(said.querySelector('[data-citation-address]')).toBeNull();
    expect(said).toHaveTextContent('Write [[src:sources/refund-policy.md#l7]] or [[refund]].');
    expect(said.querySelector('pre')).toHaveTextContent('[[src:sources/refund-policy.md#l7]]');
  });

  it('holds an address back only while the agent is still writing it', () => {
    expect(say('It takes three days. [[src:sources/refu', true)).toHaveTextContent(/^It takes three days\.$/u);
    cleanup();
    expect(say('It takes three days. [[src:sources/refu')).toHaveTextContent('It takes three days. [[src:sources/refu');
  });

  it("reads a page's fixed headings in the reader's language, and no other message's", () => {
    const titles = (said: HTMLElement) => [...said.querySelectorAll('h2')].map((title) => title.textContent);
    const page = '## Summary\n\n안 돼요.\n\n## Facts\n\n- 하나\n\n## Decisions\n\n## 덧붙임\n\n## Not in sources\n';
    expect(titles(say(page, false, 'ko'))).toEqual(['요약', '사실', '결정', '덧붙임', '자료에 없는 내용']);
    cleanup();
    expect(titles(say('## Plan\n\n## Decisions\n\nNone.', false, 'ko'))).toEqual(['Plan', 'Decisions']);
  });

  it('links a wiki page by its title and says it left for the Wiki', () => {
    const said = say('See [[wiki/refunds]] and [[wiki/gone]].');
    const left = vi.fn();
    said.addEventListener(CHAT_OPENED_WIKI, left);
    expect(said).toHaveTextContent('See Refund rules and wiki/gone.');
    fireEvent.click(screen.getByRole('button', { name: 'Refund rules' }));
    expect(left).toHaveBeenCalledOnce();
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/$locale/library/', search: { tab: 'wiki', page: 'wiki/refunds' } });
  });
});
