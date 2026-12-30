export const clock = (atMs: number): string => new Date(atMs).toTimeString().slice(0, 8);
export const clockMinute = (atMs: number): string => clock(atMs).slice(0, 5);
