/**
 * The requests a sent log (`.ontology-atlas/llm-audit.jsonl`) tells, oldest first: each line that is
 * no JSON object is left out, and a request's end, a line that names its `id` in `closes`, is put into it.
 */
export function requestsOf(lines) {
  const requests = [];
  const byId = new Map();
  for (const raw of Array.isArray(lines) ? lines : String(lines ?? "").split("\n")) {
    let line;
    try {
      line = JSON.parse(String(raw ?? ""));
    } catch {
      continue;
    }
    if (line === null || typeof line !== "object") continue;
    if (typeof line.closes === "string") {
      const { v: _v, at: _at, closes, ...end } = line;
      Object.assign(byId.get(closes) ?? {}, end);
      continue;
    }
    requests.push(line);
    if (typeof line.id === "string") byId.set(line.id, line);
  }
  return requests;
}
