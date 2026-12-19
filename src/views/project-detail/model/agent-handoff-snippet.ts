/** A pasteable first prompt using the real tool names from mcp/README.md; only the slug varies. */
export function buildAgentHandoffSnippet(projectSlug: string): string {
  const slug = JSON.stringify(projectSlug);
  return [
    `get_concepts({slugs:[${slug}]})`,
    `→ query_ontology({operation:"project_map", project:${slug}})`,
    `→ containment_tree`,
  ].join("\n");
}
