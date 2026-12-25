/** `make`, whose last value stands while its arguments are the same: a part that did not change draws nothing anew. */
export function latest<Args extends readonly unknown[], Made>(make: (...args: Args) => Made): (...args: Args) => Made {
  let kept: { args: Args; made: Made } | null = null;
  return (...args) => {
    if (kept === null || args.some((arg, at) => arg !== kept?.args[at])) kept = { args, made: make(...args) };
    return kept.made;
  };
}
