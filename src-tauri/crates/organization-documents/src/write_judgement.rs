//! An agent's write, judged before it reaches the folder: the path is
//! `organization/<folder of its type>/<slug>.md`, the document passes the shape and the quote
//! check, no claim gains or loses `ruled_out`, and `## My reading` is what was on disk.

use std::collections::{BTreeSet, HashMap};

use crate::document_judgement::{cited_sources, judge_document, Problem};
use crate::folder_read::{folder_types, FolderRead};
use crate::organization_document::{my_reading_of, OrganizationDocument, RawClaim};
use crate::shape::{DocumentType, ORGANIZATION_DIR, RULED_OUT};
use crate::source_text::SourceText;

/// The slug of `path` when it names a document an agent may write.
fn writable_slug(path: &str) -> Option<&str> {
    let slug = path.strip_suffix(".md")?;
    let parts: Vec<&str> = slug.split('/').collect();
    let [organization, folder, name] = parts.as_slice() else {
        return None;
    };
    let plain_name = !name.is_empty() && !name.starts_with(['_', '.']) && !name.contains('\\');
    (*organization == ORGANIZATION_DIR && DocumentType::of_folder(folder).is_some() && plain_name)
        .then_some(slug)
}

/// Every claim carrying `ruled_out`, as its sorted fields, sorted: the rulings a write must keep.
fn rulings(document: &OrganizationDocument) -> Vec<Vec<(String, String)>> {
    let mut rulings: Vec<Vec<(String, String)>> = document
        .claims()
        .iter()
        .filter(|claim| claim.has(RULED_OUT))
        .map(fields_as_text)
        .collect();
    rulings.sort();
    rulings
}

fn fields_as_text(claim: &RawClaim) -> Vec<(String, String)> {
    let mut fields: Vec<(String, String)> = claim
        .fields
        .iter()
        .flatten()
        .map(|(key, value)| (key.clone(), format!("{value:?}")))
        .collect();
    fields.sort();
    fields
}

/// The problems of writing `text` at `path`, whose current text is `on_disk` (`None` for a new
/// file), into `folder`. `read_sources` reads each cited source the folder read did not.
pub fn judge_write(
    path: &str,
    text: &str,
    on_disk: Option<&str>,
    folder: &FolderRead,
    read_sources: impl FnOnce(BTreeSet<String>) -> HashMap<String, SourceText>,
) -> Vec<Problem> {
    let Some(slug) = writable_slug(path) else {
        return vec![Problem::new(
            path,
            "outside-organization",
            format!("an agent writes only {ORGANIZATION_DIR}/<folder of its type>/<slug>.md"),
        )];
    };
    let document = match OrganizationDocument::read(text) {
        Ok(document) => document,
        Err(reason) => return vec![Problem::new(slug, "unreadable", reason.to_string())],
    };
    let mut types = folder_types(
        folder
            .documents
            .iter()
            .map(|read| (read.slug.as_str(), &read.document)),
    );
    types.insert(
        slug.to_string(),
        document.text("type").and_then(DocumentType::parse),
    );
    let unread: BTreeSet<String> = cited_sources(&document)
        .filter(|source| source.starts_with("sources/") && !folder.sources.contains_key(*source))
        .map(str::to_string)
        .collect();
    let mut sources = read_sources(unread);
    for source in cited_sources(&document) {
        if let Some(text) = folder.sources.get(source) {
            sources.insert(source.to_string(), text.clone());
        }
    }
    let mut problems = judge_document(slug, &document, &types, &sources).problems;
    let before = on_disk.and_then(|text| OrganizationDocument::read(text).ok());
    if rulings(&document) != before.as_ref().map(rulings).unwrap_or_default() {
        problems.push(Problem::new(
            slug,
            "ruling-changed",
            "only a person adds or removes ruled_out",
        ));
    }
    if document.my_reading != on_disk.map(my_reading_of).unwrap_or_default() {
        problems.push(Problem::new(
            slug,
            "reading-changed",
            "an agent never writes under ## My reading",
        ));
    }
    problems
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folder_read::judge_folder;

    const PATH: &str = "organization/decisions/refunds.md";
    const SOURCE: &str = "sources/notes.md";

    fn document(ruled_out: Option<&str>, reading: &str, quote: &str) -> String {
        let ruling = ruled_out
            .map(|day| format!("    ruled_out: {day}\n"))
            .unwrap_or_default();
        format!("---\ntype: decision\ntitle: Refunds\nsummary: Who approves.\nclaims:\n  - says: threshold\n    value: \"500\"\n    basis: seen\n    when: 2026-11-20\n{ruling}    source: {SOURCE}\n    quote: \"{quote}\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n{reading}")
    }

    fn codes(path: &str, text: &str, on_disk: Option<&str>) -> Vec<String> {
        let folder = judge_folder(Vec::new(), |_| HashMap::new(), Vec::new(), BTreeSet::new());
        let read = |cited: BTreeSet<String>| {
            cited
                .into_iter()
                .map(|path| {
                    (
                        path,
                        SourceText::Squashed("above 500 it goes to finance".into()),
                    )
                })
                .collect()
        };
        judge_write(path, text, on_disk, &folder, read)
            .into_iter()
            .map(|problem| problem.code)
            .collect()
    }

    #[test]
    fn a_new_well_formed_document_may_be_written() {
        assert_eq!(
            codes(PATH, &document(None, "", "above 500"), None),
            Vec::<String>::new()
        );
    }

    #[test]
    fn a_write_outside_a_type_folder_is_refused() {
        for path in [
            "notes.md",
            "organization/_log.md",
            "organization/people/dana.md",
            "sources/a.md",
            "organization/decisions/../x.md",
            "organization/decisions/refunds.txt",
        ] {
            assert_eq!(
                codes(path, &document(None, "", "above 500"), None),
                ["outside-organization"],
                "{path}"
            );
        }
    }

    #[test]
    fn adding_or_removing_a_ruling_is_refused() {
        let ruled = document(Some("2026-11-21"), "", "above 500");
        let plain = document(None, "", "above 500");
        assert_eq!(codes(PATH, &ruled, Some(&plain)), ["ruling-changed"]);
        assert_eq!(codes(PATH, &plain, Some(&ruled)), ["ruling-changed"]);
        assert_eq!(codes(PATH, &ruled, Some(&ruled)), Vec::<String>::new());
    }

    #[test]
    fn writing_under_my_reading_is_refused() {
        let mine = document(None, "My own note.\n", "above 500");
        assert_eq!(codes(PATH, &mine, None), ["reading-changed"]);
        assert_eq!(
            codes(PATH, &document(None, "", "above 500"), Some(&mine)),
            ["reading-changed"]
        );
        assert_eq!(codes(PATH, &mine, Some(&mine)), Vec::<String>::new());
    }

    #[test]
    fn a_quote_not_in_its_source_is_refused() {
        assert_eq!(
            codes(PATH, &document(None, "", "above 900"), None),
            ["quote-not-in-source"]
        );
    }
}
