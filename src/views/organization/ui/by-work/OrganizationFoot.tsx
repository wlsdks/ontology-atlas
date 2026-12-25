import { useId, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { controlClass } from '@/shared/ui';
import { WaitingSourceNames, WaitingSourceRows } from '@/widgets/organization-claim';

import { afterTurnParts, type ReadDifference } from '../../model/read-difference';
import { listedFiles } from '../../model/start-body';
import { ConnectAgent, StopReading, usePressInPlace, useReadingWords, type StartReading } from '../reading-press';

/** Files named in the line itself; the rest open over it. */
const NAMED = 2;
const ROW = 'flex min-h-13 min-w-0 items-center gap-x-4 gap-y-1.5 py-2.5 pr-4 pl-6';

/**
 * The body's foot: the sources no agent has read with the press that reads them, how far a reading
 * has come with the press that stops it, and what the last one changed. Nothing to say, no foot.
 */
export function OrganizationFoot({ rootPath, agent, agentMissing, blockedReason, waiting, toSend, reading, isRepairing, difference, readPress, onOpen, onStop }: {
  rootPath: string | null;
  agent: string;
  agentMissing: boolean;
  blockedReason: string | null;
  waiting: readonly string[];
  toSend: readonly string[];
  reading: StartReading | null;
  /** The agent corrects what Atlas could not accept from its reading. */
  isRepairing: boolean;
  /** What the last reading changed, until the next one. */
  difference: ReadDifference | null;
  readPress: ReactNode;
  onOpen: (path: string) => void;
  onStop: () => void;
}) {
  const t = useTranslations('organization');
  const listId = useId();
  const words = useReadingWords(agent);
  const [isListOpen, setIsListOpen] = useState(false);
  const isWorking = reading !== null || isRepairing;
  const slot = usePressInPlace(isWorking ? 'stop' : agentMissing ? 'connect' : 'read');
  const showsList = isListOpen && !isWorking && waiting.length > NAMED;
  const { hostRef, capture } = useSwapHeight(showsList);
  const showsWaiting = !isWorking && waiting.length > 0;
  if (!isWorking && !difference && !showsWaiting) return null;
  const said = agentMissing ? t('start.noReader')
    : blockedReason ?? words.inOne(toSend.length < waiting.length ? t('foot.limit', { count: toSend.length }) : null, t('start.sentTo', { agent }));
  return (
    <div ref={hostRef} data-testid="organization-foot" className="flex-none overflow-clip border-t border-[color:var(--color-divider)] bg-[color:var(--color-frame)] text-body leading-body">
      {isWorking ? (
        <div className={ROW}>
          {reading === null || reading.phase === 'running' ? <span aria-hidden className="motion-writing-dot" /> : null}
          <p role="status" data-testid="organization-reading" className="min-w-0 flex-1 text-pretty text-[color:var(--color-text-secondary)] tabular-nums">
            {reading ? words.progress(reading, listedFiles(reading.sent ?? toSend, waiting).length) : t('turnRunning')}
          </p>
          <div {...slot} className="flex-none"><StopReading reading={reading ?? { phase: 'running' }} onStop={onStop} /></div>
        </div>
      ) : null}
      {difference && !isWorking ? (
        <div className={ROW}>
          <p role="status" data-testid="organization-after-turn" className="min-w-0 text-pretty text-[color:var(--color-text-secondary)] tabular-nums">
            {afterTurnParts(difference).map((part) => t(`afterTurnPart.${part}`, { count: difference[part] })).join(t('foot.comma'))}
          </p>
        </div>
      ) : null}
      {showsWaiting ? (
        <section aria-label={t('start.waitingList')} data-testid="organization-waiting" className={difference ? 'border-t border-[color:var(--color-divider)]' : undefined}>
          {showsList ? (
            <div id={listId} className="atlas-scroll-quiet max-h-45 overflow-y-auto border-b border-[color:var(--color-divider)] px-3.5 py-1">
              <WaitingSourceRows rootPath={rootPath} sources={waiting} shown={waiting.length} label={t('start.waitingList')} onOpen={onOpen} />
            </div>
          ) : null}
          <div className={`${ROW} @max-[60rem]/bands:flex-wrap`}>
            <span className="flex-none whitespace-nowrap font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)] tabular-nums">
              {t.rich('foot.unread', { count: waiting.length, n: (count) => <span data-testid="organization-unread-count">{count}</span> })}
            </span>
            {showsList ? null : <WaitingSourceNames rootPath={rootPath} sources={waiting.slice(0, NAMED)} label={t('start.waitingList')} onOpen={onOpen} />}
            {waiting.length > NAMED ? (
              <button
                type="button"
                data-testid="organization-waiting-show-all"
                aria-expanded={showsList}
                aria-controls={showsList ? listId : undefined}
                onClick={() => {
                  capture();
                  setIsListOpen(!showsList);
                }}
                className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'flex-none whitespace-nowrap tabular-nums' })}
              >
                {showsList ? t('start.showFewer') : t('start.showAll', { count: waiting.length })}
              </button>
            ) : null}
            <p id="organization-read-blocked" role="status" data-testid="organization-read-note" className="min-w-40 flex-1 text-right text-label leading-label text-pretty text-[color:var(--color-text-tertiary)] @max-[60rem]/bands:order-last @max-[60rem]/bands:basis-full @max-[60rem]/bands:text-left">{said}</p>
            <div {...slot} className="ml-auto flex-none">{agentMissing ? <ConnectAgent look="outline" /> : readPress}</div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
