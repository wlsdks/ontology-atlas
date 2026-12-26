/** Line breaks and tabs stay: they are part of how a script reads. The listed letters draw as nothing. */
const HIDDEN_CHARACTER = /(?![\n\t])[\p{Cc}\p{Cf}\u2028\u2029\u034F\u115F\u1160\u2800\u3164\uFFA0]/gu;

/** Spells out a character that would hide or reorder what the person reads. */
export const spelledOut = (text: string): string =>
  text.replace(HIDDEN_CHARACTER, (character) => `\\u{${character.codePointAt(0)!.toString(16)}}`);

/** Joins the parts of one emoji, as of a family, and hides nothing. */
const EMOJI_JOINER = /(?<=\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]?)\u200D(?=\p{Extended_Pictographic})/gu;

/** As {@link spelledOut} for prose, where an emoji of several parts stays one. */
export const spelledOutInProse = (text: string): string => text.split(EMOJI_JOINER).map(spelledOut).join('\u200D');
