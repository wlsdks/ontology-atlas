/** A mocked read that gives no answer for `ms` and is then refused as the app refuses a late one. */
export const lateAfter = (ms: number) => () => new Promise<never>((_, reject) => {
  setTimeout(() => reject('deadline-passed'), ms);
});
