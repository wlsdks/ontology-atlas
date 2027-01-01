import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CloseButton, OVERLAY_CLOSE_BOX, OVERLAY_CLOSE_ICON_SIZE } from './close-button';
import { ICON_SIZE } from '../tokens/icon-size';

describe('CloseButton', () => {
  it('is an icon control in the overlay close box with the medium glyph', () => {
    render(<CloseButton label="Close" />);
    const button = screen.getByRole('button', { name: 'Close' });
    expect(button.getAttribute('data-control')).toBe('icon');
    expect(button.className).toContain(OVERLAY_CLOSE_BOX);
    expect(button.className).not.toMatch(/(?:^|\s)[hw]-[678](?:\s|$)/);
    expect(button.querySelector('svg')?.getAttribute('width')).toBe(String(ICON_SIZE.md));
    expect(OVERLAY_CLOSE_ICON_SIZE).toBe(ICON_SIZE.md);
  });
});
