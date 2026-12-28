import type { RunningTool } from '@/shared/lib/work-status/signals/running-board';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

const MARK_OF: Record<RunningTool, string | null> = { claudeCode: '/acp-icons/claude-acp.svg', codex: '/acp-icons/codex-acp.svg', atlas: null };

/** Whose agent it is, small beside a line of text or in a control. Atlas's own chats have no mark. */
export function AgentMark({ tool, size = 'line' }: { tool: RunningTool; size?: 'line' | 'control' }) {
  const src = MARK_OF[tool];
  return src === null ? null : <MakerMark src={src} size={size} />;
}
