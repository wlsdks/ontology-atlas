import { MarkedWords } from "../MarkedWords";

/** Under the heading of a text in conflict: what to do in the editor. A saved file turns by itself. */
export function HowToResolve() {
  return (
    <div data-testid="git-how-to-resolve" className="pt-2.5 pr-(--git-edge) pb-3 pl-(--name-edge)">
      <p className="max-w-(--git-measure) text-body text-[color:var(--color-text-secondary)]">
        <MarkedWords says="merge.howToResolve" />
      </p>
    </div>
  );
}
