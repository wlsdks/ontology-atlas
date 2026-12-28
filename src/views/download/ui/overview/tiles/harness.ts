import { between, easeInOut, pressed, smooth } from '../../../lib/scene/easing';
import { element, say, show } from '../../opening/scenes/element';
import { icons } from '../scenes/shared/icons';
import { code } from '../scenes/shared/pieces';
import styles from './harness.module.css';
import { heading, panel, quiet, swap, swapAt, tile } from './tile-stage';

const ROW_HEIGHT = 36;

const FILES = [
  { path: 'CLAUDE.md', readBy: 'Claude Code' },
  { path: 'AGENTS.md', readBy: 'Codex' },
  { path: '.claude/rules/orders.md', readBy: 'Claude Code' },
  { path: '.codex/config.toml', readBy: 'Codex' },
  { path: '.claude/skills/release', readBy: 'Claude Code' },
  { path: '.agents/skills/refund', readBy: 'Codex' },
  { path: '.agents/skills/release', readBy: 'Codex' },
] as const;

/** Every agent's files, then only the ones Codex reads. */
export const harness = tile('harness', (text) => {
  const count = element('span', undefined);
  const all = element('b', undefined, text('all'));
  const codex = element('b', undefined, 'Codex');
  const tool = element('span', styles.tool, quiet(text('tool')), swap(all, codex), icons.down());
  const rows = FILES.map(({ path, readBy }) => element('div', styles.row, code(path), quiet(readBy)));
  const kept = FILES.filter(({ readBy }) => readBy === 'Codex');
  return {
    lasts: 2.2,
    content: [panel(heading(text('heading'), count, tool), element('div', styles.rows, ...rows))],
    draw(t) {
      swapAt(t, 0.7, all, codex);
      tool.style.transform = `scale(${pressed(between(t, 0.5, 0.75)).toFixed(4)})`;
      const gone = smooth(between(t, 0.85, 1.1));
      const closed = easeInOut(between(t, 1.05, 1.5));
      FILES.forEach((file, at) => {
        const row = rows[at]!;
        const to = kept.indexOf(file);
        if (to < 0) show(row, 1 - gone);
        else row.style.transform = `translateY(${(-(at - to) * ROW_HEIGHT * closed).toFixed(2)}px)`;
      });
      say(count, String(t < 0.95 ? FILES.length : kept.length));
    },
  };
});
