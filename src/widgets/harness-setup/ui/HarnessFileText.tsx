import { useTranslations } from 'use-intl';

import { HarnessDriftDiff } from './HarnessDriftDiff';

/**
 * One file's lines as the inspectors show a file, filling the height the inspector leaves them, with
 * Show all for the rest. The text is shown, never acted on.
 */
export function HarnessFileText({ path, text }: { path: string; text: string }) {
  const t = useTranslations('harness');
  return <HarnessDriftDiff paths={[path]} texts={[text]} current={false} fill t={t} />;
}
