import { AGENT_TOOL_LABELS, type AgentTool } from '@/entities/agent-files';
import { AGENT_CLIENTS } from '@/entities/vault-session';

/**
 * The tools that read an item, each as a 14px plate of its bundled mark, or its name where the app
 * bundles no mark or the host shows none (`showMarks={false}`). The names stay the accessible text.
 */
export function HarnessToolGlyphs({ tools, showMarks }: { tools: readonly AgentTool[]; showMarks: boolean }) {
  if (tools.length === 0) return null;
  const names = tools.map((tool) => AGENT_TOOL_LABELS[tool]);
  return (
    <span title={names.join(' · ')} className="inline-flex shrink-0 items-center gap-[3px]">
      {tools.map((tool) => {
        const client = showMarks ? AGENT_CLIENTS.find((entry) => entry.id === tool) : undefined;
        if (!client) {
          return (
            <span key={tool} className="whitespace-nowrap">
              {AGENT_TOOL_LABELS[tool]}
            </span>
          );
        }
        return (
          <span
            key={tool}
            data-vendor-mark="glyph"
            className="flex size-3.5 items-center justify-center rounded-micro bg-[color:var(--color-vendor-plate)]"
          >
            <span
              aria-hidden
              className="size-2.5"
              style={{
                backgroundColor: client.brandInk ?? 'var(--color-vendor-mark-ink)',
                maskImage: `url("${client.icon}")`,
                WebkitMaskImage: `url("${client.icon}")`,
                maskSize: 'contain',
                WebkitMaskSize: 'contain',
                maskRepeat: 'no-repeat',
                WebkitMaskRepeat: 'no-repeat',
                maskPosition: 'center',
                WebkitMaskPosition: 'center',
              }}
            />
            <span className="sr-only">{AGENT_TOOL_LABELS[tool]}</span>
          </span>
        );
      })}
    </span>
  );
}
