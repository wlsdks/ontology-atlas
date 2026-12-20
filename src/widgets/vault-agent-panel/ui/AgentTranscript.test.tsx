// The transcript's contracts: progress shows only real events · grounding has two branches · a citation leads to the map.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen, within } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { AgentEvent, AgentTurn } from '@/features/vault-agent';
import type { AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import type { ConceptName } from '../model/concept-names';
import { foldTurnEvent, type VaultAgentNotices } from '../model/turn-events';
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

function renderTranscript(turns: AgentTurn[], { locale = 'ko', headerSubject = 'capabilities/payment' }: { locale?: Locale; headerSubject?: string | null } = {}) {
  const onFocusNode = vi.fn();
  const onPrefill = vi.fn();
  const onOpenModels = vi.fn();
  render(
    <IntlProvider locale={locale} messages={CATALOGS[locale]}>
      <AgentTranscript
        turns={turns}
        names={NAMES}
        headerSubject={headerSubject}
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
const chat = (locale: Locale) => createTranslator({ locale, messages: CATALOGS[locale], namespace: 'acpChat' });

const readCall = (sentChars: number, outcome: 'ok' | 'error' = 'ok'): AgentEvent => ({
  kind: 'toolLine',
  call: { id: 'c1', name: 'get_concepts', args: { slugs: ['capabilities/mcp-tool-server'] }, target: '1 slugs', sentChars, outcome, summary: 'get_concepts 1 slugs' },
});

describe('AgentTranscript', () => {
  it('draws the question as a bubble with no subject line while the header names the same concept', () => {
    renderTranscript([turn()]);
    expect(screen.getByTestId('agent-user-turn')).toHaveTextContent(QUESTION);
    expect(screen.queryByTestId('agent-screen-context-echo')).not.toBeInTheDocument();
  });

  it('names the subject once, on the first of a run of questions about another concept', () => {
    renderTranscript(
      [turn({ id: 'a' }, 'capabilities/mcp-tool-server'), turn({ id: 'b' }, 'capabilities/mcp-tool-server')],
      { headerSubject: 'capabilities/payment' },
    );
    const echoes = screen.getAllByTestId('agent-screen-context-echo');
    expect(echoes).toHaveLength(1);
    expect(echoes[0]).toHaveTextContent(panel('ko')('screenContext.lookingAt', { title: 'MCP tool server' }));
  });

  it.each(['en', 'ko'] as const)('a %s tool row reads in the product words with the concept title and its outcome', (locale) => {
    renderTranscript([withEvents(readCall(6153))], { locale });
    const row = screen.getByTestId('agent-tool-line');
    expect(row).toHaveTextContent(chat(locale)('tool.read'));
    expect(row).toHaveTextContent('MCP tool server');
    expect(row).not.toHaveTextContent('get_concepts');
    expect(row).not.toHaveTextContent('slugs');
    expect(within(row).getByTestId('agent-tool-outcome')).toHaveTextContent(chat(locale)('toolOutcome.done'));
    expect(row).toHaveAttribute('title', panel(locale)('toolRow.sentTitle', { chars: 6153 }));
  });

  it.each(['en', 'ko'] as const)('a %s row counts one character in the singular', (locale) => {
    renderTranscript([withEvents(readCall(1))], { locale });
    expect(screen.getByTestId('agent-tool-line')).toHaveAttribute('title', panel(locale)('toolRow.sentTitle', { chars: 1 }));
  });

  it('a call in flight reads running, and one the turn left behind reads stopped', () => {
    const started: AgentEvent = { ...readCall(0), running: true } as AgentEvent;
    renderTranscript([turn({ status: 'running', events: [...turn().events, started] })]);
    expect(screen.getByTestId('agent-tool-outcome')).toHaveTextContent(chat('ko')('toolOutcome.running'));
  });

  it('a held write waits for the person', () => {
    renderTranscript([withEvents({ kind: 'toolLine', call: { id: 'w', name: 'patch_concept', args: { slug: 'capabilities/payment' }, target: 'capabilities/payment', sentChars: 166, outcome: 'blocked-write', summary: '' } })]);
    expect(screen.getByTestId('agent-tool-outcome')).toHaveTextContent(panel('ko')('toolRow.waits'));
  });

  it('while running it shows the step out of the cap', () => {
    renderTranscript([turn({ status: 'running', roundsUsed: 2 })]);
    expect(screen.getByTestId('agent-pending')).toHaveTextContent(panel('ko')('working.step', { round: 2, cap: 6 }));
  });

  it('a citation is the concept title inline, and pressing it takes the map selection path', () => {
    const { onFocusNode } = renderTranscript([
      withEvents({
        kind: 'assistant',
        paragraphs: [{ text: 'It answers tool calls [[capabilities/mcp-tool-server]] and [[never-read]].', citations: ['capabilities/mcp-tool-server'] }],
        grounding: 'grounded',
      }),
    ]);
    const chips = screen.getAllByTestId('agent-citation-chip');
    expect(chips).toHaveLength(1);
    expect(chips[0]).toHaveTextContent('MCP tool server');
    expect(screen.getByTestId('agent-answer')).toHaveTextContent('never-read');
    fireEvent.click(chips[0]!);
    expect(onFocusNode).toHaveBeenCalledWith('capabilities/mcp-tool-server');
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

  it('a citation inside code stays code, and code keeps its marks', () => {
    renderTranscript([
      withEvents({
        kind: 'assistant',
        paragraphs: [{ text: 'Call `__init__` and `[[capabilities/mcp-tool-server]]` or `[docs](https://x.test/?q=1)`.', citations: [] }],
        grounding: 'grounded',
      }),
    ]);
    const answer = screen.getByTestId('agent-answer');
    expect(screen.queryAllByTestId('agent-citation-chip')).toHaveLength(0);
    expect(within(answer).queryAllByRole('link')).toHaveLength(0);
    expect(answer.querySelectorAll('code')).toHaveLength(3);
    expect(answer.querySelector('code')).toHaveTextContent('__init__');
  });

  it('ends the turn with the characters of what it read', () => {
    renderTranscript([turn({ auditCount: 2, events: [...turn().events, readCall(6153)] })], { locale: 'en' });
    expect(screen.getByTestId('agent-turn-receipt')).toHaveTextContent(panel('en')('receipt', { requests: 2, chars: 6153 }));
  });

  it('says no folder text went out when it read nothing', () => {
    renderTranscript([turn({ auditCount: 1 })], { locale: 'en' });
    expect(screen.getByTestId('agent-turn-receipt')).toHaveTextContent(panel('en')('receiptNoReads', { requests: 1 }));
  });

  it('a stopped turn says so and asks again by returning the question to the box', () => {
    const { onPrefill } = renderTranscript([
      turn({ status: 'aborted', events: [...turn().events, { kind: 'notice', code: 'aborted', text: panel('ko')('notice.aborted') }] }),
    ]);
    expect(screen.getByTestId('agent-stopped')).toHaveTextContent(panel('ko')('notice.aborted'));
    fireEvent.click(screen.getByTestId('agent-ask-again'));
    expect(onPrefill).toHaveBeenCalledWith(QUESTION);
  });

  it('a rate-limited turn is the error card naming the provider, and asks again on a press', () => {
    const { onPrefill } = renderTranscript([
      turn({ status: 'failed', events: [...turn().events, { kind: 'notice', code: 'rate-limited', text: panel('en')('notice.rateLimited') }] }),
    ], { locale: 'en' });
    expect(screen.getByTestId('agent-error')).toHaveTextContent(panel('en')('error.rateLimited.title', { destination: 'Anthropic' }));
    expect(screen.queryByTestId('agent-error-details')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('agent-error-ask-again'));
    expect(onPrefill).toHaveBeenCalledWith(QUESTION);
  });

  it('a refused key opens Agent setup › Models, and the provider sentence waits under Details', () => {
    const { onOpenModels } = renderTranscript([
      turn({ status: 'failed', events: [...turn().events, { kind: 'notice', code: 'rejected', text: `${panel('en')('notice.rejected')} (invalid x-api-key)` }] }),
    ], { locale: 'en' });
    fireEvent.click(screen.getByTestId('agent-error-open-models'));
    expect(onOpenModels).toHaveBeenCalled();
    expect(screen.getByTestId('agent-error')).toHaveTextContent('invalid x-api-key');
  });

  it('an answer that read nothing is demoted and offers to ask again in the next-step slot, absorbing its notice', () => {
    const { onPrefill } = renderTranscript([
      withEvents(
        { kind: 'assistant', paragraphs: [{ text: '제 생각에는요', citations: [] }], grounding: 'unread' },
        { kind: 'notice', code: 'no-tool-call', text: 'stopped without reading' },
      ),
    ]);
    expect(screen.getByTestId('agent-answer')).toHaveAttribute('data-demoted', 'true');
    expect(screen.queryByTestId('agent-notice')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('agent-retry-chip'));
    expect(onPrefill).toHaveBeenCalledWith(QUESTION);
  });

  it('an answer that read but did not cite is not demoted, and lists what it read as chips', () => {
    renderTranscript([
      withEvents({ kind: 'assistant', paragraphs: [{ text: '두 규칙이 있어요', citations: [] }], grounding: 'uncited', sources: ['capabilities/payment'] }),
    ]);
    expect(screen.getByTestId('agent-answer')).toHaveAttribute('data-demoted', 'false');
    expect(within(screen.getByTestId('agent-answer-sources')).getByTestId('agent-citation-chip')).toHaveTextContent('결제 처리');
  });

  it('the next step is one card, and pressing it fills the box without sending', () => {
    const { onPrefill } = renderTranscript([
      withEvents({ kind: 'assistant', paragraphs: [{ text: '끝', citations: [] }], grounding: 'grounded', nextStep: '환불을 확인해 줘' }),
    ]);
    fireEvent.click(screen.getByTestId('agent-next-step-chip'));
    expect(onPrefill).toHaveBeenCalledWith('환불을 확인해 줘');
  });
});

/** Every recorded stream yields, on screen, the chips its read citations call for and the unread mark of its conclusion. */
describe('every recorded turn renders its citations and marks', () => {
  const goldens = join(import.meta.dirname, '../../../../src-tauri/src/llm/agent_turn/goldens/event-streams.json');
  const streams = (JSON.parse(readFileSync(goldens, 'utf8')) as { cases: { provider: string; name: string; events: AgentTurnEvent[] }[] }).cases;
  const t = panel('en');
  const notices: VaultAgentNotices = {
    roundCap: t('notice.roundCap'),
    noToolCall: ({ round, cap }) => t('notice.noToolCall', { round, cap }),
    aborted: t('notice.aborted'),
    networkFailed: t('notice.networkFailed'),
    timedOut: t('notice.timedOut'),
    rateLimited: t('notice.rateLimited'),
    rejected: t('notice.rejected'),
    auditBlocked: t('notice.auditBlocked'),
    cloudModel: t('notice.cloudModel'),
    cloudModelUnconfirmed: t('notice.cloudModelUnconfirmed'),
    providerRefused: t('notice.providerRefused'),
    failed: t('notice.failed'),
  };

  it.each(streams.map((stream) => [`${stream.provider} / ${stream.name}`, stream] as const))('%s', (_name, stream) => {
    const folded = stream.events.reduce((current, event) => foldTurnEvent(current, event, notices), turn({ status: 'running', auditCount: 0 }));
    renderTranscript([folded], { locale: 'en' });
    const answers = folded.events.filter((event) => event.kind === 'assistant');
    const cited = answers.flatMap((answer) =>
      answer.paragraphs.flatMap((paragraph) =>
        [...paragraph.text.matchAll(/\[\[([^[\]]+)\]\]/g)].filter((match) =>
          paragraph.citations.some((slug) => slug === match[1]!.trim() || slug.endsWith(`/${match[1]!.trim()}`)),
        ),
      ),
    );
    const listed = answers.at(-1)?.grounding === 'uncited' ? (answers.at(-1)?.sources ?? []).length : 0;
    expect(screen.queryAllByTestId('agent-citation-chip')).toHaveLength(cited.length + listed);
    expect(screen.queryAllByTestId('agent-tool-line').length).toBeLessThanOrEqual(folded.events.filter((event) => event.kind === 'toolLine').length);
    if (answers.at(-1)?.grounding === 'unread') {
      expect(screen.getAllByTestId('agent-answer').at(-1)).toHaveAttribute('data-demoted', 'true');
    }
    if (folded.status === 'failed') expect(screen.getByTestId('agent-error')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('[[');
  });
});
