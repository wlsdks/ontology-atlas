import { nameOfProgram, type TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

/** The marks of the agents whose chats stand in one list; `null` where all are of one. */
export type AgentMarks = ReadonlyMap<TalkProgramId | null, string | null> | null;

/** Whose chat a row is, read out by name. */
export function ChatAgentMark({ marks, program }: { marks: AgentMarks; program: TalkProgramId | undefined }) {
  if (marks === null || program === undefined) return null;
  return (
    <span className="flex shrink-0">
      <MakerMark src={marks.get(program) ?? null} size="cell" />
      <span className="sr-only">{nameOfProgram(program)}</span>
    </span>
  );
}
