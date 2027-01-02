import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { HarnessScanProgress } from '@/entities/agent-files';
import { deadline } from '@/shared/lib/scheduling/delays';
import { Button } from '@/shared/ui';

/** Long past any scan seen: a network drive or a cloud folder that gives no answer holds a read without end. */
const NO_ANSWER_AFTER_MS = 20_000;

/** Says so once the scan has told nothing for a while, naming the folder where it is known. The read goes on meanwhile. */
export function HarnessNoAnswerYet({ progress, folder, onRetry }: { progress: HarnessScanProgress | null; folder: string | null; onRetry: () => void }) {
  const t = useTranslations('harness');
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    const stop = deadline(() => setIsLate(true), NO_ANSWER_AFTER_MS);
    return () => {
      stop();
      setIsLate(false);
    };
  }, [progress]);
  if (!isLate) return null;
  return (
    <div data-testid="harness-no-answer" className="mx-auto mt-4 flex max-w-prose flex-col items-center gap-3 text-center text-pretty break-words text-body text-[color:var(--color-text-secondary)]">
      <p role="status">{folder ? t('noAnswer', { path: folder }) : t('noAnswerYet')}</p>
      <Button variant="outline" size="sm" data-testid="harness-no-answer-retry" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
}
