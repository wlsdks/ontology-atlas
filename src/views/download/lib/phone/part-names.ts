/** What a phone's Overview explains after the five steps, in the order a visitor is likely to ask for it. */
export const PARTS = ['tickets', 'git', 'wiki', 'harness', 'map', 'review', 'computer', 'menuBar'] as const;
export type PartId = (typeof PARTS)[number];

/** What the wide page calls the same thing, which gives a phone its name and the systems it runs on. */
export const IN_REST = { tickets: 'tickets', wiki: 'library', harness: 'architecture', review: 'changes', computer: 'thisComputer', menuBar: 'menuBar' } as const satisfies Partial<Record<PartId, string>>;

export const addressOf = (part: PartId): string => `feature-${part}`;
