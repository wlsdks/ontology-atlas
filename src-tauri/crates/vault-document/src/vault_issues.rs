//! What only the whole vault can see: a reference that names nothing, two documents that claim one
//! `slug:`, one identity claimed twice. Each document alone looks fine, so these are found in one
//! pass over every document and handed out by the slug they are about.

use std::collections::{HashMap, HashSet};

use answer_format::whitespace::trim;

use crate::loaded_document::LoadedDocument;
use crate::reference_index::ReferenceIndex;
use crate::relations::neighbor_refs;
use crate::schema::{kind_absent_by_contract, node_uid_issue};
use crate::validation::{Issue, Severity};

/// The vault-wide findings, by the slug each is about.
#[derive(Debug, Default)]
pub struct VaultIssues {
    by_slug: HashMap<String, Vec<Issue>>,
}

/// Whether an entry under `elements:` is a path to code rather than a name of a node.
fn is_path_like(reference: &str) -> bool {
    ["src/", "mcp/", "cli/", "scripts/", ".claude/"]
        .iter()
        .any(|prefix| reference.starts_with(prefix))
        || reference.rsplit_once('.').is_some_and(|(_, extension)| {
            !extension.is_empty() && extension.bytes().all(|byte| byte.is_ascii_alphanumeric())
        })
}

/// The `slug:` a document declares, trimmed, when it declares one.
fn declared_slug(document: &LoadedDocument) -> Option<&str> {
    document
        .frontmatter()
        .text("slug")
        .map(trim)
        .filter(|slug| !slug.is_empty())
}

/// The well-formed identities a document claims, its `uid` first, each once.
fn identities(document: &LoadedDocument) -> Vec<&str> {
    let frontmatter = document.frontmatter();
    let mut identities: Vec<&str> = Vec::new();
    if let Some(uid) = frontmatter.get("uid") {
        if node_uid_issue(Some(uid)).is_none() {
            identities.extend(uid.as_text());
        }
    }
    for merged in frontmatter.list("merged_uids").unwrap_or_default() {
        if node_uid_issue(Some(&crate::frontmatter::Value::Text(merged.clone()))).is_none() {
            identities.push(merged);
        }
    }
    if identities.len() > 1 {
        let mut seen: HashSet<&str> = HashSet::new();
        identities.retain(|identity| seen.insert(identity));
    }
    identities
}

/// Which claim the documents of a duplicate group share.
#[derive(Debug, Clone, Copy)]
enum Claim {
    Slug,
    Identity,
}

/// Two or more documents that make one claim, by their places in the vault.
#[derive(Debug)]
struct ClaimGroup {
    claim: Claim,
    text: String,
    members: Vec<usize>,
}

impl ClaimGroup {
    /// The finding about the member whose slug is `slug`, naming every other member.
    fn issue_for(&self, documents: &[LoadedDocument], slug: &str, with_messages: bool) -> Issue {
        let message = with_messages.then(|| {
            let rest = self
                .members
                .iter()
                .filter_map(|&place| documents.get(place).map(LoadedDocument::slug))
                .filter(|other| *other != slug)
                .collect::<Vec<_>>()
                .join(", ");
            let text = &self.text;
            match self.claim {
                Claim::Slug => format!(
                    "`slug: {text}` is also claimed by {rest}. Relations naming it cannot resolve to one node — change one slug or merge with rename_concept."
                ),
                Claim::Identity => format!(
                    "UID {text} is also claimed by {rest} as a primary or merged identity. Permanent identity must resolve to exactly one surviving node."
                ),
            }
        });
        let code = match self.claim {
            Claim::Slug => "duplicate-slug",
            Claim::Identity => "duplicate-uid",
        };
        Issue {
            code,
            severity: Severity::Error,
            message,
        }
    }
}

/// Every `slug:` and identity two or more documents claim, each group once with its members'
/// places, and for each slug the groups its documents are in: linear in the documents, where the
/// findings' sentences, each naming a whole group, would grow with a group's size squared.
#[derive(Debug, Default)]
pub struct DuplicateClaims {
    groups: Vec<ClaimGroup>,
    /// Per slug, a group's index for each of its documents in it, in the order findings take.
    by_slug: HashMap<String, Vec<usize>>,
}

impl DuplicateClaims {
    pub fn of(documents: &[LoadedDocument]) -> Self {
        let mut claims = Self::default();
        claims.gather(documents, Claim::Slug, |document| {
            declared_slug(document).into_iter().collect()
        });
        claims.gather(documents, Claim::Identity, identities);
        claims
    }

    /// The groups of `claim`, in the order the vault first makes each claim.
    fn gather<'d>(
        &mut self,
        documents: &'d [LoadedDocument],
        claim: Claim,
        claims_of: impl Fn(&'d LoadedDocument) -> Vec<&'d str>,
    ) {
        let mut found: Vec<(&str, Vec<usize>)> = Vec::new();
        let mut position: HashMap<&str, usize> = HashMap::new();
        for (place, document) in documents.iter().enumerate() {
            for text in claims_of(document) {
                let at = *position.entry(text).or_insert_with(|| {
                    found.push((text, Vec::new()));
                    found.len() - 1
                });
                if let Some((_, members)) = found.get_mut(at) {
                    members.push(place);
                }
            }
        }
        for (text, members) in found {
            if members.len() < 2 {
                continue;
            }
            let group = self.groups.len();
            for &place in &members {
                if let Some(document) = documents.get(place) {
                    self.by_slug
                        .entry(document.slug().to_string())
                        .or_default()
                        .push(group);
                }
            }
            self.groups.push(ClaimGroup {
                claim,
                text: text.to_string(),
                members,
            });
        }
    }
}

impl VaultIssues {
    /// Every finding about `documents`. `with_messages` is false when only their number matters.
    pub fn find<T: Copy>(
        documents: &[LoadedDocument],
        index: &ReferenceIndex<'_, T>,
        with_messages: bool,
    ) -> Self {
        let mut found = Self::default();
        found.add_dangling_references(documents.iter(), index, with_messages);
        for group in &DuplicateClaims::of(documents).groups {
            for document in group
                .members
                .iter()
                .filter_map(|&place| documents.get(place))
            {
                let issue = group.issue_for(documents, document.slug(), with_messages);
                found.add(document.slug(), issue);
            }
        }
        found
    }

    /// The findings about the documents of `slugs` only, each as [`Self::find`] gives it, with the
    /// duplicate claims of `duplicates`, made from these documents.
    pub fn about<T: Copy>(
        documents: &[LoadedDocument],
        index: &ReferenceIndex<'_, T>,
        slugs: &[&str],
        duplicates: &DuplicateClaims,
    ) -> Self {
        let asked: HashSet<&str> = slugs.iter().copied().collect();
        let mut found = Self::default();
        let asked_documents = documents
            .iter()
            .filter(|document| asked.contains(document.slug()));
        found.add_dangling_references(asked_documents, index, true);
        for slug in asked {
            for group in duplicates
                .by_slug
                .get(slug)
                .into_iter()
                .flatten()
                .filter_map(|&group| duplicates.groups.get(group))
            {
                found.add(slug, group.issue_for(documents, slug, true));
            }
        }
        found
    }

    pub fn for_slug(&self, slug: &str) -> &[Issue] {
        self.by_slug.get(slug).map_or(&[], Vec::as_slice)
    }

    pub fn into_by_slug(self) -> HashMap<String, Vec<Issue>> {
        self.by_slug
    }

    fn add(&mut self, slug: &str, issue: Issue) {
        self.by_slug
            .entry(slug.to_string())
            .or_default()
            .push(issue);
    }

    fn add_dangling_references<'d, T: Copy>(
        &mut self,
        documents: impl Iterator<Item = &'d LoadedDocument>,
        index: &ReferenceIndex<'_, T>,
        with_messages: bool,
    ) {
        for document in documents {
            for neighbor in neighbor_refs(document.frontmatter()) {
                if neighbor.key == "elements" && is_path_like(&neighbor.reference) {
                    continue;
                }
                if index.resolves(&neighbor.reference) {
                    continue;
                }
                let key = neighbor.key;
                let reference = &neighbor.reference;
                self.add(
                    document.slug(),
                    Issue {
                        code: "dangling-graph-reference",
                        severity: Severity::Warning,
                        message: with_messages
                            .then(|| format!("`{key}:` graph reference \"{reference}\" does not resolve to any node in the vault.")),
                    },
                );
            }
        }
    }
}

/// How many errors and warnings the vault holds, each document counted once for what it says
/// alone and once for what the vault says of it. A node its project already contains is not counted
/// as parentless, and a wiki page or an organization document, which carries no `kind:` by
/// contract, is not counted for the absence.
pub fn count_vault_issues(
    documents: &[LoadedDocument],
    index: &ReferenceIndex<'_>,
) -> (usize, usize) {
    let mut by_slug: HashMap<String, Vec<Issue>> = HashMap::new();
    for document in documents {
        if !document.issues().is_empty() {
            by_slug.insert(document.slug().to_string(), document.issues().to_vec());
        }
    }
    for (slug, issues) in VaultIssues::find(documents, index, false).into_by_slug() {
        by_slug.entry(slug).or_default().extend(issues);
    }
    let parented = parented_slugs(documents);
    let (mut errors, mut warnings) = (0, 0);
    for (slug, issues) in &by_slug {
        let is_parented = parented.contains(slug.as_str());
        let kind_absent_by_design = kind_absent_by_contract(slug);
        for issue in issues {
            if is_parented
                && issue.code == "missing-expected-field"
                && issue
                    .message
                    .as_deref()
                    .is_some_and(|text| text.starts_with("`domain:`"))
            {
                continue;
            }
            if kind_absent_by_design && issue.code == "missing-kind" {
                continue;
            }
            match issue.severity {
                Severity::Error => errors += 1,
                Severity::Warning => warnings += 1,
            }
        }
    }
    (errors, warnings)
}

/// The slugs another node contains, which therefore have a tree parent.
fn parented_slugs(documents: &[LoadedDocument]) -> HashSet<&str> {
    let mut parented = HashSet::new();
    for document in documents {
        for key in ["contains", "capabilities", "elements", "domains"] {
            for reference in document.frontmatter().list(key).unwrap_or_default() {
                let reference = trim(reference);
                if !reference.is_empty() {
                    parented.insert(reference);
                }
            }
        }
    }
    parented
}
