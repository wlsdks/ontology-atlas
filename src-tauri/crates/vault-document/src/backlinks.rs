//! Who points at a node: the documents whose relation keys name it, and the ones whose body links
//! to it. Asked before a rename, a merge or a delete.

use std::borrow::Cow;
use std::collections::HashMap;

use serde::Serialize;

use crate::frontmatter::Value;
use crate::loaded_document::{DisplayTitle, FileReadError, LoadedDocument};
use crate::reference_index::{Names, ReferenceIndex, Resolution};
use crate::relations::neighbor_refs;
use crate::schema::is_node_uid;

/// One document that points at the target.
#[derive(Debug, Serialize)]
pub struct Backlink<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uid: Option<&'a str>,
    pub slug: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<&'a str>,
    #[serde(rename = "isNode")]
    pub is_node: bool,
    pub title: DisplayTitle<'a>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub domain: Option<&'a Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mtime: Option<f64>,
    #[serde(rename = "matchedKeys", skip_serializing_if = "Option::is_none")]
    pub matched_keys: Option<Vec<&'static str>>,
    #[serde(rename = "matchedInBody", skip_serializing_if = "Option::is_none")]
    pub matched_in_body: Option<bool>,
    /// Set when a reference only might name the target: it ends like the target's slug and like
    /// another's, so it counts as a referrer without being an edge.
    #[serde(rename = "ambiguousTail", skip_serializing_if = "Option::is_none")]
    pub ambiguous_tail: Option<bool>,
}

/// Whether a reference that several documents could mean counts as pointing at each of them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AmbiguousReferences {
    Ignore,
    Count,
}

/// One relation key of a document that may name a target: alone, or among the several documents
/// an ambiguous reference could mean.
#[derive(Debug, Clone, Copy)]
struct Referral {
    document: usize,
    key: &'static str,
    ambiguous: bool,
}

/// Who names whom through relation keys, for one read of the vault, so a backlink question looks
/// its target up instead of resolving every reference of every document again. Made in
/// O(n + r) for n documents and r references; owns its names, so it can be kept between calls.
#[derive(Debug)]
pub struct ReferrerTable {
    index: ReferenceIndex<'static, usize>,
    slugs: Vec<String>,
    /// Each target's referrals, in the vault's order of documents and each document's order of
    /// references.
    by_target: HashMap<String, Vec<Referral>>,
}

impl ReferrerTable {
    pub fn new(documents: &[LoadedDocument]) -> Self {
        let slugs: Vec<String> = documents
            .iter()
            .map(|document| document.slug().to_string())
            .collect();
        let index =
            ReferenceIndex::of_names(documents.iter().enumerate().map(|(place, document)| {
                Names {
                    slug: Cow::Owned(document.slug().to_string()),
                    declared: document
                        .frontmatter()
                        .text("slug")
                        .map(|declared| Cow::Owned(declared.to_string())),
                    target: place,
                }
            }));
        let mut by_target: HashMap<String, Vec<Referral>> = HashMap::new();
        for (place, document) in documents.iter().enumerate() {
            for neighbor in neighbor_refs(document.frontmatter()) {
                let (targets, ambiguous) = match index.lookup(&neighbor.reference) {
                    Resolution::Named(target, _) => (vec![target], false),
                    Resolution::Ambiguous(targets, _) => (targets.to_vec(), true),
                    Resolution::Unnamed => continue,
                };
                for target in targets {
                    let slug = slugs.get(target).map_or("", String::as_str);
                    let referral = Referral {
                        document: place,
                        key: neighbor.key,
                        ambiguous,
                    };
                    match by_target.get_mut(slug) {
                        Some(referrals) => referrals.push(referral),
                        None => {
                            by_target.insert(slug.to_string(), vec![referral]);
                        }
                    }
                }
            }
        }
        Self {
            index,
            slugs,
            by_target,
        }
    }

    /// Every document of `documents`, the reads this table was made from, that points at
    /// `target_slug`, in the order the vault lists them. The target is the document its name
    /// resolves to, when it names exactly one. A body is asked about only through its links
    /// ([`LoadedDocument::links_to`]); a body the list cannot speak for is read again.
    pub fn find_backlinks<'a>(
        &self,
        documents: &'a [LoadedDocument],
        target_slug: &str,
        ambiguous: AmbiguousReferences,
    ) -> Result<Vec<Backlink<'a>>, FileReadError> {
        let resolved_target = self
            .index
            .resolve(target_slug)
            .and_then(|place| self.slugs.get(place))
            .map_or(target_slug, String::as_str);
        let mut needles: Vec<&str> = Vec::new();
        for needle in [
            target_slug,
            resolved_target,
            target_slug.rsplit('/').next().unwrap_or(target_slug),
            resolved_target
                .rsplit('/')
                .next()
                .unwrap_or(resolved_target),
        ] {
            if !needle.is_empty() && !needles.contains(&needle) {
                needles.push(needle);
            }
        }
        let mut keyed: HashMap<usize, (Vec<&'static str>, bool)> = HashMap::new();
        for referral in self.by_target.get(resolved_target).into_iter().flatten() {
            if referral.ambiguous && ambiguous == AmbiguousReferences::Ignore {
                continue;
            }
            let (keys, ambiguous_hit) = keyed.entry(referral.document).or_default();
            *ambiguous_hit |= referral.ambiguous;
            if !keys.contains(&referral.key) {
                keys.push(referral.key);
            }
        }
        let mut matches = Vec::new();
        for (place, document) in documents.iter().enumerate() {
            if document.slug() == resolved_target {
                continue;
            }
            let (matched_keys, ambiguous_hit) = keyed.remove(&place).unwrap_or_default();
            let mut body_hit = false;
            for needle in &needles {
                if document.links_to(needle)? {
                    body_hit = true;
                    break;
                }
            }
            if matched_keys.is_empty() && !body_hit {
                continue;
            }
            let kind = document
                .node_kind()
                .map(|_| document.frontmatter().text("kind").unwrap_or_default());
            let uid = kind
                .and_then(|_| document.frontmatter().text("uid"))
                .filter(|uid| is_node_uid(uid));
            matches.push(Backlink {
                uid,
                slug: document.slug(),
                kind,
                is_node: kind.is_some(),
                title: document.display_title(),
                domain: document.frontmatter().get("domain"),
                mtime: document.modified_ms(),
                matched_keys: (!matched_keys.is_empty()).then_some(matched_keys),
                matched_in_body: body_hit.then_some(true),
                ambiguous_tail: ambiguous_hit.then_some(true),
            });
        }
        Ok(matches)
    }
}

#[cfg(test)]
#[allow(
    clippy::disallowed_methods,
    reason = "the test plants the files of a temporary vault, which the reads then see"
)]
mod tests {
    use std::fs;

    use confined_files::VaultRoot;

    use super::*;
    use crate::{DocumentCache, LoadedVault};

    /// The backlinks as they were found before the table: every reference of every document
    /// resolved again for each question.
    fn backlinks_one_by_one<'a>(
        documents: &'a [LoadedDocument],
        target_slug: &str,
        ambiguous: AmbiguousReferences,
    ) -> Result<Vec<Backlink<'a>>, FileReadError> {
        let index = ReferenceIndex::new(documents);
        let resolved_target = index.resolve(target_slug).unwrap_or(target_slug);
        let mut needles: Vec<&str> = Vec::new();
        for needle in [
            target_slug,
            resolved_target,
            target_slug.rsplit('/').next().unwrap_or(target_slug),
            resolved_target
                .rsplit('/')
                .next()
                .unwrap_or(resolved_target),
        ] {
            if !needle.is_empty() && !needles.contains(&needle) {
                needles.push(needle);
            }
        }
        let mut matches = Vec::new();
        for document in documents {
            if document.slug() == resolved_target {
                continue;
            }
            let mut matched_keys: Vec<&'static str> = Vec::new();
            let mut ambiguous_hit = false;
            for neighbor in neighbor_refs(document.frontmatter()) {
                let candidates = index.candidates(&neighbor.reference);
                let names_target = match candidates.as_slice() {
                    [only] => *only == resolved_target,
                    several => {
                        let maybe = ambiguous == AmbiguousReferences::Count
                            && several.contains(&resolved_target);
                        ambiguous_hit |= maybe;
                        maybe
                    }
                };
                if names_target && !matched_keys.contains(&neighbor.key) {
                    matched_keys.push(neighbor.key);
                }
            }
            let mut body_hit = false;
            for needle in &needles {
                if document.links_to(needle)? {
                    body_hit = true;
                    break;
                }
            }
            if matched_keys.is_empty() && !body_hit {
                continue;
            }
            let kind = document
                .node_kind()
                .map(|_| document.frontmatter().text("kind").unwrap_or_default());
            let uid = kind
                .and_then(|_| document.frontmatter().text("uid"))
                .filter(|uid| is_node_uid(uid));
            matches.push(Backlink {
                uid,
                slug: document.slug(),
                kind,
                is_node: kind.is_some(),
                title: document.display_title(),
                domain: document.frontmatter().get("domain"),
                mtime: document.modified_ms(),
                matched_keys: (!matched_keys.is_empty()).then_some(matched_keys),
                matched_in_body: body_hit.then_some(true),
                ambiguous_tail: ambiguous_hit.then_some(true),
            });
        }
        Ok(matches)
    }

    const SLUGS: [&str; 8] = [
        "capabilities/a",
        "elements/a",
        "domains/x",
        "a/b/c",
        "b/c",
        "notes/page",
        "notes/a",
        "x",
    ];
    const REFERENCES: [&str; 12] = [
        "a",
        "capabilities/a",
        "elements/a",
        "c",
        "b/c",
        "x",
        "domains/x",
        "nope",
        " a ",
        "alias",
        "page",
        "notes/page",
    ];
    const KEYS: [&str; 5] = [
        "elements",
        "capabilities",
        "depends_on",
        "dependencies",
        "domain",
    ];

    fn next(seed: &mut u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed
    }

    fn pick<'a>(seed: &mut u64, from: &[&'a str]) -> &'a str {
        let place = usize::try_from(next(seed) % from.len() as u64).unwrap_or(0);
        from.get(place).copied().unwrap_or_default()
    }

    fn file_text(seed: &mut u64, place: usize) -> String {
        let mut lines = vec!["---".to_string()];
        if !next(seed).is_multiple_of(3) {
            lines.push(format!("uid: 00000000-0000-4000-8000-{place:012}"));
            lines.push("kind: capability".to_string());
            lines.push(format!("title: T{place}"));
        }
        if next(seed).is_multiple_of(5) {
            lines.push("slug: alias".to_string());
        }
        for key in KEYS {
            if next(seed).is_multiple_of(2) {
                continue;
            }
            if key == "domain" {
                lines.push(format!("domain: \"{}\"", pick(seed, &REFERENCES)));
                continue;
            }
            let items: Vec<String> = (0..next(seed) % 4)
                .map(|_| format!("\"{}\"", pick(seed, &REFERENCES)))
                .collect();
            lines.push(format!("{key}: [{}]", items.join(", ")));
        }
        lines.push("---".to_string());
        lines.push(String::new());
        for _ in 0..next(seed) % 3 {
            lines.push(format!("See [[{}]].", pick(seed, &REFERENCES)));
        }
        lines.join("\n") + "\n"
    }

    #[test]
    fn the_table_finds_the_backlinks_a_fresh_resolution_finds() {
        let targets: Vec<&str> = SLUGS.iter().chain(&REFERENCES).copied().collect();
        let (mut keyed, mut ambiguous_tails) = (0, 0);
        for vault_seed in 1..=60u64 {
            let mut seed = vault_seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
            let folder = tempfile::tempdir().expect("folder");
            for (place, slug) in SLUGS.iter().enumerate() {
                if next(&mut seed).is_multiple_of(6) {
                    continue;
                }
                let path = folder.path().join(format!("{slug}.md"));
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent).expect("folder");
                }
                fs::write(path, file_text(&mut seed, place)).expect("file");
            }
            let root = VaultRoot::open(folder.path()).expect("vault");
            let vault = LoadedVault::load(&root, &DocumentCache::new()).expect("reads");
            let documents = vault.documents();
            let table = ReferrerTable::new(documents);
            for target in &targets {
                for mode in [AmbiguousReferences::Ignore, AmbiguousReferences::Count] {
                    let answer = table.find_backlinks(documents, target, mode);
                    for backlink in answer.iter().flatten() {
                        keyed += usize::from(backlink.matched_keys.is_some());
                        ambiguous_tails += usize::from(backlink.ambiguous_tail.is_some());
                    }
                    let found = format!("{answer:?}");
                    let expected = format!("{:?}", backlinks_one_by_one(documents, target, mode));
                    assert_eq!(
                        found, expected,
                        "vault {vault_seed}, target {target:?}, {mode:?}"
                    );
                }
            }
        }
        assert!(
            keyed > 100 && ambiguous_tails > 20,
            "{keyed} {ambiguous_tails}"
        );
    }
}
