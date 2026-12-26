import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { JobWork } from '../model/job-work';
import type { TeachAgent } from '../model/use-teach-folder';
import { useHandOver } from './CaseField';

function Cases({ onRun }: { onRun: () => void }) {
  const { onKey } = useHandOver({ field: 'Mug, 12.00' } as JobWork, { state: 'ready' } as TeachAgent, onRun);
  return <textarea aria-label="case" onKeyDown={onKey} />;
}

afterEach(() => vi.restoreAllMocks());

it.each([
  ['a Mac', 'MacIntel', { metaKey: true }, { ctrlKey: true }],
  ['Windows', 'Win32', { ctrlKey: true }, { metaKey: true }],
])('hands the cases over with the command key of %s', (_system, platform, command, other) => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
  const onRun = vi.fn();
  render(<Cases onRun={onRun} />);
  const field = screen.getByLabelText('case');
  fireEvent.keyDown(field, { key: 'Enter' });
  fireEvent.keyDown(field, { key: 'Enter', ...other });
  expect(onRun).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'Enter', ...command });
  expect(onRun).toHaveBeenCalledTimes(1);
});
