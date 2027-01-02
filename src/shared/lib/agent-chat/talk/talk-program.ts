import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';

/** The program of the person's that a conversation in a terminal runs. */
export type TalkProgramId = 'claude-code' | 'codex';

const NAMES: Readonly<Record<TalkProgramId, string>> = { 'claude-code': 'Claude Code', codex: 'Codex' };
export const nameOfProgram = (program: TalkProgramId): string => NAMES[program];

const STARTED_BY: Readonly<Record<(typeof AGENT_PROGRAMS)[number]['command'], TalkProgramId>> = { claude: 'claude-code', codex: 'codex' };
/** The program that `command` starts in a terminal. One that this build does not know opens no conversation, so nothing is said of it. */
export const programStartedBy = (command: string): TalkProgramId => (Object.hasOwn(STARTED_BY, command) ? STARTED_BY[command as keyof typeof STARTED_BY] : 'claude-code');

/** Words that are looked up by a code name Claude Code, which was the first to run so. */
export const wordsAbout = (program: TalkProgramId, words: string): string => words.replaceAll(NAMES['claude-code'], NAMES[program]);
