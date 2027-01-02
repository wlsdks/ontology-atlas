import type { AskedOnScreen } from '../../../model/while-closed/asked-on-screen';
import { plain } from '../came/SaidText';

/** The last rows of an agent's screen, and in a box of their own those that say what it asks for. */
export function ScreenAsks({ screen: { said, asked } }: { screen: AskedOnScreen }) {
  return (
    <div data-testid="while-closed-screen" className="grid gap-4 font-terminal text-terminal leading-terminal text-(--terminal-white) [font-variant-ligatures:none]">
      {said.length > 0 ? <pre className="overflow-hidden whitespace-pre font-[inherit]">{plain(said.join('\n'))}</pre> : null}
      {asked.length > 0 ? <pre className="overflow-hidden whitespace-pre-wrap rounded-chip bg-[color:var(--color-overlay-2)] px-5 py-3.5 font-[inherit] text-(--terminal-foreground) wrap-anywhere">{plain(asked.join('\n'))}</pre> : null}
    </div>
  );
}
