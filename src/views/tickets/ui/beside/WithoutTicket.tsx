import { useTranslations } from 'use-intl';

import type { TicketFile, WorkOfBranch } from '@/shared/contract/tickets';
import type { useWorkWithoutTicket } from '@/shared/lib/tickets/use-work-without-ticket';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { buttonVariants } from '@/shared/ui';
import { blockScale, type BlockScale } from '@/shared/ui/paper-ticket/block-scale';
import { LoneBody } from '@/shared/ui/paper-ticket/paper-ticket';
import { Link } from '@/shared/ui/routing/link';

import { CopyLine } from '../CopyLine';
import { ChangedFiles, linesOf } from '../ChangedFiles';
import { OpenedHead } from '../opened/OpenedHead';
import type { TicketWords } from '../use-ticket-words';

const filesOf = ({ places }: WorkOfBranch): TicketFile[] => places?.flatMap(({ files }) => files).toSorted((one, other) => linesOf(other) - linesOf(one)) ?? [];

/** The branches with commits and no ticket, and the words that have their agent write one. */
export function WithoutTicket({ work: { value, hasFailed }, words }: { work: ReturnType<typeof useWorkWithoutTicket>; words: TicketWords }) {
  const t = useTranslations('tickets');
  const work = value?.kind === 'read' ? value.work : null;
  const files = work?.map(filesOf) ?? [];
  const scale = blockScale(files.map((each) => ({ files: each.length, lines: each.reduce((sum, file) => sum + linesOf(file), 0) })));
  return (
    <>
      <OpenedHead title={t('withoutTicket')} lede={t('without.lede')} />
      <CopyLine text={t('without.words')} className="mt-4 max-w-[47.5rem]" />
      <div className="mt-6 grid gap-3" data-testid="work-without-ticket">
        {work?.map((branch, at) => <Branch key={branch.of.folder} branch={branch} files={files[at]!} scale={scale} words={words} />)}
        {work?.length === 0 ? <p className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('without.none')}</p> : null}
        {!work && (hasFailed || value) ? <p role="status" className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{t('without.unread')}</p> : null}
      </div>
    </>
  );
}

function Branch({ branch: { of, places }, files, scale, words }: { branch: WorkOfBranch; files: TicketFile[]; scale: BlockScale; words: TicketWords }) {
  const t = useTranslations('tickets');
  const names = places?.map(({ place }) => words.place(place)).join(', ');
  return (
    <LoneBody className="[--ticket-stub-w:220px]" vacant={<p className="px-6 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('without.noScope')}</p>}>
      <div className="py-4.5 pl-7.5 pr-6">
        <div className="flex min-h-7 items-center gap-3 text-body leading-body">
          <h3 title={of.branch} className="min-w-0 truncate font-mono text-body">{of.branch}</h3>
          <span className="flex-none tabular-nums text-[color:var(--color-text-tertiary)]">{t('without.lastCommit', { time: words.clock(of.lastCommitAt) })}</span>
          {of.task ? <Link to="/$locale/work-status/" search={{ task: of.task }} className={buttonVariants({ variant: 'fill', size: 'xs', className: 'ml-auto flex-none' })}>{t('openInWork')}</Link> : null}
        </div>
        <p title={of.folder} className="truncate font-mono text-code leading-code text-[color:var(--color-text-tertiary)]">{displayFolderPath(of.folder)}</p>
        <p className="mb-1 mt-2 truncate text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{places ? names : t('without.notCounted')}</p>
        {files.length > 0 ? <ChangedFiles name={of.branch} files={files} scale={scale} /> : null}
      </div>
    </LoneBody>
  );
}
