import { act, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import { lateRead, type ReadOf } from '@/tests/helpers/late-read';

import en from '../../../../../../messages/en.json';

import { DotName } from './DotName';
import type { FieldGeometry } from './field-geometry';

const native = vi.hoisted(() => ({ readFieldNames: vi.fn<ReadOf<'work_status_field_names'>>() }));
vi.mock('@/shared/lib/work-status/tauri-work-status-field', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

const geometry = { generation: 1, x: Float32Array.of(20), y: Float32Array.of(20), pitch: Float32Array.of(10) } as FieldGeometry;
const point = async () => {
  render(
    <IntlProvider locale="en" messages={en}>
      <DotName root="/repo" geometry={geometry} dot={0} width={100} />
    </IntlProvider>,
  );
  await act(async () => undefined);
};

it('names the files of the dot', async () => {
  native.readFieldNames.mockResolvedValueOnce(['src/a.ts', 'src/b.ts']);
  await point();
  expect(screen.getByTestId('field-dot-name').textContent).toContain('src/a.ts');
});

it('leaves a dot whose read was refused unnamed, with the refusal handled', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  native.readFieldNames.mockRejectedValueOnce(lateRead());
  await point();
  await new Promise(resolve => setTimeout(resolve, 0));
  process.off('unhandledRejection', unhandled);
  expect(screen.queryByTestId('field-dot-name')).toBeNull();
  expect(unhandled).not.toHaveBeenCalled();
});
