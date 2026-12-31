/**
 * Keys whose value is a name from one vault: surviving a vault switch leaves them pointing at
 * nothing (a ghost `p` dims the map; absent `pathFrom`/`pathTo` claim no path). Enum keys stay.
 */
export const VAULT_SCOPED_HOME_QUERY_KEYS = [
  "p",
  "c",
  "hub",
  "pathFrom",
  "pathTo",
  "from",
  "to",
  "open",
  "realm",
  "edit",
  "constellation",
  "lensPlace",
  "line",
] as const;
