import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import type { SelectGroup, SelectOption } from '@/shared/ui/fields/select';

const DIRECT_PREFIX = 'direct:';
const CODING_AGENTS_GROUP = 'coding-agents';
const DIRECT_GROUP = 'direct';

/** A key or local model the dock can switch to, named as the identity block names it. */
export interface DirectAnswerer {
  provider: ConnectionProvider;
  /** The provider's name, or a local model's. */
  label: string;
  /** The identity block's badge word: "API key", "Local model" or "By address". */
  kind: string;
}

export interface AnswererPickerLabels {
  codingAgents: string;
  codingAgentsHint: string;
  direct: string;
  directHint: string;
  /** The line under an answerer that waits for the running turn to end. */
  afterTurn: (kind: string) => string;
}

export const directAnswererValue = (provider: ConnectionProvider) => `${DIRECT_PREFIX}${provider}`;

export function directProviderOf(value: string): ConnectionProvider | null {
  return value.startsWith(DIRECT_PREFIX) ? (value.slice(DIRECT_PREFIX.length) as ConnectionProvider) : null;
}

/**
 * One picker for both docks: the coding agents, then the direct connections. Headings appear only
 * when both kinds are offered, so a dock with one kind keeps its plain list. While a turn runs, a
 * blocked kind's options stay listed but cannot be picked: one conversation runs at a time.
 */
export function answererPicker({
  value,
  codingAgents,
  direct,
  blocked,
  labels,
}: {
  value: string;
  codingAgents: readonly SelectOption[];
  direct: readonly DirectAnswerer[];
  blocked: { codingAgents: boolean; direct: boolean };
  labels: AnswererPickerLabels;
}): { options: SelectOption[]; groups: SelectGroup[] } {
  const grouped = codingAgents.length > 0 && direct.length > 0;
  const options: SelectOption[] = [
    ...codingAgents.map((option) => ({
      ...option,
      group: grouped ? CODING_AGENTS_GROUP : undefined,
      disabled: blocked.codingAgents && option.value !== value ? true : option.disabled,
    })),
    ...direct.map((answerer) => {
      const optionValue = directAnswererValue(answerer.provider);
      const waits = blocked.direct && optionValue !== value;
      return {
        value: optionValue,
        label: answerer.label,
        description: waits ? labels.afterTurn(answerer.kind) : answerer.kind,
        group: grouped ? DIRECT_GROUP : undefined,
        disabled: waits || undefined,
      };
    }),
  ];
  const groups: SelectGroup[] = grouped
    ? [
        { id: CODING_AGENTS_GROUP, label: labels.codingAgents, description: labels.codingAgentsHint },
        { id: DIRECT_GROUP, label: labels.direct, description: labels.directHint },
      ]
    : [];
  return { options, groups };
}
