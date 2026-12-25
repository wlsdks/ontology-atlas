//! The concepts' paths, read from the open folder's documents: a capability's own `path` and the
//! `path` of each element it alone lists under `elements:` count for the capability; any other
//! concept with a `path` (an element no capability lists, or several share) counts for itself.

use std::collections::{BTreeMap, BTreeSet};

use confined_files::VaultRoot;
use vault_document::{DocumentCache, LoadedVault};
use workaround_count::attribute::ConceptPath;

use atlas_contract::coded_error::coded;

/// The concepts of the open folder, as a count tells its places by them.
pub(crate) struct Concepts {
    pub(super) paths: Vec<ConceptPath>,
    /// Each concept's title, by its slug.
    titles: BTreeMap<String, String>,
}

impl Concepts {
    /// The concept as the person sees it.
    pub(super) fn title_of<'a>(&'a self, slug: &'a str) -> &'a str {
        self.titles.get(slug).map_or(slug, String::as_str)
    }
}

/// One concept as attribution needs it.
#[derive(Debug, Default)]
struct Concept {
    kind: String,
    title: Option<String>,
    path: Option<String>,
    elements: Vec<String>,
}

/// The concepts in the folder `vault`. A document that cannot be read adds none;
/// a folder that cannot be listed fails.
pub(super) fn concepts_of(vault: &VaultRoot) -> Result<Concepts, String> {
    let (loaded, _unreadable) = LoadedVault::load_readable(vault, &DocumentCache::new())
        .map_err(|error| coded("vault-unreadable", error))?;
    let concepts: BTreeMap<String, Concept> = loaded
        .documents()
        .iter()
        .filter_map(|document| {
            let kind = document.node_kind()?;
            let frontmatter = document.frontmatter();
            Some((
                document.slug().to_string(),
                Concept {
                    kind: kind.trim().to_string(),
                    title: frontmatter.text("title").map(str::to_string),
                    path: frontmatter.text("path").and_then(repository_path),
                    elements: frontmatter.list("elements").unwrap_or_default().to_vec(),
                },
            ))
        })
        .collect();
    Ok(Concepts {
        paths: paths_of(&concepts),
        titles: concepts
            .into_iter()
            .filter_map(|(slug, concept)| Some((slug, concept.title?)))
            .collect(),
    })
}

/// A `path` as the repository spells it: `/`-separated, relative, without `./`; `None` for one that
/// leaves the repository or names nothing.
fn repository_path(raw: &str) -> Option<String> {
    let path = raw.trim().replace('\\', "/");
    let path = path.trim_start_matches("./");
    let leaves = path.starts_with('/') || path.split('/').any(|part| part == "..");
    (!path.is_empty() && !leaves).then(|| path.to_string())
}

/// An `elements:` entry as a slug: a bare name is one under `elements/`.
fn element_slug(entry: &str) -> String {
    let entry = entry.trim();
    if entry.contains('/') {
        entry.to_string()
    } else {
        format!("elements/{entry}")
    }
}

fn paths_of(concepts: &BTreeMap<String, Concept>) -> Vec<ConceptPath> {
    let mut paths = Vec::new();
    let mut listed_by: BTreeMap<String, BTreeSet<&str>> = BTreeMap::new();
    for (slug, concept) in concepts.iter().filter(|(_, c)| c.kind == "capability") {
        for entry in &concept.elements {
            listed_by
                .entry(element_slug(entry))
                .or_default()
                .insert(slug);
        }
    }
    let belongs_to_one =
        |element: &str| listed_by.get(element).is_some_and(|slugs| slugs.len() == 1);
    for (slug, concept) in concepts {
        if concept.kind != "capability" {
            continue;
        }
        let elements = concept.elements.iter().map(|entry| element_slug(entry));
        for element in elements.filter(|element| belongs_to_one(element)) {
            if let Some(path) = concepts.get(&element).and_then(|found| found.path.clone()) {
                paths.push(ConceptPath {
                    concept_id: slug.clone(),
                    path,
                });
            }
        }
    }
    for (slug, concept) in concepts {
        let counts_for_itself = concept.kind == "capability" || !belongs_to_one(slug);
        if let (true, Some(path)) = (counts_for_itself, &concept.path) {
            paths.push(ConceptPath {
                concept_id: slug.clone(),
                path: path.clone(),
            });
        }
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;

    fn concept(kind: &str, path: Option<&str>, elements: &[&str]) -> Concept {
        Concept {
            kind: kind.to_string(),
            title: None,
            path: path.map(str::to_string),
            elements: elements.iter().map(|entry| (*entry).to_string()).collect(),
        }
    }

    #[test]
    fn a_capability_counts_its_elements_paths_and_a_listed_element_does_not_count_for_itself() {
        let concepts = BTreeMap::from([
            (
                "capabilities/library-workspace".to_string(),
                concept(
                    "capability",
                    Some("src/views/library/ui/LibraryPage.tsx"),
                    &["elements/ask-brief", "vault-import"],
                ),
            ),
            (
                "elements/ask-brief".to_string(),
                concept(
                    "element",
                    Some("src/features/library/lib/ask-brief.ts"),
                    &[],
                ),
            ),
            (
                "elements/vault-import".to_string(),
                concept("element", Some("src/features/library/lib/import.ts"), &[]),
            ),
            (
                "elements/alone".to_string(),
                concept("element", Some("src/widgets/alone/ui/A.tsx"), &[]),
            ),
            (
                "domains/workbench".to_string(),
                concept("domain", None, &[]),
            ),
        ]);
        let paths: Vec<(String, String)> = paths_of(&concepts)
            .into_iter()
            .map(|path| (path.concept_id, path.path))
            .collect();
        let named = |id: &str, path: &str| (id.to_string(), path.to_string());
        assert_eq!(
            paths,
            [
                named(
                    "capabilities/library-workspace",
                    "src/features/library/lib/ask-brief.ts"
                ),
                named(
                    "capabilities/library-workspace",
                    "src/features/library/lib/import.ts"
                ),
                named(
                    "capabilities/library-workspace",
                    "src/views/library/ui/LibraryPage.tsx"
                ),
                named("elements/alone", "src/widgets/alone/ui/A.tsx"),
            ]
        );
    }

    #[test]
    fn an_element_two_capabilities_share_counts_for_itself() {
        let concepts = BTreeMap::from([
            (
                "capabilities/a".to_string(),
                concept("capability", None, &["client"]),
            ),
            (
                "capabilities/b".to_string(),
                concept("capability", None, &["client"]),
            ),
            (
                "elements/client".to_string(),
                concept("element", Some("web/src/connect.ts"), &[]),
            ),
        ]);
        let owners: Vec<String> = paths_of(&concepts)
            .into_iter()
            .map(|path| path.concept_id)
            .collect();
        assert_eq!(owners, ["elements/client"]);
    }

    #[test]
    fn a_path_outside_the_repository_names_nothing() {
        assert_eq!(repository_path("./src/a.ts").as_deref(), Some("src/a.ts"));
        assert_eq!(repository_path("../elsewhere/a.ts"), None);
        assert_eq!(repository_path("/etc/a.ts"), None);
        assert_eq!(repository_path("  "), None);
    }
}
