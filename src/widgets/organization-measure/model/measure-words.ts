import { isHandNote } from '@/shared/lib/agent-request/organization-request';
import type { MeasureCaution, MeasureVerdictKind, OrganizationMeasure } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The `organization.measures` translator, as far as these sentences use it. */
export type MeasuresTranslate = (key: string, values?: Record<string, string | number>) => string;

/** How the screen writes a measure's numbers and days in the person's language. */
export interface MeasureFormat {
  number: (value: number) => string;
  /** A `YYYY-MM-DD` day. */
  date: (stamp: string) => string;
}

/**
 * How a measure's numbers are written: every significant digit the folder may hold (the crate
 * refuses a value of more than 15), so no value is shown rounded to a neighbour of its target.
 */
export const MEASURE_SIGNIFICANT_DIGITS = 15;

/** Each verdict's message key: its sentence under `verdict.`, its word under `verdictWord.`. */
const VERDICT_KEY: Readonly<Record<MeasureVerdictKind, string>> = {
  met: 'met',
  'not-met': 'notMet',
  'not-yet': 'notYet',
  'not-read-since': 'notReadSince',
  'cannot-say': 'cannotSay',
  'no-target': 'noTarget',
  'no-readings': 'noReadings',
};

/** The message key of a verdict kind; a kind this screen does not know is `unknown`. */
export function verdictKey(kind: string): string {
  return Object.hasOwn(VERDICT_KEY, kind) ? VERDICT_KEY[kind as MeasureVerdictKind] : 'unknown';
}

/**
 * The message key of a measure's word on its row. A target with no day to judge it on has no day
 * to wait for, so its word says where the latest value stands instead.
 */
export function verdictWordKey(measure: Pick<OrganizationMeasure, 'target' | 'verdict'>): string {
  const key = verdictKey(measure.verdict.kind);
  if (key !== 'notYet' || !measure.target || measure.target.judged) return key;
  return measure.verdict.gap === undefined ? 'notYetInside' : 'notYetOutside';
}

/**
 * A value with the measure's unit, as the language writes it: a percentage keeps its sign on the
 * number, and a unit in Latin letters stands a space apart in every language.
 */
export function amountText(t: MeasuresTranslate, format: MeasureFormat, value: number, unit: string | null): string {
  const number = format.number(value);
  if (!unit) return number;
  if (unit === '%') return `${number}%`;
  if (/^[A-Za-z]/u.test(unit)) return `${number} ${unit}`;
  return t('amount', { value: number, unit });
}

/**
 * How far a value is from its target, as the language writes it: the distance between two
 * percentages is in percentage points, never a percentage of the value, so `%` reads as points.
 */
export function gapText(t: MeasuresTranslate, format: MeasureFormat, gap: number, unit: string | null): string {
  if (unit === '%') return t('points', { value: format.number(gap) });
  return amountText(t, format, gap, unit);
}

/** One caution as its short line; a kind this screen does not know reads as the general one. */
export function cautionLine(t: MeasuresTranslate, format: MeasureFormat, caution: MeasureCaution | { kind: string }): string {
  const known = caution as MeasureCaution;
  switch (known.kind) {
    case 'not-defined':
      return t('caution.notDefined');
    case 'definitions-differ':
      return t('caution.definitionsDiffer');
    case 'targets-differ':
      return t('caution.targetsDiffer');
    case 'definition-changed':
      return t('caution.definitionChanged', { date: format.date(known.date) });
    case 'one-reading':
      return t('caution.oneReading');
    case 'baseline-said':
      return t(known.latestBasis === 'written' ? 'caution.baselineSaidWritten' : 'caution.baselineSaidSeen', {
        role: known.role ?? t('caution.someone'),
      });
    case 'readings-differ':
      return t('caution.readingsDiffer', { date: format.date(known.date) });
    case 'small-sample':
      return t('caution.smallSample', { n: known.sample });
    case 'no-balance':
      return t('caution.noBalance', { goal: known.goal });
    default:
      return t('caution.unknown');
  }
}

/**
 * The verdict in one sentence. A verdict about a reading names its value and day; "cannot say"
 * reads as its first caution.
 */
export function verdictSentence(t: MeasuresTranslate, format: MeasureFormat, measure: OrganizationMeasure): string {
  const key = verdictKey(measure.verdict.kind);
  if (key === 'cannotSay') {
    const [first] = measure.cautions;
    return t('verdict.cannotSay', { caution: first ? cautionLine(t, format, first) : t('caution.unknown') });
  }
  if (key === 'met' || key === 'notMet' || key === 'notYet') {
    const reading = measure.readings[measure.verdict.reading ?? measure.readings.length - 1];
    if (!reading) return t('verdict.unknown');
    const said = { amount: amountText(t, format, reading.value, measure.unit), date: format.date(reading.when) };
    if (key === 'met') return t('verdict.met', said);
    const { gap } = measure.verdict;
    // The crate sends a gap exactly when the reading is outside the target: every not-met, and a
    // not-yet whose latest value has not reached it.
    if (gap === undefined) return t(key === 'notYet' ? 'verdict.notYetInside' : 'verdict.notMet', said);
    return t(key === 'notYet' ? 'verdict.notYetOutside' : 'verdict.notMetBy', { ...said, gap: gapText(t, format, gap, measure.unit) });
  }
  return t(`verdict.${key}`);
}

/**
 * The cautions under the verdict, in the order given; "cannot say" has already said its first. A
 * measure whose every value was recorded by hand is not told that what it counts is missing: the
 * form that wrote it asks only for its name. A verdict that rests on it still says so.
 */
export function cautionLines(t: MeasuresTranslate, format: MeasureFormat, measure: OrganizationMeasure): string[] {
  const key = verdictKey(measure.verdict.kind);
  const shown = key === 'cannotSay' ? measure.cautions.slice(1) : measure.cautions;
  const handMade = measure.readings.length > 0 && measure.readings.every((reading) => isHandNote(reading.source));
  const lines = shown.filter((caution) => !(handMade && caution.kind === 'not-defined')).map((caution) => cautionLine(t, format, caution));
  // A target with no day to judge it on is never judged: say so before the cautions.
  return key === 'notYet' && measure.target && !measure.target.judged ? [t('verdict.noJudgedDay'), ...lines] : lines;
}
