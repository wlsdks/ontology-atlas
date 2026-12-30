import { useTranslations } from 'use-intl';

import { useRailWidth } from '@/shared/lib/preferences/rail-names';
import { ResizeEdge } from '@/shared/ui/controls/resize-edge';

import { CHAT_WIDTH_MIN, defaultChatWidth, maxChatWidth } from '../model/panel-width';

/** The panel's left edge. A double press returns to this screen's default width, not the constant: the two differ at 1040px. */
export function AgentTalkPanelResizeHandle({ width, onWidth, onCommit }: { width: number; onWidth: (width: number) => void; onCommit: (width: number) => void }) {
  const t = useTranslations('agentTalk');
  const railWidth = useRailWidth();
  const viewport = typeof window === 'undefined' ? 0 : window.innerWidth;
  return (
    <ResizeEdge side="left" width={width} min={CHAT_WIDTH_MIN} max={maxChatWidth(viewport, railWidth)} usual={defaultChatWidth(viewport, railWidth)} label={t('resize')} hint={t('resizeHint')} testId="talk-resize" onWidth={onWidth} onCommit={onCommit} />
  );
}
