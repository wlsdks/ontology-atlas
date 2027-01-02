import { useTranslations } from 'use-intl';

import type { HarnessReport } from '@/entities/agent-files';

type SkippedPath = HarnessReport['skipped'][number];

/** Enough to name the usual one or two; a skill folder of images would otherwise fill the line. */
const NAMED_PATHS_MAX = 3;

const REASON_KEYS = {
  'not-allowed': 'notAllowed',
  secret: 'secret',
  'too-large': 'tooLarge',
  'not-text': 'notText',
  changed: 'changed',
  unreadable: 'unreadable',
  link: 'link',
  'in-the-cloud': 'inTheCloud',
} as const satisfies Record<SkippedPath['reason'], string>;

/** The files the scan read past, in one quiet line above the result they are missing from. */
export function HarnessSkippedLine({ skipped }: { skipped: readonly SkippedPath[] }) {
  const t = useTranslations('harness.skipped');
  if (skipped.length === 0) return null;
  const named = skipped.slice(0, NAMED_PATHS_MAX).map(({ path, reason }) => `${path} (${t(`reason.${REASON_KEYS[reason]}`)})`);
  const unnamed = skipped.length - named.length;
  if (unnamed > 0) named.push(t('more', { count: unnamed }));
  return (
    <p data-testid="harness-skipped" className="mb-4 text-pretty break-words text-label text-[color:var(--color-text-tertiary)]">
      {t('count', { count: skipped.length })}: {named.join(' · ')}
    </p>
  );
}
