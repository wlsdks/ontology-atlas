import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ProgressRing } from './ProgressRing';

describe('the desk ring\'s value', () => {
  it('reads 29 of 50 as 58, where a float floor of 0.58 * 100 read 57', () => {
    render(<ProgressRing progress={{ measure: 'files', done: 29, total: 50, fraction: 29 / 50 }} label="Progress" track="files:50" />);
    expect(screen.getByTestId('meaning-desk-ring')).toHaveAttribute('aria-valuenow', '58');
  });
});
