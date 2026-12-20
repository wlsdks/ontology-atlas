import { fireEvent, render } from '@testing-library/react';
import { AnimatePresence, motion } from 'framer-motion';
import { act, useState } from 'react';
import { describe, expect, it } from 'vitest';

import { EXIT_TRANSITION } from './index';
import { useExitLockout } from './use-exit-lockout';

/** A leaving surface stops taking input from its first exit frame; `EXIT_TRANSITION` carries no `pointerEvents`. */

function Surface({ open }: { open: boolean }) {
  const { ref, onAnimationStart } = useExitLockout<HTMLDivElement>();
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          data-testid="surface"
          onAnimationStart={onAnimationStart}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: EXIT_TRANSITION }}
        />
      )}
    </AnimatePresence>
  );
}

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(false)}>
        close
      </button>
      <Surface open={open} />
    </>
  );
}

describe('useExitLockout', () => {
  it('sets pointerEvents: none on the ref node when the exit transition fires', async () => {
    const { getByText, getByTestId } = render(<Harness />);
    const element = getByTestId('surface') as HTMLDivElement;
    expect(element.style.pointerEvents).not.toBe('none');

    await act(async () => {
      getByText('close').click();
      // onAnimationStart is synchronous with the commit; one frame is flushed as a margin.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(element.style.pointerEvents).toBe('none');
  });

  it('restores the prior pointer policy when a retained exit reverses into entry', () => {
    function Reversible() {
      const { ref, onAnimationStart } = useExitLockout<HTMLDivElement>();
      return <>
        <div ref={ref} data-testid="reversible" style={{ pointerEvents: 'auto' }} />
        <button onClick={() => onAnimationStart({ opacity: 0, transition: EXIT_TRANSITION })}>leave</button>
        <button onClick={() => onAnimationStart({ opacity: 1 })}>return</button>
      </>;
    }
    const { getByTestId, getByText } = render(<Reversible />);
    const element = getByTestId('reversible');
    fireEvent.click(getByText('leave'));
    fireEvent.click(getByText('leave'));
    expect(element.style.pointerEvents).toBe('none');
    fireEvent.click(getByText('return'));
    expect(element.style.pointerEvents).toBe('auto');
  });
});
