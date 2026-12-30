export type Unit = 'cpu' | 'memory';

/** What the chart shows of the last minutes. */
export interface ChartChoice {
  unit: Unit;
  /** In minutes. */
  span: 5 | 15;
  /** The moment the crosshair was opened at. */
  at: number | null;
}

export interface Chart extends ChartChoice {
  /** What `patch` leaves out stays. */
  choose(patch: Partial<ChartChoice> & { session?: string }): void;
}
