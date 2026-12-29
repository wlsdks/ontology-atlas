import { getTauriInvoke, type TauriInvoke } from './tauri-vault-runtime';

/** An open question of the document. */
export interface AskedQuestion {
  /** The question's first line in the document. */
  line: number;
  /** The question alone, whatever answer stands beneath it. */
  statement: string;
}

/** Words of the document that end in a person's dated answer mark. */
export interface AnswerPassage {
  /** The passage's first line in the document. */
  line: number;
  /** The passage on one line as the document writes it, without the mark: it compares with other text of the document. */
  text: string;
  /** The characters of `text`, by place, that are no words of it, as the backslash that keeps a `*` a star. */
  marks: number[];
  /** `(a person's answer, YYYY-MM-DD)`, spelled as the request spells it. */
  stamp: string;
  /** The statement of the open question it stands beneath; `null` anywhere else in the document. */
  under: string | null;
}

/** The passage as it reads, from the place `from` of its text: what is shown, and compares with words a person typed. */
export function passageWords({ text, marks }: Pick<AnswerPassage, 'text' | 'marks'>, from = 0): string {
  const unread = new Set(marks);
  return text.split('').filter((_, at) => at >= from && !unread.has(at)).join('').trim();
}

/** What a document still asks and where it carries answers, each in line order. */
export interface DocumentAnswers {
  questions: AskedQuestion[];
  passages: AnswerPassage[];
}

/**
 * What the concept document `slug` still asks and which passages carry a dated answer, read now.
 * `null` outside the installed app, and for a document the folder does not list or cannot read.
 * `invoke` is the app's own unless a test hands in another.
 */
export async function readDocumentAnswers(rootPath: string, slug: string, invoke: TauriInvoke | null = getTauriInvoke()): Promise<DocumentAnswers | null> {
  if (!invoke) return null;
  return invoke<DocumentAnswers | null>('document_answers', { rootPath, slug });
}
