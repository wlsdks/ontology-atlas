const REPOSITORY_X = 10;
const TASK_X = 30;
/** The middle of a step's label, from the step's top. */
const LABEL_Y = 28;
const DOT_RADIUS = 4;

const TASK_PATH = `M ${REPOSITORY_X} ${LABEL_Y} C ${REPOSITORY_X} ${LABEL_Y + 22}, ${TASK_X} ${LABEL_Y + 14}, ${TASK_X} ${LABEL_Y + 40}`;

/** One step's piece of the drawing: the repository's line runs on, and the task's leaves it, passes the prefix and ends at its folder. */
export function NewTaskRail({ at }: { at: 'start' | 'middle' | 'end' }) {
  const taskLine = { start: ['68', '100%'], middle: ['0', '100%'], end: ['0', String(LABEL_Y)] }[at];
  return (
    <svg aria-hidden className="absolute inset-y-0 left-3 h-full w-11" fill="none" strokeWidth={1.5}>
      <line x1={REPOSITORY_X} x2={REPOSITORY_X} y1="0" y2="100%" className="stroke-[color:var(--color-text-quaternary)]" />
      <g className="stroke-[color:var(--color-text-primary)]">
        {at === 'start' ? <path d={TASK_PATH} /> : null}
        <line x1={TASK_X} x2={TASK_X} y1={taskLine[0]} y2={taskLine[1]} />
      </g>
      {at === 'start' ? (
        <circle cx={REPOSITORY_X} cy={LABEL_Y} r={DOT_RADIUS} className="fill-[color:var(--color-text-quaternary)]" />
      ) : (
        <circle cx={TASK_X} cy={LABEL_Y} r={DOT_RADIUS} className="fill-[color:var(--color-text-primary)]" />
      )}
    </svg>
  );
}
