import { createContext, useContext } from 'react';

import type { ChartLight, ChartPress } from '../../model/chart-press';

export interface ChartPressState {
  light: ChartLight | null;
  press: (pressed: ChartPress) => void;
}

export const ChartPressContext = createContext<ChartPressState>({ light: null, press: () => undefined });

export const useChartPress = () => useContext(ChartPressContext);

/** A place's or a mark's fade: dimmed under a press that does not light it, back at rest. */
export const FADE = 'transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none';
export const DIMMED = 'opacity-30';

/** The hatch of an ended seat or room: a ground of thin diagonal lines. */
export const HATCH = 'bg-[repeating-linear-gradient(135deg,var(--color-overlay-3)_0_1px,transparent_1px_6px)]';
