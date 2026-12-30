/** The task as the app shows it, from its first line to its end. */
export const TASK = ['begins', 'searches', 'edits', 'report'] as const;
/** Where the terminal's lines stand in the pictures; `task-pictures.test.ts` reads them again from the pictures. */
export const TERMINAL = {
  wide: { box: [372, 75, 738, 660], line: 20 },
  phone: { box: [12, 20, 334, 420], line: 20 },
} as const;
/** The first new line of each picture, as it stands in the one before, and how many lines the text moves up. */
export const WRITES = {
  ko: { wide: [{ from: 155, scrolls: 0 }, { from: 295, scrolls: 0 }, { from: 415, scrolls: 4 }], phone: [{ from: 60, scrolls: 0 }, { from: 260, scrolls: 2 }] },
  en: { wide: [{ from: 155, scrolls: 0 }, { from: 295, scrolls: 0 }, { from: 415, scrolls: 3 }], phone: [{ from: 80, scrolls: 0 }, { from: 280, scrolls: 3 }] },
} as const;
