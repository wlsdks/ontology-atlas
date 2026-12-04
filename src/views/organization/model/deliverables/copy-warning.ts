/** Whether this app session has already said, at a customer document's copy, what a mark is not. */
let warned = false;

/** True the first time in the app session, false after: the copy says "read it before you send" once. */
export function takeCopyWarning(): boolean {
  if (warned) return false;
  warned = true;
  return true;
}
