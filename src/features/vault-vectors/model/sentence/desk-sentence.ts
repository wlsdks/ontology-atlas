import { formatSize } from '@/shared/lib/format-size';
import type { DeskLine, DeskLineMessage, DeskProgress } from '../desk-line';
import { modelFailedSentence } from './model-failed-sentence';

type DeskTranslate = (
  key: Exclude<DeskLineMessage, 'modelDownloading'> | 'failureDetail' | 'amountModel' | 'amountFiles' | 'modelFailedDetail' | 'modelFailedGeneric',
  values?: Record<string, string | number> | DeskLine['values'],
) => string;

/** How much of the preparation is done: bytes of the model, or files of the folder. */
export function deskAmount(t: DeskTranslate, locale: string, { measure, done, total }: Pick<DeskProgress, 'measure' | 'done' | 'total'>): string {
  return measure === 'bytes'
    ? t('amountModel', { done: formatSize(done, locale), total: formatSize(total, locale) })
    : t('amountFiles', { done: Math.floor(done), total });
}

/** What the line says; what it counts is `deskAmount`. */
export function deskSentence(t: DeskTranslate, locale: string, line: Pick<DeskLine, 'message' | 'values'>): string {
  switch (line.message) {
    case 'modelDownloading':
      return t('preparing');
    case 'modelDownloadPaused':
      return t('modelDownloadPaused', { done: formatSize(line.values.done ?? 0, locale), total: formatSize(line.values.total ?? 0, locale) });
    case 'modelFailed':
      return modelFailedSentence(t, line.values.detail ?? null);
    case 'modelDownloadFailed':
    case 'writeFailed':
      return t(line.message, { detail: t('failureDetail', { code: (line.values.detail ?? '').replaceAll('-', '_') }) });
    default:
      return t(line.message, line.values);
  }
}
