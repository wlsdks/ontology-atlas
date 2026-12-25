import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useHeldBy } from '@/features/acp-session';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { Chip } from '@/shared/ui';
import { CHAT_ERROR_ACTIONS_CLASS, CHAT_ERROR_RAW_CLASS, ChatErrorCard, ChatErrorDetails } from '@/shared/ui/agent-dock/chat-error-card';
import { RETRY_CHIP_CLASS } from '@/shared/ui/agent-dock/retry-chip-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { AcpChatPanelBodyProps } from './AcpChatPanelBody';

type ChatPanelBody = typeof import('./AcpChatPanelBody').AcpChatPanelBody;
type HeldPanelBody = typeof import('./AcpChatPanelBody').HeldChatPanelBody;
type BodyLoad = { body: ChatPanelBody; held: HeldPanelBody } | { failure: unknown };

/** Kept once the module has arrived, so a panel mounted later draws the body in its first render. */
let loadedBody: BodyLoad | null = null;

/** A failed fetch is not kept: the next panel tries again. */
export async function loadPanelBody(): Promise<BodyLoad> {
  try {
    const module = await import('./AcpChatPanelBody');
    loadedBody = { body: module.AcpChatPanelBody, held: module.HeldChatPanelBody };
    return loadedBody;
  } catch (failure) {
    return { failure };
  }
}

/**
 * The panel body's module, no part of the first screen: fetched once a panel first needs it. It is
 * held in state, not behind `lazy`: a lazy component suspends on its first render even when its
 * module is already loaded, and React reveals it no sooner than 300 ms later, after a dock has
 * stopped waiting to focus the composer.
 */
export function usePanelBody(needed: boolean): BodyLoad | null {
  const [load, setLoad] = useState(loadedBody);
  useEffect(() => {
    if (!needed || load) return;
    let current = true;
    void loadPanelBody().then((loaded) => {
      if (current) setLoad(loaded);
    });
    return () => {
      current = false;
    };
  }, [needed, load]);
  return load ?? loadedBody;
}

/** Drawn inside an error boundary, so a module that failed to load shows the panel's failure. */
export function PanelBody({ load, ...props }: { load: BodyLoad } & AcpChatPanelBodyProps) {
  if ('failure' in load) throw load.failure;
  const mayBeInApp = props.mapsTheRest && !props.autoDecide && !props.fixId;
  return mayBeInApp ? <MapPanelBody {...load} {...props} /> : <load.body {...props} />;
}

/** The conversation of the map, which the app holds for some programs. One that a screen has rules over stays with the page. */
function MapPanelBody({ body: InPage, held: InApp, ...props }: { body: ChatPanelBody; held: HeldPanelBody } & AcpChatPanelBodyProps) {
  const heldBy = useHeldBy(props.runtimeId);
  switch (heldBy.kind) {
    case 'asking': return null;
    case 'app': return <InApp {...props} />;
    case 'page': return <InPage {...props} />;
    case 'refused': return <HolderUnknown code={heldBy.code} onRetry={heldBy.askAgain} />;
  }
}

/** Without the app's word a chat here could start beside one that the app still holds. */
function HolderUnknown({ code, onRetry }: { code: string; onRetry: () => void }) {
  const t = useTranslations('acpChat.trouble');
  const sentenceOf = useFailureSentence();
  return (
    <div className="grid content-end p-3">
      <ChatErrorCard testId="acp-chat-holder-unknown" title={t('unknown.title')} hint={sentenceOf({ code }, t('unknown.hint')).sentence}>
        <div className={CHAT_ERROR_ACTIONS_CLASS}>
          <Chip size="lg" tone="accent" onClick={onRetry} className={RETRY_CHIP_CLASS}>
            <RotateCcw size={ICON_SIZE.md} aria-hidden />
            {t('retry')}
          </Chip>
        </div>
        <ChatErrorDetails summary={t('details')} summaryTestId="acp-chat-holder-unknown-details">
          <p className={CHAT_ERROR_RAW_CLASS}>{code}</p>
        </ChatErrorDetails>
      </ChatErrorCard>
    </div>
  );
}
