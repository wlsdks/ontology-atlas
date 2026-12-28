import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { ChevronDown, GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';
import { requestSettingsOpen } from '@/shared/lib/keyboard/surface-requests';
import { useToldChoices } from '@/shared/lib/started-work/new-task-choices';
import type { StartedWorkRefusal } from '@/shared/lib/started-work/started-work-link';
import { Button, Checkbox, InfoHint, Textarea } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Select } from '@/shared/ui/fields/select';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { watchDroppedFiles } from '@/features/terminal';

import { reportPreference } from '@/shared/lib/preferences/report-preference';
import type { TaskProject } from '../../model/work/task-projects';
import type { StartBox as Box } from '../../model/work/work-desk';
import { AgentsLink, doorOf } from './AgentsLink';
import { StartOptions } from './StartOptions';
import { useKeptAtFault } from './use-kept-at-fault';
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
  /** Where the task starts; `null` while that is not known, and where nothing can start. */
  project: { path: string; name: string } | null;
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
export function StartBox({ box, project, nowMs, choice = null, word, presses, unusable, onEdit, onPreview, onStart }: StartBoxProps) {
  const t = useTranslations('workStatus.startWork');
  const kept = useTranslations('settingsGathered.kept');
  const tool = useTranslations('workStatus.tool');
  const wordsOf = useRefusalWords();
  const optionsId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const keptAtFault = useKeptAtFault();
  const [hasPastedPicture, setHasPastedPicture] = useState(false);
  /** Why the last press on an offer, or on another folder, did nothing; it goes with the next change. */
  const [keepSays, setKeepSays] = useState<'notKept' | 'notUndone' | StartedWorkRefusal | null>(null);
  const { text, branch, startsFrom, place, areOptionsOpen, preview, isStarting } = box;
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

  // Settings opens over this box: what is kept there changes what Start makes of the same words.
  const keptForIt = useToldChoices(project?.path ?? null);
  const asked = useDebounced(JSON.stringify([text, branch, startsFrom, place, choice?.chosen?.path, asksReport, keptForIt]), PAUSE_MS);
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
  // The folder that is kept or was picked takes none now: the options stay, as another one is picked there.
  const goneFolder = project !== null && would === null && preview?.is === 'refused' && preview.why.is === 'placeUnusable' ? preview.why.folder : null;
  const canChoose = would !== null || goneFolder !== null;
  const isNameAtFault = refusal?.is === 'nameTaken' || refusal?.is === 'nameInvalid';
  // An undo that did not take leaves the setting as it was kept, which is what the settings' own sentence says.
  const notKept = keepSays === null ? null : keepSays === 'notUndone' ? kept('notSaved') : keepSays === 'notKept' ? t('keep.notKept', { project: project?.name ?? '' }) : wordsOf(keepSays);
  const ofKept = would ? keptAtFault(would) : null;
  const lacksAgent = refusal === null && would?.agentMissing === true;
  const door = unusable !== undefined ? null : refusal?.is === 'account' ? doorOf(refusal.why) : lacksAgent ? 'setUp' : null;
  const says = unusable ?? (refusal ? wordsOf(refusal) : null) ?? (lacksAgent ? t('agentMissing') : null) ?? notKept ?? (hasPastedPicture ? t('picture') : null) ?? ofKept?.says;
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
        {areOptionsOpen && canChoose && project ? (
          <StartOptions
            id={optionsId}
            box={box}
            project={project}
            would={would}
            goneFolder={goneFolder}
            isNameAtFault={isNameAtFault}
            nowMs={nowMs}
            onEdit={(patch) => {
              setKeepSays(null);
              onEdit({ ...patch, refusal: null });
            }}
            onSays={setKeepSays}
          />
        ) : null}
        <div className="flex h-12 items-center gap-1 pl-3 pr-2">
          <span className="flex-none px-1.5 text-body leading-body text-[color:var(--color-text-secondary)]">{tool('claudeCode')}</span>
          {canChoose && (goneFolder !== null || !(isEmpty && branch === null && !areOptionsOpen)) ? (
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
              <span data-testid="work-box-branch-name" className="min-w-0 truncate text-[color:var(--color-text-primary)]">{isEmpty && branch === null ? null : (would?.branch ?? branch ?? box.branchElsewhere)}</span>
              <ChevronDown size={ICON_SIZE.sm} aria-hidden className={cn('flex-none transition-transform', areOptionsOpen && 'rotate-180')} />
            </button>
          ) : null}
          <Button size="sm" variant={isEmpty ? 'outline' : 'primary'} data-testid="work-box-start" className="ml-auto min-w-0 max-w-1/2" busy={isStarting} disabled={unusable !== undefined || lacksProject || would?.problem != null || preview?.is === 'refused'} onClick={onStart}>{!choice ? word : choice.chosen ? <span className="flex min-w-0 whitespace-pre">{t.rich('startIn', { name: choice.chosen.name, project: (name) => <span className="min-w-0 truncate" title={choice.chosen?.name}>{name}</span> })}</span> : t('pickProject')}</Button>
        </div>
      </div>
      {/* As high with the way to Agents as without it, so the sentence stays on its line. */}
      <div className={cn('flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 px-4.5', door ? 'pt-1.5' : 'pt-2.5')}>
        <p role={says ? 'alert' : undefined} data-testid="work-box-says" className={cn('min-w-0 text-body leading-body', says ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
          {says ?? (choice?.chosen ? t('keepsIn', { project: choice.chosen.name }) : t('keeps'))}
          {/* What is kept is put right in Settings. */}
          {ofKept !== null && says === ofKept.says ? <Button variant="ghost" size="xs" data-testid="work-box-settings" className="-my-1 ml-1" onClick={() => requestSettingsOpen({ settingId: ofKept.settingId })}>{t('keep.open')}</Button> : null}
        </p>
        {door ? <AgentsLink door={door} /> : null}
      </div>
      {/* Nothing is asked of a task that cannot start. */}
      {request === null || door ? null : (
        // It takes no height, so the box in the middle of the screen stays where it is as this comes.
        <div className="h-0">
          <div className="flex items-center gap-1 px-4.5">
            <Checkbox tone="quiet" data-testid="work-box-report" checked={asksReport} disabled={isStarting} onChange={(event) => reportPreference.write(event.target.checked ? 'ask' : 'leave')} label={t('askReport')} className="min-h-7 text-body leading-body text-[color:var(--color-text-secondary)]" />
            <InfoHint label={t('askReportAdds')} align="left" panelClassName="w-96 max-w-[min(24rem,calc(100vw-2rem))]">
              <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('askReportAdds')}</p>
              <p data-testid="work-box-report-request" lang="en" className="select-text pt-1.5 text-body leading-body text-[color:var(--color-text-secondary)]">{request}</p>
            </InfoHint>
          </div>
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
