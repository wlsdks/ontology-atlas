/** Why a press on the hand did not go through. */
export function HandFailure({ sentence }: { sentence: string | null }) {
  if (sentence === null) return null;
  return <p role="alert" data-testid="mac-hand-failure" className="break-keep text-label leading-label text-[color:var(--color-danger-text)]">{sentence}</p>;
}
