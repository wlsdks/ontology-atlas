import type { DeployedEnvironment } from "@/shared/contract/git-history";

/** How far some environments are: those that were sent the same commit, and came to the same with it. */
export interface Reach {
  key: string;
  names: string[];
  hash: string;
  /** The commits of the line after it; `null` where the line does not hold it. */
  behind: number | null;
  onThisComputer: boolean;
  /** What GitHub said of the deployment, where that is not simply that it stands. */
  arrival: "pending" | "failure" | "unrecognized" | null;
}

const arrivalOf = ({ arrival }: DeployedEnvironment): Reach["arrival"] =>
  arrival?.state === "pending" || arrival?.state === "failure" || arrival?.state === "unrecognized" ? arrival.state : null;

/** The one that lacks most first; one that the line does not hold comes last. */
export function reachesOf(environments: readonly DeployedEnvironment[]): Reach[] {
  const reaches = new Map<string, Reach>();
  for (const environment of environments) {
    const { hash, name, behind, onThisComputer } = environment;
    const arrival = arrivalOf(environment);
    const key = `${hash} ${arrival}`;
    const known = reaches.get(key);
    if (known) known.names.push(name);
    else reaches.set(key, { key, names: [name], hash, behind, onThisComputer, arrival });
  }
  return [...reaches.values()].sort((a, b) => (b.behind ?? -1) - (a.behind ?? -1));
}
