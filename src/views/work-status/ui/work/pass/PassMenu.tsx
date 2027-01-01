import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Forward } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { placeAnchoredPopover } from '@/shared/lib/overlays/anchored-popover';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { IconButton, Surface } from '@/shared/ui';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { menuRow, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { StateGlyph } from '@/widgets/work-monitor';

import { charactersOf, LONGEST_PASSED, type NotPassed, type Passing, type Receiver } from './passing';
import { usePartShown } from './use-part-shown';

const WIDTH = 440;
const GAP = 7;
const WINDOW_EDGE = 16;
/** Below this the menu opens upwards where that side has more room. */
const ROOM_WANTED = 360;

interface Place {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

function placeBeside(trigger: HTMLElement): Place {
  const rect = trigger.getBoundingClientRect();
  const { left, top, width } = placeAnchoredPopover({ trigger: rect, boundary: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }, width: WIDTH, inset: WINDOW_EDGE, gap: GAP });
  const [below, above] = [window.innerHeight - top - WINDOW_EDGE, rect.top - GAP - WINDOW_EDGE];
  return below < ROOM_WANTED && above > below ? { left, width, bottom: window.innerHeight - rect.top + GAP, maxHeight: above } : { left, width, top, maxHeight: below };
}

/** The part of the answer that is selected, `null` where none is. */
function selectedIn(answer: Element | null): string | null {
  const selection = window.getSelection();
  if (!answer || !selection || selection.isCollapsed || !answer.contains(selection.anchorNode) || !answer.contains(selection.focusNode)) return null;
  return selection.toString().trim() || null;
}

/** By then the words may be in the line, so the way on is to look there. */
const LEADS_THERE: ReadonlySet<NotPassed> = new Set(['asks', 'menu', 'halfTyped', 'unknown']);
const OFFERS_COPY: ReadonlySet<NotPassed> = new Set(['line', 'failed']);

/** The other tasks of the project, one press on which leaves the answer in its input line. */
export function PassMenu({ passing, text, original }: { passing: Passing; /** The answer with its secrets masked, as it goes. */ text: string; original: string }) {
  const t = useTranslations('workStatus.pass');
  const { open, setOpen, ref, surfaceRef } = useDismissibleMenu({ closeOnFocusAway: true });
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  /** What the press took: the part that was selected, before the press lets go of it. */
  const [part, setPart] = useState<string | null>(null);
  const [refused, setRefused] = useState<Readonly<Record<string, NotPassed>>>({});
  const held = useRef<string | null>(null);
  /** By task, the id its words are typed under: a second press of this menu types nothing more. */
  const ids = useRef(new Map<string, string>());
  const isUnderWay = useRef(false);
  const [underWay, setUnderWay] = useState<string | null>(null);
  const isSlow = useDelayedVisible(underWay !== null);
  /** Counts what the person opened and closed, so words that are long on their way take no keyboard away. */
  const visit = useRef(0);
  useEffect(() => () => { visit.current += 1; }, [open]);
  const takeMenu = useCallback((element: HTMLElement | null) => {
    surfaceRef.current = element;
    setMenu(element);
  }, [surfaceRef]);
  // It mounts a frame after the press.
  useEffect(() => menu?.querySelector<HTMLElement>('[role=menuitem]:not([aria-disabled=true])')?.focus({ preventScroll: true }), [menu]);
  const ofPart = usePartShown(part, original === text ? null : original);
  const words = part === null ? text : (ofPart?.words ?? '');
  const isMasked = part === null ? original !== text : ofPart?.isMasked === true;
  const characters = charactersOf(part ?? text);
  const isTooLong = characters > LONGEST_PASSED;
  const press = (trigger: HTMLElement) => {
    if (open) return setOpen(false);
    setPlace(placeBeside(trigger));
    setPart(held.current ?? selectedIn(trigger.closest('[data-answer]')));
    held.current = null;
    ids.current.clear();
    setRefused({});
    setOpen(true);
  };
  const pass = async (receiver: Receiver) => {
    if (isUnderWay.current) return;
    isUnderWay.current = true;
    const id = ids.current.get(receiver.task) ?? crypto.randomUUID();
    ids.current.set(receiver.task, id);
    const from = visit.current;
    setUnderWay(receiver.task);
    const why = await passing.pass(receiver, { id, text: original, part });
    isUnderWay.current = false;
    setUnderWay(null);
    if (visit.current !== from) return;
    if (why === null) {
      const at = document.activeElement;
      const isStillHere = at === null || at === document.body || ref.current?.contains(at) || surfaceRef.current?.contains(at);
      setOpen(false);
      if (isStillHere) passing.openTask(receiver);
      return;
    }
    setRefused((before) => ({ ...before, [receiver.task]: why }));
  };
  const walk = (event: KeyboardEvent) => {
    const item = menuItemForKey(menu, event.key);
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    item.focus();
  };
  return (
    <div ref={ref} className="min-w-0 flex-none">
      <IconButton
        size="sm"
        tone="secondary"
        hoverInk="strong"
        hoverSurface="lift"
        active={open}
        label={t('pass')}
        aria-haspopup="menu"
        aria-expanded={open || undefined}
        data-testid="talk-pass"
        onPointerDown={({ currentTarget }) => { held.current = selectedIn(currentTarget.closest('[data-answer]')); }}
        onClick={({ currentTarget }) => press(currentTarget)}
      >
        <Forward size={ICON_SIZE.md} aria-hidden />
      </IconButton>
      {place === null ? null : createPortal(
        <Surface ref={takeMenu} open={open} origin={place.top === undefined ? 'bottom left' : 'top left'} role="menu" aria-label={t('tasksOf', { project: passing.project })} data-testid="talk-pass-menu" {...transientSurface('anchored')} className={cn(menuSurface('raised'), 'atlas-scroll-quiet fixed z-40 overflow-y-auto')} style={place}>
          <div onKeyDown={walk}>
            {isTooLong ? (
              <>
                <Line testId="talk-pass-too-long">{t('tooLong', { isPart: part === null ? 'no' : 'yes', count: characters, most: LONGEST_PASSED })}</Line>
                <CopyRow text={words} />
              </>
            ) : (
              <>
                <Line>{t('tasksOf', { project: passing.project })}</Line>
                {passing.receivers.map((receiver) => <ReceiverRow key={receiver.task} receiver={receiver} refused={refused[receiver.task] ?? null} isPutIn={isSlow && underWay === receiver.task} words={words} onPass={() => void pass(receiver)} onOpen={() => { setOpen(false); passing.openTask(receiver); }} />)}
                <div role="separator" className={menuRule('app')} />
                {part === null ? null : <Line testId="talk-pass-part">{t('part', { count: characters })}</Line>}
                {isMasked ? <Line testId="talk-pass-masked">{t('masked')}</Line> : null}
                <Line testId="talk-pass-reach">{t('reach')}</Line>
              </>
            )}
          </div>
        </Surface>,
        document.body,
      )}
    </div>
  );
}

function Line({ testId, children }: { testId?: string; children: ReactNode }) {
  return <p data-testid={testId} className="break-keep px-2.5 py-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{children}</p>;
}

function ReceiverRow({ receiver, refused, isPutIn, words, onPass, onOpen }: { receiver: Receiver; refused: NotPassed | null; isPutIn: boolean; words: string; onPass: () => void; onOpen: () => void }) {
  const t = useTranslations('workStatus.pass');
  const { name, is, glyph, account, crosses } = receiver;
  const why = refused ?? (is === 'asks' ? 'asks' : null);
  const cannot = is === 'asks' || (why !== null && !['menu', 'halfTyped', 'busy'].includes(why));
  return (
    <>
      <button type="button" role="menuitem" tabIndex={-1} aria-disabled={cannot || undefined} data-testid="talk-pass-row" data-task={receiver.task} onClick={cannot ? undefined : onPass} className={menuRow('app', { className: cn('min-h-14 w-full items-start gap-3 text-left', cannot && 'cursor-default hover:bg-transparent') })}>
        <span className="grid size-5 flex-none place-items-center">{glyph === null ? null : <StateGlyph glyph={glyph} />}</span>
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate', cannot ? 'text-[color:var(--color-text-secondary)]' : 'font-[var(--font-weight-emphasis)]')}>{name}</span>
          <span data-testid="talk-pass-says" role={refused || isPutIn ? 'status' : undefined} className="block break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">{isPutIn ? t('puttingIn') : why === null ? t(is === 'works' ? 'works' : 'rests') : t(`not.${why}`)}</span>
          {crosses ? <span data-testid="talk-pass-crosses" className="block break-keep text-label leading-label text-[color:var(--color-status-warning)]">{t('crosses', crosses)}</span> : null}
        </span>
        <span className="flex max-w-40 flex-none items-center gap-1.5 text-label leading-label text-[color:var(--color-text-secondary)]"><AgentMark tool="claudeCode" /><span className="truncate">{account}</span></span>
      </button>
      {why !== null && LEADS_THERE.has(why) ? <button type="button" role="menuitem" tabIndex={-1} data-testid="talk-pass-open" onClick={onOpen} className={menuRow('app', { className: 'pl-10.5' })}>{t('openTask')}</button> : null}
      {why !== null && OFFERS_COPY.has(why) ? <CopyRow text={words} isUnderRow /> : null}
    </>
  );
}

function CopyRow({ text, isUnderRow = false }: { text: string; isUnderRow?: boolean }) {
  const t = useTranslations('workStatus.pass');
  const { state, copy } = useCopyFeedback();
  return <button type="button" role="menuitem" tabIndex={-1} data-testid="talk-pass-copy" onClick={() => void copy(text)} className={menuRow('app', { className: isUnderRow ? 'pl-10.5' : undefined })}>{t(state === 'copied' ? 'copied' : state === 'failed' ? 'copyFailed' : 'copy')}</button>;
}
