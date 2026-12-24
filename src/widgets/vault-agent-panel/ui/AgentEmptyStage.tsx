import { FolderGit2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { FirstWordsChip } from '@/features/vault-agent';
import { CHAT_CHOICE_CLASS, ChatChoiceFace, followChoicePointer } from '@/shared/ui/agent-dock/chat-choice-card';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { AgentFirstWords } from './AgentFirstWords';
import { BuildFromCode, type BuildOffer } from './BuildFromCode';

/**
 * An accepted, empty conversation: what the agent answers from, the starting sentences (a press
 * fills the box), and Build from code, the way to connect the code when there is none, or why
 * connected code cannot be built from here.
 */
export function AgentEmptyStage({
  chips,
  build,
  onPrefill,
}: {
  chips: readonly FirstWordsChip[];
  /** Absent where Build from code cannot run (a browser, no folder). */
  build: BuildOffer | null;
  onPrefill: (text: string) => void;
}) {
  const t = useTranslations('vaultAgentPanel');
  const tChat = useTranslations('acpChat');
  const connectSource = build?.code === 'none' ? build.onConnectSource : undefined;
  return (
    <div data-testid="agent-empty-stage" className="flex flex-col gap-4">
      <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{tChat('emptyHint')}</p>
      <AgentFirstWords chips={chips} title={t('firstWords.heading')} onPrefill={onPrefill} />
      {build && build.code === 'connected' ? (
        <BuildFromCode build={build} />
      ) : connectSource ? (
        <button
          type="button"
          data-testid="construction-connect-source"
          onPointerMove={followChoicePointer}
          onClick={connectSource}
          className={CHAT_CHOICE_CLASS}
        >
          <ChatChoiceFace
            glyph={<FolderGit2 size={ICON_SIZE.md} aria-hidden />}
            label={tChat('suggest.connectSource.label')}
            detail={tChat('suggest.connectSource.because')}
            wraps
          />
        </button>
      ) : build?.code === 'out-of-reach' ? (
        <p data-testid="construction-out-of-reach" className="break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">
          {t('construction.outOfReach')}
        </p>
      ) : null}
    </div>
  );
}
