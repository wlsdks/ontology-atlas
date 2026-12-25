import { motion } from 'framer-motion';
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { AgentSetupCard, requestSetupSheet } from '@/features/agent-setup';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { MOTION, STAGGER } from '@/shared/motion';
import { Button, FeatureStage, FeatureStagePulse, type FeatureStageMotion } from '@/shared/ui';

import { RUNTIME_OF_CLIENT } from '../../model/agent-paths';

/** The one agent Atlas installs and signs in by itself (`SETS_UP_IN_APP`). */
const CLAUDE = RUNTIME_OF_CLIENT['claude-code'];

/**
 * The chat tab's detail when the computer holds no agent at all: what the tab is for, drawn, and
 * setting Claude up right here first, then looking again. It fills the detail pane beside the list and centres in it.
 */
export function ChatAgentsEmpty({ checking, onFound, onReady, onOpenChat }: { checking: boolean; onFound: () => void; onReady: (runtimeId: string) => void; onOpenChat: (runtimeId: string) => void }) {
  const t = useTranslations('agents');
  const tSetup = useTranslations('agentSetup');
  const [settingUp, setSettingUp] = useState(false);
  const findAgain = (
    <Button
      variant="outline"
      size="lg"
      data-testid="agents-find-again"
      disabled={checking}
      onClick={() => announceAcpRuntimesChanged()}
    >
      {checking ? t('board.finding') : t('board.findAgain')}
    </Button>
  );
  if (settingUp) {
    return (
      <div className="grid justify-items-start gap-4 px-6 py-8 xl:px-10 xl:py-10">
        <AgentSetupCard runtimeId={CLAUDE} opensOnRequest onReady={() => onReady(CLAUDE)} onFound={onFound} onOpenChat={() => onOpenChat(CLAUDE)} className="w-full p-6" />
        {findAgain}
      </div>
    );
  }
  return (
    <div className="flex min-h-full flex-col px-6 py-8">
      <FeatureStage
        data-testid="agents-chat-empty"
        art={(motionState) => <ChatAgentsArtwork {...motionState} />}
        title={t('chat.empty.title')}
        body={t('chat.empty.body')}
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              variant="primary"
              size="lg"
              data-testid="agents-set-up-claude"
              onClick={() => {
                requestSetupSheet(CLAUDE);
                setSettingUp(true);
              }}
            >
              {tSetup('card.setUp')}
            </Button>
            {findAgain}
          </div>
        }
      />
    </div>
  );
}

const NODES = [
  { x: 44, y: 56 },
  { x: 92, y: 104 },
  { x: 40, y: 152 },
] as const;
const FOCUS = NODES[1];
const PANEL = { x: 168, y: 32, width: 128, height: 144 };
const LINK = `M${FOCUS.x + 10} ${FOCUS.y}H${PANEL.x}`;

/** A small map beside an empty chat panel; while the action is engaged an agent takes the panel and answers. */
function ChatAgentsArtwork({ arriving, engaged, reduced }: FeatureStageMotion) {
  const enter = (order: number) => ({
    initial: reduced ? false : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: reduced ? MOTION.fast : arriving ? { ...MOTION.expressive, delay: order * STAGGER * 4 } : MOTION.settle,
  });
  return (
    <svg viewBox="0 0 320 208" className="w-full" fill="none" data-agents-artwork>
      <motion.g {...enter(0)}>
        <path d={`M${NODES[0].x} ${NODES[0].y}L${FOCUS.x} ${FOCUS.y}L${NODES[2].x} ${NODES[2].y}`} stroke="var(--color-border-strong)" strokeWidth="1.5" />
        {NODES.map((node) => (
          <circle
            key={`${node.x}-${node.y}`}
            cx={node.x}
            cy={node.y}
            r={node === FOCUS ? 10 : 7}
            strokeWidth="2"
            fill={node === FOCUS ? 'var(--color-indigo-accent)' : 'var(--color-panel)'}
            stroke={node === FOCUS ? 'var(--color-indigo-accent)' : 'var(--color-border-strong)'}
          />
        ))}
      </motion.g>
      <motion.path
        d={LINK}
        stroke="var(--color-indigo-line-a35)"
        strokeWidth="2"
        strokeDasharray={engaged ? undefined : '4 4'}
        initial={reduced ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={reduced ? MOTION.fast : MOTION.choreography}
      />
      <FeatureStagePulse d={LINK} delay={MOTION.choreography.duration} engaged={engaged} reduced={reduced} />
      <motion.g {...enter(1)}>
        <rect
          {...PANEL}
          rx="12"
          fill="var(--color-panel)"
          stroke={engaged ? 'var(--color-border-strong)' : 'var(--color-indigo-line-a54)'}
          strokeDasharray={engaged ? undefined : '4 4'}
        />
        <rect x={PANEL.x + 16} y={PANEL.y + 24} width="72" height="8" rx="4" fill="var(--color-overlay-3)" />
        <motion.rect
          x={PANEL.x + 40}
          y={PANEL.y + 48}
          width="72"
          height="8"
          rx="4"
          fill="var(--color-text-tertiary)"
          initial={false}
          animate={{ opacity: engaged ? 1 : 0 }}
          transition={reduced ? MOTION.fast : MOTION.settle}
        />
        <circle
          cx={PANEL.x + PANEL.width / 2}
          cy={PANEL.y + PANEL.height - 32}
          r="14"
          strokeWidth="2"
          fill={engaged ? 'var(--color-indigo-a40)' : 'var(--color-canvas)'}
          stroke={engaged ? 'var(--color-indigo-accent)' : 'var(--color-border-strong)'}
          strokeDasharray={engaged ? undefined : '3 3'}
        />
      </motion.g>
    </svg>
  );
}
