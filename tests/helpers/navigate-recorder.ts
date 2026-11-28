import { textOfAddress, type AppAddress } from '@/shared/lib/navigation/app-address';

type Record = (text: string) => unknown;

/**
 * A `useNavigate()` result for a component test that renders no router: each move is recorded as its
 * address in text without the language (`textOfAddress`), on `push`, or on `replace` when the move
 * replaces the entry. A test reads which screen and query a move opens.
 */
export function navigateRecorder({ push, replace }: { push?: Record; replace?: Record }) {
  return (options: AppAddress & { replace?: boolean }) => {
    const text = textOfAddress(options);
    (options.replace ? replace : push)?.(text);
    return Promise.resolve();
  };
}
