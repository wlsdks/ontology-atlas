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
  provider,
  codingAgents,
  direct,
  busy,
  onChoose,
}: {
  provider: ConnectionProvider;
  codingAgents: ReadonlyArray<{ id: string; label: string }>;
  direct: readonly DirectAnswerer[];
  busy: boolean;
  onChoose: (value: string) => void;
}) {
  const tChat = useTranslations('acpChat');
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
      data-testid="vault-agent-answerer"
      className="min-w-[3rem] max-w-[16rem] shrink"
    />
  );
}
