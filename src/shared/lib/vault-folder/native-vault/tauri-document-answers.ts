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
  /** The passage on one line, without the mark. */
  text: string;
  /** `(a person's answer, YYYY-MM-DD)`, spelled as the request spells it. */
  stamp: string;
  /** The statement of the open question it stands beneath; `null` anywhere else in the document. */
  under: string | null;
}

/** One dated answer of the folder's concept documents, with what the map calls its document. */
export interface SettledAnswer extends Pick<AnswerPassage, 'line' | 'text' | 'stamp'> {
  slug: string;
  /** `YYYY-MM-DD`. */
  date: string;
  name: string | null;
  domain: string | null;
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

/** The newest answers the folder's concept documents hold, none beneath a question still asked; none outside the installed app. */
export async function readSettledAnswers(rootPath: string, locale: string): Promise<SettledAnswer[]> {
  const invoke = getTauriInvoke();
  return invoke ? invoke<SettledAnswer[]>('settled_answers', { rootPath, locale }) : [];
}
