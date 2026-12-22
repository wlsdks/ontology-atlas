import { Map as MapGlyph } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { CONSTRUCTION_ROUND_CAP } from '@/features/vault-agent';
import type { ConnectedCode } from '@/shared/lib/open-vault/tree-facts-protocol';
import { CHAT_CHOICE_CLASS, ChatChoiceFace, followChoicePointer } from '@/shared/ui/agent-dock/chat-choice-card';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

export interface BuildOffer {
  code: ConnectedCode;
  destination: string;
  busy: boolean;
  /** The folder's last build ended before the map was finished. */
  unfinished: boolean;
  onBuild: () => void;
  onConnectSource?: () => void;
}

/** Build from code, with what a press sends on it, and above it that the last build did not finish. */
export function BuildFromCode({ build }: { build: BuildOffer }) {
  const t = useTranslations('vaultAgentPanel');
  return (
    <div className="flex flex-col gap-2">
      {build.unfinished ? (
        <p data-testid="agent-build-unfinished" className="break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
          {t('construction.unfinished')}
        </p>
      ) : null}
      <button
        type="button"
        data-testid="construction-action"
        disabled={build.busy}
        onPointerMove={followChoicePointer}
        onClick={build.onBuild}
        className={CHAT_CHOICE_CLASS}
      >
        <ChatChoiceFace
          glyph={<MapGlyph size={ICON_SIZE.md} aria-hidden />}
          label={t('construction.action')}
          detail={t('construction.boundary', { destination: build.destination, cap: CONSTRUCTION_ROUND_CAP })}
          wraps
        />
      </button>
    </div>
  );
}
