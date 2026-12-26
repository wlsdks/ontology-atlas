const LIST_NUMBER = /^[\s>]*(?:[-*+]\s+)*\d{1,9}[.)](?=\s)/gm;
const TASK_MARK = /^([\s>]*(?:[-*+]|\d{1,9}[.)])\s+)\[[xX ]\](?=\s)/gm;
/** One plain word after a fence says the language, which only colours the lines. */
const FENCE_LANGUAGE = /^([\s>]*(?:`{3,}|~{3,}))[A-Za-z0-9]{1,12}[ \t]*$/gm;
const NO_LETTER = /[^\p{L}\p{N}]/gu;

/** The letters and digits of `text` in their order. */
const lettersOf = (text: string): string => text.replace(NO_LETTER, '');

/**
 * Whether `drawn`, the text of a plan as the page draws its Markdown, holds every letter of its source in
 * order. Markdown can say nothing of a part, such as a definition nobody refers to or a cell too many, and a
 * plan is allowed only as a whole. What a list draws by itself is left out of the source.
 */
export const drawsWhole = (source: string, drawn: string): boolean =>
  lettersOf(source.replace(TASK_MARK, '$1').replace(LIST_NUMBER, '').replace(FENCE_LANGUAGE, '$1')) === lettersOf(drawn);
