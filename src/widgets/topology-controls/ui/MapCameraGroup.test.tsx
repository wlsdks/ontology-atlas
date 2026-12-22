import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import { TooltipProvider } from '@/shared/ui';
import { MapCameraGroup } from './MapCameraGroup';

afterEach(cleanup);
const draw = (onFitView?: () => void) =>
  render(
    <IntlProvider locale="en" messages={en}>
      <TooltipProvider><MapCameraGroup onFitView={onFitView} onOpenShortcuts={() => {}} /></TooltipProvider>
    </IntlProvider>,
  );

it('offers Fit only while there is something to fit', () => {
  draw();
  expect(screen.queryByTestId('topology-fit-control')).toBeNull();
  expect(screen.getByTestId('topology-shortcuts-help-button')).toBeTruthy();
  cleanup();
  draw(() => {});
  expect(screen.getByTestId('topology-fit-control')).toBeTruthy();
});
