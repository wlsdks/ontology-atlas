import { GithubMark } from './github-mark';
import { MakerMark } from './vendor-mark';

const PIXELS = { line: 13, control: 16 } as const;

/**
 * An agent other than Claude Code, by the id Rust gives it. Copilot's own logo is GitHub's alone, while the GitHub mark
 * may tell of an integration, unaltered (https://brand.github.com/foundations/logo, read 2027-01-02).
 */
export function OtherAgentMark({ id, size = 'line' }: { id: string; size?: keyof typeof PIXELS }) {
  if (id === 'copilot') return <GithubMark size={PIXELS[size]} className="flex-none" />;
  return <MakerMark src={ICON_OF[id] ?? null} size={size} />;
}

const ICON_OF: Readonly<Record<string, string>> = { opencode: '/acp-icons/opencode.svg', antigravity: '/acp-icons/antigravity-acp.svg' };
