import type { AuthRepair } from '@/features/acp-session';
import type { SignInHolder } from '@/features/acp-doctor';

interface TroubleOnCard {
  trouble: { kind: string } | null;
  canChooseAnotherTool: boolean;
  authTool: AuthRepair['tool'];
  /** Whose Claude sign-in it is; null until the app has said. */
  signInHolder: SignInHolder | null;
  /** The last Try again ended in this same trouble. */
  failedAgain: boolean;
  /** The agent had answered part of the request or used a tool. */
  begun: boolean;
}

const CLAUDE_HINT_KEY: Readonly<Record<SignInHolder, string>> = {
  atlas: 'trouble.auth.hintApp',
  computer: 'trouble.auth.hint',
};

/** Troubles whose own hint says whether New chat is the way. */
const SAYS_THE_WAY_ON: ReadonlySet<string> = new Set(['mode', 'modeInNewChat', 'keptAllows']);

export function troubleTitleKeyOf({ trouble, authTool }: Pick<TroubleOnCard, 'trouble' | 'authTool'>): string {
  if (trouble?.kind === 'auth' && authTool === 'claude') return 'trouble.auth.titleClaude';
  return `trouble.${trouble?.kind ?? 'unknown'}.title`;
}

/**
 * The hint's sentences in order. A usage limit never names New chat: another conversation meets the same
 * limit.
 */
export function troubleHintKeysOf({
  trouble, canChooseAnotherTool, authTool, signInHolder, failedAgain, begun,
}: TroubleOnCard): string[] {
  const kind = trouble?.kind ?? 'unknown';
  if (kind === 'limit') return [canChooseAnotherTool ? 'trouble.limit.hint' : 'trouble.limit.hintOnlyTool'];
  if (kind === 'auth' && authTool === 'claude') {
    const kept = failedAgain ? 'trouble.auth.keptAgain' : 'trouble.auth.kept';
    return [signInHolder ? CLAUDE_HINT_KEY[signInHolder] : 'trouble.auth.hint', kept];
  }
  const own = kind !== 'auth' ? `trouble.${kind}.hint` : authTool === 'codex' ? 'trouble.auth.hintCodex' : 'trouble.auth.hintOther';
  return [
    own,
    ...(kind === 'exited' && begun ? ['trouble.exited.kept'] : []),
    ...(failedAgain && !SAYS_THE_WAY_ON.has(kind) ? ['trouble.again'] : []),
  ];
}
