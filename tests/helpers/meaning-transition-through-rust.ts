import { askServeProgram } from '../../scripts/design/look/source-text-program.mjs';

/**
 * `invoke` for the meaning-transition record's commands, answered by the app's own Rust rules
 * (`site-data serve`). A command fails with its `<code>: <detail>` text, as the native bridge
 * rejects. Mock `@tauri-apps/api/core`'s `invoke` with it.
 */
export async function invokeMeaningTransitionThroughRust(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
  if (!command.startsWith('meaning_transition_')) throw new Error(`${command} is not a meaning-transition record command`);
  const answer = await askServeProgram({ command, ...args }) as { ok: unknown } | { error: string };
  if ('error' in answer) throw answer.error;
  return answer.ok;
}
