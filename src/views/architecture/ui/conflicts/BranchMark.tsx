import { AGENT_CLIENTS } from '@/entities/vault-session';
import type { AgentTool } from '@/shared/lib/work-status/tauri-work-status';
import { cn } from '@/shared/lib/cn';
import { maskOf } from '@/shared/ui/marks/service-marks/vendor-mark';
import { BRANCH_INK } from '@/widgets/git-repository';

import type { Hue } from './branch-rows';

/** Whose agent works on the branch, in the branch's own ink. */
export function BranchMark({ tool, hue }: { tool: AgentTool; hue: Hue }) {
  const client = AGENT_CLIENTS.find(({ id }) => id === (tool === 'claudeCode' ? 'claude-code' : tool));
  if (!client) return null;
  return (
    <span aria-hidden data-vendor-mark="glyph" className={cn('flex shrink-0', BRANCH_INK[hue])}>
      <span className="size-3.5" style={maskOf(client.icon, 'currentColor')} />
    </span>
  );
}
