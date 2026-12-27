import { CHAT_TOOL_FILE_LINK_CLASS } from '@/shared/ui/agent-dock/chat-tool-row';
import { Link } from '@/shared/ui/routing/link';

/** A written wiki page's path. The press opens it beside the conversation, or in the Wiki from any other screen. */
export function PageLink({ path, onOpen }: { path: string; onOpen?: (path: string) => void }) {
  if (onOpen) {
    return (
      <button type="button" data-testid="acp-chat-open-page" title={path} onClick={() => onOpen(path)} className={CHAT_TOOL_FILE_LINK_CLASS}>
        {path}
      </button>
    );
  }
  return (
    <Link
      to="/$locale/library/"
      search={{ tab: 'wiki', page: path.replace(/\.md$/i, '') }}
      data-testid="acp-chat-open-page"
      title={path}
      className={CHAT_TOOL_FILE_LINK_CLASS}
    >
      {path}
    </Link>
  );
}
