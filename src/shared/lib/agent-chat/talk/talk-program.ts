/** The program of the person's that a conversation in a terminal runs. */
export type TalkProgramId = 'claude-code' | 'codex';

const NAMES: Readonly<Record<TalkProgramId, string>> = { 'claude-code': 'Claude Code', codex: 'Codex' };
export const nameOfProgram = (program: TalkProgramId): string => NAMES[program];

/** Words that are looked up by a code name Claude Code, which was the first to run so. */
export const wordsAbout = (program: TalkProgramId, words: string): string => words.replaceAll(NAMES['claude-code'], NAMES[program]);
