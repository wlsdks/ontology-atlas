import type { ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { PreviewStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** The privacy line under a connect action: where the connection is written, and that nothing leaves. */
export function HarnessConnectNote() {
  const t = useTranslations('harness');
  return <><ShieldCheck size={ICON_SIZE.md} aria-hidden className="shrink-0" />{t('connectReadsNote')}</>;
}

/**
 * Why nothing was read: no code folder connected, one connected that this app may not read yet, or
 * a connection record the app refuses.
 */
export type HarnessUnreadReason = 'no-source' | 'not-granted' | 'binding-refused';

/** Harness before it can read a code folder: a sample of its three lanes, the words and the one way in. */
export function HarnessUnreadStage({ reason = 'no-source', failureCode, body, action, link, note, folder }: {
  reason?: HarnessUnreadReason;
  /** The app's code for the refusal, kept on the stage for diagnosis, never shown. */
  failureCode?: string;
  body: ReactNode;
  action: ReactNode;
  link?: ReactNode;
  note?: ReactNode;
  folder?: { name: string; path: string; testId?: string };
}) {
  const t = useTranslations('harness');
  const preview = useTranslations('previewStage');
  return <div data-testid="harness-unread-stage" data-harness-unread={reason} data-failure-code={failureCode} className="flex flex-1 flex-col">
    <PreviewStage
      copy={preview}
      specimen="harness"
      folder={folder}
      title={t('stageTitle')}
      body={body}
      action={action}
      link={link}
      note={note}
    />
  </div>;
}
