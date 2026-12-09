import { AGENT_TOOL_LABELS, type AgentTool } from '@/entities/agent-files';
import { Select } from '@/shared/ui';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { splitToolFilter, type LoopTier } from '../lib/loop-layout';
import type { ToolFilter } from '../model/harness-setup';
import type { TranslateFn } from './harness-setup-item';

const ALL_TOOLS = 'all';

/** No segment is checked while a folded tool is the filter. */
const FOLDED = '';

/**
 * All, then one segment per tool the scan found. Narrow, the tools past the first two fold under one
 * menu that names how many it holds; the menu is the page's one transient surface.
 */
export function HarnessToolFilter({
  tools,
  value,
  tier,
  onChange,
  t,
}: {
  tools: readonly AgentTool[];
  value: ToolFilter;
  tier: LoopTier;
  onChange: (next: ToolFilter) => void;
  t: TranslateFn;
}) {
  const { shown, folded } = splitToolFilter(tools, tier);
  const inFold = value !== null && folded.includes(value);
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <SegmentedControl<string>
        ariaLabel={t('toolFilterAria')}
        testId="harness-tool-filter"
        size="md"
        variant={tier === 'stack' ? 'chips' : 'well'}
        value={inFold ? FOLDED : (value ?? ALL_TOOLS)}
        options={[
          { value: ALL_TOOLS, label: t('toolAll') },
          ...shown.map((tool) => ({ value: tool as string, label: <span className="whitespace-nowrap">{AGENT_TOOL_LABELS[tool]}</span> })),
        ]}
        onChange={(next) => onChange(next === ALL_TOOLS ? null : (next as AgentTool))}
      />
      {folded.length > 0 ? (
        <Select
          quiet
          size="md"
          ariaLabel={t('loop.filterMoreAria')}
          placeholder={t('loop.filterMore', { count: folded.length })}
          value={inFold ? value : FOLDED}
          options={folded.map((tool) => ({ value: tool, label: AGENT_TOOL_LABELS[tool] }))}
          onChange={(next) => onChange(next as AgentTool)}
        />
      ) : null}
    </div>
  );
}
