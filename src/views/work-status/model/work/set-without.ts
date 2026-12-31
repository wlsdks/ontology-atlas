/** The very same set where `gone` was not in it, so nobody is told of a change. */
export const without = (from: ReadonlySet<string>, gone: string): ReadonlySet<string> => (from.has(gone) ? new Set([...from].filter((id) => id !== gone)) : from);
