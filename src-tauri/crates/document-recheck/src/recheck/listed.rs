//! What a person saw when a part was listed on Recheck, and whether it is still so when they press
//! Still true: the commits the map and its code stood at, and the files the part cites.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use folder_answers::evidence::{CodeFacts, GitFacts};
use hardened_git::RepoPath;
use vault_document::{DocumentCache, LoadedVault};
use vault_validation::{Changes, CitedPaths, EvidenceConcept, judge_concept, moved_pairs};

use super::aside::succeeded;
use super::since::{ChangeSince, Checked, commits_since, described};
use super::{
    CodeRoots, MARKS_MAX, RecheckDocument, Vault, committed_text, is_commit_name, without_marks,
};
use crate::code_sources::CodeSources;
use crate::evidence::folder_history::FolderHistory;
use crate::kept_dates::KeptDates;
use crate::repo::read_head;
use crate::runner::run_git;
use granted_vault::GrantedVault;

#[cfg(test)]
mod tests;

/// How often a repository may move under one read before the read is given up.
const MAX_ATTEMPTS: usize = 3;

/// A row of the list, as the page shows it.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListedRow {
    /// Vault-relative.
    pub(super) document: String,
    /// The connected code folder its files are in; `null` for the repository around the vault.
    pub(super) source: Option<String>,
    /// The cited file the row names, and the commit that moved it.
    pub(super) path: String,
    pub(super) commit: Option<String>,
}

/// What a mark on a part certifies.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenPart {
    pub(super) document: String,
    pub(super) source: Option<String>,
    /// `HEAD` of the repository around the vault.
    pub(super) head: String,
    /// `HEAD` of the repository the cited code is in.
    pub(super) code_head: String,
    /// Every path the part is judged by, as its document and the elements it lists write them.
    pub(super) files: Vec<String>,
    /// The names commits gave them since.
    pub(super) moved_to: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListedPart {
    #[serde(flatten)]
    pub(super) seen: SeenPart,
    /// `false` when Git already says something newer of the part than its row does.
    pub(super) is_listed: bool,
    /// Every commit that touched a file the part cites since its document was last checked, newest
    /// first; `None` when Git could not say.
    pub(super) changes: Option<Vec<PartChange>>,
}

#[derive(Debug, Serialize)]
pub struct PartChange {
    /// Its place in `Standing::changes`.
    pub(super) change: usize,
    /// The first file the part cites of those the commit touched.
    pub(super) path: String,
}

/// How the listed parts stand at one commit of each repository.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Standing {
    pub(super) parts: Vec<ListedPart>,
    /// Each commit behind the parts once.
    pub(super) changes: Vec<ChangeSince>,
}

/// The code every document of the vault cites, by its vault-relative path, as `EvidenceRows` reads
/// it from a held folder. O(documents).
fn cited_by_document(vault_path: &str) -> Result<HashMap<String, Vec<String>>, String> {
    let root = GrantedVault::named(vault_path)?
        .open()
        .map_err(|error| error.to_string())?;
    let (loaded, _) = LoadedVault::load_readable(&root, &DocumentCache::new())
        .map_err(|error| error.to_string())?;
    let documents = loaded.documents();
    let stated = documents.iter().filter_map(|document| {
        let slug = document.frontmatter().text("slug")?.trim();
        (!slug.is_empty()).then_some((slug, document.frontmatter()))
    });
    let filed = documents
        .iter()
        .map(|document| (document.slug(), document.frontmatter()));
    let paths = CitedPaths::of(stated.chain(filed));
    Ok(documents
        .iter()
        .map(|document| {
            let cited = paths.judged_by(document.slug(), document.frontmatter());
            (format!("{}.md", document.slug()), cited)
        })
        .collect())
}

/// A listed part with the code it cites.
struct Part {
    row: ListedRow,
    /// The place of its code in `CodeSources::sources`.
    source: usize,
    concept: EvidenceConcept,
}

/// How `rows` stand now; a row whose document or code folder is not there is left out. `None` when
/// a repository kept moving.
pub(super) fn standing(
    kept: &KeptDates,
    vault_path: &str,
    rows: Vec<ListedRow>,
) -> Result<Option<Standing>, String> {
    let vault = Path::new(vault_path);
    let sources = CodeSources::of(vault)?.sources;
    let mut cited = cited_by_document(vault_path)?;
    let parts: Vec<Part> = rows
        .into_iter()
        .take(MARKS_MAX)
        .filter_map(|row| {
            let source = sources.iter().position(|source| match &row.source {
                None => !source.connected,
                Some(root) => source.connected && source.reached && source.root == *root,
            })?;
            let concept = EvidenceConcept {
                slug: row.document.clone(),
                kind: String::new(),
                doc_path: row.document.clone(),
                evidence_paths: cited.remove(&row.document)?,
            };
            Some(Part {
                row,
                source,
                concept,
            })
        })
        .collect();
    if parts.is_empty() {
        return Ok(Some(Standing::default()));
    }
    let documents: Vec<String> = parts.iter().map(|part| part.row.document.clone()).collect();
    let wanted: Vec<_> = sources
        .into_iter()
        .enumerate()
        .map(|(at, source)| {
            let of_source = parts.iter().filter(|part| part.source == at);
            let files: HashSet<&String> = of_source
                .flat_map(|part| &part.concept.evidence_paths)
                .collect();
            (source, files.into_iter().cloned().collect::<Vec<_>>())
        })
        .collect();
    let heads = || -> Vec<Option<String>> {
        wanted
            .iter()
            .map(|(source, _)| read_head(Path::new(&source.root)).ok().flatten())
            .collect()
    };
    let mut before = heads();
    for _ in 0..MAX_ATTEMPTS {
        let history = FolderHistory::read(kept, vault, &documents, wanted.clone())?;
        let after = heads();
        if let Some(history) = history.filter(|_| before == after) {
            return Ok(Some(Standing::of(kept, &history, parts, &after)));
        }
        before = after;
    }
    Ok(None)
}

impl Standing {
    /// `heads` are those of `history.facts.code`, in its order.
    fn of(
        kept: &KeptDates,
        history: &FolderHistory,
        parts: Vec<Part>,
        heads: &[Option<String>],
    ) -> Self {
        let facts = &history.facts;
        let moved = facts.code.iter().enumerate().map(|(at, code)| {
            let of_source = parts.iter().filter(|part| part.source == at);
            let concepts: Vec<_> = of_source.map(|part| part.concept.clone()).collect();
            moved_pairs(&concepts, changes(facts, code))
        });
        let unchanged = history.unchanged(kept, moved.collect());
        let head_at = |source: usize| heads.get(source).cloned().flatten();
        let mut behind = Behind::default();
        for (at, code) in facts.code.iter().enumerate() {
            let of_source = parts.iter().filter(|part| part.source == at);
            behind.read(facts, code, head_at(at).as_deref(), of_source);
        }
        let parts = parts.into_iter().filter_map(|part| {
            let code = facts.code.get(part.source)?;
            let judged = judge_concept(
                &part.concept,
                changes(facts, code),
                unchanged.get(part.source),
            );
            let last_moved = judged.last_moved().map(|moved| &moved.path);
            let commit = last_moved.and_then(|path| code.cited.get(path)?.last_commit.as_ref());
            let name_now = last_moved.map(|path| code.name_now(path));
            let is_listed = judged.gone.is_empty()
                && name_now == Some(part.row.path.as_str())
                && commit == part.row.commit.as_ref();
            let changes = behind.by_document.remove(&part.row.document);
            Some(ListedPart {
                changes,
                seen: SeenPart {
                    document: part.row.document,
                    source: part.row.source,
                    head: head_at(0)?,
                    code_head: head_at(part.source)?,
                    moved_to: moved_names(code, &part.concept.evidence_paths),
                    files: part.concept.evidence_paths,
                },
                is_listed,
            })
        });
        Self {
            parts: parts.collect(),
            changes: behind.changes,
        }
    }
}

fn moved_names(code: &CodeFacts, cited: &[String]) -> Vec<String> {
    let later = cited.iter().flat_map(|path| code.later_names(path));
    later.cloned().collect()
}

/// The commits behind the listed parts.
#[derive(Default)]
struct Behind {
    changes: Vec<ChangeSince>,
    /// By document; one Git could not say of, or that cites a path Git cannot be asked about, is not
    /// here.
    by_document: HashMap<String, Vec<PartChange>>,
}

impl Behind {
    /// Adds the parts whose code is in the repository `code` tells of.
    fn read<'a>(
        &mut self,
        facts: &GitFacts,
        code: &CodeFacts,
        head: Option<&str>,
        parts: impl Iterator<Item = &'a Part>,
    ) {
        let is_folder = |file: &str| code.cited.get(file).is_some_and(|change| change.is_dir);
        let (documents, checked): (Vec<&String>, Vec<Checked<'_>>) = parts
            .filter_map(|part| {
                let dated = facts.documents.get(&part.row.document)?;
                let cited = &part.concept.evidence_paths;
                let moved_to = moved_names(code, cited);
                let files = cited
                    .iter()
                    .chain(&moved_to)
                    .filter(|file| !is_folder(file))
                    .map(|file| RepoPath::new(file))
                    .collect::<Option<Vec<_>>>()?;
                let checked = Checked {
                    at: code.compared_from(dated.last_commit.as_deref()?)?,
                    files,
                };
                Some((&part.row.document, checked))
            })
            .unzip();
        let root = Path::new(&code.source.root);
        let Some(since) = head
            .filter(|_| !checked.is_empty())
            .and_then(|head| commits_since(root, head, &checked))
        else {
            return;
        };
        let commits = since.iter().flatten().map(|touch| &touch.commit).collect();
        let Some(described) = described(root, &commits) else {
            return;
        };
        let mut places: HashMap<&String, usize> = HashMap::new();
        for (commit, change) in &described {
            places.insert(commit, self.changes.len());
            self.changes.push(change.clone());
        }
        for (document, touches) in documents.into_iter().zip(&since) {
            let changes: Option<Vec<PartChange>> = touches
                .iter()
                .map(|touch| {
                    Some(PartChange {
                        change: *places.get(&touch.commit)?,
                        path: touch.file.clone(),
                    })
                })
                .collect();
            if let Some(changes) = changes {
                self.by_document.insert(document.clone(), changes);
            }
        }
    }
}

fn changes<'a>(facts: &'a GitFacts, code: &'a CodeFacts) -> Changes<'a> {
    Changes {
        documents: &facts.documents,
        cited: &code.cited,
    }
}

/// The documents of a press, by whether each part is still what the person saw.
#[derive(Default)]
pub(super) struct Pressed {
    pub(super) as_seen: Vec<RecheckDocument>,
    /// The document says something else than it did.
    pub(super) changed: Vec<String>,
    /// The code the part cites differs, it cites other code, or nothing says what was seen.
    pub(super) code_moved: Vec<String>,
    /// It was listed at a commit `head` does not hold, as after an amend or on another branch.
    pub(super) off_branch: Vec<String>,
}

/// Compares each document and its code at `head`, which the commit is then made on, with what
/// `seen` holds of it.
pub(super) fn compare_with_seen(
    vault: &Vault,
    vault_path: &str,
    head: &str,
    seen: &[SeenPart],
    documents: Vec<RecheckDocument>,
) -> Result<Pressed, String> {
    let code = CodeRoots::of(vault_path)?;
    let cited = cited_by_document(vault_path)?;
    let mut since = ChangedSince::default();
    let mut on_branch: HashMap<&String, bool> = HashMap::new();
    let mut pressed = Pressed::default();
    for document in documents {
        let Some(part) = seen
            .iter()
            .find(|part| part.document == document.path)
            .filter(|part| is_commit_name(&part.head) && is_commit_name(&part.code_head))
        else {
            pressed.code_moved.push(document.path);
            continue;
        };
        let is_on_branch = *on_branch.entry(&part.head).or_insert_with(|| {
            let args = ["merge-base", "--is-ancestor", &part.head, head];
            part.head == head || run_git(&vault.repo_root, &args).is_ok_and(|out| out.success)
        });
        if !is_on_branch {
            pressed.off_branch.push(document.path);
            continue;
        }
        let then = vault.committed(&part.head, &vault.repo_path(&document.path)?);
        if then.is_none_or(|then| without_marks(&then) != without_marks(&document.before)) {
            pressed.changed.push(document.path);
            continue;
        }
        let root = code.root(part.source.as_deref());
        let cites_the_same = cited.get(&document.path) == Some(&part.files);
        let is_as_seen = root.is_some_and(|root| {
            let now = match part.source {
                None => Some(head.to_string()),
                Some(_) => read_head(&root).ok().flatten(),
            };
            let files = part.files.iter().chain(&part.moved_to);
            cites_the_same
                && now.is_some_and(|now| !since.reaches(&root, &part.code_head, &now, files))
        });
        if is_as_seen {
            pressed.as_seen.push(document);
        } else {
            pressed.code_moved.push(document.path);
        }
    }
    Ok(pressed)
}

/// The files that differ between two commits of a repository, each pair of commits read once.
#[derive(Default)]
struct ChangedSince(HashMap<(PathBuf, String, String), Option<HashSet<String>>>);

impl ChangedSince {
    /// Whether one of `files` differs; `true` when Git cannot say. A folder is not looked into, as
    /// the list never calls a part changed for one, and a note that only gained a mark is as it was.
    fn reaches<'a>(
        &mut self,
        root: &Path,
        from: &str,
        to: &str,
        files: impl Iterator<Item = &'a String>,
    ) -> bool {
        if from == to {
            return false;
        }
        let key = (root.to_path_buf(), from.to_string(), to.to_string());
        let changed = self
            .0
            .entry(key)
            .or_insert_with(|| paths_differing(root, from, to).ok());
        let Some(changed) = changed else {
            return true;
        };
        files
            .filter_map(|file| RepoPath::new(file))
            .filter(|file| changed.contains(file.as_str()))
            .any(|file| {
                !root.join(file.as_str()).is_dir() && !only_marked(root, from, to, file.as_str())
            })
    }
}

/// The files that are not the same at two commits, a moved one by both its names.
fn paths_differing(top: &Path, from: &str, to: &str) -> Result<HashSet<String>, String> {
    let args = [
        "diff-tree",
        "-r",
        "-z",
        "--name-only",
        "--no-renames",
        from,
        to,
    ];
    let names = succeeded(top, &args)?;
    let names = names.split('\0').filter(|name| !name.is_empty());
    Ok(names.map(str::to_string).collect())
}

fn only_marked(root: &Path, from: &str, to: &str, file: &str) -> bool {
    let text_at = |commit| committed_text(root, commit, file).map(|text| without_marks(&text));
    file.ends_with(".md") && text_at(from).is_some_and(|then| text_at(to) == Some(then))
}
