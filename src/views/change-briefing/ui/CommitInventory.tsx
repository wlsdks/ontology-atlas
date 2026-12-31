import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ArrowLeft, ChevronRight, GitCommitHorizontal } from 'lucide-react';
import { Button, buttonVariants, RowButton } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { BriefingCommit, ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';

interface CommitInventoryProps {
  data: ChangeBriefing;
  onExplain: () => void;
  onFiles: () => void;
  /** The commit read whole in place of the list. */
  opened: BriefingCommit | null;
  onOpen: (commit: BriefingCommit) => void;
  /** Whether Git shows the repository these are of. */
  opensGit: boolean;
  backLabel: string;
  onBack: () => void;
}

export function CommitInventory({ data, ...props }: CommitInventoryProps) {
  return <CommitInventoryScope key={JSON.stringify([data.sourceRoot, data.head, data.snapshot])} data={data} {...props} />;
}

function CommitInventoryScope({ data, onExplain, onFiles, opened: selected, onOpen, opensGit, backLabel, onBack }: CommitInventoryProps) {
  const t = useTranslations('prBriefing');
  const git = useTranslations('gitBriefing');
  const locale = useLocale();
  const [visible, setVisible] = useState(40);
  const list = useRef<HTMLDivElement>(null);
  const intent = useFocusIntent();
  const clock = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
  };
  return <section className="space-y-5" aria-label={t('commitsTab')}>
    {selected ? <section tabIndex={-1} data-commit-reader className="max-w-4xl space-y-4 rounded-panel border border-[color:var(--color-border-soft)] p-[var(--card-pad)]">
      <button type="button" className={controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'gap-2' })} onClick={onBack}><ArrowLeft size={ICON_SIZE.lg} aria-hidden />{backLabel}</button>
      <h2 className="min-w-0 break-words text-title font-[var(--font-weight-strong)]">{selected.subject}</h2>
      <p className="break-all font-mono text-label text-[color:var(--color-text-secondary)]">{selected.hash} · {clock(selected.committedAt)}</p>
      {selected.messageComplete === false ? <p role="status">{git('sourceUnavailableInline')}</p> : <pre className="whitespace-pre-wrap break-words font-mono text-body">{selected.message ?? selected.subject}</pre>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onFiles}>{t('filesFromCommit')}</Button>
        {opensGit ? <Link to="/$locale/git/" search={{ commit: selected.hash }} data-testid="review-commit-in-git" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>{t('commitInGit')}</Link> : null}
      </div>
    </section> : <>
      <div className="flex flex-wrap items-start justify-between gap-3"><p className="max-w-prose text-body text-[color:var(--color-text-secondary)]">{t('commitScope')}</p>{data.commits.length > 0 && <Button variant="outline" onClick={onExplain}>{t('commitPrepare')}</Button>}</div>
      {data.commits.length > 0 && <div ref={list} className="divide-y divide-[color:var(--color-border-soft)] overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]">{data.commits.slice(0, visible).map((commit) => <RowButton key={commit.hash} tone="strong" hoverSurface="lift" hoverInk="strong" className="rounded-none px-4 py-3" data-commit-hash={commit.hash} onClick={() => onOpen(commit)}><GitCommitHorizontal size={16} aria-hidden className="shrink-0 text-[color:var(--color-text-secondary)]" /><span className="min-w-0 flex-1 text-left"><span className="block break-words text-body-lg font-[var(--font-weight-strong)]">{commit.subject}</span><span className="block text-label text-[color:var(--color-text-secondary)]">{commit.hash.slice(0, 8)} · {clock(commit.committedAt)}</span></span><ChevronRight size={16} aria-hidden className="shrink-0 text-[color:var(--color-text-secondary)]" /></RowButton>)}</div>}
      {data.commits.length > visible && <Button variant="outline" size="sm" onClick={() => {
        const previous = visible;
        setVisible(visible + 40);
        intent.focus(() => list.current?.querySelectorAll<HTMLElement>('[data-commit-hash]')[previous]);
      }}>{t('moreCommits', { count: Math.min(40, data.commits.length - visible) })}</Button>}
    </>}
  </section>;
}
