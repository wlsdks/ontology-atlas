/** Marks that turn the text around them or show nothing, so a name could read as another one. */
const HIDDEN = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]/gu;

/** A folder's name as a list shows it: each such mark is a box, and a Korean name is whole syllables. */
export const shownName = (name: string): string => name.normalize('NFC').replace(HIDDEN, '▯');
