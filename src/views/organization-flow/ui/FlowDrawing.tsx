import { Clock } from 'lucide-react';
import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { Basis } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { BasisStrokeSample, DiffersMark, TypeGlyphSvg } from '@/widgets/organization-map';
import { VerdictMark } from '@/widgets/organization-measure';

import { FLOW, type ArrowPlace, type FlowGeometry, type Point, type StepPlace } from '../model/flow-geometry';

const BASIS_ORDER: readonly Basis[] = ['seen', 'written', 'said'];
const RECEDE: CSSProperties = { opacity: 'var(--organization-map-recede-alpha)' };
const FULL: CSSProperties = { opacity: 1 };
/** Ink eases between full and receded with the map's emphasis timing; under reduced motion it changes at once. */
const INK_EASE = 'transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none';

/** A stroke for each basis: the Map's three, seen solid and strongest, written dashed, said dotted. */
const STROKE: Record<Basis, { width: number; dash?: string; cap: 'butt' | 'round'; ink: string }> = {
  seen: { width: 1.6, cap: 'butt', ink: 'var(--color-text-secondary)' },
  written: { width: 1.25, dash: '5 4', cap: 'butt', ink: 'var(--color-text-tertiary)' },
  said: { width: 1.5, dash: '0.01 4.5', cap: 'round', ink: 'var(--color-text-tertiary)' },
};

/** The basis a line is drawn in: the one held in the key when it rests on it, else the strongest it has. */
export function strokeBasis(bases: readonly Basis[], emphasis: Basis | null): Basis {
  if (emphasis && bases.includes(emphasis)) return emphasis;
  return BASIS_ORDER.find((basis) => bases.includes(basis)) ?? 'seen';
}

/** Whether something resting on `bases` keeps full ink while `emphasis` is held; nothing with no basis keeps it. */
export function keepsInk(bases: readonly Basis[] | null, emphasis: Basis | null): boolean {
  return emphasis === null || (bases !== null && bases.includes(emphasis));
}

const ink = (keeps: boolean) => (keeps ? FULL : RECEDE);
const points = (corners: readonly Point[]) => corners.map((point) => `${point.x},${point.y}`).join(' ');
const at = (left: number, top: number): CSSProperties => ({ left, top });

export interface FlowDrawingProps {
  geometry: FlowGeometry;
  emphasis: Basis | null;
  selected: string | null;
  hovered: number | null;
  onHover: (index: number | null) => void;
  onPress: (index: number, via: 'pointer' | 'keyboard') => void;
  onWalk: (from: number, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown') => void;
  stepName: (step: StepPlace) => string;
  /** The arrival light: the arrows it travels in order, and the steps it reaches. */
  arrival: { arrows: number[]; steps: string[] } | null;
  /** Called once the light has reached the last step and faded. */
  onArrived: () => void;
  stepsRef: Ref<HTMLDivElement>;
}

/**
 * One process drawn: arrows and marks in SVG, every word above them in the page's own type, a
 * button over each step. While a basis is held in the key, what rests on it keeps full ink and the
 * rest recedes; nothing moves and nothing is hidden. The page reads the state from the data
 * attributes on each step and arrow.
 */
export function FlowDrawing({ geometry, emphasis, selected, hovered, onHover, onPress, onWalk, stepName, arrival, onArrived, stepsRef }: FlowDrawingProps) {
  const t = useTranslations('organization');
  const stepKeeps = (step: StepPlace) => keepsInk(step.step.bases, emphasis);
  const arrowKeeps = (arrow: ArrowPlace) => keepsInk(arrow.arrow.bases, emphasis);
  const walk = (index: number) => (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    onWalk(index, event.key);
  };
  const differsWord = t('map.differs');

  return (
    <div className="relative" style={{ width: geometry.width, height: geometry.height }}>
      <svg aria-hidden width={geometry.width} height={geometry.height} viewBox={`0 0 ${geometry.width} ${geometry.height}`} className="absolute inset-0 overflow-visible">
        {geometry.arrows.map((arrow) => {
          const basis = strokeBasis(arrow.arrow.bases, emphasis);
          const stroke = STROKE[basis];
          const lit = emphasis !== null && arrow.arrow.bases.includes(emphasis);
          const color = lit ? 'var(--color-text-secondary)' : stroke.ink;
          return (
            <g
              key={`${arrow.from}>${arrow.to}`}
              data-testid="flow-arrow"
              data-from={arrow.from}
              data-to={arrow.to}
              data-bases={arrow.arrow.bases.join(' ')}
              data-ink={arrowKeeps(arrow) ? 'full' : 'receded'}
              className={INK_EASE}
              style={ink(arrowKeeps(arrow))}
            >
              <path d={arrow.d} fill="none" stroke={color} strokeWidth={stroke.width} strokeDasharray={stroke.dash} strokeLinecap={stroke.cap} strokeLinejoin="round" />
              <polygon points={points(arrow.head)} fill={color} />
            </g>
          );
        })}
        {geometry.gates.map((gate) => {
          const step = geometry.steps.find((entry) => entry.slug === gate.step)!;
          const keeps = stepKeeps(step);
          const half = FLOW.gateTip / Math.SQRT2;
          return (
            <g key={gate.slug + gate.step} data-testid="flow-gate" className={INK_EASE} style={ink(keeps)}>
              <path d={gate.lead.d} fill="none" stroke="var(--color-text-tertiary)" strokeWidth={1.25} />
              <polygon points={points(gate.lead.head)} fill="var(--color-text-tertiary)" />
              <rect x={gate.x - half} y={gate.y - half} width={2 * half} height={2 * half} rx={2.4} transform={`rotate(45 ${gate.x} ${gate.y})`} fill="var(--organization-map-node-fill)" stroke="var(--color-text-quaternary)" strokeWidth={1.2} />
              <g transform={`translate(${gate.x - 6} ${gate.y - 6})`} className="text-[color:var(--color-text-secondary)]">
                <TypeGlyphSvg type="decision" size={12} />
              </g>
            </g>
          );
        })}
        {geometry.steps.map((step) => {
          const keeps = stepKeeps(step);
          const pressed = selected === step.slug;
          const onlySaid = step.step.bases.length === 1 && step.step.bases[0] === 'said';
          const ring = pressed ? 'var(--organization-map-selected-ring)' : hovered === step.index ? 'var(--color-text-tertiary)' : 'var(--color-text-quaternary)';
          return (
            <g key={step.slug} className={INK_EASE} style={ink(keeps)}>
              {step.goals.map((goal) => (
                <g key={goal.slug}>
                  <line x1={goal.mark.x} y1={goal.mark.y + 8} x2={goal.mark.x} y2={step.y - FLOW.radius - FLOW.gap} stroke="var(--color-text-quaternary)" strokeWidth={1} />
                  <rect x={goal.mark.x - 4.6} y={goal.mark.y - 4.6} width={9.2} height={9.2} rx={1.6} transform={`rotate(45 ${goal.mark.x} ${goal.mark.y})`} fill="var(--organization-map-node-fill)" stroke="var(--color-text-tertiary)" strokeWidth={1.1} />
                </g>
              ))}
              {step.commitments.map((commitment) => {
                const mark = { x: commitment.box.left + 8, y: commitment.box.top + FLOW.lineHeight / 2 };
                return (
                  <g key={commitment.slug}>
                    <line x1={commitment.tieFrom.x} y1={commitment.tieFrom.y + 2} x2={mark.x} y2={mark.y - 6} stroke="var(--color-text-quaternary)" strokeWidth={1} />
                    <rect
                      x={mark.x - 3.6}
                      y={mark.y - 3.6}
                      width={7.2}
                      height={7.2}
                      rx={1.2}
                      transform={`rotate(45 ${mark.x} ${mark.y})`}
                      fill="var(--organization-map-node-fill)"
                      stroke={commitment.pastDue ? 'var(--organization-map-past-due)' : 'var(--color-text-tertiary)'}
                      strokeWidth={1.2}
                    />
                  </g>
                );
              })}
              <circle
                cx={step.x}
                cy={step.y}
                r={FLOW.radius}
                data-testid="flow-step-mark"
                fill={step.hollow ? 'var(--organization-map-ground)' : 'var(--organization-map-node-fill)'}
                stroke={ring}
                strokeWidth={pressed ? 1.6 : 1.2}
                strokeDasharray={step.hollow ? '3 2.6' : onlySaid ? '0.01 3.6' : undefined}
                strokeLinecap={onlySaid && !step.hollow ? 'round' : 'butt'}
              />
              <g transform={`translate(${step.x - 6.5} ${step.y - 6.5})`} className={step.hollow ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-secondary)]'}>
                <TypeGlyphSvg type="work" size={13} />
              </g>
            </g>
          );
        })}
        <ArrivalLight geometry={geometry} arrival={arrival} onArrived={onArrived} />
      </svg>

      {/* Every word above the strokes, each in the box the geometry kept clear for it. */}
      {geometry.arrows.map((arrow) => (arrow.label ? (
        <span
          key={`${arrow.from}>${arrow.to}`}
          data-testid="flow-arrow-label"
          className={cn('absolute flex flex-col items-center justify-center whitespace-nowrap rounded-micro bg-[color:var(--organization-map-ground)] text-center text-label text-[color:var(--color-text-secondary)]', INK_EASE)}
          style={{ ...at(arrow.label.box.left, arrow.label.box.top), width: arrow.label.box.right - arrow.label.box.left, height: arrow.label.box.bottom - arrow.label.box.top, lineHeight: `${FLOW.labelLine}px`, ...ink(keepsInk([arrow.label.basis], emphasis)) }}
        >
          {arrow.label.lines.map((line, index) => <span key={index}>{line}</span>)}
        </span>
      ) : null))}
      {geometry.gates.map((gate) => {
        const step = geometry.steps.find((entry) => entry.slug === gate.step)!;
        return gate.lines.map((line, index) => (
          <span
            key={`${gate.slug}-${index}`}
            data-testid="flow-gate-line"
            data-kind={line.kind}
            className={cn('absolute flex items-center gap-1.5 whitespace-nowrap text-label leading-label', line.kind === 'title' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]', INK_EASE)}
            style={{ ...at(line.box.left, line.box.top), width: line.box.right - line.box.left, height: FLOW.lineHeight, ...ink(line.kind === 'title' ? keepsInk(step.step.bases, emphasis) : keepsInk(line.bases, emphasis)) }}
          >
            {line.kind === 'title' ? <TypeGlyphSvg type="decision" size={10} className="flex-none text-[color:var(--color-text-tertiary)]" /> : <BasisStrokeSample basis={strokeBasis(line.bases, emphasis)} width={14} />}
            <span>{line.text}</span>
            {/* The differs marks of one gate stand in one column at its lines' right. */}
            {line.differ ? <span className="ml-auto flex flex-none"><DiffersMark /></span> : null}
          </span>
        ));
      })}
      {geometry.unordered ? (
        <span data-testid="flow-unordered-caption" className="absolute whitespace-nowrap text-label text-[color:var(--color-text-tertiary)]" style={{ ...at(geometry.unordered.box.left, geometry.unordered.box.top), lineHeight: `${FLOW.labelHeight}px` }}>
          {geometry.unordered.text}
        </span>
      ) : null}
      {geometry.steps.map((step) => (
        <StepWords key={step.slug} step={step} emphasis={emphasis} differsWord={differsWord} pastDue={t('flow.pastDue')} due={(date) => t('due', { date })} />
      ))}
      <div ref={stepsRef} data-testid="flow-steps">
        {geometry.steps.map((step) => {
          const pressed = selected === step.slug;
          const left = step.x - FLOW.radius - 4;
          const top = step.y - FLOW.radius - 4;
          return (
            <button
              key={step.slug}
              type="button"
              data-testid="flow-step"
              data-step={step.slug}
              data-index={step.index}
              data-bases={step.step.bases.join(' ')}
              data-hollow={step.hollow || undefined}
              data-ink={stepKeeps(step) ? 'full' : 'receded'}
              aria-label={stepName(step)}
              aria-pressed={pressed}
              onClick={(event) => onPress(step.index, event.detail === 0 ? 'keyboard' : 'pointer')}
              onKeyDown={walk(step.index)}
              onPointerEnter={() => onHover(step.index)}
              onPointerLeave={() => onHover(null)}
              className="absolute rounded-card focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
              style={{ left, top, width: Math.max(step.titleBox.right - left + 4, 2 * FLOW.radius + 8), height: step.titleBox.bottom - top + 2 }}
            >
              <span
                className={cn(
                  'absolute whitespace-nowrap text-body leading-[18px] font-[var(--font-weight-emphasis)]',
                  pressed || hovered === step.index ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]',
                  INK_EASE,
                )}
                style={{ ...at(step.titleBox.left - left, step.titleBox.top - top), ...ink(stepKeeps(step)) }}
              >
                {step.title}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** A step's words under its mark: the systems it uses, how long it takes, the commitments hanging from it, and the goal above it. */
function StepWords({ step, emphasis, differsWord, pastDue, due }: { step: StepPlace; emphasis: Basis | null; differsWord: string; pastDue: string; due: (date: string) => string }) {
  const keeps = keepsInk(step.step.bases, emphasis);
  return (
    <>
      {step.chips.map((chip) => {
        const system = step.step.systems.find((entry) => entry.slug === chip.slug);
        const outline = chip.only ? STROKE[chip.only] : null;
        return (
          <span
            key={chip.slug}
            data-testid="flow-chip"
            data-only={chip.only ?? undefined}
            className={cn('absolute flex items-center whitespace-nowrap rounded-chip text-label leading-label text-[color:var(--color-text-tertiary)]', INK_EASE)}
            style={{ ...at(chip.box.left, chip.box.top), width: chip.box.right - chip.box.left, height: FLOW.chipHeight, paddingInline: FLOW.chipPad, ...ink(keeps && keepsInk(system?.bases ?? null, emphasis)) }}
          >
            <svg aria-hidden className="pointer-events-none absolute inset-0 overflow-visible" width="100%" height="100%">
              <rect
                x={0.5}
                y={0.5}
                width={chip.box.right - chip.box.left - 1}
                height={FLOW.chipHeight - 1}
                rx={5.5}
                fill="var(--organization-map-node-fill)"
                stroke={outline ? 'var(--color-text-quaternary)' : 'var(--color-border-strong)'}
                strokeWidth={1}
                strokeDasharray={outline?.dash === '5 4' ? '3 2.5' : outline?.dash}
                strokeLinecap={outline?.cap}
              />
            </svg>
            <span className="relative">{chip.text}</span>
          </span>
        );
      })}
      {step.takes ? (
        <span data-testid="flow-takes" className={cn('absolute flex items-center gap-1.5 whitespace-nowrap text-label leading-label text-[color:var(--color-text-tertiary)]', INK_EASE)} style={{ ...at(step.takes.box.left, step.takes.box.top), height: FLOW.lineHeight, ...ink(keeps) }}>
          <Clock size={12} strokeWidth={1.75} aria-hidden className="flex-none" />
          {step.takes.values.map((value, index) => (
            <span key={`${value.value}-${index}`} className={cn('flex items-center gap-1.5 pr-2', INK_EASE)} style={ink(keepsInk(value.bases, emphasis))}>
              <BasisStrokeSample basis={strokeBasis(value.bases, emphasis)} width={14} />
              {value.value}
            </span>
          ))}
          {step.takes.differ ? (
            <span className="flex items-center" title={differsWord}>
              <DiffersMark />
            </span>
          ) : null}
        </span>
      ) : null}
      {step.commitments.map((commitment) => (
        <span key={commitment.slug} data-testid="flow-commitment" data-past-due={commitment.pastDue || undefined} className={cn('absolute flex flex-col whitespace-nowrap pl-4 text-label text-[color:var(--color-text-secondary)]', INK_EASE)} style={{ ...at(commitment.box.left, commitment.box.top), height: commitment.box.bottom - commitment.box.top, lineHeight: `${FLOW.lineHeight}px`, ...ink(emphasis === null) }}>
          {commitment.lines.map((line, index) => <span key={index}>{line}</span>)}
          {commitment.pastDue ? <span className="text-[color:var(--organization-map-past-due)]">{pastDue}</span> : commitment.due ? <span className="text-[color:var(--color-text-tertiary)]">{due(commitment.due)}</span> : null}
        </span>
      ))}
      {step.goals.map((goal) => (
        <span key={goal.slug} data-testid="flow-goal" className={cn('absolute flex flex-col whitespace-nowrap pl-4 text-label text-[color:var(--color-text-secondary)]', INK_EASE)} style={{ ...at(goal.box.left, goal.box.top), height: goal.box.bottom - goal.box.top, lineHeight: `${FLOW.labelHeight}px`, ...ink(emphasis === null) }}>
          <span>{goal.title}</span>
          {goal.detail ? (
            <span className="flex items-center gap-1.5 tabular-nums text-[color:var(--color-text-tertiary)]">
              {goal.detail}
              {goal.verdict ? <VerdictMark kind={goal.verdict} size={12} word={false} /> : null}
            </span>
          ) : null}
        </span>
      ))}
    </>
  );
}


/**
 * The arrival light: once per arrival it runs from the first step to the last along the way it is
 * given, lighting each arrow as it passes and each step as it reaches it; what it has passed stays
 * lit until it ends, then everything fades together. The animations run on the elements they were
 * started on, so a re-render never restarts them.
 */
function ArrivalLight({ geometry, arrival, onArrived }: { geometry: FlowGeometry; arrival: { arrows: number[]; steps: string[] } | null; onArrived: () => void }) {
  const groupRef = useRef<SVGGElement | null>(null);
  const startedRef = useRef<string | null>(null);
  const way = arrival
    ? arrival.arrows.map((index) => geometry.arrows.find((arrow) => arrow.index === index)).filter((arrow): arrow is ArrowPlace => arrow !== undefined)
    : [];
  const key = arrival ? arrival.steps.join('>') : null;
  const doneRef = useRef(onArrived);
  useLayoutEffect(() => {
    doneRef.current = onArrived;
  }, [onArrived]);
  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!key || !group || startedRef.current === key || typeof group.animate !== 'function') return;
    startedRef.current = key;
    const paths = Array.from(group.querySelectorAll<SVGPathElement>('[data-light-arrow]'));
    const rings = Array.from(group.querySelectorAll<SVGCircleElement>('[data-light-step]'));
    const tokens = getComputedStyle(group);
    const ease = tokens.getPropertyValue('--motion-ease').trim() || 'linear';
    const exit = tokens.getPropertyValue('--motion-ease-exit').trim() || 'linear';
    const ringIn = parseFloat(tokens.getPropertyValue('--motion-base')) || 180;
    const hold = parseFloat(tokens.getPropertyValue('--motion-expressive')) || 600;
    const speed = parseFloat(tokens.getPropertyValue('--map-light-speed')) || 1100;
    const hopMin = parseFloat(tokens.getPropertyValue('--map-light-hop-min-ms')) || 180;
    const hopMax = parseFloat(tokens.getPropertyValue('--map-light-hop-max-ms')) || 420;
    let delay = 0;
    rings[0]?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ringIn, fill: 'forwards', easing: ease });
    paths.forEach((path, index) => {
      const length = Number(path.dataset.length) || 1;
      // The light keeps one speed, so a long arrow takes longer; no hop is shorter or longer than the map's own.
      const duration = Math.max(hopMin, Math.min(hopMax, (length / speed) * 1000));
      path.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], { duration, delay, fill: 'forwards', easing: 'linear' });
      delay += duration;
      rings[index + 1]?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ringIn, delay, fill: 'forwards', easing: ease });
    });
    const fade = group.animate([{ opacity: 1 }, { opacity: 0 }], { duration: hold, delay: delay + hold, fill: 'forwards', easing: exit });
    fade.onfinish = () => doneRef.current();
  }, [key]);
  if (!arrival || way.length === 0) return null;
  const reached = arrival.steps.map((slug) => geometry.steps.find((step) => step.slug === slug)).filter((step): step is StepPlace => step !== undefined);
  return (
    <g ref={groupRef} data-testid="flow-arrival-light" className="pointer-events-none">
      {way.map((arrow) => (
        <path
          key={`${arrow.from}>${arrow.to}`}
          data-light-arrow
          data-length={Math.ceil(arrow.length)}
          d={arrow.d}
          fill="none"
          stroke="var(--map-indigo-bright)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={`${Math.ceil(arrow.length)} ${Math.ceil(arrow.length)}`}
          strokeDashoffset={Math.ceil(arrow.length)}
        />
      ))}
      {reached.map((step) => (
        <circle key={step.slug} data-light-step cx={step.x} cy={step.y} r={FLOW.radius + 0.5} fill="none" stroke="var(--map-indigo-bright)" strokeWidth={1.6} opacity={0} />
      ))}
    </g>
  );
}
