export type Unit = 'cpu' | 'memory';

/** What the chart and the table show of the last minutes. */
export interface ChartChoice {
  unit: Unit;
  /** `null`: everything recorded, up to fifteen minutes. */
  span: 5 | 15 | null;
  /** The moment the crosshair was opened at. */
  at: number | null;
}

export interface Chart extends ChartChoice {
  /** What `patch` leaves out stays. */
  choose(patch: Partial<ChartChoice> & { session?: string }): void;
}
