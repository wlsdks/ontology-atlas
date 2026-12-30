import styles from './play.module.css';

/** The compass needle of Atlas's own mark: it points at what there is to press. */
export function Needle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" aria-hidden className={className ?? styles.needle}>
      <path d="M3 3 18.9 10.6 25 25 10.6 18.9Z" className={styles.needleFar} />
      <path d="M3 3 18.9 10.6 10.6 18.9Z" className={styles.needleNear} />
    </svg>
  );
}
