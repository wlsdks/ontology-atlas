import { useId } from 'react';
import { FolderGit2, Map as MapGlyph, MessageSquareText } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { CONSTRUCTION_ROUND_CAP, type FirstWordsChip } from '@/features/vault-agent';
import type { ConnectedCode } from '@/shared/lib/open-vault/tree-facts-protocol';
import { CHAT_CHOICE_CLASS, ChatChoiceFace, followChoicePointer } from '@/shared/ui/agent-dock/chat-choice-card';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';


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
  build: {
    code: ConnectedCode;
    destination: string;
    busy: boolean;
    onBuild: () => void;
    onConnectSource?: () => void;
  } | null;
  onPrefill: (text: string) => void;
}) {
  const t = useTranslations('vaultAgentPanel');
  const tChat = useTranslations('acpChat');
  const headingId = useId();
  const connectSource = build?.code === 'none' ? build.onConnectSource : undefined;
  return (
    <div data-testid="agent-empty-stage" className="flex flex-col gap-4">
      <p className="text-body leading-body text-[color:var(--color-text-tertiary)]">{tChat('emptyHint')}</p>
      {chips.length > 0 ? (
        <section aria-labelledby={headingId} data-testid="agent-first-words" className="flex flex-col gap-2">
          <p id={headingId} className="text-caption leading-caption text-[color:var(--color-text-quaternary)]">
            {t('firstWords.heading')}
          </p>
          <div className="grid auto-rows-fr gap-2">
            {chips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                data-testid="agent-first-words-chip"
                data-first-words-slot={chip.slot}
                data-first-words-intent={chip.intent.kind}
                onPointerMove={followChoicePointer}
                onClick={() => onPrefill(chip.text)}
                className={CHAT_CHOICE_CLASS}
              >
                <ChatChoiceFace glyph={<MessageSquareText size={ICON_SIZE.md} aria-hidden />} label={chip.text} tone="neutral" wraps />
              </button>
            ))}
          </div>
        </section>
      ) : null}
      {build && build.code === 'connected' ? (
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
