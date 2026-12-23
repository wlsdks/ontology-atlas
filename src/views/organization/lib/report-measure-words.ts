import type { ReportMeasureLine } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { amountText, cautionLine, gapText, verdictKey, type MeasureFormat, type MeasuresTranslate } from '@/widgets/organization-measure';

/** The `organization` translator, as far as a measure's line in the report uses it. */
export type ReportTranslate = (key: string, values?: Record<string, string | number>) => string;

/** A measure's line in the report, in words: its name, its values, its target and its verdict. */
export interface ReportMeasureWords {
  name: string;
  /**
   * From the baseline to the latest value with their days, or the one value with its day. Two
   * values known differently (said, then written) are two accounts, each with its basis, never a
   * change from one to the other.
   */
  values: string;
  /** In Measures' words, with the day it is judged when it names one; `null` without a target. */
  target: string | null;
  /** The verdict as a customer reads it: what was found, never why it moved. */
  verdict: string;
}

/**
 * A measure's line as the report says it, in the screen's language. The verdict speaks of the value
 * the crate names; "cannot say" says the caution that keeps it from met, and a target with no day
 * to judge it on says so.
 */
export function reportMeasureWords(line: ReportMeasureLine, t: ReportTranslate, tMeasures: MeasuresTranslate, format: MeasureFormat): ReportMeasureWords {
  const amount = (value: number) => amountText(tMeasures, format, value, line.unit);
  const at = (value: { value: number; when: string }) => ({ amount: amount(value.value), date: format.date(value.when) });
  const values = (() => {
    const { baseline, latest } = line;
    if (!latest) return t('report.measure.value', at(baseline));
    const both = {
      baseline: amount(baseline.value), from: format.date(baseline.when),
      latest: amount(latest.value), to: format.date(latest.when),
    };
    // Two equal amounts, as written, are not a change.
    if (baseline.basis === latest.basis) return t(both.baseline === both.latest ? 'report.measure.valuesSame' : 'report.measure.values', both);
    return t('report.measure.byBasis', {
      ...both,
      baselineBasis: t(`report.measure.basis.${baseline.basis}`),
      latestBasis: t(`report.measure.basis.${latest.basis}`),
    });
  })();
  const bound = line.target
    ? tMeasures(line.target.bound === 'at_least' ? 'targetAtLeast' : 'targetAtMost', { amount: amount(line.target.value) })
    : null;
  const target = line.target && bound
    ? line.target.judged ? t('report.measure.targetJudged', { target: bound, date: format.date(line.target.judged) }) : bound
    : null;
  const gap = line.gap === null ? null : gapText(tMeasures, format, line.gap, line.unit);
  const verdict = (() => {
    switch (verdictKey(line.verdict)) {
      case 'met':
        return t('report.measure.verdict.met', at(line.verdictValue));
      case 'notMet':
        return gap ? t('report.measure.verdict.notMetBy', { ...at(line.verdictValue), gap }) : t('report.measure.verdict.notMet', at(line.verdictValue));
      case 'notYet': {
        const sentence = gap ? t('report.measure.verdict.notYetOutside', { gap }) : t('report.measure.verdict.notYetInside');
        return line.target && !line.target.judged ? `${sentence} ${tMeasures('verdict.noJudgedDay')}` : sentence;
      }
      case 'notReadSince':
        return t('report.measure.verdict.notReadSince');
      case 'cannotSay':
        return t('report.measure.verdict.cannotSay', { reason: line.reason ? cautionLine(tMeasures, format, line.reason) : tMeasures('caution.unknown') });
      case 'noTarget':
        return t('report.measure.verdict.noTarget');
      default:
        return tMeasures('verdict.unknown');
    }
  })();
  return { name: line.name ?? t('report.measure.withheld'), values, target, verdict };
}
