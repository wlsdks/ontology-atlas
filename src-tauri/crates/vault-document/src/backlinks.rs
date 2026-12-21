//! Who points at a node: the documents whose relation keys name it, and the ones whose body links
//! to it. Asked before a rename, a merge or a delete.

use std::collections::HashMap;

use serde::Serialize;

use crate::frontmatter::Value;
use crate::loaded_document::{DisplayTitle, FileReadError, LoadedDocument};
use crate::reference_index::{ReferenceIndex, Resolution};
use crate::relations::neighbor_refs;
use crate::schema::is_node_uid;
use crate::vault_names::VaultNames;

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
    document: u32,
    /// The key's place in the table's `keys`.
    key: u8,
    ambiguous: bool,
}

/// Why [`ReferrerTable::find_backlinks`] has no answer.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum BacklinkError {
    #[error(transparent)]
    Read(#[from] FileReadError),
    /// The table was made from another read of the vault, whose places name other documents.
    #[error(
        "the referrers were gathered from another read of the vault. Gather them again from this one."
    )]
    OtherReads,
    /// The table holds the referrers of one target, and another was asked about.
    #[error("the referrers were gathered for another target. Gather them again for this one.")]
    OtherTarget,
}

/// Whose referrals a table holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Targets {
    Every,
    /// The one document at this place, for one question; `None` when its name names none.
    One(Option<usize>),
}

impl Targets {
    fn holds(self, target: Option<usize>) -> bool {
        match self {
            Self::Every => true,
            Self::One(only) => only == target,
        }
    }
}

/// Who names whom through relation keys, for one read of the vault, so a backlink question looks
/// its target up instead of resolving every reference of every document again. Holds one referral
/// per reference and resolved target: r when ambiguity is ignored, up to r × candidates counted.
#[derive(Debug)]
pub struct ReferrerTable {
    /// The reads the table was made from: its referrals name documents by their place here, so a
    /// question asked with other reads is refused.
    documents: Vec<LoadedDocument>,
    targets: Targets,
    /// The relation keys the referrals came through, each once.
    keys: Vec<&'static str>,
    /// The referrals naming each document, by its place in the vault, in the vault's order of
    /// referring documents and each one's order of references.
    by_target: Vec<Vec<Referral>>,
}

/// The place of the first document with the slug `target_slug` names, or with that slug itself:
/// files whose names differ only in Unicode form share one slug, and the first answers for both.
fn target_place(
    index: &ReferenceIndex<'_, usize>,
    documents: &[LoadedDocument],
    target_slug: &str,
) -> Option<usize> {
    let resolved_target = index
        .resolve(target_slug)
        .and_then(|place| documents.get(place))
        .map_or(target_slug, LoadedDocument::slug);
    documents
        .iter()
        .position(|document| document.slug() == resolved_target)
}

/// Whether `target_slug` names exactly one document, as [`ReferrerTable::find_backlinks`] reads it.
/// Links to a deleted node still match its slug, so a list of referrers does not say it exists.
pub fn names_a_document(
    documents: &[LoadedDocument],
    names: &VaultNames,
    target_slug: &str,
) -> bool {
    target_place(names.index(documents), documents, target_slug).is_some()
}

impl ReferrerTable {
    /// The referrals naming every document, to be kept for many questions.
    pub fn new(
        documents: &[LoadedDocument],
        names: &VaultNames,
        ambiguous: AmbiguousReferences,
    ) -> Self {
        Self::of(documents, names, ambiguous, None)
    }

    /// The referrals naming `target_slug` alone, for one question: an ambiguous reference counted
    /// for each of its k candidates would otherwise be kept k times.
    pub fn for_target(
        documents: &[LoadedDocument],
        names: &VaultNames,
        target_slug: &str,
        ambiguous: AmbiguousReferences,
    ) -> Self {
        Self::of(documents, names, ambiguous, Some(target_slug))
    }

    fn of(
        documents: &[LoadedDocument],
        names: &VaultNames,
        ambiguous: AmbiguousReferences,
        only: Option<&str>,
    ) -> Self {
        let index = names.index(documents);
        let targets = only.map_or(Targets::Every, |target_slug| {
            Targets::One(target_place(index, documents, target_slug))
        });
        let mut first_with_slug: HashMap<&str, usize> = HashMap::with_capacity(documents.len());
        let first: Vec<usize> = documents
            .iter()
            .enumerate()
            .map(|(place, document)| *first_with_slug.entry(document.slug()).or_insert(place))
            .collect();
        let mut by_target: Vec<Vec<Referral>> = vec![Vec::new(); documents.len()];
        let mut keys: Vec<&'static str> = Vec::new();
        let mut refer = |target: usize, referral: Referral| {
            let Some(&target) = first.get(target) else {
                return;
            };
            if !targets.holds(Some(target)) {
                return;
            }
            if let Some(referrals) = by_target.get_mut(target) {
                referrals.push(referral);
            }
        };
        for (place, document) in documents.iter().enumerate() {
            let Ok(place) = u32::try_from(place) else {
                break;
            };
            for neighbor in neighbor_refs(document.frontmatter()) {
                let key = keys
                    .iter()
                    .position(|key| *key == neighbor.key)
                    .unwrap_or_else(|| {
                        keys.push(neighbor.key);
                        keys.len() - 1
                    });
                let Ok(key) = u8::try_from(key) else {
                    continue;
                };
                let referral = |ambiguous| Referral {
                    document: place,
                    key,
                    ambiguous,
                };
                match index.lookup(&neighbor.reference) {
                    Resolution::Named(target, _) => refer(target, referral(false)),
                    Resolution::Ambiguous(targets, _)
                        if ambiguous == AmbiguousReferences::Count =>
                    {
                        for &target in targets {
                            refer(target, referral(true));
                        }
                    }
                    Resolution::Ambiguous(..) | Resolution::Unnamed => {}
                }
            }
        }
        Self {
            documents: documents.to_vec(),
            targets,
            keys,
            by_target,
        }
    }

    /// Every document of `documents`, the reads this table was made from, that points at
    /// `target_slug`, in the order the vault lists them. The target is the document its name
    /// resolves to, when it names exactly one. A body is asked about only through its links
    /// ([`LoadedDocument::links_to`]); a body the list cannot speak for is read again. Other reads,
    /// or another target than a table made for one was made for, are refused.
    pub fn find_backlinks<'a>(
        &self,
        documents: &'a [LoadedDocument],
        names: &VaultNames,
        target_slug: &str,
    ) -> Result<Vec<Backlink<'a>>, BacklinkError> {
        let made_from = self.documents.len() == documents.len()
            && self
                .documents
                .iter()
                .zip(documents)
                .all(|(kept, asked)| kept.is_same_read(asked));
        if !made_from {
            return Err(BacklinkError::OtherReads);
        }
        let target_place = target_place(names.index(documents), documents, target_slug);
        if !self.targets.holds(target_place) {
            return Err(BacklinkError::OtherTarget);
        }
        let resolved_target = target_place
            .and_then(|place| documents.get(place))
            .map_or(target_slug, LoadedDocument::slug);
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
        for referral in target_place
            .and_then(|place| self.by_target.get(place))
            .into_iter()
            .flatten()
        {
            let Some(&key) = self.keys.get(usize::from(referral.key)) else {
                continue;
            };
            let (keys, ambiguous_hit) = keyed.entry(referral.document as usize).or_default();
            *ambiguous_hit |= referral.ambiguous;
            if !keys.contains(&key) {
                keys.push(key);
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
#[expect(
    clippy::disallowed_methods,
    reason = "the test plants the files of a temporary vault, which the reads then see"
)]
mod tests {
    use std::fs;

    use confined_files::VaultRoot;

    use super::*;
    use crate::{DocumentCache, LoadedVault, VaultIssues};

    /// The backlinks as they were found before the table: every reference of every document
    /// resolved again for each question.
    fn backlinks_one_by_one<'a>(
        documents: &'a [LoadedDocument],
        target_slug: &str,
        ambiguous: AmbiguousReferences,
    ) -> Result<Vec<Backlink<'a>>, BacklinkError> {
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

    const SLUGS: [&str; 11] = [
        "notes/caf\u{e9}",
        "notes/cafe\u{301}",
        "elements/cafe\u{301}",
        "capabilities/a",
        "elements/a",
        "domains/x",
        "a/b/c",
        "b/c",
        "notes/page",
        "notes/a",
        "x",
    ];
    const REFERENCES: [&str; 14] = [
        "caf\u{e9}",
        "cafe\u{301}",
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
            // Now and then a uid another file holds too, or one it absorbed by a merge.
            let uid = if next(seed).is_multiple_of(4) {
                place / 2
            } else {
                place
            };
            lines.push(format!("uid: 00000000-0000-4000-8000-{uid:012}"));
            if next(seed).is_multiple_of(5) {
                let merged = (place + 1) % SLUGS.len();
                lines.push(format!(
                    "merged_uids: [\"00000000-0000-4000-8000-{merged:012}\"]"
                ));
            }
            lines.push("kind: capability".to_string());
            lines.push(format!("title: T{place}"));
        }
        if next(seed).is_multiple_of(5) {
            let declared = pick(seed, &["alias", "notes/page", "cafe\u{301}"]);
            lines.push(format!("slug: {declared}"));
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

    /// A vault of some of [`SLUGS`], each file drawn from `vault_seed`.
    fn plant_vault(vault_seed: u64) -> tempfile::TempDir {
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
        folder
    }

    #[test]
    fn kept_names_answer_as_a_fresh_index_does() {
        let names_asked: Vec<&str> = SLUGS.iter().chain(&REFERENCES).copied().collect();
        let (mut duplicates, mut dangling, mut ambiguous) = (0, 0, 0);
        for vault_seed in 1..=60u64 {
            let folder = plant_vault(vault_seed);
            let root = VaultRoot::open(folder.path()).expect("vault");
            let vault = LoadedVault::load(&root, &DocumentCache::new()).expect("reads");
            let documents = vault.documents();
            let fresh = ReferenceIndex::new(documents);
            let names = VaultNames::new(documents);
            for name in &names_asked {
                let expected = fresh.resolve_typed(&root, name);
                ambiguous += usize::from(expected.is_err());
                assert_eq!(
                    names.resolve_typed(&root, documents, name),
                    expected,
                    "vault {vault_seed}, name {name:?}"
                );
            }
            let slugs: Vec<&str> = documents.iter().map(LoadedDocument::slug).collect();
            let mut asked_sets: Vec<Vec<&str>> = slugs.iter().map(|slug| vec![*slug]).collect();
            asked_sets.push(slugs.clone());
            asked_sets.push(vec!["nope", "notes/page", "notes/page"]);
            let every = VaultIssues::find(documents, &fresh, true);
            for asked in &asked_sets {
                let kept = names.issues_about(documents, asked);
                for slug in &slugs {
                    let issues = if asked.contains(slug) {
                        every.for_slug(slug)
                    } else {
                        &[]
                    };
                    duplicates += issues
                        .iter()
                        .filter(|issue| issue.code.starts_with("duplicate"))
                        .count();
                    dangling += issues
                        .iter()
                        .filter(|issue| issue.code.starts_with("dangling"))
                        .count();
                    assert_eq!(
                        kept.for_slug(slug),
                        issues,
                        "vault {vault_seed}, {slug:?} among {asked:?}"
                    );
                }
            }
        }
        assert!(
            duplicates > 50 && dangling > 50 && ambiguous > 20,
            "{duplicates} {dangling} {ambiguous}"
        );
    }

    #[test]
    fn the_table_finds_the_backlinks_a_fresh_resolution_finds() {
        let targets: Vec<&str> = SLUGS.iter().chain(&REFERENCES).copied().collect();
        let (mut keyed, mut ambiguous_tails) = (0, 0);
        for vault_seed in 1..=60u64 {
            let folder = plant_vault(vault_seed);
            let root = VaultRoot::open(folder.path()).expect("vault");
            let vault = LoadedVault::load(&root, &DocumentCache::new()).expect("reads");
            let documents = vault.documents();
            let names = VaultNames::new(documents);
            for mode in [AmbiguousReferences::Ignore, AmbiguousReferences::Count] {
                let table = ReferrerTable::new(documents, &names, mode);
                for target in &targets {
                    let alone = ReferrerTable::for_target(documents, &names, target, mode);
                    assert_eq!(
                        format!("{:?}", alone.find_backlinks(documents, &names, target)),
                        format!("{:?}", table.find_backlinks(documents, &names, target)),
                        "vault {vault_seed}, target {target:?} alone, {mode:?}"
                    );
                    let answer = table.find_backlinks(documents, &names, target);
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

    /// A table names referrers by their place among the reads it was made from. Asked with another
    /// read of as many files, it named `b` as pointing at `a` after `b` had moved its link to `c`;
    /// asked about a target it was not made for, it missed `b` as pointing at `c`.
    #[test]
    fn a_table_refuses_reads_and_targets_it_was_not_made_from() {
        let folder = tempfile::tempdir().expect("folder");
        let plant = |slug: &str, text: &str| {
            fs::write(folder.path().join(format!("{slug}.md")), text).expect("file");
        };
        plant("a", "---\nkind: capability\n---\n");
        plant("b", "---\nkind: capability\ndepends_on: [a]\n---\n");
        plant("c", "---\nkind: capability\n---\n");
        let root = VaultRoot::open(folder.path()).expect("vault");
        let first = LoadedVault::load(&root, &DocumentCache::new()).expect("reads");
        let first_names = VaultNames::new(first.documents());
        let table =
            ReferrerTable::new(first.documents(), &first_names, AmbiguousReferences::Ignore);
        plant("b", "---\nkind: capability\ndepends_on: [c]\n---\n");
        let second = LoadedVault::load(&root, &DocumentCache::new()).expect("reads");
        let second_names = VaultNames::new(second.documents());
        let answer = table.find_backlinks(second.documents(), &second_names, "a");
        assert_eq!(format!("{answer:?}"), "Err(OtherReads)");

        let alone = ReferrerTable::for_target(
            second.documents(),
            &second_names,
            "a",
            AmbiguousReferences::Ignore,
        );
        let answer = alone.find_backlinks(second.documents(), &second_names, "c");
        assert_eq!(format!("{answer:?}"), "Err(OtherTarget)");
        let answer = alone.find_backlinks(second.documents(), &second_names, "a");
        assert_eq!(format!("{answer:?}"), "Ok([])");
    }
}
