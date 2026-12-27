let last = 0;

/**
 * The number of the next opening request, counted once for the whole app. A kept panel outlives the
 * screens that press its doors and knows a request only by this number: a screen counting from its
 * own state would reuse one, and the panel would take the new request for one it has sent.
 */
export function nextRequestNonce(): number {
  last += 1;
  return last;
}
