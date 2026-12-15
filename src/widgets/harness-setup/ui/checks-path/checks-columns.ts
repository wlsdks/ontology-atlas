// The Push stage's column tracks. Push times shares the command rows' first track, so its
// last-push column starts where `.githooks/pre-push` and each command start, at every width.

/** A Git hook or command row: its name, then what it runs. */
export const PAIR_COLUMNS = 'grid grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)] items-center gap-x-3';
/** Push times: name, last push, range as words, range as a mark. */
export const PUSH_TIMES_COLUMNS = 'grid grid-cols-[minmax(0,13.5rem)_minmax(0,17rem)_minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-x-3';
