import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { formatSize } from '@/shared/lib/format-size';
import { probeVectors, type VectorProbe } from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';
import { MeaningSetupPress } from './MeaningSetupPress';

/** The press that turns search by meaning on, beside what it does and what it downloads. */
export function MeaningOffer({ rootPath }: { rootPath: string }) {
  const t = useTranslations('library.questionDesk.meaning');
  const locale = useLocale();
  const [builtin, setBuiltin] = useState<VectorProbe['builtin'] | null>(null);
  useEffect(() => {
    let live = true;
    // No runner is asked here: only the built-in model has a size to say.
    probeVectors(rootPath, null).then((probe) => { if (live) setBuiltin(probe.builtin); }, () => {});
    return () => { live = false; };
  }, [rootPath]);
  const isDownload = builtin !== null && !builtin.onDisk && builtin.downloadBytes > 0;
  return <>
    <span className="flex-none"><MeaningSetupPress rootPath={rootPath} testId="question-desk-meaning-setup">{t('setup')}</MeaningSetupPress></span>
    <p className="min-w-0 text-body leading-body text-[color:var(--color-text-tertiary)] [word-break:keep-all]">
      {isDownload ? t('offerDownload', { size: formatSize(builtin.downloadBytes, locale) }) : t('offer')}
    </p>
  </>;
}
