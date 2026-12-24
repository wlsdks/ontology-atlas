import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LiveAnnouncer } from './live-announcer';

describe('LiveAnnouncer', () => {
  it('reads its message out from a status nobody sees', () => {
    const { container } = render(<LiveAnnouncer message="저장 완료" />);
    const element = screen.getByRole('status');
    expect(element).toHaveTextContent('저장 완료');
    expect(element.className).toContain('sr-only');
    expect(container.firstElementChild).toBe(element);
  });

  it('default politeness is polite', () => {
    render(<LiveAnnouncer message="x" />);
    const element = screen.getByRole('status');
    expect(element.getAttribute('aria-live')).toBe('polite');
    expect(element.getAttribute('aria-atomic')).toBe('true');
  });

  it('politeness=assertive overrides', () => {
    render(<LiveAnnouncer message="긴급" politeness="assertive" />);
    const element = screen.getByRole('status');
    expect(element.getAttribute('aria-live')).toBe('assertive');
  });
});
