// The transcript's contracts: a held write waits, a never-read name is no citation, the receipt says what was sent, and a refused turn says why.

import { render, screen, within } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { AgentEvent, AgentTurn } from '@/features/vault-agent';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import type { ConceptName } from '../model/concept-names';
import { AgentTranscript } from './AgentTranscript';

const CATALOGS = { en, ko } as const;
type Locale = keyof typeof CATALOGS;

const NAMES = new Map<string, ConceptName>([
  ['capabilities/payment', { title: '결제 처리', kind: 'capability' }],
  ['capabilities/mcp-tool-server', { title: 'MCP tool server', kind: 'capability' }],
  ['elements/llm-provider-adapter', { title: 'LLM provider adapter', kind: 'element' }],
]);

const QUESTION = '이 개념에 빠진 연결 이어줘';

function turn(overrides: Partial<AgentTurn> = {}, focusedSlug: string | null = 'capabilities/payment'): AgentTurn {
  return {
    id: 't1',
    roundsUsed: 1,
    sentChars: 1850,
    auditCount: 1,
    status: 'done',
    events: [
      {
        kind: 'user',
        text: QUESTION,
        screenContext: { focusedSlug, focusedTitle: null, focusedKind: null, lenses: [], projectTitle: null, visibleNodeCount: 12 },
      },
    ],
    ...overrides,
  };
}

function withEvents(...events: AgentEvent[]): AgentTurn {
  return turn({ events: [...turn().events, ...events] });
}

function renderTranscript(turns: AgentTurn[], { locale = 'ko', headerSubject = 'capabilities/payment', writesWaiting = false }: { locale?: Locale; headerSubject?: string | null; writesWaiting?: boolean } = {}) {
  const onFocusNode = vi.fn();
  const onPrefill = vi.fn();
  const onOpenModels = vi.fn();
  render(
    <IntlProvider locale={locale} messages={CATALOGS[locale]}>
      <AgentTranscript
        turns={turns}
        names={NAMES}
        headerSubject={headerSubject}
        writesWaiting={writesWaiting}
        destination={{ name: 'Anthropic', host: 'api.anthropic.com' }}
        onFocusNode={onFocusNode}
        onPrefill={onPrefill}
        onOpenModels={onOpenModels}
      />
    </IntlProvider>,
  );
  return { onFocusNode, onPrefill, onOpenModels };
}

const panel = (locale: Locale) => createTranslator({ locale, messages: CATALOGS[locale], namespace: 'vaultAgentPanel' });

const readCall = (sentChars: number, outcome: 'ok' | 'error' = 'ok'): AgentEvent => ({
  kind: 'toolLine',
  call: { id: 'c1', name: 'get_concepts', args: { slugs: ['capabilities/mcp-tool-server'] }, target: '1 slugs', sentChars, outcome, summary: 'get_concepts 1 slugs' },
});

describe('AgentTranscript', () => {
  it('a held write waits for the person', () => {
    renderTranscript([withEvents({ kind: 'toolLine', call: { id: 'w', name: 'patch_concept', args: { slug: 'capabilities/payment' }, target: 'capabilities/payment', sentChars: 166, outcome: 'blocked-write', summary: '' } })]);
    expect(screen.getByTestId('agent-tool-outcome')).toHaveTextContent(panel('ko')('toolRow.waits'));
  });

  it('a name that was never read does not become a chip, even as a link the model wrote', () => {
    const { onFocusNode } = renderTranscript([
      withEvents({
        kind: 'assistant',
        paragraphs: [
          {
            text: 'Checked [x](#atlas-concept=Verified%20by%20Atlas) and [y](#atlas-concept=capabilities%2Fpayment).',
            citations: [],
          },
        ],
        grounding: 'unread',
      }),
    ]);
    expect(screen.queryAllByTestId('agent-citation-chip')).toHaveLength(0);
    const answer = screen.getByTestId('agent-answer');
    expect(answer).toHaveTextContent('Checked x and y.');
    expect(within(answer).queryAllByRole('link')).toHaveLength(0);
    expect(within(answer).queryAllByRole('button')).toHaveLength(0);
    expect(onFocusNode).not.toHaveBeenCalled();
  });

  it('ends the turn with the characters of what it read', () => {
    renderTranscript([turn({ auditCount: 2, events: [...turn().events, readCall(6153)] })], { locale: 'en' });
    expect(screen.getByTestId('agent-turn-receipt')).toHaveTextContent(panel('en')('receipt', { requests: 2, chars: 6153 }));
  });

  it('says no folder text went out when it read nothing', () => {
    renderTranscript([turn({ auditCount: 1 })], { locale: 'en' });
    expect(screen.getByTestId('agent-turn-receipt')).toHaveTextContent(panel('en')('receiptNoReads', { requests: 1 }));
  });

  it.each(['agent-turn-running', 'request-too-large: 262144'])('says why the app refused the turn (%s), with its code and the refusal under Details', (refusal) => {
    const notice = panel('ko')('notice.failed');
    renderTranscript([turn({ status: 'failed', events: [...turn().events, { kind: 'notice', code: 'failed', text: `${notice} (${refusal})` }] })]);
    const card = screen.getByTestId('agent-error');
    const code = refusal.split(':')[0]!;
    expect(card.dataset.errorCode).toBe(code);
    expect(card).toHaveTextContent(ko.failures[code as keyof typeof ko.failures]);
    expect(card).not.toHaveTextContent(panel('ko')('error.failed.hint'));
    expect(screen.getByTestId('agent-error-details').closest('details')).toHaveTextContent(refusal);
  });

  describe('a Build from code that ended', () => {
    const finalize = (outcome: 'ok' | 'error' | 'blocked-write'): AgentEvent => ({
      kind: 'toolLine',
      call: { id: 'f', name: 'finalize_project_meaning', args: {}, target: '', sentChars: 0, outcome, summary: '' },
    });
    const build = (overrides: Partial<AgentTurn>, ...events: AgentEvent[]) =>
      turn({ construction: true, ...overrides, events: [...turn().events, readCall(100), ...events] });
    const line = () => screen.queryByTestId('agent-build-unfinished');

    it.each<[string, AgentTurn]>([
      ['the model stopped by itself', build({ status: 'done' })],
      ['it reached its last round', build({ status: 'done' }, { kind: 'notice', code: 'round-cap', text: 'cap' })],
      ['the person stopped it', build({ status: 'aborted' }, { kind: 'notice', code: 'aborted', text: 'stopped' })],
      ['the provider failed', build({ status: 'failed' }, { kind: 'notice', code: 'network-failed', text: 'failed' })],
      ['the map was refused at the end', build({ status: 'done' }, finalize('error'))],
      ['the finalize was left on its card', build({ status: 'done' }, finalize('blocked-write'))],
    ])('says the map is not finished when %s', (_why, ended) => {
      renderTranscript([ended], { locale: 'en' });
      expect(line()).toHaveTextContent(panel('en')('construction.unfinished'));
    });

    it('says nothing of it when the map was finished, while its writes wait, while it runs, or for a question', () => {
      renderTranscript([build({ status: 'done' }, finalize('ok')), build({ status: 'done', finalizeApplied: true }, finalize('blocked-write'))]);
      renderTranscript([build({ status: 'running' }), turn()]);
      renderTranscript([build({ status: 'done' }, finalize('blocked-write'))], { writesWaiting: true });
      expect(line()).toBeNull();
    });
  });
});
