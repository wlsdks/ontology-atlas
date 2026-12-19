import { NOTES_PER_QUESTION_MAX } from './validation-protocol';

/**
 * The answers about every one of `slugs`, in their order, asked at most `NOTES_PER_QUESTION_MAX` at a
 * time and one part after another, so one long list holds one thread and other questions pass it.
 */
export async function askInParts<Answer>(
  slugs: readonly string[],
  ask: (part: string[]) => Promise<readonly Answer[]>,
): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (let at = 0; at < slugs.length; at += NOTES_PER_QUESTION_MAX) {
    answers.push(...(await ask(slugs.slice(at, at + NOTES_PER_QUESTION_MAX))));
  }
  return answers;
}
