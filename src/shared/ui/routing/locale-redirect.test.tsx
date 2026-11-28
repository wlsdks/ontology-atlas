import { afterEach, describe, expect, it } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { LocaleRedirect } from './locale-redirect';

/** Every colour goes through a CSS token (`.claude/rules/design.md`). */
describe('LocaleRedirect', () => {
  afterEach(cleanup);

  it('has no raw hex colour in its inline styles', () => {
    const { container } = render(<LocaleRedirect />);
    const html = container.innerHTML;
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('takes background, text and link colours from CSS tokens', () => {
    const { container } = render(<LocaleRedirect />);
    const html = container.innerHTML;
    expect(html).toContain('var(--color-canvas)');
    expect(html).toContain('var(--color-text-secondary)');
    expect(html).toContain('var(--color-indigo-accent)');
  });
});
