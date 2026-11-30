/**
 * Whether an edit to a file of the MCP server's public surface changes what the server serves. A
 * release writes its version into `registry.json` and nothing else there, and that is no contract
 * change; any other edit is, including text that does not parse as JSON. O(file size).
 */
export function changesServedContract(before, after, path) {
  if (!path.endsWith(".json")) return before !== after;
  try {
    return servedPart(before) !== servedPart(after);
  } catch {
    return true;
  }
}

function servedPart(text) {
  const { serverVersion: _version, ...served } = JSON.parse(text);
  return JSON.stringify(served);
}
