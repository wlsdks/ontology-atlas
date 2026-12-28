import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Copy, Pencil, Trash2, Workflow } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { FileLook } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button, Surface } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { menuRow, menuRowNote, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import { isTalking } from '../model/job-talk';
import type { JobWork } from '../model/job-work';
import { hasFile } from '../model/teach-folder';
import type { JobActs } from '../model/use-job-acts';
import { standingRules } from './RulesColumn';
import { FIELD_GROUND, TERTIARY, Warning } from './teach-parts';

/** The longest name, as Rust has it (`HAND_TITLE_MAX_CHARS`). */
const NAME_MAX = 120;
const REFUSAL_ID = 'teach-rename-refusal';
const GOES_ID = 'teach-remove-goes';

type Step = { kind: 'menu' } | { kind: 'rename' } | { kind: 'remove'; seen: Promise<FileLook> | null };

/** The side of the strip the box may not leave, from the name of the open tab. */
function placeUnder(strip: HTMLElement, box: HTMLElement): number {
  const name = strip.querySelector('[role=tab][aria-selected=true] > span')?.getBoundingClientRect();
  const from = strip.getBoundingClientRect().left;
  const row = strip.closest<HTMLElement>('[data-page-header-row]');
  const end = row ? row.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(row).paddingRight) : Number.POSITIVE_INFINITY;
  return Math.max(0, Math.min(name?.left ?? from, end - box.offsetWidth) - from);
}

/**
 * What can be done with the open job itself, in one box under its tab: a menu, and in its place the
 * field for another name or the question before a removal. Escape and a press outside change nothing.
 */
export function JobMenu({ id, isOpen, work, strip, acts, onCopy, onClose, onDone, onRefused }: {
  id: string;
  isOpen: boolean;
  work: JobWork;
  strip: RefObject<HTMLDivElement | null>;
  acts: Pick<JobActs, 'rename' | 'link' | 'lookAt' | 'remove'>;
  /** Copies the rules of the file `jobPath` and says what became of it. */
  onCopy: (jobPath: string) => void;
  /** Left without a change; `toTab` when the person did not press somewhere else. */
  onClose: (toTab: boolean) => void;
  onDone: () => void;
  /** Nothing was changed: `why` is on the box, unless the person went to another job meanwhile. */
  onRefused: (why: string) => void;
}) {
  const t = useTranslations('teachAi');
  const [step, setStep] = useState<Step>({ kind: 'menu' });
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    // What it showed last stays while it fades.
    if (isOpen) setStep({ kind: 'menu' });
  }
  const [isBusy, setIsBusy] = useState(false);
  /** It mounts a frame after `isOpen` turns true. */
  const [box, setBox] = useState<HTMLElement | null>(null);
  const place = useEffectEvent(() => {
    if (strip.current && box) box.style.setProperty('left', `${placeUnder(strip.current, box)}px`);
  });
  useLayoutEffect(() => place(), [box, step.kind]);
  const leaveFor = useEffectEvent((target: Element) => {
    // The open tab closes its own menu.
    if (!isBusy && !box?.contains(target) && !target.closest('[role=tab][aria-selected=true]')) onClose(false);
  });
  useEffect(() => {
    if (!isOpen) return undefined;
    const away = (event: PointerEvent) => leaveFor(event.target as Element);
    const follow = () => place();
    const list = strip.current?.querySelector('[role=tablist]');
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', follow);
    list?.addEventListener('scroll', follow, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', follow);
      list?.removeEventListener('scroll', follow);
    };
  }, [isOpen, strip]);
  useEscapeLayer({ open: isOpen, onEscape: () => {
    if (!isBusy) onClose(true);
  } });

  /** Runs one act; answers why nothing was changed, and ends the box when all was. */
  const run = async (act: Promise<string | null>): Promise<string | null> => {
    setIsBusy(true);
    const why = await act;
    setIsBusy(false);
    if (why === null) onDone();
    else onRefused(why);
    return why;
  };
  const remove = async (seen: Promise<FileLook> | null) => {
    const why = await run(acts.remove(work.id, seen));
    // The page shows the file as it stands now, so the next yes is about that.
    if (why !== null) setStep({ kind: 'remove', seen: acts.lookAt(work.id) });
    return why;
  };
  const isMenu = step.kind === 'menu';
  const walk = (event: KeyboardEvent) => {
    if (event.key === 'Tab') return onClose(true);
    const item = menuItemForKey(box, event.key);
    if (!item) return undefined;
    event.preventDefault();
    event.stopPropagation();
    item.focus();
    return undefined;
  };
  return (
    <Surface
      ref={setBox}
      open={isOpen}
      id={id}
      origin="top left"
      role={isMenu ? 'menu' : step.kind === 'rename' ? 'group' : 'alertdialog'}
      aria-label={isMenu ? t('jobs.menu', { job: work.name }) : step.kind === 'rename' ? t('name.press') : t('remove.question', { job: work.name })}
      aria-describedby={step.kind === 'remove' ? GOES_ID : undefined}
      data-testid="teach-job-menu"
      data-step={step.kind}
      {...transientSurface('anchored')}
      className={cn(menuSurface('app'), 'absolute top-full z-10 mt-1 border-[color:var(--color-border-strong)] bg-[color:var(--color-frame)]', isMenu ? work.work ? 'w-75' : 'w-44' : 'w-80 p-4')}
    >
      {isMenu ? (
        <div onKeyDown={walk}>
          {hasFile(work) ? (
            <>
              <MenuItem
                isFirst
                icon={<Copy aria-hidden />}
                onChoose={() => {
                  onCopy(work.jobPath);
                  onClose(true);
                }}
                testId="teach-copy-rules"
              >
                {t('copy.press')}
              </MenuItem>
              {work.work ? (
                <MenuItem
                  icon={<Workflow aria-hidden />}
                  note={work.work.title}
                  onChoose={() => {
                    onClose(true);
                    void acts.link(work.id, null).then((why) => {
                      if (why !== null) onRefused(why);
                    });
                  }}
                  testId="teach-unlink"
                >
                  {t('jobs.unlink')}
                </MenuItem>
              ) : null}
              <div role="separator" className={menuRule('app')} />
            </>
          ) : null}
          <MenuItem isFirst={!hasFile(work)} icon={<Pencil aria-hidden />} onChoose={() => setStep({ kind: 'rename' })} testId="teach-rename">{t('name.press')}</MenuItem>
          <MenuItem icon={<Trash2 aria-hidden />} onChoose={() => setStep({ kind: 'remove', seen: acts.lookAt(work.id) })} testId="teach-remove">{t('remove.press')}</MenuItem>
        </div>
      ) : step.kind === 'rename' ? (
        <Rename work={work} isBusy={isBusy} onCancel={() => onClose(true)} onRename={(name) => run(acts.rename(work.id, name))} />
      ) : (
        <Remove work={work} isBusy={isBusy} onCancel={() => onClose(true)} onRemove={() => remove(step.seen)} />
      )}
    </Surface>
  );
}

function MenuItem({ icon, note, onChoose, isFirst = false, testId, children }: { icon: ReactNode; note?: string; onChoose: () => void; isFirst?: boolean; testId: string; children: ReactNode }) {
  // The menu mounts after `open` turns true, so its first item takes the focus as it mounts.
  const focusOnMount = useCallback((item: HTMLElement | null) => item?.focus({ preventScroll: true }), []);
  return (
    <button ref={isFirst ? focusOnMount : undefined} type="button" role="menuitem" tabIndex={-1} onClick={onChoose} data-testid={testId} className={menuRow('app', { className: note === undefined ? undefined : 'items-start [&>svg]:mt-0.5' })}>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{children}</span>
        {note === undefined ? null : <span title={note} className={cn(menuRowNote('app'), 'block truncate')}>{note}</span>}
      </span>
    </button>
  );
}

interface Asked {
  work: JobWork;
  isBusy: boolean;
  onCancel: () => void;
}

function Rename({ work, isBusy, onCancel, onRename }: Asked & { onRename: (name: string) => Promise<string | null> }) {
  const t = useTranslations('teachAi');
  const [name, setName] = useState(work.name);
  const [why, setWhy] = useState<string | null>(null);
  const field = useCallback((input: HTMLInputElement | null) => {
    input?.focus({ preventScroll: true });
    input?.select();
  }, []);
  const confirm = async () => {
    if (isBusy || !name.trim()) return;
    setWhy(await onRename(name));
  };
  return (
    <div className={cn('motion-swap-in', FIELD_GROUND)}>
      <Input
        ref={field}
        label={t('name.label')}
        value={name}
        maxLength={NAME_MAX}
        aria-invalid={why !== null || undefined}
        aria-describedby={why === null ? undefined : REFUSAL_ID}
        data-testid="teach-name"
        onChange={(event) => {
          setName(event.target.value);
          setWhy(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || isImeComposing(event)) return;
          event.preventDefault();
          void confirm();
        }}
      />
      {why === null ? null : <div id={REFUSAL_ID}><Warning role="alert" testId="teach-name-refused" className="mt-2">{why}</Warning></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={isBusy} onClick={onCancel}>{t('cancel')}</Button>
        <Button size="sm" disabled={isBusy || !name.trim()} onClick={() => void confirm()} data-testid="teach-rename-confirm">{t('name.confirm')}</Button>
      </div>
    </div>
  );
}

function Remove({ work, isBusy, onCancel, onRemove }: Asked & { onRemove: () => Promise<string | null> }) {
  const t = useTranslations('teachAi');
  const [why, setWhy] = useState<string | null>(null);
  const count = standingRules(work).filter((rule) => !rule.isJobSentence).length;
  const unread = work.rules?.notRead.length ?? 0;
  const hasResults = work.cases.length > 0;
  const goes = count > 0 ? hasResults ? 'remove.rulesAndResults' : 'remove.rules' : hasResults ? 'remove.wordsAndResults' : 'remove.words';
  return (
    <div className="motion-swap-in">
      <p className="text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{t('remove.question', { job: work.name })}</p>
      <div id={GOES_ID} className="mt-1 text-body leading-body text-[color:var(--color-text-secondary)]">
        <p>{t(goes, { count })}</p>
        {unread > 0 ? <p>{t('remove.unread', { count: unread })}</p> : null}
        {work.run || isTalking(work.talk) ? <p>{t('remove.atWork')}</p> : null}
        <p>{t('remove.undoable')}</p>
      </div>
      {hasFile(work) ? <p className={cn(TERTIARY, 'mt-2 [overflow-wrap:anywhere]')}>{t('remove.file', { path: work.jobPath })}</p> : null}
      {why === null ? null : <Warning role="alert" testId="teach-remove-failed" className="mt-2">{why}</Warning>}
      <div className="mt-4 flex justify-end gap-2">
        <Button size="sm" variant="ghost" autoFocus disabled={isBusy} onClick={onCancel}>{t('cancel')}</Button>
        <Button size="sm" variant="danger" disabled={isBusy} data-confirm-step onClick={firstPress(() => void onRemove().then(setWhy))} data-testid="teach-remove-confirm">{t('remove.confirm')}</Button>
      </div>
    </div>
  );
}
