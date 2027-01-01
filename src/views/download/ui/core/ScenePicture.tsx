import type { CSSProperties } from 'react';
import { scenePicture, type Form, type MeasuredScene, type PicturedId } from '../../lib/core/scenes';
import type { Box } from '../../lib/play/moments';
import styles from './core-parts.module.css';

const share = (part: number, whole: number) => `${(part / whole) * 100}%`;

/** A part of the app without what comes in, and over it each piece of the whole picture in its own place. */
export function ScenePicture({ scene, form, locale, measured: { size, ground, pieces } }: { scene: PicturedId; form: Form; locale: string; measured: MeasuredScene }) {
  const [width, height] = size;
  const done = scenePicture(scene, form, 'done', locale);
  const placed = ([x, y, across, down]: Box): CSSProperties => ({ left: share(x, width), top: share(y, height), width: share(across, width), height: share(down, height) });
  const shifted = ([x, y, across, down]: Box): CSSProperties => ({ left: share(-x, across), top: share(-y, down), width: share(width, across), height: share(height, down) });
  return (
    <div className={styles.sheet} style={{ background: ground }}>
      <div data-part="camera" className={styles.picture} style={{ aspectRatio: `${width} / ${height}` }}>
        <img src={scenePicture(scene, form, 'before', locale)} width={width} height={height} alt="" loading="lazy" decoding="async" />
        {Object.entries(pieces).map(([piece, box]) => (
          <div key={piece} data-piece={piece} className={styles.piece} style={placed(box)}>
            <img src={done} alt="" loading="lazy" decoding="async" style={shifted(box)} />
          </div>
        ))}
      </div>
      <i data-part="above" className={styles.above} style={{ color: ground }} />
      <i data-part="below" className={styles.below} style={{ color: ground }} />
    </div>
  );
}
