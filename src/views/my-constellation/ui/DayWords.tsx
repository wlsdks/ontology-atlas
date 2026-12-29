import { useFormatter, useTranslations } from 'use-intl';
import type { Ref } from 'react';

import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import type { GridDay } from '../model/day-grid';
import { NAMED_AGENTS } from '../model/named-agents';

export interface WordsOfDay {
  date: string;
  shortDate: string;
  agents: { agent: keyof typeof NAMED_AGENTS; commits: string }[];
  sessions: string | null;
  /** All of it in one line, as a reader hears the day. */
  said: string;
}

export function useWordsOfDay() {
  const t = useTranslations('myConstellation.cell');
  const format = useFormatter();
  return ({ date, agents, sessions, hasTwin }: GridDay): WordsOfDay => {
    const day = format.dateTime(new Date(`${date}T00:00:00Z`), { year: hasTwin ? 'numeric' : undefined, month: 'long', day: 'numeric', weekday: 'long', timeZone: 'UTC' });
    const shortDate = format.dateTime(new Date(`${date}T00:00:00Z`), { year: hasTwin ? 'numeric' : undefined, month: 'short', day: 'numeric', timeZone: 'UTC' });
    const byAgent = agents.map(({ agent, commits }) => ({ agent, commits: t('commits', { count: commits, shown: format.number(commits) }) }));
    const begun = sessions > 0 ? t('sessions', { count: sessions }) : null;
    const counted = [...byAgent.map(({ agent, commits }) => `${NAMED_AGENTS[agent].name} ${commits}`), ...(begun ? [begun] : [])];
    return { date: day, shortDate, agents: byAgent, sessions: begun, said: `${day}, ${counted.length > 0 ? counted.join(' · ') : t('nothing')}` };
  };
}

/** The words of the pointed or focused day, beside Moru on the ledge. `data-tight`, where neither side holds them, wraps them, shortens the date and leaves the marks to say who. A reader hears them as the cell's own name. */
export function DayWords({ words, ref }: { words: WordsOfDay; ref: Ref<HTMLDivElement> }) {
  const t = useTranslations('myConstellation.cell');
  return (
    <div
      ref={ref}
      aria-hidden
      data-testid="day-words"
      className="group/words pointer-events-none absolute bottom-full left-0 z-10 mb-2 flex min-h-8.5 w-max items-center gap-x-3.5 whitespace-nowrap data-tight:mb-1 data-tight:flex-wrap data-tight:py-1 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-3 text-body leading-body text-[color:var(--color-text-secondary)] transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)] starting:opacity-0"
    >
      <span className="text-[color:var(--color-text-tertiary)] group-data-tight/words:hidden">{words.date}</span>
      <span className="hidden text-[color:var(--color-text-tertiary)] group-data-tight/words:inline">{words.shortDate}</span>
      {words.agents.map(({ agent, commits }) => (
        <span key={agent} className="inline-flex items-center gap-1.5">
          <MakerMark src={NAMED_AGENTS[agent].mark} size="line" />
          <span className="group-data-tight/words:hidden">{NAMED_AGENTS[agent].name}</span>
          <span className="font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{commits}</span>
        </span>
      ))}
      {words.sessions ? <span className="tabular-nums">{words.sessions}</span> : null}
      {words.agents.length === 0 && !words.sessions ? <span>{t('nothing')}</span> : null}
    </div>
  );
}
