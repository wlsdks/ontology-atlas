/** 1:1 with Rust's `AcpCheck`. A new field turns the contract test red first. */
export interface AcpCheck {
  id: string;
  state: 'ok' | 'problem' | 'unknown';
  fixable: boolean;
  /** An earlier step is blocked, so no action is recommended for this one; its state still shows. */
  blocked: boolean;
  /** A machine-measured fact (a path, a reason); never invented, so it may be absent. */
  detail?: string | null;
}
