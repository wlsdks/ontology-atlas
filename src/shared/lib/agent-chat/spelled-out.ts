/**
 * Line breaks and tabs stay: they are part of how a script reads. The listed letters draw as nothing, more than
 * four marks on one letter are drawn over the lines beside it, and a variation selector tells only an emoji from a sign.
 */
const HIDDEN = String.raw`(?![\n\t])[\p{Cc}\p{Cf}\u2028\u2029\u034F\u115F\u1160\u2800\u3164\uFFA0]|(?<=\p{M}{4})\p{M}|(?!(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}#*0-9])\uFE0F|(?<=\p{Extended_Pictographic})\uFE0E)\p{Variation_Selector}`;
const HIDDEN_IN_PROSE = new RegExp(HIDDEN, 'gu');
/** In a command a space that is no plain one is another letter, however it looks. */
const HIDDEN_CHARACTER = new RegExp(String.raw`${HIDDEN}|(?! )\p{Zs}`, 'gu');

const asNumber = (character: string) => `\\u{${character.codePointAt(0)!.toString(16)}}`;

/** Spells out a character that would hide, reorder or change what the person reads. */
export const spelledOut = (text: string): string => text.replace(HIDDEN_CHARACTER, asNumber);

/** Joins the parts of one emoji, as of a family, and hides nothing. */
const EMOJI_JOINER = /(?<=\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]?)\u200D(?=\p{Extended_Pictographic})/gu;

/** As {@link spelledOut} for prose, where an emoji of several parts stays one and a wide or fixed space is one of the language. */
export const spelledOutInProse = (text: string): string => text.split(EMOJI_JOINER).map((part) => part.replace(HIDDEN_IN_PROSE, asNumber)).join('\u200D');
