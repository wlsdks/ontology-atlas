import type { AgentState } from "../../lib/agents-on-branches";

const MARK = { "aria-hidden": true, width: 16, height: 16, viewBox: "0 0 16 16" } as const;

/** Where the person stands. */
export function HereMark() {
  return (
    <svg {...MARK} className="text-[color:var(--color-indigo-accent)]">
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="8" cy="8" r="2.75" fill="currentColor" />
    </svg>
  );
}

/** What an agent does on a branch, by its shape: colour never says alone that it waits. */
export function AgentMark({ state }: { state: AgentState }) {
  if (state === "waiting")
    return (
      <svg {...MARK} className="text-[color:var(--color-status-warning)]">
        <path d="M8 2.5 13.5 8 8 13.5 2.5 8z" fill="currentColor" />
      </svg>
    );
  return (
    <svg {...MARK} className="text-[color:var(--color-text-primary)]">
      {state === "working" ? <circle cx="8" cy="8" r="7" fill="currentColor" opacity="0.2" /> : null}
      <circle cx="8" cy="8" r={state === "working" ? 3.25 : 2.5} fill={state === "working" ? "currentColor" : "none"} stroke={state === "working" ? "none" : "currentColor"} strokeWidth="1.5" />
    </svg>
  );
}
