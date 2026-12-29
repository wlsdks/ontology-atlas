import type { RunningTool } from '@/shared/lib/work-status/signals/running-board';
import { MakerMark } from './vendor-mark';

const MARK_OF: Record<RunningTool, string | null> = { claudeCode: '/acp-icons/claude-acp.svg', codex: '/acp-icons/codex-acp.svg', atlas: null };

/** Whose agent it is, small beside a line of text or in a control, or alone as a `title` over its folder. Atlas's own chats have no mark. */
export function AgentMark({ tool, size = 'line' }: { tool: RunningTool; size?: 'line' | 'control' | 'title' }) {
  const src = MARK_OF[tool];
  return src === null ? null : <MakerMark src={src} size={size} />;
}
