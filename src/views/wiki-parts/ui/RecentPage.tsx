import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import type { RecentChange } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { keyOfPlace, type WikiPart } from '../model/parts';
import { recentDays } from '../model/recent-days';
import { ChangeSection } from './ChangeSection';
import { HistoryIsCut } from './HistoryIsCut';
import { OnePane, ReadingPanes } from './ReadingPanes';
import type { WikiWords } from './use-wiki-words';

interface RecentPageProps {
  recent: readonly RecentChange[];
  isCut: boolean;
  parts: ReadonlyMap<string, WikiPart>;
  nowMs: number;
  scrollKey: string;
  isAway: boolean;
  /** Before a press opens a change in its part. */
  onOpenChange: (part: string, commit: string) => void;
  words: WikiWords;
}

/** The first screen: the parts that changed last, by day, and beside them why. */
export function RecentPage({ recent, isCut, parts, nowMs, scrollKey, isAway, onOpenChange, words }: RecentPageProps) {
  const t = useTranslations('wikiParts.first');
  const days = useMemo(() => recentDays(recent, nowMs), [recent, nowMs]);
  const changes = useMemo(() => new Map(recent.map((one) => [keyOfPlace(one.part), one.change])), [recent]);
  const nameOf = (key: string) => parts.get(key)?.name ?? key;
  const quiet = 'text-pretty text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]';
  const head = (
    <header>
      <h1 className="text-balance pt-0.5 text-question leading-question font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('title')}</h1>
      {days.length === 0 ? null : <p className="mt-1.5 text-pretty text-body leading-body text-[color:var(--color-text-tertiary)]">{t('lede')}</p>}
    </header>
  );
  return (
    <div data-testid="wiki-recent" className="contents">
      {days.length === 0 ? (
        <OnePane isAway={isAway} head={head}>{isCut ? <HistoryIsCut className={quiet} /> : <p data-testid="wiki-recent-quiet" className={quiet}>{t('quiet')}</p>}</OnePane>
      ) : (
        <ReadingPanes
          name={t('title')}
          scrollKey={scrollKey}
          isAway={isAway}
          head={head}
          groups={days.map((day) => ({ key: String(day.ago), heading: words.dayHead(day), titles: day.changes.map(({ part }) => ({ id: keyOfPlace(part), name: nameOf(keyOfPlace(part)) })) }))}
          renderSection={(key, headingRef) => {
            const change = changes.get(key)!;
            return (
              <ChangeSection
                change={change}
                headingRef={headingRef}
                saysNoReason
                over={<span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{nameOf(key)}</span>}
                action={(
                  <Link to="/$locale/library/" search={{ part: key, change: change.commit }} data-testid="wiki-recent-change" data-part={key} onClick={() => onOpenChange(key, change.commit)} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), '-mr-3 flex-none px-3 text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]')}>
                    {t('open')}
                  </Link>
                )}
              />
            );
          }}
        />
      )}
    </div>
  );
}
