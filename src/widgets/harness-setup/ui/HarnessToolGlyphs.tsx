import { AGENT_TOOL_LABELS, type AgentTool } from '@/entities/agent-files';
import { AGENT_CLIENTS } from '@/entities/vault-session';

/** Bundled marks for the tools that read harness files but are not agent clients of the app. */
const EXTRA_MARKS: Readonly<Partial<Record<AgentTool, string>>> = Object.freeze({
  'gemini-cli': '/acp-icons/gemini.svg',
  copilot: '/acp-icons/github-copilot-cli.svg',
});

/** Two letters for each tool where the host shows no logos (`showMarks={false}`). */
const MONOGRAMS: Readonly<Record<AgentTool, string>> = Object.freeze({
  'claude-code': 'CC',
  codex: 'CX',
  cursor: 'CU',
  antigravity: 'AG',
  'gemini-cli': 'GE',
  copilot: 'CP',
});

function markOf(tool: AgentTool): { icon: string; ink: string | null } | null {
  const client = AGENT_CLIENTS.find((entry) => entry.id === tool);
  if (client) return { icon: client.icon, ink: client.brandInk };
  const icon = EXTRA_MARKS[tool];
  return icon ? { icon, ink: null } : null;
}

/**
 * The tools that read an item, one 14px plate each: the tool's bundled mark, or two letters where
 * the host shows no logos. A single tool without logos keeps its name, which fits the column. Each
 * plate carries the tool's name as its title and accessible text, so the cell never cuts a name.
 */
export function HarnessToolGlyphs({ tools, showMarks }: { tools: readonly AgentTool[]; showMarks: boolean }) {
  if (tools.length === 0) return null;
  if (!showMarks && tools.length === 1) {
    return <span className="whitespace-nowrap">{AGENT_TOOL_LABELS[tools[0]!]}</span>;
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-[3px]">
      {tools.map((tool) => {
        const name = AGENT_TOOL_LABELS[tool];
        const mark = showMarks ? markOf(tool) : null;
        return (
          <span
            key={tool}
            title={name}
            data-tool={tool}
            data-vendor-mark={mark ? 'glyph' : undefined}
            data-tool-monogram={mark ? undefined : ''}
            className={
              mark
                ? 'flex size-3.5 shrink-0 items-center justify-center rounded-micro bg-[color:var(--color-vendor-plate)]'
                : 'flex h-3.5 shrink-0 items-center justify-center rounded-micro border border-[color:var(--color-border-soft)] px-[2px] font-mono text-caption text-[color:var(--color-text-tertiary)]'
            }
          >
            {mark ? (
              <span
                aria-hidden
                className="size-2.5"
                style={{
                  backgroundColor: mark.ink ?? 'var(--color-vendor-mark-ink)',
                  maskImage: `url("${mark.icon}")`,
                  WebkitMaskImage: `url("${mark.icon}")`,
                  maskSize: 'contain',
                  WebkitMaskSize: 'contain',
                  maskRepeat: 'no-repeat',
                  WebkitMaskRepeat: 'no-repeat',
                  maskPosition: 'center',
                  WebkitMaskPosition: 'center',
                }}
              />
            ) : (
              <span aria-hidden>{MONOGRAMS[tool]}</span>
            )}
            <span className="sr-only">{name}</span>
          </span>
        );
      })}
    </span>
  );
}
