import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { compareText } from '@/shared/lib/locale-text/text-order';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { RUN_CLOCK_SPAN_S } from '@/shared/lib/work-status/signals/step-age';
import { readFieldNames, type FieldLight } from '@/shared/lib/work-status/tauri-work-status-field';
import { Surface } from '@/shared/ui/surfaces/surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import type { Monitor, MonitorSession } from '../../../model/monitor-view';
import { useField, type FieldState } from '../../../model/use-field';
import { fitPath } from '../fit-words';
import { PROBE, useCodeAdvance } from '../use-code-advance';
import { useFrozen } from '../use-frozen';
import { FieldCanvas } from './FieldCanvas';
import { FileCard, TwiceFiles } from './FieldCards';
import { FieldLegend } from './FieldLegend';
import { FieldTags } from './FieldTags';
import { openGeometry, plateNames, pointOf, type FieldGeometry } from './field-geometry';
import { lightAlike, litFiles, marksOf, onlyOf, ownersOf, type Mark } from './field-marks';
import type { FieldPointing } from './field-pointing';
import { placeTags, tagTargets } from './field-tags';
import { useFieldPointer } from './use-field-pointer';

const PROBE_CLASS = 'pointer-events-none invisible absolute left-0 top-0 whitespace-pre font-mono';
const SURFACE_CLASS = 'absolute rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] shadow-[var(--shadow-elevation-2)]';
const CARD_WIDTH = 380;
const CARD_LINE = 24;
/** Its path and padding. */
const CARD_BASE = 60;
/** Names stand for files changed twice while there are few sessions and nobody waits. */
const LABELS_UP_TO_SESSIONS = 5;

/** The worktrees whose files the field shows: the main checkout, and every one a session works or worked in. */
function shownWorktrees({ worktrees, sessions }: Monitor): string[] {
  const held = new Set(sessions.map(session => session.agent.worktreeId));
  return worktrees.filter(worktree => !worktree.missing && (worktree.mainCheckout || held.has(worktree.id) || worktree.agentProcesses.length > 0 || worktree.acpPids.length > 0)).map(worktree => worktree.id);
}

function useBoxSize() {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!box) return undefined;
    const measure = () => setSize(now => (now.width === box.clientWidth && now.height === box.clientHeight ? now : { width: box.clientWidth, height: box.clientHeight }));
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(box);
    return () => resized.disconnect();
  }, [box]);
  return [setBox, size] as const;
}

/** Every file of the repository as a dot in its folder, and lit, the ones the sessions work in. */
export function FieldPane({ monitor, pointing }: { monitor: Monitor; pointing: FieldPointing }) {
  const t = useTranslations('workStatus.field');
  const [box, size] = useBoxSize();
  const state = useField({ root: monitor.reading ? null : monitor.root, worktreeIds: shownWorktrees(monitor), ...size });
  const geometry = useMemo(() => (state.field?.status === 'read' ? openGeometry(state.field) : null), [state.field]);
  const isReading = useDelayedVisible(state.field === null);
  return (
    <div className="absolute inset-0">
      <div ref={box} aria-hidden className="pointer-events-none absolute bottom-3 left-3 right-3 top-10.5" />
      {geometry ? <Field monitor={monitor} pointing={pointing} state={state} geometry={geometry} size={size} /> : null}
      {state.field?.status === 'failed' || isReading ? (
        <p role="status" data-testid="field-line" className="absolute left-4.5 top-2 flex h-7 items-center pr-4 text-body leading-body text-[color:var(--color-text-secondary)]">{t(state.field ? 'failed' : 'reading')}</p>
      ) : null}
    </div>
  );
}

interface FieldProps {
  monitor: Monitor;
  pointing: FieldPointing;
  state: FieldState;
  geometry: FieldGeometry;
  size: { width: number; height: number };
}

function Field({ monitor, pointing, state, geometry, size }: FieldProps) {
  const t = useTranslations('workStatus');
  const { sessions, selected, waits, trail, nowMs, platform, switches, go } = monitor;
  const { width, height } = size;
  const { byPath } = state.lights;
  const steps = platform !== 'macos' ? 'none' : switches.steps && switches.list ? 'read' : 'off';
  const pointed = useSyncExternalStore(pointing.subscribe, pointing.read);
  const isHere = (key: string | null) => key !== null && sessions.some(session => session.key === key);
  const only = isHere(pointed.session) ? pointed.session : (selected?.key ?? null);
  const marked = pointed.marked?.session === selected?.key ? (pointed.marked?.path ?? null) : null;

  // Held while the same sessions work in the same places, so a board read paints no light again.
  const [heldWho, setHeldWho] = useState(sessions);
  const who = lightAlike(heldWho, sessions) ? heldWho : sessions;
  if (who !== heldWho) setHeldWho(who);
  const marks = useMemo(() => marksOf(byPath.values(), who, steps === 'read'), [byPath, who, steps]);
  const shown = useMemo(() => onlyOf(marks, only), [marks, only]);
  const names = useMemo(() => plateNames(geometry, t('field.other')), [geometry, t]);

  const area = useRef<HTMLDivElement>(null);
  const [isInside, setIsInside] = useState(false);
  const pointer = useFieldPointer(area, geometry, shown);

  const bodyProbe = useRef<HTMLSpanElement>(null);
  const labelProbe = useRef<HTMLSpanElement>(null);
  const advance = useCodeAdvance(bodyProbe, labelProbe);
  // Tags stand still under the hand: which file each one names waits until the pointer has left.
  const now = useMemo(() => ({
    generation: geometry.generation,
    targets: tagTargets(marks, sessions, trail, nowMs),
    twice: sessions.length <= LABELS_UP_TO_SESSIONS && waits.length === 0 ? marks.filter(mark => mark.twice) : [],
    lit: marks,
  }), [geometry.generation, marks, sessions, trail, nowMs, waits.length]);
  const [kept] = useFrozen(now, isInside);
  const { targets, twice, lit } = kept.generation === now.generation ? kept : now;
  // A pointer on a tag hides the others and moves none: only a session chosen otherwise is placed alone.
  const alone = selected ? (only ?? selected.key) : null;
  const placed = useMemo(() => placeTags({
    field: geometry,
    targets: alone ? targets.filter(target => target.session.key === alone) : targets,
    twice: alone ? [] : twice,
    names,
    lit,
    advance,
  }), [geometry, targets, twice, lit, alone, names, advance]);

  const press = (session: string, path: string | null) => {
    go.select(session);
    pointing.mark(path === null ? null : { session, path });
  };
  const pressTag = (session: string) => {
    if (selected?.key === session) go.select(null);
    else press(session, null);
  };

  const { open: isTwiceOpen, setOpen: setTwiceOpen, ref: twiceDoor, surfaceRef: twiceSurface } = useDismissibleMenu();
  const twicePanel = useId();
  const twiceTitle = useId();
  const twiceFiles = useMemo(() => [...byPath.values()].filter(light => light.uncommitted.length > 1).sort((a, b) => compareText(a.path, b.path)), [byPath]);
  const owners = useMemo(() => ownersOf(sessions), [sessions]);
  const ownerOf = (worktreeId: string) => owners.get(worktreeId) ?? null;
  const branchOf = (worktreeId: string) => monitor.worktrees.find(worktree => worktree.id === worktreeId)?.branch ?? worktreeId;

  const onField = new Set(shown.flatMap(mark => mark.parts.flatMap(part => (part.session ? [part.session.key] : []))));
  const { read, changed } = useMemo(() => litFiles(marks), [marks]);
  // Something was left out, so the picture may not be called every file.
  const isWhole = state.field!.leftOut.length === 0 && state.lights.leftOut.length === 0;

  const card = pointer.pointed?.isLit ? (shown.find(mark => mark.dot === pointer.pointed!.dot) ?? null) : null;
  const pressable = card?.parts.find(part => part.session !== null) ?? null;
  const ringed = card?.dot ?? byPath.get(pointed.focused ?? marked ?? '')?.dot ?? null;

  return (
    <section aria-label={isWhole ? t('field.label', { files: geometry.files, read, changed }) : t('field.heading')} data-testid="field" className="absolute inset-0" data-generation={geometry.generation} data-only={only ?? undefined}>
      <span ref={bodyProbe} aria-hidden className={cn(PROBE_CLASS, 'text-body')}>{PROBE}</span>
      <span ref={labelProbe} aria-hidden className={cn(PROBE_CLASS, 'text-label')}>{PROBE}</span>
      <div className="absolute left-3 right-3 top-2">
        <FieldLegend
          filesPerDot={geometry.filesPerDot}
          sessions={sessions.filter(session => onField.has(session.key))}
          only={sessions.find(session => session.key === only) ?? null}
          hasSessions={sessions.length > 0}
          steps={steps}
          knownFrom={steps === 'read' ? knownFrom(sessions, trail, nowMs) : null}
          more={state.lights.more}
          twice={{ count: only === null ? twiceFiles.length : 0, open: isTwiceOpen, onToggle: () => setTwiceOpen(open => !open), panelId: twicePanel }}
          twiceDoor={twiceDoor}
          pointing={pointing}
          onPress={pressTag}
        />
      </div>
      <div
        ref={area}
        aria-hidden
        data-testid="field-area"
        className={cn('absolute left-3 top-10.5 overflow-hidden', pressable ? 'cursor-pointer' : 'cursor-default')}
        style={{ width, height }}
        {...pointer.handlers}
        onPointerEnter={() => setIsInside(true)}
        onPointerLeave={() => {
          setIsInside(false);
          pointer.handlers.onPointerLeave();
        }}
        onClick={event => {
          const dot = pointer.litAt(event);
          const part = shown.find(mark => mark.dot === dot)?.parts.find(each => each.session !== null);
          if (part) press(part.session!.key, part.path);
        }}
      >
        <FieldCanvas field={geometry} width={width} height={height} marks={marks} isUnlit={state.lights.serial === null} only={only} isDimmed={waits.length > 0 && only === null} />
        {names.map(({ key, name, level, x, y, w, h }) => (
          <span key={key} data-testid="field-folder" className={cn('pointer-events-none absolute truncate', level === 1 ? 'text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-label text-[color:var(--color-text-tertiary)]')} style={{ left: x, top: y, width: w, lineHeight: `${h}px` }}>{name}</span>
        ))}
        <FieldTags placed={placed} only={only} selected={selected?.key ?? null} pointing={pointing} onPress={pressTag} />
        {ringed === null ? null : <Ring field={geometry} dot={ringed} />}
      </div>
      <Hovered monitor={monitor} geometry={geometry} size={size} mark={card} light={card ? (byPath.get(card.parts[0]!.path) ?? null) : null} dot={pointer.pointed && !pointer.pointed.isLit ? pointer.pointed.dot : null} branchOf={branchOf} onStay={pointer.stay} onLeave={pointer.leave} onClose={pointer.close} />
      <Surface
        open={isTwiceOpen && twiceFiles.length > 0}
        motion="overlay"
        id={twicePanel}
        role="group"
        aria-labelledby={twiceTitle}
        ref={twiceSurface}
        data-testid="field-twice"
        {...transientSurface('anchored')}
        className={cn(SURFACE_CLASS, 'right-4.5 top-10.5 z-[var(--z-dialog)] max-h-[calc(100%-54px)] w-100 overflow-y-auto p-3.5')}
      >
        <TwiceFiles files={twiceFiles} titleId={twiceTitle} ownerOf={ownerOf} branchOf={branchOf} />
      </Surface>
    </section>
  );
}

const clockTime = (atMs: number) => new Date(atMs).toTimeString().slice(0, 5);

/** The time from which every session's steps are known, when some are known for less than the window they ran in. */
function knownFrom(sessions: readonly MonitorSession[], trail: Monitor['trail'], nowMs: number): string | null {
  const spanStartMs = nowMs - RUN_CLOCK_SPAN_S * 1000;
  const startOf = new Map(sessions.map(({ agent }) => [agent.pid, agent.startedAtMs ?? 0]));
  const late = [...trail.hands.values()].filter(hand => hand.subagent === null && hand.knownSinceMs > Math.max(spanStartMs, startOf.get(hand.pid) ?? Infinity)).map(hand => hand.knownSinceMs);
  return late.length > 0 ? clockTime(Math.max(...late)) : null;
}

function Ring({ field, dot }: { field: FieldGeometry; dot: number }) {
  const { x, y } = pointOf(field, dot);
  return <span data-testid="field-ring" className="pointer-events-none absolute size-4.5 rounded-full shadow-[inset_0_0_0_2px_var(--color-indigo-focus-ring)]" style={{ left: x - 9, top: y - 9 }} />;
}

interface HoveredProps {
  monitor: Monitor;
  geometry: FieldGeometry;
  size: { width: number; height: number };
  mark: Mark | null;
  light: FieldLight | null;
  /** A grey dot under the pointer. */
  dot: number | null;
  branchOf: (worktreeId: string) => string;
  onStay: () => void;
  onLeave: () => void;
  onClose: () => void;
}

/** The card of a lit dot, or the one-line name of a grey one. */
function Hovered({ monitor, geometry, size, mark, light, dot, branchOf, onStay, onLeave, onClose }: HoveredProps) {
  const cardRef = useRef<HTMLElement>(null);
  const [last, setLast] = useState<{ mark: Mark; light: FieldLight | null } | null>(null);
  if (mark && (last?.mark !== mark || last.light !== light)) setLast({ mark, light });
  useEscapeLayer({ open: mark !== null, onEscape: onClose });
  // It goes out where it stood, unless the field was laid out anew.
  const drawn = last && last.mark.dot < geometry.x.length ? last : null;
  const at = drawn ? pointOf(geometry, drawn.mark.dot) : { x: 0, y: 0 };
  const lines = drawn ? drawn.mark.parts.reduce((sum, part) => sum + (part.uncommitted && part.readAtMs !== null ? 2 : 1), 0) + (drawn.light?.isNew ? 1 : 0) : 0;
  const height = CARD_BASE + lines * CARD_LINE;
  const fitsRight = at.x + 14 + CARD_WIDTH <= size.width;
  const fitsLeft = at.x - 14 - CARD_WIDTH >= 0;
  const left = fitsRight ? at.x + 14 : fitsLeft ? at.x - 14 - CARD_WIDTH : Math.max(0, size.width - CARD_WIDTH);
  const beside = fitsRight || fitsLeft;
  const top = beside ? Math.max(4, Math.min(size.height - height - 4, at.y - 20)) : at.y + 16 + height <= size.height ? at.y + 16 : at.y - 16 - height;
  return (
    <div className="pointer-events-none absolute left-3 top-10.5 z-[var(--z-dialog)]" style={{ width: size.width, height: size.height }}>
      <Surface open={mark !== null} motion="overlay" ref={cardRef} data-testid="field-card" {...transientSurface('hint')} className={cn(SURFACE_CLASS, 'pointer-events-auto px-3 pb-2.5 pt-2.5')} style={{ left, top, width: CARD_WIDTH }}>
        <div onPointerEnter={onStay} onPointerLeave={onLeave}>
          {drawn ? <FileCard mark={drawn.mark} light={drawn.light} branchOf={branchOf} nowMs={monitor.nowMs} /> : null}
        </div>
      </Surface>
      {dot === null ? null : <DotName key={`${geometry.generation}:${dot}`} root={monitor.root} geometry={geometry} dot={dot} width={size.width} />}
    </div>
  );
}

/** The names of the grey dot under the pointer, asked for then and kept no longer than it is there. */
function DotName({ root, geometry, dot, width }: { root: string; geometry: FieldGeometry; dot: number; width: number }) {
  const t = useTranslations('workStatus.field');
  const [names, setNames] = useState<readonly string[]>([]);
  const { generation } = geometry;
  useEffect(() => {
    let isHere = true;
    void readFieldNames(root, generation, dot).then(answer => {
      if (isHere && answer) setNames(answer);
    });
    return () => {
      isHere = false;
    };
  }, [root, generation, dot]);
  if (names.length === 0) return null;
  const { x, y } = pointOf(geometry, dot);
  const isRight = x > width / 2;
  return (
    <span
      role="tooltip"
      data-testid="field-dot-name"
      className="motion-swap-in absolute flex h-6 max-w-100 items-center gap-2 whitespace-nowrap rounded-chip border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] px-2 font-mono text-label leading-label text-[color:var(--color-text-primary)]"
      style={{ top: y < 34 ? y + 10 : y - 34, ...(isRight ? { right: width - x - 8 } : { left: x - 8 }) }}
    >
      {fitPath(names[0]!, 46)}
      {names.length > 1 ? <span className="font-sans text-[color:var(--color-text-tertiary)]">{t('moreFiles', { count: names.length - 1 })}</span> : null}
    </span>
  );
}
