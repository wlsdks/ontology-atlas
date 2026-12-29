/** The words of a commit, with what it wrote between backticks in mono. */
export const Words = ({ text }: { text: string }) =>
  text.split(/(`[^`\n]+`)/).map((piece, at) => (at % 2 === 1 ? <code key={at} className="font-mono text-body">{piece.slice(1, -1)}</code> : piece));
