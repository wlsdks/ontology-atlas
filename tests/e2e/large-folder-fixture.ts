/**
 * A folder of 2,000 concepts, large enough that the app reads it in parts: one project, 50 domains,
 * 200 capabilities and 1,749 elements. Holding `LARGE_FOLDER_UNREAD_UNTIL_DRAWN` keeps half the
 * elements unread, so a spec sees the map drawn while the rest is still read.
 */
const DOMAINS = 50;
const CAPABILITIES = 200;
const DIRECT_ELEMENTS = 300;
const ELEMENTS = 1749;

export const LARGE_FOLDER_DOCUMENTS = 1 + DOMAINS + CAPABILITIES + ELEMENTS;

export const LARGE_FOLDER_UNREAD_UNTIL_DRAWN = Array.from(
  { length: Math.ceil(ELEMENTS / 2) },
  (_, at) => `elements/e-${String(ELEMENTS - 1 - at).padStart(5, "0")}.md`,
);

export function largeFolderFiles(): Record<string, string> {
  const pad = (n: number) => String(n).padStart(5, "0");
  const body = (title: string) => `\n${title} keeps one boundary of the product honest.\n\n## Includes\n- One responsibility.\n`;
  const files: Record<string, string> = {};
  const domains = Array.from({ length: DOMAINS }, (_, d) => `domains/d-${pad(d)}`);
  files["atlas.md"] = `---\nkind: project\ntitle: Atlas\nslug: atlas\ndomains: [${domains.join(", ")}]\n---\n${body("Atlas")}`;
  for (const domain of domains) files[`${domain}.md`] = `---\nkind: domain\ntitle: ${domain}\n---\n${body(domain)}`;
  const listed: string[][] = Array.from({ length: CAPABILITIES }, () => []);
  for (let e = 0; e < ELEMENTS; e += 1) {
    const element = `elements/e-${pad(e)}`;
    const direct = e < DIRECT_ELEMENTS;
    if (!direct) listed[(e * 7) % CAPABILITIES]!.push(element);
    files[`${element}.md`] = `---\nkind: element\ntitle: ${element}\n${direct ? `domain: ${domains[e % DOMAINS]}\n` : ""}---\n${body(element)}`;
  }
  for (let c = 0; c < CAPABILITIES; c += 1) {
    const capability = `capabilities/c-${pad(c)}`;
    const elements = listed[c]!.length ? `elements: [${listed[c]!.join(", ")}]\n` : "";
    files[`${capability}.md`] = `---\nkind: capability\ntitle: ${capability}\ndomain: ${domains[c % DOMAINS]}\n${elements}---\n${body(capability)}`;
  }
  return files;
}
