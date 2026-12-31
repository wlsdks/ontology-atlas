import type { Ref } from 'react';
import { useLocale } from 'use-intl';
import { pictureFile } from '../../lib/play/pictures';
import styles from './computer.module.css';

/** How far a computer has come: 0 to 1 each. */
export interface ComputerPose {
  seen: number;
  /** What is left of its way up. */
  rises: number;
  opened: number;
  dark: number;
}

export function poseComputer(computer: HTMLElement, { seen, rises, opened, dark }: ComputerPose): void {
  computer.style.opacity = String(seen);
  computer.style.transform = `translateY(${rises * 60}px)`;
  computer.style.setProperty('--lid', `${-88 * (1 - opened)}deg`);
  computer.style.setProperty('--dark', String(dark));
}

/** A drawn laptop with the app's own window on it, where a phone's stories end. */
export function Computer({ ref, className }: { ref: Ref<HTMLDivElement>; className?: string }) {
  const locale = useLocale();
  return (
    <div ref={ref} aria-hidden className={`${styles.computer} ${className ?? ''}`}>
      <div className={styles.lid}>
        <img src={pictureFile('wide-report', locale)} width={1488} height={800} alt="" loading="lazy" decoding="async" />
      </div>
      <div className={styles.base} />
    </div>
  );
}
