import type { CSSProperties } from 'react';
import { PANEL, panelStage } from '../../lib/core/menu-bar';
import { scenePicture, type Form } from '../../lib/core/scenes';
import { pictureLocale } from '../../lib/play/places';
import styles from './core-parts.module.css';

/** The Mac's menu bar, drawn, with Atlas's own mark in it, and under it pictures of the app's window, which closes, and of the panel the mark opens. */
export function MenuBarPicture({ form, locale }: { form: Form; locale: string }) {
  const { size: [width, height], panel: [x, y] } = panelStage(form);
  const [across, down] = PANEL.size;
  const picture = (moment: 'asks' | 'allowed') => `/gateway/core/panel-${moment}.${pictureLocale(locale)}.webp`;
  const inPanel = ([left, top, wide, high]: readonly [number, number, number, number]): CSSProperties => ({ left: `${(left / across) * 100}%`, top: `${(top / down) * 100}%`, width: `${(wide / across) * 100}%`, height: `${(high / down) * 100}%` });
  const shifted = ([left, top, wide, high]: readonly [number, number, number, number]): CSSProperties => ({ left: `${(-left / wide) * 100}%`, top: `${(-top / high) * 100}%`, width: `${(across / wide) * 100}%`, height: `${(down / high) * 100}%` });
  return (
    <div className={styles.desk}>
      <div data-part="camera" className={styles.deskIn} style={{ aspectRatio: `${width} / ${height}`, '--across': width } as CSSProperties}>
        <div data-part="app-window" className={styles.appWindow}>
          <span>
            <i />
            <i />
            <i />
          </span>
          <img src={scenePicture('tickets', form, 'done', locale)} alt="" loading="lazy" decoding="async" />
        </div>
        <div data-part="panel" className={styles.panel} style={{ left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%`, width: `${(across / width) * 100}%` }}>
          <img src={picture('asks')} width={across} height={down} alt="" loading="lazy" decoding="async" />
          <b data-part="pressed" className={styles.pressed} style={inPanel(PANEL.allow)} />
          {(['answer', 'works'] as const).map((piece) => (
            <div key={piece} data-piece={piece} className={styles.piece} style={inPanel(PANEL[piece])}>
              <img src={picture('allowed')} alt="" loading="lazy" decoding="async" style={shifted(PANEL[piece])} />
            </div>
          ))}
        </div>
        <div className={styles.bar}>
          <i data-part="mark-works" className={styles.mark} style={{ '--mark': 'url(/gateway/core/mark-working.png)' } as CSSProperties} />
          <i data-part="mark-asks" className={styles.mark} style={{ '--mark': 'url(/gateway/core/mark-needs-you.png)' } as CSSProperties} />
        </div>
        <div data-part="pointer" className={styles.pointer}>
          <svg viewBox="0 0 17 25">
            <path d="M1 1v19.5l4.6-4.3 3 7 3.2-1.4-3-6.8h6.3Z" />
          </svg>
        </div>
      </div>
      <i data-part="below" className={styles.below} />
    </div>
  );
}
