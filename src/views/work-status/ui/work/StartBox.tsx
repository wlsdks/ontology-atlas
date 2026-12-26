import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';
import type { StartingPoint, StartPreview } from '@/shared/lib/started-work/started-work-link';
import { Button, Checkbox, Textarea } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { Select } from '@/shared/ui/fields/select';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { watchDroppedFiles } from '@/features/terminal';

import { reportPreference } from '../../model/work/report-preference';
import type { TaskProject } from '../../model/work/task-projects';
import type { StartBox as Box } from '../../model/work/work-desk';
import { WholePath } from '../ask/FolderPath';
import { useAge } from '../sessions/use-age';
import { AccountsLink } from './AccountsLink';
import { useRefusalWords } from './use-refusal-words';
import { FOCUS_CLASS } from './work-classes';

/** A pause in typing this long asks what Start would do. */
const PAUSE_MS = 250;

export interface ProjectChoice {
  projects: readonly TaskProject[];
  chosen: TaskProject | null;
  onChoose: (path: string) => void;
}

export interface StartBoxProps {
  box: Box;
  nowMs: number;
  /** Where several projects are open: the one it starts in, which the person chooses before anything can start. */
  choice?: ProjectChoice | null;
  /** What Start says. */
  word: string;
  /** How often the person pressed for this box; each press gives it the typing focus, and 0 leaves the focus alone. */
  presses: number;
  /** Why nothing can start where the person is; what they wrote stays. */
  unusable?: string;
  onEdit: (patch: Partial<Box>) => void;
  onPreview: () => Promise<unknown>;
  onStart: () => void;
}

/** Where a person says what to do. The agent, the branch and the folder are filled in, and can be looked at. */
export function StartBox({ box, nowMs, choice = null, word, presses, unusable, onEdit, onPreview, onStart }: StartBoxProps) {
  const t = useTranslations('workStatus.startWork');
  const tool = useTranslations('workStatus.tool');
  const wordsOf = useRefusalWords();
  const optionsId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [hasPastedPicture, setHasPastedPicture] = useState(false);
  const { text, branch, areOptionsOpen, preview, isStarting } = box;
  const isEmpty = text.trim() === '';
  const lacksProject = choice !== null && choice.chosen === null;
  const would = unusable === undefined && !lacksProject && preview?.is === 'would' ? preview : null;

  const asksReport = reportPreference.use() === 'ask';
  const request = isEmpty ? null : (would?.reportRequest ?? null);

  useEffect(() => {
    const element = field.current;
    if (presses === 0 || !element) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [presses]);

  const asked = useDebounced(JSON.stringify([text, branch, choice?.chosen?.path, asksReport]), PAUSE_MS);
  useEffect(() => {
    void onPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a pause in typing asks, not a new function of the parent
  }, [asked]);

  const write = (next: string) => {
    setHasPastedPicture(false);
    onEdit({ text: next, refusal: null });
  };
  const latest = useRef(write);
  useEffect(() => {
    latest.current = write;
  });
  useEffect(() => {
    if (!card.current) return;
    return watchDroppedFiles(card.current, {
      over: (isOver) => card.current?.toggleAttribute('data-file-over', isOver),
      drop: (paths) => {
        const element = field.current;
        if (!element || element.readOnly) return;
        const { value, selectionStart, selectionEnd } = element;
        const before = value.slice(0, selectionStart);
        latest.current(`${before}${before === '' || /\s$/.test(before) ? '' : ' '}${paths}${value.slice(selectionEnd)}`);
        element.focus({ preventScroll: true });
      },
    });
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || isImeComposing(event)) return;
    event.preventDefault();
    // An empty box is started with the button alone: Enter there is a slip more often than a wish.
    if (!event.repeat && !isEmpty && unusable === undefined && !lacksProject) onStart();
  };
  const onPaste = ({ clipboardData }: ClipboardEvent) => {
    if (clipboardData.getData('text/plain') === '' && [...clipboardData.items].some(({ kind, type }) => kind === 'file' && type.startsWith('image/'))) setHasPastedPicture(true);
  };

  const refusal = box.refusal ?? (preview?.is === 'refused' ? preview.why : null) ?? would?.problem ?? null;
  const isNameAtFault = refusal?.is === 'nameTaken' || refusal?.is === 'nameInvalid';
  const says = unusable ?? (refusal ? wordsOf(refusal) : hasPastedPicture ? t('picture') : null);
  return (
    <div data-testid="work-box" className="w-full max-w-170">
      <div
        ref={card}
        aria-busy={isStarting || undefined}
        className="rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] transition-colors data-[file-over]:border-[color:var(--color-indigo-focus-ring)]"
      >
        <Textarea
          ref={field}
          aria-label={t('ask')}
          placeholder={t('ask')}
          // An agent gets the sentence as it was typed: a quote or two dashes the system rewrote are other characters to it.
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          data-testid="work-box-text"
          frame="bare"
          size="lg"
          autoGrow
          rows={2}
          maxRows={12}
          value={text}
          readOnly={isStarting}
          onChange={(event) => write(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          className="px-4.5 pt-4.5"
        />
        {choice ? <ChooseProject choice={choice} isStarting={isStarting} /> : null}
        {areOptionsOpen && would ? <Options id={optionsId} would={would} branch={branch} isNameAtFault={isNameAtFault} nowMs={nowMs} onBranch={(name) => onEdit({ branch: name === '' ? null : name, refusal: null })} /> : null}
        <div className="flex h-12 items-center gap-1 pl-3 pr-2">
          <span className="px-1.5 text-body leading-body text-[color:var(--color-text-secondary)]">{tool('claudeCode')}</span>
          {would && !(isEmpty && branch === null && !areOptionsOpen) ? (
            <button
              type="button"
              data-testid="work-box-branch"
              aria-expanded={areOptionsOpen}
              aria-controls={optionsId}
              onClick={() => onEdit({ areOptionsOpen: !areOptionsOpen })}
              className={cn('flex h-8 min-w-0 items-center gap-1.5 rounded-card px-1.5 text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}
            >
              <GitBranch size={ICON_SIZE.sm} aria-hidden className="flex-none" />
              <span className="flex-none">{t('newBranch')}</span>
              <span data-testid="work-box-branch-name" className="min-w-0 truncate text-[color:var(--color-text-primary)]">{would.branch}</span>
              <ChevronDown size={ICON_SIZE.sm} aria-hidden className={cn('flex-none transition-transform', areOptionsOpen && 'rotate-180')} />
            </button>
          ) : null}
          <Button size="sm" variant={isEmpty ? 'outline' : 'primary'} data-testid="work-box-start" className="ml-auto flex-none" busy={isStarting} disabled={unusable !== undefined || lacksProject || would?.problem != null || preview?.is === 'refused'} onClick={onStart}>{!choice ? word : choice.chosen ? t('startIn', { project: choice.chosen.name }) : t('pickProject')}</Button>
        </div>
      </div>
      <p
        role={says ? 'alert' : undefined}
        data-testid="work-box-says"
        className={cn('min-h-10 px-4.5 pt-2.5 text-body leading-body', says ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}
      >
        {says ?? (choice?.chosen ? t('keepsIn', { project: choice.chosen.name }) : t('keeps'))}
      </p>
      {unusable === undefined && refusal?.is === 'account' ? <div className="px-4.5 pt-1"><AccountsLink /></div> : null}
      {request === null ? null : (
        // It takes no height, so the box in the middle of the screen stays where it is as this comes.
        <div className="h-0">
          <Checkbox tone="quiet" data-testid="work-box-report" checked={asksReport} disabled={isStarting} onChange={(event) => reportPreference.write(event.target.checked ? 'ask' : 'leave')} label={t('askReport')} className="min-h-7 px-4.5 text-body leading-body text-[color:var(--color-text-secondary)]" />
          {asksReport ? <p data-testid="work-box-report-request" lang="en" className="select-text pb-4 pl-10.5 pr-4.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{request}</p> : null}
        </div>
      )}
    </div>
  );
}

/** More would fill the box, so from here on they stand in a list. */
const MOST_PILLS = 6;

function ChooseProject({ choice: { projects, chosen, onChoose }, isStarting }: { choice: ProjectChoice; isStarting: boolean }) {
  const t = useTranslations('workStatus.startWork');
  const labelId = useId();
  return (
    <div data-testid="work-box-projects" className="grid gap-2 px-4.5 pt-3">
      <p id={labelId} className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('whichProject')}</p>
      {projects.length > MOST_PILLS ? (
        <Select size="md" className="w-78 max-w-full" ariaLabelledby={labelId} data-testid="work-box-project" value={chosen?.path ?? ''} placeholder={t('pickProject')} disabled={isStarting} options={projects.map(({ path, name }) => ({ value: path, label: name }))} onChange={onChoose} />
      ) : (
        <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-1.5">
          {projects.map(({ path, name }) => (
            <button
              key={path}
              type="button"
              data-testid="work-box-project"
              aria-pressed={path === chosen?.path}
              title={path}
              disabled={isStarting}
              onClick={() => onChoose(path)}
              className={controlClass({ shape: 'pill', size: 'md', tone: 'secondary', active: path === chosen?.path, hoverSurface: 'lift', hoverBorder: 'strong', className: cn('max-w-full', path !== chosen?.path && 'border-[color:var(--color-border-strong)]') })}
            >
              <span className="truncate">{name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-3">
      <dt className="w-20 flex-none text-[color:var(--color-text-secondary)]">{name}</dt>
      <dd className="min-w-0 flex-1 break-words text-[color:var(--color-text-primary)]">{children}</dd>
    </div>
  );
}

function Options({ id, would, branch, isNameAtFault, nowMs, onBranch }: { id: string; would: Extract<StartPreview, { is: 'would' }>; branch: string | null; isNameAtFault: boolean; nowMs: number; onBranch: (name: string) => void }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <dl id={id} data-testid="work-box-options" className="mx-4.5 mt-3 grid gap-1.5 border-y border-[color:var(--color-divider)] py-3 text-body leading-body">
      <Row name={t('branch')}>
        <Input
          aria-label={t('branch')}
          aria-invalid={isNameAtFault || undefined}
          data-testid="work-box-branch-field"
          size="sm"
          value={branch ?? ''}
          placeholder={would.branch}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(event) => onBranch(event.target.value)}
          className="w-78 max-w-full"
        />
      </Row>
      <Row name={t('from')}><From from={would.from} nowMs={nowMs} /></Row>
      <Row name={t('folder')}><WholePath path={would.folder} /></Row>
      {would.leftOut === 'ignoredFiles' ? <Row name={t('missing')}>{t('missingWhat')}</Row> : null}
    </dl>
  );
}

function From({ from, nowMs }: { from: StartingPoint; nowMs: number }) {
  const t = useTranslations('workStatus.startWork');
  const { words } = useAge(from.fetchedAt ?? nowMs, nowMs);
  if (from.isRemote) return from.fetchedAt === null ? from.name : t('fetched', { base: from.name, age: words });
  return t('local', { base: from.name });
}
