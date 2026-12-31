import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { WorkOfBranch } from '@/shared/contract/tickets';
import type { useWorkWithoutTicket } from '@/shared/lib/tickets/use-work-without-ticket';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button, buttonVariants, WaitStage } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';
import { LoneBody } from '@/shared/ui/paper-ticket/paper-ticket';
import { Link } from '@/shared/ui/routing/link';

import { largestFirst } from '../../model/place-size';
import { placeKey } from '../../model/ticket-parts';
import { CopyLine } from '../CopyLine';
import { OpenedHead } from '../opened/OpenedHead';
import { PlaceRows } from '../PlaceRows';
import type { TicketWords } from '../use-ticket-words';

const PLACES_AT_FIRST = 4;

/** The branches with commits and no ticket, and the words that have their agent write one. */
export function WithoutTicket({ work: { value, hasFailed }, words, onWrite }: { work: ReturnType<typeof useWorkWithoutTicket>; words: TicketWords; onWrite: (branch: string) => void }) {
  const t = useTranslations('tickets');
  const work = value?.kind === 'read' ? value.work : null;
  return (
    <>
      <OpenedHead title={t('withoutTicket')} lede={t('without.lede')} />
      <CopyLine text={t('without.words')} className="mt-4 max-w-[47.5rem]" />
      <div className="mt-6 grid gap-3" data-testid="work-without-ticket">
        {work?.map((branch) => <Branch key={branch.of.folder} branch={branch} words={words} onWrite={() => onWrite(branch.of.branch)} />)}
        {work?.length === 0 ? <p className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('without.none')}</p> : null}
        {!value && !hasFailed ? <div className="relative h-80"><WaitStage mark="reading" delayed data-testid="work-without-ticket-reading" title={t('without.reading')} /></div> : null}
        {!work && (hasFailed || value) ? <p role="status" className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('without.unread')}</p> : null}
      </div>
    </>
  );
}

function Branch({ branch: { of, places }, words, onWrite }: { branch: WorkOfBranch; words: TicketWords; onWrite: () => void }) {
  const t = useTranslations('tickets');
  const [isWhole, setWhole] = useState(false);
  const changed = largestFirst((places ?? []).filter(({ files }) => files.length > 0).map(({ place, files }) => ({ key: placeKey(place), name: words.place(place), isPath: place.kind === 'folder', files, concept: words.conceptOf(place) })));
  const hidden = changed.length - PLACES_AT_FIRST;
  return (
    <LoneBody className="[--ticket-stub-w:220px]" vacant={<p className="px-6 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('without.noScope')}</p>}>
      <div className="py-4.5 pl-7.5 pr-6">
        <div className="flex min-h-7 items-center gap-3 text-body leading-body">
          <h3 title={of.branch} className="min-w-0 truncate font-mono text-body">{of.branch}</h3>
          <span className="flex-none tabular-nums text-[color:var(--color-text-tertiary)]">{t('without.lastCommit', { time: words.clock(of.lastCommitAt) })}</span>
          <span className="ml-auto flex flex-none gap-2">
            {of.task ? <Link to="/$locale/work-status/" search={{ task: of.task }} className={buttonVariants({ variant: 'ghost', size: 'xs' })}>{t('openInWork')}</Link> : null}
            <Button variant="fill" size="xs" data-testid="work-without-ticket-write" onClick={onWrite}>{t('without.write')}</Button>
          </span>
        </div>
        <p title={of.folder} className="truncate font-mono text-code leading-code text-[color:var(--color-text-tertiary)]">{displayFolderPath(of.folder)}</p>
        {places ? null : <p className="mt-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('without.notCounted')}</p>}
        {changed.length > 0 ? <div className="mt-1.5"><PlaceRows label={t('placesChanged')} places={isWhole ? changed : changed.slice(0, PLACES_AT_FIRST)} /></div> : null}
        {hidden > 0 ? <TextPress aria-expanded={isWhole} onClick={() => setWhole(!isWhole)}>{isWhole ? t('whyLess') : t('whyMore', { count: hidden })}</TextPress> : null}
      </div>
    </LoneBody>
  );
}
