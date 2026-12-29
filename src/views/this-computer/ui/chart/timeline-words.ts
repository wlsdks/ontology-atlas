import { useTranslations } from 'use-intl';

import type { TrailStep } from '@/shared/lib/work-status/tauri-work-status';

import { fitWords } from '@/shared/ui/step-line/fit-words';
import { textWidth, type TimelineSize } from './timeline-layout';

export const clock = (atMs: number): string => new Date(atMs).toTimeString().slice(0, 8);
export const clockMinute = (atMs: number): string => clock(atMs).slice(0, 5);
export const figure = (value: number): string => value.toFixed(1);

export const BODY_PX = 13;
export const LABEL_PX = 11.5;

/** How many characters of a command stand beside its bar. */
export const BAND_ROOM: Record<TimelineSize, number> = { s: 40, m: 52, w: 52 };

/** The width `StepLine` takes for a step in `room` characters, in px, for a place found before it is drawn. */
export function useStepWidth(codeAdvance: number): (step: TrailStep, room: number) => number {
  const t = useTranslations('workStatus.row');
  return ({ line }, room) => {
    const script = line.scriptLines !== null;
    const said = script ? (line.description ?? t('script', { count: line.scriptLines ?? 0 })) : '';
    const code = script && line.description ? '' : fitWords(script ? line.words.slice(0, 1) : line.words, room);
    return Math.ceil(Math.min(room * codeAdvance, code.length * codeAdvance + textWidth(code && said ? ` ${said}` : said, LABEL_PX)) + 2);
  };
}
