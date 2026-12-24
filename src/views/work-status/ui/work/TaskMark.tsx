import type { SessionHue } from '../../model/monitor-view';
import { sessionColour } from '../bar/session-colour';

const POINTS = [0, 60, 120, 180, 240, 300];

/** A task: one agent and what it reaches, in the task's colour wherever the task is named. */
export function TaskMark({ hue }: { hue: SessionHue }) {
  return (
    <svg aria-hidden width="20" height="20" viewBox="0 0 20 20" className="flex-none" style={{ color: sessionColour(hue) }}>
      {POINTS.map((angle) => (
        <g key={angle} transform={`rotate(${angle} 10 10)`}>
          <path d="M10 7V2.5" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="10" cy="2" r="1.6" fill="currentColor" />
        </g>
      ))}
      <circle cx="10" cy="10" r="3.6" fill="currentColor" />
    </svg>
  );
}
