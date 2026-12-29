import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { Button } from '@/shared/ui';
import { SessionTile, type ServerStops } from '@/widgets/work-monitor';

import type { PortFact } from '../../model/ports';
import { HolderSign } from './HolderSign';
import { offersStop } from './ServerRows';

const MOST_DIGITS = 5;
const LIGHT = 'ml-auto border-0 bg-[color:var(--color-text-primary)] text-[color:var(--frame-canvas)] hover:bg-[color:var(--color-text-secondary)]';

/** Who has the port, in one sentence, and the one press that can let it go. */
function Answer({ port, fact, stops }: { port: number; fact: NonNullable<PortFact>; stops: ServerStops }) {
  const t = useTranslations('thisComputer.ports');
  const tool = useTranslations('workStatus.load.tool');
  const why = useFailureLookup();
  const [refused, setRefused] = useState<string | null>(null);
  let words: ReactNode;
  let sign: ReactNode = null;
  let press: ReactNode = null;
  if (fact.kind !== 'held') {
    words = t(`answer.${fact.kind}`);
  } else {
    const { line } = fact;
    const { session, holder, name } = line;
    const isAirplay = line.isAirplay && (port === 5000 || port === 7000);
    if (session) {
      sign = <SessionTile number={session.number} hue={session.hue} size={24} />;
      words = session.name;
    } else if (line.isServer) {
      words = t(holder === 'outside' ? 'answer.alone' : holder === 'agent' ? 'answer.agent' : 'answer.away');
    } else {
      sign = <HolderSign app={line.app} isMacos={holder === 'macos'} size="large" />;
      words = isAirplay ? t('answer.airplay') : holder === 'macos' ? t('answer.macos') : t('answer.app', { name: name ?? tool(line.tool) });
    }
    if (line.isServer) {
      const standing = stops.standingOf(line);
      if (standing.outcome) {
        sign = null;
        words = standing.outcome.words;
      }
      if (offersStop(standing) && !standing.asked) press = <Button data-testid="ports-answer-stop" className={LIGHT} disabled={stops.isHeld} onClick={standing.ask}>{t('stop')}</Button>;
    } else if (isAirplay) {
      press = (
        <Button data-testid="ports-open-airplay" className={LIGHT} onClick={() => void call('airplay_settings_open', {}).then((reply) => setRefused(reply.kind === 'failed' ? reply.failure.code : null))}>
          {t('openAirplay')}
        </Button>
      );
    }
  }
  return (
    <div className="flex min-w-0 flex-1 items-center gap-4">
      {sign}
      <p role="status" data-testid="ports-answer" className="min-w-0 truncate text-question leading-question font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{refused ? why(refused) : words}</p>
      {press}
    </div>
  );
}

/** The one question of the tab, which stays on top while the rest scrolls. */
export function PortField({ text, port, fact, stops, onText }: { text: string; port: number | null; fact: PortFact; stops: ServerStops; onText: (text: string) => void }) {
  const t = useTranslations('thisComputer.ports');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Arrows walk along the tabs, and the walk goes on past this one.
    if (!document.activeElement?.matches('[role="tab"]:focus-visible')) field.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="flex h-22 items-center rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--frame-canvas)] pl-6.5 pr-5 focus-within:border-[color:var(--color-indigo-focus-ring)]">
      <Search aria-hidden className="size-6 flex-none" />
      <input
        ref={field} data-testid="ports-field" type="text" inputMode="numeric" autoComplete="off" spellCheck={false}
        aria-label={t('field')} placeholder={t('find')} value={text}
        onChange={(event) => onText(event.target.value.replace(/\D/g, '').slice(0, MOST_DIGITS))}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || text === '' || event.nativeEvent.isComposing) return;
          event.stopPropagation();
          onText('');
        }}
        className={cn('h-full min-w-0 bg-transparent pl-4.5 text-[color:var(--color-text-primary)] outline-none placeholder:text-[color:var(--color-text-secondary)]', text === '' ? 'flex-1 text-question' : 'w-47 flex-none font-mono text-hero font-[var(--font-weight-strong)] tabular-nums')}
      />
      {port !== null && fact !== null ? <Answer key={port} port={port} fact={fact} stops={stops} /> : null}
    </div>
  );
}
