/**
 * A closed panel asks what its agent left running before it ends that agent, a few promises after
 * `cleanup()`. An `afterEach` waits here before it clears its fake bridge, or the ending counts in
 * the next case.
 */
export async function agentsEnded(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}
