/** The folder's domains in their documents' order, and the domain that holds each concept. */
export interface ConceptDomains {
  /** Domain slugs (`domains/<name>`) in the order the folder's documents list them. */
  order: readonly string[];
  /** A concept's domain slug; a domain holds itself. Absent: no domain holds it. */
  domainOf: ReadonlyMap<string, string>;
}

type Doc = { slug: string; frontmatter: Record<string, unknown> };

function slugList(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim()) : [];
}

/**
 * Containment as the documents write it, either side: a concept's `domain:`, a domain's
 * `capabilities:` and `elements:` lists, and an element held by a capability through the
 * capability's `elements:` list. `domain:` may name `domains/x` or `x`; a name no domain document
 * carries holds nothing. The concept's own `domain:` wins over a list that names it.
 *
 * O(d + e) for d documents and e list entries: each document and each list entry is read once,
 * and an element's capability resolves in one map lookup (containment is two levels deep).
 */
export function conceptDomains(docs: readonly Doc[]): ConceptDomains {
  const order: string[] = [];
  const domains = new Set<string>();
  for (const doc of docs) {
    if (doc.frontmatter.kind !== 'domain') continue;
    order.push(doc.slug);
    domains.add(doc.slug);
  }
  const resolve = (name: string): string | null => {
    if (domains.has(name)) return name;
    const prefixed = `domains/${name}`;
    return domains.has(prefixed) ? prefixed : null;
  };

  const own = new Map<string, string>();
  const listed = new Map<string, string>();
  const capabilityOf = new Map<string, string>();
  for (const doc of docs) {
    const kind = doc.frontmatter.kind;
    if (kind === 'domain') {
      own.set(doc.slug, doc.slug);
      for (const child of [...slugList(doc.frontmatter.capabilities), ...slugList(doc.frontmatter.elements)]) {
        if (!listed.has(child)) listed.set(child, doc.slug);
      }
      continue;
    }
    const named = slugList(doc.frontmatter.domain)[0];
    const domain = named ? resolve(named) : null;
    if (domain) own.set(doc.slug, domain);
    if (kind === 'capability') {
      for (const element of slugList(doc.frontmatter.elements)) if (!capabilityOf.has(element)) capabilityOf.set(element, doc.slug);
    }
  }

  const domainOf = new Map<string, string>();
  for (const doc of docs) {
    const capability = capabilityOf.get(doc.slug);
    const domain = own.get(doc.slug)
      ?? listed.get(doc.slug)
      ?? (capability ? own.get(capability) ?? listed.get(capability) : undefined);
    if (domain) domainOf.set(doc.slug, domain);
  }
  return { order, domainOf };
}
