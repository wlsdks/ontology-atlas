import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StateDot, type StateTone } from './state-dot';

afterEach(cleanup);

describe('StateDot', () => {
  it('says the state in words beside a dot, and colours only watch and act', () => {
    const tones: StateTone[] = ['fine', 'live', 'watch', 'act'];
    const drawn = tones.map(tone => {
      const { container, unmount } = render(<StateDot tone={tone}>Busy</StateDot>);
      const root = container.firstElementChild!;
      const dot = root.firstElementChild!;
      const result = { word: root.textContent, root: root.className, dot: dot.className, hidden: dot.getAttribute('aria-hidden') };
      unmount();
      return result;
    });
    expect(drawn.every(each => each.word === 'Busy' && each.hidden === 'true')).toBe(true);
    expect(drawn[0].dot).toContain('border-[color:var(--color-text-tertiary)]');
    expect(drawn[2].root).toContain('text-[color:var(--color-status-warning)]');
    expect(drawn[3].root).toContain('text-[color:var(--workshop-act-text)]');
    expect(drawn[3].dot).toContain('bg-[color:var(--workshop-act)]');
    expect(drawn[1].root).not.toContain('text-[color:');
  });

  it('draws rest as a filled tertiary dot, not the ring that reads as an empty radio button', () => {
    const { container } = render(<StateDot tone="rest">Checked</StateDot>);
    const dot = container.firstElementChild!.firstElementChild!;
    expect(dot.className).toContain('bg-[color:var(--color-text-tertiary)]');
    expect(dot.className).not.toContain('border');
  });
});
