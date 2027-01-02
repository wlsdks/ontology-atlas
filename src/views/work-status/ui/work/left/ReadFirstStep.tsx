import { FileText } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';

import type { RowChecks } from '../came/checks-seen';
import { useCheckWords } from '../came/use-check-words';
import { BESIDE, Row } from './StepFrames';

interface ReadFirstStepProps {
  files: number;
  /** What Atlas saw go wrong, which the folded pane would say. */
  checks: RowChecks | null;
  /** Nothing else is to be done first. */
  isNext: boolean;
  onSee: () => void;
}

/** While the pane of the result is folded: what the agent changed is read before it is committed, and a check that failed is said here. */
export function ReadFirstStep({ files, checks, isNext, onSee }: ReadFirstStepProps) {
  const t = useTranslations('workStatus.startWork.pane');
  const left = useTranslations('workStatus.left');
  const words = useCheckWords();
  const changed = left('files', { count: files });
  return (
    <Row is="read" icon={<FileText aria-hidden size={16} />} title={checks === null ? changed : words.row(checks)} says={checks === null ? undefined : changed}>
      <Button variant={isNext ? 'primary' : 'fill'} size="sm" className={BESIDE} data-testid="work-left-see" onClick={onSee}>{t('see')}</Button>
    </Row>
  );
}
