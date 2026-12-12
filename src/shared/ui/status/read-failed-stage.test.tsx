import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ReadFailedStage } from './read-failed-stage';

describe('ReadFailedStage', () => {
  it('says the title, one sentence and the one way forward, centred on the stage', () => {
    const onClick = vi.fn();
    render(
      <ReadFailedStage
        data-testid="failed"
        title="The documents could not be read"
        body="Nothing changed in the folder."
        action={{ label: 'Read again', onClick, testId: 'again' }}
      />,
    );
    const stage = screen.getByTestId('failed');
    expect(stage).toHaveAttribute('role', 'status');
    expect(stage.className).toContain('my-auto');
    expect(stage.className).toContain('mx-auto');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('The documents could not be read');
    expect(screen.getByText('Nothing changed in the folder.').className).toContain('text-body-lg');
    fireEvent.click(screen.getByTestId('again'));
    expect(onClick).toHaveBeenCalledOnce();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('draws no button when there is no way forward', () => {
    render(<ReadFailedStage title="Not read" body="Nothing to do here." />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
