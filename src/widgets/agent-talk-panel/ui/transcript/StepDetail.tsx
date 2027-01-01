import { useContext, useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/shared/lib/agent-chat/spelled-out';
import type { KeptDetail } from '@/shared/contract/task-asks';
import { StepChange, StepText } from '@/shared/ui/agent-dock/step-lines';

import { StepReader } from '../chat-panel/talk/step-reader';

/** What a step changed, or what a command gave back, read as the row opens. */
export function StepDetail({ id }: { id: string }) {
  const t = useTranslations('agentTalk');
  const read = useContext(StepReader);
  const [detail, setDetail] = useState<KeptDetail | 'gone' | null>(null);
  useEffect(() => {
    let isLeft = false;
    void (read?.(id) ?? Promise.resolve(null)).then((kept) => {
      if (!isLeft) setDetail(kept ?? 'gone');
    });
    return () => {
      isLeft = true;
    };
  }, [id, read]);
  if (detail === null) return null;
  const { given, returned } = detail === 'gone' ? { given: null, returned: null } : detail;
  const change = given?.kind === 'edit' ? given : given?.kind === 'write' ? { before: null, after: given.text } : null;
  if (change)
    return (
      <StepChange
        before={change.before}
        after={change.after}
        labels={{ added: t('permission.changeAddedLine'), removed: t('permission.changeRemovedLine') }}
        more={(count) => t('stepLinesLeft', { count })}
      />
    );
  const text = returned?.text.trimEnd();
  return <StepText data-testid="step-output">{text ? spelledOut(text) : t(detail === 'gone' ? 'stepNotKept' : 'stepSaidNothing')}</StepText>;
}
