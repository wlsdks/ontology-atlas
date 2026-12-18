/** What a person can fill in once they know what a thing means, as slugs of the folder's documents. */
export interface ConceptGaps {
  /** Every document of the folder, with or without a gap. */
  documents: ReadonlySet<string>;
  /** The documents whose body does not say what the concept is. */
  definition: ReadonlySet<string>;
  /** The documents whose kind needs a `domain:` they do not name. */
  domain: ReadonlySet<string>;
}
