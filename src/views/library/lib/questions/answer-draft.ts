import type { AnswerPageResult, AnswerRefreshSnapshot } from '@/features/library';
import { readNoteTexts, type NoteText } from '@/shared/lib/vault-folder/native-vault/tauri-note-texts';
import { firstSentence } from '@/shared/lib/agent-chat/first-sentence';

/** A new answer beside the saved one it may take the place of, held in memory until the person chooses. */
export interface AnswerDraft {
  snapshot: AnswerRefreshSnapshot;
  page: AnswerPageResult;
  frontmatter: NoteText['frontmatter'];
  /** Each answer's first sentence with its citations; `null` when the two say the same. */
  sentences: { before: string; after: string } | null;
  /** The draft as it is read under the band: without the first sentence, which the band has said. */
  reading: string;
}

const CITATION = /\s*\[\[[^\]]+\]\]/g;
/** The words alone: a citation that moved a line is no new sentence. */
const words = (sentence: string) => sentence.replace(CITATION, '').replace(/\s+/g, ' ').trim();

/** `text` without `sentence`, and without the list mark or the heading it leaves empty. */
export function withoutFirstSentence(text: string, sentence: string): string {
  const at = sentence === '' ? -1 : text.indexOf(sentence);
  if (at < 0) return text;
  const before = text.slice(0, at).replace(/(^|\n)[ \t]*(?:[-*+]|\d+[.)])[ \t]+$/, '$1');
  const after = text.slice(at + sentence.length).replace(/^[ \t]+/, '');
  const startsSection = /^\s*(?:#{1,6}\s|$)/.test(after);
  return `${startsSection ? before.replace(/(^|\n)#{1,6}[^\n]*\n\s*$/, '$1') : before}${after}`;
}

export async function answerDraft(snapshot: AnswerRefreshSnapshot, page: AnswerPageResult): Promise<AnswerDraft> {
  const [before, after] = await readNoteTexts([snapshot.previousText, page.text]) as [NoteText, NoteText];
  const sentences = { before: firstSentence(before.body), after: firstSentence(after.body) };
  const isSame = words(sentences.before) === words(sentences.after);
  return {
    snapshot,
    page,
    frontmatter: after.frontmatter,
    sentences: isSame ? null : sentences,
    reading: isSame ? page.text : withoutFirstSentence(page.text, sentences.after),
  };
}
