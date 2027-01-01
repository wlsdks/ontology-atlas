/** A request the app wrote, as it was put in a message box; `detail` is the part the box folds away. */
export interface SeatedRequest {
  lead: string;
  detail: string | null;
  full: string;
  /** Nobody could answer it as it was put here, so it stays until it is sent or removed, whatever screen comes. */
  isKept?: boolean;
}

/** A request handed to a message box from outside, which takes it once by its `nonce`. */
export interface PreparedRequest {
  text: string;
  nonce: number;
  isKept?: boolean;
}

/** A message box: what it holds, the app's request in it, and the person's own words set aside for that. */
export interface MessageBox {
  draft: string;
  request: SeatedRequest | null;
  /** Never without a request: the words return as that is sent or removed. */
  aside: string;
  /** The words came back by themselves, and the person has not written in the box since. */
  isReturned: boolean;
}

export const EMPTY_BOX: MessageBox = { draft: '', request: null, aside: '', isReturned: false };

export const together = (...parts: string[]) => parts.filter((part) => part.trim() !== '').join('\n\n');

/**
 * What the person wrote into a request: their lines, less the line of the request they wrote on to. Once they
 * changed or took out a line of it, the text is theirs as it stands: the rest alone would say something else.
 */
function wordsAddedTo(lead: string, draft: string): string {
  const asked = lead.split('\n').map((line) => line.trim()).filter((line) => line !== '').sort((a, b) => b.length - a.length);
  const stands = (one: string, written: string) => written.startsWith(one) || written.endsWith(one);
  const lines = draft.split('\n').map((line) => line.trim());
  if (!asked.every((one) => lines.some((written) => stands(one, written)))) return draft.trim();
  const own = draft.split('\n').map((line) => {
    const written = line.trim();
    const from = asked.find((one) => stands(one, written));
    if (from === undefined) return line;
    return (written.startsWith(from) ? written.slice(from.length) : written.slice(0, -from.length)).trim();
  });
  return own.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The person's words in and beside the box. */
export function ownWords({ draft, request, aside }: MessageBox): string {
  return request ? together(aside, wordsAddedTo(request.lead, draft)) : draft;
}

/** What of the box outlives its screen: the person's words, and a request that is kept. */
export function outlivesScreen(box: MessageBox): MessageBox {
  return box.request?.isKept ? box : { ...EMPTY_BOX, draft: ownWords(box) };
}

/** Puts an app's request in the box and sets the person's own words aside; one already there stays as they left it. */
export function seatRequest(box: MessageBox, request: SeatedRequest): MessageBox {
  if (box.request?.full === request.full) return box;
  return { draft: request.lead, request, aside: box.draft === request.lead ? box.aside : ownWords(box), isReturned: false };
}

/** The box after its text changed. Once the request was sent or removed, the words set aside for it return. */
export function writeIn(box: MessageBox, draft: string): MessageBox {
  if (draft.trim() === '' && (box.request || box.aside)) return { ...EMPTY_BOX, draft: box.aside, isReturned: box.aside !== '' };
  return { ...box, draft, isReturned: false };
}

/** Puts back what was sent and did not go out, before what the person has written since. */
export function giveBack(box: MessageBox, lead: string, request: SeatedRequest | null): MessageBox {
  return { ...box, draft: together(lead, box.draft), request: box.request ?? request, isReturned: false };
}

/** Brings the words set aside back into the box, after the request, where the person writes on. */
export function takeWordsBack(box: MessageBox): MessageBox {
  return { ...box, draft: together(box.draft, box.aside), aside: '', isReturned: false };
}
