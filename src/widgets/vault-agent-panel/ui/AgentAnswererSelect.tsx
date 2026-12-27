import { useTranslations } from 'use-intl';

import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import { Select } from '@/shared/ui';
import { answererPicker, directAnswererValue, type DirectAnswerer } from '@/shared/ui/agent-dock/answerer-picker';

/** The coding-agent dock's picker values for a tool, so a pick reads the same from either dock. */
const RUNTIME_PREFIX = 'runtime:';

/**
 * Who answers, chosen in the direct dock's seat: the coding agents, then the keys and local models.
 * While a turn runs every other answerer waits; one conversation runs at a time.
 */
export function AgentAnswererSelect({
  note,
  provider,
  codingAgents,
  direct,
  busy,
  onChoose,
}: {
  /** Where what the one that answers now reads goes. */
  note: string;
  provider: ConnectionProvider;
  codingAgents: ReadonlyArray<{ id: string; label: string }>;
  direct: readonly DirectAnswerer[];
  busy: boolean;
  onChoose: (value: string) => void;
}) {
  const tChat = useTranslations('agentTalk');
  const value = directAnswererValue(provider);
  const { options, groups } = answererPicker({
    value,
    codingAgents: codingAgents.map((agent) => ({ value: `${RUNTIME_PREFIX}${agent.id}`, label: agent.label })),
    direct,
    blocked: { codingAgents: busy, direct: busy },
    labels: {
      codingAgents: tChat('runtimeGroup.codingAgents'),
      codingAgentsHint: tChat('runtimeGroup.codingAgentsHint'),
      direct: tChat('runtimeGroup.directModel'),
      directHint: tChat('runtimeGroup.directModelHint'),
      afterTurn: (kind) => tChat('runtimeGroup.afterTurn', { kind }),
    },
  });
  return (
    <Select
      ariaLabel={tChat('runtimePicker')}
      size="sm"
      quiet
      value={value}
      onChange={(next) => {
        if (next !== value) onChoose(next);
      }}
      options={options}
      groups={groups}
      note={note}
      data-testid="vault-agent-answerer"
      className="min-w-0 max-w-full"
    />
  );
}
