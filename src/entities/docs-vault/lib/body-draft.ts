import type { EditorDraft } from './editor-draft';
import { inLineFeeds } from './editor-text';

/**
 * Words written into a document's body alone. They are stored as the whole file they would make, the
 * draft Documents keeps, so either screen offers what the other one left.
 */
export interface BodyDraft {
  text: string;
  /** The file's body the words were written over. */
  startedFrom: string;
  /** Other words of the person's, put aside while they read the file's; null when none are. */
  aside: string | null;
}

/** A note's text in line feeds, as the field its body is written in holds it. */
export interface DocumentText {
  raw: string;
  /** The body as Rust reads it out of `raw`, trimmed. */
  body: string;
}

/** What stands above the body, or null when `body` is not the end of `raw`. */
function headOf({ raw, body }: DocumentText): string | null {
  const text = raw.trimEnd();
  return text.endsWith(body) ? text.slice(0, text.length - body.length) : null;
}

/** The whole-file draft these words make of `document`; null when the body cannot be told from its head. */
export function storedDraftOf(document: DocumentText, words: BodyDraft): Pick<EditorDraft, 'content' | 'diskContent' | 'aside'> | null {
  const head = headOf(document);
  if (head === null) return null;
  const withBody = (body: string) => {
    if (body === document.body) return document.raw;
    return `${document.body === '' ? `${head.trimEnd()}\n\n` : head}${body}\n`;
  };
  return {
    content: withBody(words.text),
    diskContent: withBody(words.startedFrom),
    ...(words.aside === null ? {} : { aside: [withBody(words.aside)] }),
  };
}

/** The texts of a stored draft in line feeds, the file it was made from first, to be read as notes. */
function textsOf(draft: EditorDraft): string[] {
  const [content, diskContent] = [draft.content, draft.diskContent].map(inLineFeeds) as [string, string];
  const aside = (draft.aside ?? []).map(inLineFeeds);
  const [first, ...rest] = aside;
  // Untouched content is the file's own: the words are the ones put aside.
  const words = first !== undefined && content === diskContent ? [first, ...rest] : [content, ...aside];
  return [diskContent, ...words];
}

/**
 * A stored draft as words in the body, or null when it holds more than that: a changed head, or more
 * texts than a body editor can hand back. `bodiesOf` reads each text's body.
 */
export async function bodyDraftOf(draft: EditorDraft, bodiesOf: (texts: readonly string[]) => Promise<string[]>): Promise<BodyDraft | null> {
  const texts = textsOf(draft);
  if (texts.length > 3) return null;
  const bodies = await bodiesOf(texts);
  const heads = texts.map((raw, index) => headOf({ raw, body: bodies[index]! })?.trimEnd());
  if (heads.some((head) => head === undefined || head !== heads[0])) return null;
  return { startedFrom: bodies[0]!, text: bodies[1]!, aside: bodies[2] ?? null };
}
