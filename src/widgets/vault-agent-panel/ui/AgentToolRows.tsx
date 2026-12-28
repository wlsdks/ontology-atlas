import { useTranslations } from 'use-intl';

import type { AgentEvent } from '@/features/vault-agent';
import { CHAT_TOOL_TARGET_CLASS, ChatToolRow, ChatToolRun } from '@/shared/ui/agent-dock/chat-tool-row';

import type { ConceptName } from '../model/concept-names';
import { toolRowsOf, type ToolRowView } from '../model/transcript-view';

/**
 * A run of the turn's tool calls in the coding agent's words: what it did, the concepts it named
 * by title, and how it ended. A row's hover tells how much of its reply went out.
 */
export function AgentToolRows({
  lines,
  names,
  turnRunning,
  onHoverSlug,
}: {
  lines: readonly Extract<AgentEvent, { kind: 'toolLine' }>[];
  names: ReadonlyMap<string, ConceptName>;
  turnRunning: boolean;
  onHoverSlug?: (slug: string | null) => void;
}) {
  const tChat = useTranslations('agentTalk');
  const t = useTranslations('vaultAgentPanel');
  const rows = toolRowsOf(lines, names, turnRunning);
  return (
    <ChatToolRun data-testid="agent-tool-run">
      {rows.map((row) => (
        <ChatToolRow
          key={row.id}
          data-testid="agent-tool-line"
          data-tool-outcome={row.outcome}
          data-tool-repeat={row.repeat > 1 ? row.repeat : undefined}
          title={row.sentChars > 0 ? t('toolRow.sentTitle', { chars: row.sentChars }) : undefined}
          running={row.outcome === 'running'}
          working={row.outcome === 'running'}
          broke={row.outcome === 'failed'}
          stopped={row.outcome === 'cancelled'}
          isQuiet={row.outcome === 'done'}
          outcomeTestId="agent-tool-outcome"
          label={row.labelKey ? tChat(`tool.${row.labelKey}`) : row.rawLabel}
          repeat={
            row.repeat > 1 ? (
              <span aria-label={tChat('toolRepeat', { count: row.repeat })} className="shrink-0 tabular-nums text-[color:var(--color-text-quaternary)]">
                {`×${row.repeat}`}
              </span>
            ) : null
          }
          target={<RowTarget row={row} onHoverSlug={onHoverSlug} />}
          outcome={row.outcome === 'waits' ? t('toolRow.waits') : tChat(`toolOutcome.${row.outcome}`)}
        />
      ))}
    </ChatToolRun>
  );
}

function RowTarget({ row, onHoverSlug }: { row: ToolRowView; onHoverSlug?: (slug: string | null) => void }) {
  const t = useTranslations('vaultAgentPanel');
  if (row.titles.length === 0) {
    return row.fallback ? <span data-testid="agent-tool-target" className={CHAT_TOOL_TARGET_CLASS}>{` · ${row.fallback}`}</span> : null;
  }
  const named = row.titles.map((title, index) => (
    <span
      key={row.slugs[index]}
      data-testid="agent-tool-concept"
      data-slug={row.slugs[index]}
      onPointerEnter={() => onHoverSlug?.(row.slugs[index] ?? null)}
      onPointerLeave={() => onHoverSlug?.(null)}
      className="cursor-default underline decoration-dotted decoration-[color:var(--color-border-strong)] underline-offset-2 hover:decoration-[color:var(--color-indigo-a46)]"
    >
      {title}
    </span>
  ));
  if (row.moreCount > 0) {
    return (
      <span className={CHAT_TOOL_TARGET_CLASS}>
        {` · ${t('toolRow.more', { names: row.titles.join(', '), count: row.moreCount })}`}
      </span>
    );
  }
  return (
    <span className={CHAT_TOOL_TARGET_CLASS}>
      {' · '}
      {named.flatMap((name, index) => (index === 0 ? [name] : [', ', name]))}
    </span>
  );
}
