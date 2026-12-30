import { useState, type AnimationEvent } from 'react';
import styles from './play.module.css';

type Lines = readonly [string, string];
const Both = ({ lines }: { lines: Lines }) => lines.map((line, index) => <b key={index}>{line}{index === 0 ? ' ' : null}</b>);

/** The page's large words. New ones come as a light passes over the old ones and takes them away. */
export function Headline({ id, lines }: { id: string; lines: Lines }) {
  const text = lines.join('\n');
  const [told, setTold] = useState<{ text: string; lines: Lines; before: Lines | null; turn: number }>({ text, lines, before: null, turn: 0 });
  if (told.text !== text) setTold({ text, lines, before: told.lines, turn: told.turn + 1 });
  // The new second line ends last.
  const settle = ({ target, currentTarget }: AnimationEvent<HTMLSpanElement>) => {
    if (target === currentTarget.lastElementChild) setTold((now) => ({ ...now, before: null }));
  };
  return (
    <h1 id={id} className={styles.headline}>
      {told.before ? (
        <span key={`${told.turn}-before`} aria-hidden className={styles.goes}>
          <Both lines={told.before} />
        </span>
      ) : null}
      <span key={told.turn} className={told.before ? styles.comes : undefined} onAnimationEnd={settle}>
        <Both lines={told.lines} />
      </span>
    </h1>
  );
}
