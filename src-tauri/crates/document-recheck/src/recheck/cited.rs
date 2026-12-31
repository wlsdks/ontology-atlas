//! The lines a document gives as its evidence, as they stood when it was last checked and as they
//! stand now. A cite's line numbers are those of the commit that wrote it, so they are first
//! carried to the commit the document is compared from, and what changed since is told of those
//! lines alone.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use atlas_contract::{Budget, Count, Halt, Late, List, Moment, Text, wire};
use build_depth::{Cite, cites_in};
use folder_answers::evidence::{AROUND, CodeFacts, CodeSource, GitFacts};
use hardened_git::{BlobAt, RepoPath, each_at_once};
use source_scan::place_folder;
use vault_validation::{CodeBaselines, PathChange};

use self::description::description_in;
use self::files_at::FilesAt;
use self::line_ranges::{Change, LineRange, changes_of, clip_patch, kept_patch};
use super::causes::{CAUSES_MAX, commit_causes, removal_of};
use super::{
    CodeRoots, CodeSince, DIFF_READ_CEILING, DiffExtent, MARKS_MAX, RecheckDiffRequest, cited_diff,
    hardened_repository, is_commit_name,
};
use crate::bounded_read::read_bounded_git_within;
use crate::code_sources::CodeSources;
use crate::evidence::folder_history::FolderHistory;
use crate::kept_dates::KeptDates;
use crate::repo::{read_head, required_top};
use crate::runner::run_git_read_lines_bounded;
use connected_code::code_reader::refusal::path_refusal;
use granted_vault::GrantedVault;

mod description;
mod files_at;
mod line_ranges;
#[cfg(test)]
mod tests;

/// Places of one document that are read; a document that cites more says so of the first ones.
const PLACES_MAX: usize = 24;
/// More characters than a path has.
const PATH_CHARS: usize = 4_096;
/// Documents read at once: each runs a few short Git reads of its own.
const READERS: usize = 6;
/// What one read of the search for a removed file may print: the renames of one commit.
const REMOVAL_READ_CEILING: usize = 1024 * 1024;
/// Of a commit's subject, which may be of any length.
const SUBJECT_CHARS: usize = 300;
/// The whole of one file with its changes, before it is cut to the cited lines.
const WHOLE_FILE: DiffExtent = DiffExtent {
    context: "-U1000000",
    max_lines: 60_000,
    max_bytes: DIFF_READ_CEILING,
};

#[wire(input)]
#[derive(Debug, Clone)]
pub(crate) struct AskedDocument {
    /// Vault-relative.
    document: Text<PATH_CHARS>,
    /// The connected code folder its files are in; `null` for the repository around the vault.
    source: Option<Text<PATH_CHARS>>,
}

pub(crate) type AskedDocuments = List<AskedDocument, MARKS_MAX>;

/// Git could not be read here.
pub(crate) struct Unread;

#[wire(output)]
#[derive(Debug)]
pub(crate) struct CitedCode {
    document: String,
    /// What the document on disk says above its first section; `null` when it says nothing there or
    /// the lines were not asked for.
    says: Option<String>,
    /// When the document last changed, which is when its places were last held to be right.
    compared_at: Option<Moment>,
    /// In the order the document cites them; empty for one that cites no line.
    places: Vec<CitedPlace>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RemovingCommit {
    commit: String,
    subject: String,
    committed_at: Moment,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CitedPlace {
    /// Its name and lines when the document was last checked.
    path: String,
    start: Count,
    end: Count,
    /// Its name now; `null` for a file that is gone.
    path_now: Option<String>,
    /// Of those lines, how many are no longer there as they were.
    changed: Count,
    /// Lines written between them, in place of none.
    added: Count,
    /// The lines and what stands in their place, as one hunk of a diff, which removes and adds
    /// nothing where they stayed the same; `null` when they were not asked for or may not be shown.
    patch: Option<String>,
    /// The commit that took the file away; `null` for one that is there, and without the lines.
    removed_by: Option<RemovingCommit>,
    /// The code reader refuses the file, or its text may hold a secret.
    refused: bool,
}

/// For each document, the lines it cites and how many of them changed. With `with_lines`, the lines
/// too.
pub(crate) fn cited_code(
    kept: &KeptDates,
    vault: &GrantedVault,
    asked: AskedDocuments,
    with_lines: bool,
    budget: &Budget,
) -> Result<Vec<CitedCode>, Halt<Unread>> {
    let mut cited = compared_code(kept, vault, asked, with_lines, budget)?;
    if with_lines {
        for code in &mut cited {
            budget.left()?;
            code.says = description_in(vault, &code.document);
        }
    }
    Ok(cited)
}

/// A cite and the commit of the vault's repository that wrote its line.
struct WrittenCite {
    cite: Cite,
    commit: String,
}

struct CitingDocument {
    request: AskedDocument,
    /// The place of its code in `CodeSources::sources`.
    source: usize,
    cites: Vec<WrittenCite>,
}

fn compared_code(
    kept: &KeptDates,
    vault: &GrantedVault,
    asked: AskedDocuments,
    with_lines: bool,
    budget: &Budget,
) -> Result<Vec<CitedCode>, Halt<Unread>> {
    let unread = |_| Halt::Refused(Unread);
    let code = CodeRoots::around(vault).map_err(unread)?;
    let sources = CodeSources::of(vault).map_err(unread)?.sources;
    let asked_of_source: Vec<(AskedDocument, usize)> = asked
        .into_vec()
        .into_iter()
        .filter_map(|request| {
            let source = place_of(&sources, request.source.as_ref().map(Text::as_str))?;
            Some((request, source))
        })
        .collect();
    let names: Vec<&str> = asked_of_source
        .iter()
        .map(|(request, _)| request.document.as_str())
        .collect();
    let citing = CitingNow::read(vault, &names);
    let documents = each_at_once(READERS, &asked_of_source, |(request, source)| {
        budget.left()?;
        Ok(CitingDocument {
            cites: written_cites(vault, request.document.as_str(), &citing, budget)?,
            request: request.clone(),
            source: *source,
        })
    });
    let documents: Vec<CitingDocument> = documents.into_iter().collect::<Result<_, Late>>()?;
    let Some(history) = history_of(kept, vault, &sources, &documents).map_err(unread)? else {
        return Ok(Vec::new());
    };
    budget.left()?;
    let baselines = baselines_of_cites(&code, &history, &documents);
    let heads: Vec<Option<String>> = sources
        .iter()
        .map(|source| read_head(Path::new(&source.root)).ok().flatten())
        .collect();
    let facts = &history.facts;
    let files = files_of_cites(facts, &heads, &baselines, &documents, budget)?;
    let read = each_at_once(READERS, &documents, |document| {
        budget.left()?;
        let dated = facts.documents.get(document.request.document.as_str());
        let compared_at = dated.and_then(|dated| Moment::parse(dated.last_changed_at.as_deref()?));
        let compared = || {
            let code_facts = facts.code.get(document.source)?;
            Some(Compared {
                code: &code,
                facts: code_facts,
                head: heads.get(document.source)?.as_deref()?,
                from: code_facts.compared_from(dated?.last_commit.as_deref()?)?,
                source: document.request.source.as_ref().map(Text::as_str),
                baselines: baselines.get(document.source)?.as_ref(),
                files: files.get(document.source)?,
                budget,
            })
        };
        let places = match compared() {
            Some(compared) => compared.places(&document.cites, with_lines)?,
            None => Vec::new(),
        };
        Ok(CitedCode {
            document: document.request.document.as_str().to_string(),
            says: None,
            compared_at,
            places,
        })
    });
    Ok(read.into_iter().collect::<Result<_, Late>>()?)
}

fn place_of(sources: &[CodeSource], named: Option<&str>) -> Option<usize> {
    match named {
        None => sources.get(AROUND).map(|_| AROUND),
        Some(root) => sources
            .iter()
            .position(|source| source.connected && source.reached && source.root == root),
    }
}

/// The commit the documents are read at, and those of them that cite no line there: they need no
/// `git blame`, which reads the history of every line of a document.
struct CitingNow {
    at: String,
    without_cite: HashSet<String>,
}

impl CitingNow {
    fn read(vault: &GrantedVault, documents: &[&str]) -> Self {
        let read = Self::known(vault, documents);
        // Every document is asked with its history then.
        read.unwrap_or_else(|| Self {
            at: "HEAD".to_string(),
            without_cite: HashSet::new(),
        })
    }

    fn known(vault: &GrantedVault, documents: &[&str]) -> Option<Self> {
        let top = required_top(vault).ok()?;
        let folder = place_folder(top.as_path(), vault).ok()?.path;
        let repository = hardened_repository(top.as_path());
        let commit = repository.head().ok()??;
        let named: Vec<(&str, BlobAt)> = documents
            .iter()
            .filter_map(|document| {
                let path = folder.join(&RepoPath::new(document)?);
                let commit = commit.clone();
                Some((*document, BlobAt { commit, path }))
            })
            .collect();
        let blobs: Vec<BlobAt> = named.iter().map(|(_, blob)| blob.clone()).collect();
        let texts = repository.blobs(&blobs).ok()?;
        let cites_none = |text: &[u8]| {
            let text = String::from_utf8_lossy(text);
            body_lines(text.lines()).all(|line| cites_in(line).is_empty())
        };
        let without_cite = named
            .iter()
            .zip(&texts)
            .filter(|(_, text)| text.as_deref().is_some_and(cites_none))
            .map(|((document, _), _)| (*document).to_string())
            .collect();
        Some(Self {
            at: commit.as_str().to_string(),
            without_cite,
        })
    }
}

/// The lines after the frontmatter, which names files and never lines.
fn body_lines<'a>(lines: impl Iterator<Item = &'a str>) -> impl Iterator<Item = &'a str> {
    let mut fences = 0;
    lines.filter(move |line| {
        let is_fence = fences < 2 && line.trim_end() == "---";
        fences += usize::from(is_fence);
        !is_fence && fences != 1
    })
}

/// The cites of a document's body with the commit that wrote each. O(lines of the document).
fn written_cites(
    vault: &Path,
    document: &str,
    citing: &CitingNow,
    budget: &Budget,
) -> Result<Vec<WrittenCite>, Late> {
    if path_refusal(document).is_some()
        || document.starts_with('-')
        || citing.without_cite.contains(document)
    {
        return Ok(Vec::new());
    }
    let blame = ["blame", "--porcelain", &citing.at, "--", document];
    let printed = read_bounded_git_within(vault, &blame, DIFF_READ_CEILING, budget.left()?);
    budget.left()?;
    Ok(printed.map_or_else(
        |_| Vec::new(),
        |out| cites_of_blame(&String::from_utf8_lossy(&out.bytes)),
    ))
}

fn cites_of_blame(blame: &str) -> Vec<WrittenCite> {
    let mut written = Vec::new();
    let mut seen = HashSet::new();
    let mut commit = "";
    let mut fences = 0;
    let mut starts_line = true;
    for line in blame.lines() {
        let Some(text) = line.strip_prefix('\t') else {
            if starts_line {
                commit = line.split(' ').next().unwrap_or_default();
                starts_line = false;
            }
            continue;
        };
        starts_line = true;
        if fences < 2 && text.trim_end() == "---" {
            fences += 1;
            continue;
        }
        // The frontmatter names files, never lines.
        if fences == 1 {
            continue;
        }
        for cite in cites_in(text) {
            if seen.insert((cite.path.clone(), cite.start_line, cite.end_line)) {
                written.push(WrittenCite {
                    cite,
                    commit: commit.to_string(),
                });
            }
        }
    }
    written
}

fn history_of(
    kept: &KeptDates,
    vault: &Path,
    sources: &[CodeSource],
    documents: &[CitingDocument],
) -> Result<Option<FolderHistory>, String> {
    let names: Vec<String> = documents
        .iter()
        .map(|document| document.request.document.as_str().to_string())
        .collect();
    let wanted = sources
        .iter()
        .enumerate()
        .map(|(at, source)| {
            let of_source = documents.iter().filter(|document| document.source == at);
            let files: HashSet<&String> = of_source
                .flat_map(|document| &document.cites)
                .map(|written| &written.cite.path)
                .filter(|path| path_refusal(path).is_none())
                .collect();
            (source.clone(), files.into_iter().cloned().collect())
        })
        .collect();
    FolderHistory::read(kept, vault, &names, wanted)
}

/// Per source, the commit of a connected repository that each cite was written against; `None` for
/// the repository around the vault, where the two are one commit.
fn baselines_of_cites(
    code: &CodeRoots,
    history: &FolderHistory,
    documents: &[CitingDocument],
) -> Vec<Option<CodeBaselines>> {
    let sources = history.facts.code.iter().enumerate();
    sources
        .map(|(at, facts)| {
            facts.baselines.as_ref()?;
            let commits: HashSet<String> = documents
                .iter()
                .filter(|document| document.source == at)
                .flat_map(|document| &document.cites)
                .map(|written| written.commit.clone())
                .collect();
            let distinct: Vec<String> = commits.into_iter().collect();
            let causes: Vec<_> = distinct
                .chunks(CAUSES_MAX)
                .map(|page| commit_causes(&code.around, page))
                .collect::<Result<_, _>>()
                .ok()?;
            let written: Vec<PathChange> = causes
                .into_iter()
                .flatten()
                .map(|cause| PathChange {
                    exists: true,
                    is_dir: false,
                    last_changed_at: Some(cause.committed_at),
                    last_commit: Some(cause.commit),
                    later_names: Vec::new(),
                    differs_from_check: None,
                })
                .collect();
            let repository = hardened_repository(Path::new(&facts.source.root));
            let head = repository.head().ok()??;
            CodeBaselines::read(&repository, &head, &written).ok()
        })
        .collect()
}

/// Per source, the files its documents' cites may name at the commits they are compared at.
fn files_of_cites(
    facts: &GitFacts,
    heads: &[Option<String>],
    baselines: &[Option<CodeBaselines>],
    documents: &[CitingDocument],
    budget: &Budget,
) -> Result<Vec<FilesAt>, Late> {
    let sources = facts.code.iter().enumerate();
    sources
        .map(|(at, code)| {
            let mut asked: HashMap<&str, HashSet<&str>> = HashMap::new();
            for document in documents.iter().filter(|document| document.source == at) {
                let dated = facts.documents.get(document.request.document.as_str());
                let from =
                    dated.and_then(|dated| code.compared_from(dated.last_commit.as_deref()?));
                for written in document.cites.iter().take(PLACES_MAX) {
                    let written_against = match baselines.get(at).and_then(Option::as_ref) {
                        None => Some(written.commit.as_str()),
                        Some(baselines) => baselines.of(&written.commit),
                    };
                    let head = heads.get(at).and_then(Option::as_deref);
                    let path = &written.cite.path;
                    for commit in [from, written_against, head].into_iter().flatten() {
                        let names = asked.entry(commit).or_default();
                        names.insert(path);
                        names.extend(code.later_names(path).iter().map(String::as_str));
                    }
                }
            }
            budget.left()?;
            Ok(FilesAt::read(Path::new(&code.source.root), &asked))
        })
        .collect()
}

/// Cited lines where they stood at the commit the document is compared from.
struct Stood<'a> {
    path: String,
    lines: LineRange,
    cited_as: &'a str,
    /// Git could carry the lines there from the commit that wrote them; else they are as written.
    is_followed: bool,
}

/// One document's code: where it is compared from and to.
struct Compared<'a> {
    code: &'a CodeRoots,
    facts: &'a CodeFacts,
    head: &'a str,
    from: &'a str,
    source: Option<&'a str>,
    baselines: Option<&'a CodeBaselines>,
    files: &'a FilesAt,
    budget: &'a Budget,
}

impl Compared<'_> {
    fn places(&self, cites: &[WrittenCite], with_lines: bool) -> Result<Vec<CitedPlace>, Late> {
        let mut stood: Vec<Stood<'_>> = Vec::new();
        for written in cites.iter().take(PLACES_MAX) {
            self.budget.left()?;
            let Some(found) = self.lines_when_checked(written) else {
                continue;
            };
            let overlapping = stood.iter_mut().find(|other| {
                other.path == found.path
                    && other.is_followed == found.is_followed
                    && other.lines.touches(found.lines)
            });
            match overlapping {
                Some(other) => other.lines = other.lines.joined(found.lines),
                None => stood.push(found),
            }
        }
        let mut since = HashMap::new();
        let mut places = Vec::with_capacity(stood.len());
        for cited in stood {
            self.budget.left()?;
            let mut place = self.place(&cited);
            if with_lines && !place.refused && cited.is_followed {
                self.budget.left()?;
                place.removed_by = self.removal_of(&place);
                self.budget.left()?;
                self.show_lines(&mut place, cited.lines, &mut since);
            }
            places.push(place);
        }
        // A read that ran out of time answered nothing, which is not that nothing changed.
        self.budget.left()?;
        Ok(places)
    }

    fn root(&self) -> &Path {
        Path::new(&self.facts.source.root)
    }

    /// The name the file cited as `path` had at `commit`.
    fn name_at(&self, commit: &str, path: &str) -> Option<String> {
        std::iter::once(path)
            .chain(self.facts.later_names(path).iter().map(String::as_str))
            .find(|name| self.files.is_file(self.root(), commit, name))
            .map(str::to_string)
    }

    /// The cited lines at the commit the document is compared from; `None` when the file was not
    /// there or nothing of them was.
    fn lines_when_checked<'a>(&self, written: &'a WrittenCite) -> Option<Stood<'a>> {
        let cite = &written.cite;
        if path_refusal(&cite.path).is_some() || !is_commit_name(&written.commit) {
            return None;
        }
        let lines = LineRange::new(cite.start_line, cite.end_line)?;
        let stood = |path, lines, is_followed| Stood {
            path,
            lines,
            cited_as: &cite.path,
            is_followed,
        };
        let name = self.name_at(self.from, &cite.path)?;
        let written_against = match self.baselines {
            None => written.commit.as_str(),
            Some(baselines) => baselines.of(&written.commit)?,
        };
        if written_against == self.from {
            return Some(stood(name, lines, true));
        }
        let before = self.name_at(written_against, &cite.path)?;
        let Some(between) = self.changes((written_against, &before), (self.from, &name)) else {
            return Some(stood(name, lines, false));
        };
        Some(stood(name, lines.carried_over(&between)?, true))
    }

    fn changes(&self, from: (&str, &str), to: (&str, &str)) -> Option<Vec<Change>> {
        if self.files.are_the_same(from, to) {
            return Some(Vec::new());
        }
        let ends = [
            format!("{}:{}", from.0, from.1),
            format!("{}:{}", to.0, to.1),
        ];
        let args = ["diff", "-w", "--no-color", "-U0", &ends[0], &ends[1]];
        let left = self.budget.left().ok()?;
        let out = read_bounded_git_within(self.root(), &args, DIFF_READ_CEILING, left).ok()?;
        (!out.truncated).then(|| changes_of(&String::from_utf8_lossy(&out.bytes)))
    }

    fn place(&self, stood: &Stood<'_>) -> CitedPlace {
        let (path, lines) = (stood.path.clone(), stood.lines);
        let path_now = self.name_at(self.head, stood.cited_as);
        let counts = match &path_now {
            None => Some((lines.len(), 0)),
            Some(_) if !stood.is_followed => None,
            Some(now) => self
                .changes((self.from, &path), (self.head, now))
                .map(|changes| lines.changed_by(&changes)),
        };
        // What Git could not count is told as changed, so that a person looks.
        let (changed, added) = counts.unwrap_or((lines.len(), 0));
        CitedPlace {
            start: count_of(lines.start),
            end: count_of(lines.end),
            path_now,
            changed: count_of(changed),
            added: count_of(added),
            patch: None,
            removed_by: None,
            refused: path_refusal(&path).is_some(),
            path,
        }
    }

    fn removal_of(&self, place: &CitedPlace) -> Option<RemovingCommit> {
        if place.path_now.is_some() {
            return None;
        }
        let read = |args: &[&str]| {
            let left = self.budget.left().map_err(|_| "late")?;
            let out = read_bounded_git_within(self.root(), args, REMOVAL_READ_CEILING, left)?;
            let text = (!out.truncated).then(|| String::from_utf8_lossy(&out.bytes).into_owned());
            text.ok_or_else(|| "unreadable".to_string())
        };
        let removal = removal_of(&read, self.from, self.head, &place.path).ok()??;
        Some(RemovingCommit {
            commit: removal.commit,
            subject: removal.subject.chars().take(SUBJECT_CHARS).collect(),
            committed_at: Moment::parse(&removal.committed_at)?,
        })
    }

    fn show_lines(
        &self,
        place: &mut CitedPlace,
        lines: LineRange,
        read: &mut HashMap<PathBuf, CodeSince>,
    ) {
        let now = place.path_now.clone().unwrap_or_else(|| place.path.clone());
        let earlier_names = if now == place.path {
            Vec::new()
        } else {
            vec![place.path.clone()]
        };
        let names = [now.clone(), place.path.clone()];
        let request = RecheckDiffRequest {
            commit: self.from.to_string(),
            path: now,
            earlier_names,
            source: self.source.map(ToString::to_string),
        };
        let answer = cited_diff(self.code, read, request, WHOLE_FILE);
        place.refused = answer.refused;
        let Some(diff) = answer.diff else { return };
        if !diff.is_empty() {
            place.patch = clip_patch(&diff, lines, answer.cut);
        } else if place.path_now.is_some()
            && let Some(patch) = self.kept_lines(&place.path, lines)
        {
            place.refused = read
                .values()
                .any(|since| since.holds_secret_line(self.from, &names, &patch));
            place.patch = (!place.refused).then_some(patch);
        }
    }

    /// The cited lines of a file that is the same at both ends, whose diff is empty; read where the
    /// secrets were looked for, since `HEAD` may have moved.
    fn kept_lines(&self, path: &str, lines: LineRange) -> Option<String> {
        let object = format!("{}:{path}", self.from);
        let read = run_git_read_lines_bounded(
            self.root(),
            &["cat-file", "blob", &object],
            lines.end,
            DIFF_READ_CEILING,
            DIFF_READ_CEILING,
        );
        let text = read.ok().filter(|out| out.success)?;
        kept_patch(&text.kept, lines)
    }
}

fn count_of(lines: usize) -> Count {
    Count::of(u64::try_from(lines).unwrap_or(u64::MAX))
}
