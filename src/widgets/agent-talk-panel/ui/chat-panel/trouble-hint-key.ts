import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

interface TroubleOnCard {
  trouble: { kind: string } | null;
  canChooseAnotherTool: boolean;
  program: TalkProgramId;
  /** The last Try again ended in this same trouble. */
  failedAgain: boolean;
  /** What was sent last stands in the box again. */
  areWordsBack: boolean;
  /** The agent had answered part of the request or used a tool. */
  begun: boolean;
}

/** Troubles whose own hint says whether New chat is the way. */
const SAYS_THE_WAY_ON: ReadonlySet<string> = new Set(['auth', 'folderLeft', 'talkLost']);

export function troubleTitleKeyOf({ trouble, program }: Pick<TroubleOnCard, 'trouble' | 'program'>): string {
  if (trouble?.kind === 'auth' && program === 'claude-code') return 'trouble.auth.titleClaude';
  return `trouble.${trouble?.kind ?? 'unknown'}.title`;
}

/**
 * The hint's sentences in order. A usage limit never names New chat: another conversation meets the same
 * limit.
 */
export function troubleHintKeysOf({
  trouble, canChooseAnotherTool, program, failedAgain, begun, areWordsBack,
}: TroubleOnCard): string[] {
  const kind = trouble?.kind ?? 'unknown';
  if (kind === 'limit') return [canChooseAnotherTool ? 'trouble.limit.hint' : 'trouble.limit.hintOnlyTool'];
  // Why it did not open has a sentence of its own.
  if (kind === 'talkOpen' || kind === 'talkGone' || kind === 'talkElsewhere') return [...(areWordsBack ? ['trouble.wordsBack'] : []), ...(kind === 'talkOpen' ? [] : [`trouble.${kind}.hint`])];
  return [
    kind === 'auth' && program === 'codex' ? 'trouble.auth.hintCodex' : `trouble.${kind}.hint`,
    ...(kind === 'exited' && begun ? ['trouble.exited.kept'] : []),
    ...(failedAgain && !SAYS_THE_WAY_ON.has(kind) ? ['trouble.again'] : []),
  ];
}
