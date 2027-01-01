import { useState } from 'react';
import { GitMerge } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { Button } from '@/shared/ui';

import { RemoveQuestion } from '../removal/RemoveQuestion';
import { LEFT_CLASS } from './LeftToDo';
import { Card, WIDE } from './StepFrames';

/** What is next of a task whose work is in the base branch: nothing but to put it away, which asks first with all that goes. */
export function MergedStep({ task, base }: { task: StartedTask; base: string }) {
  const t = useTranslations('workStatus.left.merged');
  const [asks, setAsks] = useState(false);
  const focus = useFocusIntent();
  if (asks) {
    const stay = () => {
      setAsks(false);
      focus.focus('remove', { preventScroll: true });
    };
    return <RemoveQuestion task={task} onStay={stay} onAway={() => setAsks(false)} className={cn('flex-none', LEFT_CLASS)} />;
  }
  return (
    <Card is="merged" icon={<GitMerge aria-hidden size={16} />} title={t('title', { base })} says={t('says', { base })}>
      <Button ref={focus.target('remove')} variant="outline" size="sm" className={WIDE} data-testid="work-merged-remove" onClick={() => setAsks(true)}>{t('remove')}</Button>
    </Card>
  );
}
