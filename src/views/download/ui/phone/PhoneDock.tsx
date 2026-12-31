import type { ReactNode } from 'react';
import { SendToComputer } from './SendToComputer';
import styles from './phone-dock.module.css';

/**
 * A phone's one button, under the thumb the whole way down the page. A phone or tablet sends the page
 * to a computer; a computer whose window is as narrow gets its own file (`children`). The served page
 * holds both, and the mark the head's script sets says which one stands, before the first paint.
 */
export function PhoneDock({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className={styles.dock}>
      <div data-for="handheld">
        <SendToComputer testId={`${testId}-send`} />
      </div>
      <div data-for="computer">{children}</div>
    </div>
  );
}
