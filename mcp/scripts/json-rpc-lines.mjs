export function parseJsonRpcResponses(stdout) {
  return String(stdout || "")
    .split("\n")
    .filter(Boolean)
    .map((s) => {
      try {
        return JSON.parse(s);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}
