import type { AcpPermissionRequest } from './permission-request';

const PLAIN_ARGUMENT = /^[\w@%+=:,./-]+$/;
/** Line breaks and tabs stay: they are part of how a script reads. */
const HIDDEN_CHARACTER = /(?![\n\t])[\p{Cc}\p{Cf}\u2028\u2029]/gu;

function quoted(argument: unknown): string {
  const text = typeof argument === 'string' ? argument : JSON.stringify(argument);
  return PLAIN_ARGUMENT.test(text) ? text : `'${text.replaceAll("'", String.raw`'\''`)}'`;
}

/** Spells out a character that would hide or reorder what the person reads. */
const visible = (text: string) =>
  text.replace(HIDDEN_CHARACTER, (character) => `\\u{${character.codePointAt(0)!.toString(16)}}`);

/**
 * The whole command a request carries, as the person reads it before allowing it; null without one.
 * An argument list is quoted, so where one argument ends stays visible.
 */
export function commandShownOf({ rawInput }: Pick<AcpPermissionRequest, 'rawInput'>): string | null {
  const { command } = rawInput;
  const text = Array.isArray(command) ? command.map(quoted).join(' ') : command;
  return typeof text === 'string' && text.trim() ? visible(text) : null;
}

/** Whether a request's title is the command itself, which some agents set in backticks. */
export function titleIsCommand(title: string, { rawInput }: Pick<AcpPermissionRequest, 'rawInput'>): boolean {
  const { command } = rawInput;
  const spoken = title.trim().replace(/^`+([\s\S]*?)`+$/, '$1').trim();
  const forms = Array.isArray(command) ? [command.join(' '), command.map(quoted).join(' ')] : [command];
  return forms.some((form) => typeof form === 'string' && form.trim() === spoken);
}
