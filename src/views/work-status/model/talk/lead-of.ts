/** A sentence this wide or wider says more than that the work is done; one in letters that stand two wide says it in fewer. */
const NARROWEST = 60;
const NARROWEST_WIDE_LETTERS = 44;
/** Two lines. */
const WIDEST = 160;

const BEGINS_A_BLOCK = /^(?: {4}|\t|\s*(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||```|~~~|!\[|<))/;
const IS_AN_UNDERLINE = /^\s*(?:=+|-+|[\s|:-]*\|[\s|:-]*)$/;
/** Joined, the lines would lose it. */
const BREAKS_THE_LINE = /(?: {2}|\\)\n/;
const ENDS_A_SENTENCE = /[.!?。！？]$/;
const STANDS_TWO_WIDE = /[\u1100-\u11ff\u2e80-\ud7af\uf900-\ufaff\uff00-\uff60]/;
const IS_IN_WIDE_LETTERS = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/;

const sentences = new Intl.Segmenter('ko', { granularity: 'sentence' });
const widthOf = (sentence: string): number => [...sentence.replace(/`|\*\*/g, '')].reduce((sum, letter) => sum + (STANDS_TWO_WIDE.test(letter) ? 2 : 1), 0);
const countOf = (text: string, mark: string): number => text.split(mark).length - 1;
/** A mark that opens in the sentence and closes after it would break where the two part. */
const isCutInAMark = (sentence: string): boolean => ['`', '*', '**'].some((mark) => countOf(sentence, mark) % 2 === 1) || countOf(sentence, '[') !== countOf(sentence, ']');

/** The first sentence of an answer, where it says by itself what came of the work, and all that stands after it. */
export function leadOf(markdown: string): { lead: string; rest: string } | null {
  const text = markdown.replace(/^(?:[ \t]*\n)+/, '');
  const end = /\n[ \t]*\n/.exec(text)?.index ?? text.length;
  const block = text.slice(0, end);
  const isMoreThanProse = (said: string) => BEGINS_A_BLOCK.test(said) || IS_AN_UNDERLINE.test(said);
  if (block.split('\n').some(isMoreThanProse) || BREAKS_THE_LINE.test(block)) return null;
  const line = block.trim().replace(/\s*\n\s*/g, ' ');
  const lead = [...sentences.segment(line)][0]?.segment.trim() ?? '';
  const width = widthOf(lead);
  if (!ENDS_A_SENTENCE.test(lead) || isCutInAMark(lead) || width > WIDEST || width < (IS_IN_WIDE_LETTERS.test(lead) ? NARROWEST_WIDE_LETTERS : NARROWEST)) return null;
  const sameParagraph = line.slice(lead.length).trim();
  if (BEGINS_A_BLOCK.test(sameParagraph)) return null;
  return { lead, rest: [sameParagraph, text.slice(end).trim()].filter(Boolean).join('\n\n') };
}
