/**
 * The concepts and relations of an open folder as screens read them: the app's held folder makes
 * one per revision from the rows Rust sends (`entities/vault-session/model/held-folder/`).
 */

interface OntologyStubNode {
  /** `<kind>:<slug>`, or `unknown:<slug>` for a name a relation uses that no note defines. */
  id: string;
  title: string;
  /** Render-only short title; search still matches the full `title`. */
  display: string;
  /** Every `display_<locale>` key verbatim; the render boundary picks one. */
  displayLocales?: Readonly<Record<string, string>>;
  kind: string;
  sourceSlug: string;
  /** Whether the node has its own `.md`: a relation-only node's `sourceSlug` is the citing note's. */
  hasOwnDocument: boolean;
  /** `human` or `agent:<name>`; absence means unknown, never `human`. */
  createdBy?: string;
  /** For a node without its own document, the reference as written in the vault. */
  ref?: string;
  source: 'frontmatter';
  summary?: string;
  /** No summary, yet its note holds prose where a definition belongs. */
  summaryUnread?: boolean;
  /** The projects that contain it, through any number of steps. */
  projectIds?: readonly string[];
}

interface OntologyStubEdge {
  /** `<from>--<type>-->|<to>` */
  id: string;
  from: string;
  to: string;
  type: 'contains' | 'depends_on' | 'describes' | 'related_to' | 'is_a';
  source: 'frontmatter';
  sourceSlug: string;
  label?: string;
  /** A containment whose concept another one holds: `from` lists it, and neither holds nor counts it. */
  listedOnly?: true;
}

export interface VaultOntologyDerivation {
  nodes: OntologyStubNode[];
  edges: OntologyStubEdge[];
  sourceConceptCount: number;
  sourceKindCounts: Record<string, number>;
  warnings: string[];
}
