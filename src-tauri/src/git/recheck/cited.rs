//! The lines a document gives as its evidence, as they stood when it was last checked and as they
//! stand now. A cite's line numbers are those of the commit that wrote it, so they are first
//! carried to the commit the document is compared from, and what changed since is told of those
//! lines alone.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use atlas_contract::{
    Budget, Count, Definite, Halt, Late, Moment, PageType, Text, WireInput, wire,
};
use build_depth::{Cite, cites_in};
use folder_answers::evidence::{AROUND, CodeFacts, CodeSource};
use serde::Deserialize;
use vault_validation::{CodeBaselines, PathChange};

use self::description::description_in;
use self::line_ranges::{Change, LineRange, changes_of, clip_patch};
use super::causes::commit_causes;
use super::{
    CodeRoots, CodeSince, DIFF_READ_CEILING, DiffExtent, MARKS_MAX, RecheckDiffRequest, cited_diff,
    hardened_repository, is_commit_name,
};
use crate::code_reader::refusal::path_refusal;
use crate::git::code_sources::CodeSources;
use crate::git::document::is_file_at;
use crate::git::evidence::folder_history::FolderHistory;
use crate::git::kept_dates::KeptDates;
use crate::git::repo::read_head;
use crate::git::runner::run_git;
use crate::vault::GrantedVault;

mod description;
mod line_ranges;
#[cfg(test)]
mod tests;

/// Places of one document that are read; a document that cites more says so of the first ones.
const PLACES_MAX: usize = 24;
/// More characters than a path has.
const PATH_CHARS: usize = 4_096;
/// Documents read at once: each runs a few short Git reads of its own.
const READERS: usize = 6;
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

#[derive(Debug, Deserialize, PageType)]
#[serde(try_from = "Vec<AskedDocument>")]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct AskedDocuments(Vec<AskedDocument>);

impl TryFrom<Vec<AskedDocument>> for AskedDocuments {
    type Error = String;

    fn try_from(documents: Vec<AskedDocument>) -> Result<Self, Self::Error> {
        if documents.len() > MARKS_MAX {
            return Err(format!("more than {MARKS_MAX} documents"));
        }
        Ok(Self(documents))
    }
}

impl WireInput for AskedDocuments {}
impl Definite for AskedDocuments {}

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
    /// The lines and what stands in their place, as one hunk of a diff; `null` when they were not
    /// asked for, did not change, or may not be shown.
    patch: Option<String>,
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
        let folder = vault.open().map_err(|_| Halt::Refused(Unread))?;
        for code in &mut cited {
            code.says = description_in(&folder, &code.document);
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
    let documents = in_parallel(asked.0, |request| {
        budget.left()?;
        let source = place_of(&sources, request.source.as_ref().map(Text::as_str));
        Ok(source.map(|source| CitingDocument {
            cites: written_cites(vault, request.document.as_str()),
            request,
            source,
        }))
    });
    let documents: Vec<CitingDocument> = documents
        .into_iter()
        .filter_map(Result::transpose)
        .collect::<Result<_, Late>>()?;
    let Some(history) = history_of(kept, vault, &sources, &documents).map_err(unread)? else {
        return Ok(Vec::new());
    };
    let baselines = baselines_of_cites(&code, &history, &documents);
    let heads: Vec<Option<String>> = sources
        .iter()
        .map(|source| read_head(Path::new(&source.root)).ok().flatten())
        .collect();
    let read = in_parallel(documents, |document| {
        budget.left()?;
        let facts = &history.facts;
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
            })
        };
        let places = compared().map_or_else(Vec::new, |compared| {
            compared.places(&document.cites, with_lines)
        });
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

/// The cites of a document's body with the commit that wrote each. O(lines of the document).
fn written_cites(vault: &Path, document: &str) -> Vec<WrittenCite> {
    if path_refusal(document).is_some() || document.starts_with('-') {
        return Vec::new();
    }
    let blame = ["blame", "--line-porcelain", "HEAD", "--", document];
    match run_git(vault, &blame) {
        Ok(out) if out.success => cites_of_blame(&out.stdout),
        _ => Vec::new(),
    }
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
            let commits: Vec<String> = documents
                .iter()
                .filter(|document| document.source == at)
                .flat_map(|document| &document.cites)
                .map(|written| written.commit.clone())
                .collect();
            let written: Vec<PathChange> = commit_causes(&code.around, &commits)
                .ok()?
                .into_iter()
                .map(|cause| PathChange {
                    exists: true,
                    is_dir: false,
                    last_changed_at: Some(cause.committed_at),
                    last_commit: Some(cause.commit),
                    later_names: Vec::new(),
                })
                .collect();
            let repository = hardened_repository(Path::new(&facts.source.root));
            let head = repository.head().ok()??;
            CodeBaselines::read(&repository, &head, &written).ok()
        })
        .collect()
}

/// One document's code: where it is compared from and to.
struct Compared<'a> {
    code: &'a CodeRoots,
    facts: &'a CodeFacts,
    head: &'a str,
    from: &'a str,
    source: Option<&'a str>,
    baselines: Option<&'a CodeBaselines>,
}

impl Compared<'_> {
    fn places(&self, cites: &[WrittenCite], with_lines: bool) -> Vec<CitedPlace> {
        let mut stood: Vec<(String, LineRange, &str)> = Vec::new();
        for written in cites.iter().take(PLACES_MAX) {
            let Some((path, lines)) = self.lines_when_checked(written) else {
                continue;
            };
            let overlapping = stood
                .iter_mut()
                .find(|(other, range, _)| *other == path && range.touches(lines));
            match overlapping {
                Some((_, range, _)) => *range = range.joined(lines),
                None => stood.push((path, lines, &written.cite.path)),
            }
        }
        stood
            .into_iter()
            .map(|(path, lines, cited_as)| self.place(path, lines, cited_as, with_lines))
            .collect()
    }

    fn root(&self) -> &Path {
        Path::new(&self.facts.source.root)
    }

    /// The name the file cited as `path` had at `commit`.
    fn name_at(&self, commit: &str, path: &str) -> Option<String> {
        std::iter::once(path)
            .chain(self.facts.later_names(path).iter().map(String::as_str))
            .find(|name| is_file_at(self.root(), commit, name).is_ok_and(|at| at == Some(true)))
            .map(str::to_string)
    }

    /// The cited lines at the commit the document is compared from; `None` when the file was not
    /// there or nothing of them was.
    fn lines_when_checked(&self, written: &WrittenCite) -> Option<(String, LineRange)> {
        let cite = &written.cite;
        if path_refusal(&cite.path).is_some() || !is_commit_name(&written.commit) {
            return None;
        }
        let lines = LineRange::new(cite.start_line, cite.end_line)?;
        let name = self.name_at(self.from, &cite.path)?;
        let written_against = match self.baselines {
            None => written.commit.as_str(),
            Some(baselines) => baselines.of(&written.commit)?,
        };
        if written_against == self.from {
            return Some((name, lines));
        }
        let before = self.name_at(written_against, &cite.path)?;
        let between = self.changes((written_against, &before), (self.from, &name))?;
        Some((name, lines.carried_over(&between)?))
    }

    fn changes(&self, from: (&str, &str), to: (&str, &str)) -> Option<Vec<Change>> {
        let ends = [
            format!("{}:{}", from.0, from.1),
            format!("{}:{}", to.0, to.1),
        ];
        let args = ["diff", "-w", "--no-color", "-U0", &ends[0], &ends[1]];
        let out = run_git(self.root(), &args).ok()?;
        out.success.then(|| changes_of(&out.stdout))
    }

    fn place(
        &self,
        path: String,
        lines: LineRange,
        cited_as: &str,
        with_lines: bool,
    ) -> CitedPlace {
        let path_now = self.name_at(self.head, cited_as);
        let counts = match &path_now {
            None => Some((lines.len(), 0)),
            Some(now) => self
                .changes((self.from, &path), (self.head, now))
                .map(|changes| lines.changed_by(&changes)),
        };
        let (changed, added) = counts.unwrap_or_default();
        let mut place = CitedPlace {
            start: count_of(lines.start),
            end: count_of(lines.end),
            path_now,
            changed: count_of(changed),
            added: count_of(added),
            patch: None,
            refused: path_refusal(&path).is_some(),
            path,
        };
        if with_lines && !place.refused {
            self.show_lines(&mut place, lines);
        }
        place
    }

    fn show_lines(&self, place: &mut CitedPlace, lines: LineRange) {
        let now = place.path_now.clone().unwrap_or_else(|| place.path.clone());
        let earlier_names = if now == place.path {
            Vec::new()
        } else {
            vec![place.path.clone()]
        };
        let request = RecheckDiffRequest {
            commit: self.from.to_string(),
            path: now,
            earlier_names,
            source: self.source.map(ToString::to_string),
        };
        let mut read: HashMap<PathBuf, CodeSince> = HashMap::new();
        let answer = cited_diff(self.code, &mut read, request, WHOLE_FILE);
        place.refused = answer.refused;
        place.patch = answer.diff.and_then(|diff| clip_patch(&diff, lines));
    }
}

fn count_of(lines: usize) -> Count {
    Count::of(u64::try_from(lines).unwrap_or(u64::MAX))
}

/// `read` of each item, in their order, [`READERS`] at a time.
fn in_parallel<T: Send, R: Send>(items: Vec<T>, read: impl Fn(T) -> R + Sync) -> Vec<R> {
    let next = std::sync::Mutex::new(items.into_iter().enumerate());
    let mut answers: Vec<(usize, R)> = std::thread::scope(|scope| {
        let readers: Vec<_> = (0..READERS)
            .map(|_| {
                scope.spawn(|| {
                    let mut answers = Vec::new();
                    loop {
                        let taken = next.lock().ok().and_then(|mut items| items.next());
                        let Some((at, item)) = taken else {
                            return answers;
                        };
                        answers.push((at, read(item)));
                    }
                })
            })
            .collect();
        readers
            .into_iter()
            .flat_map(|reader| reader.join().unwrap_or_default())
            .collect()
    });
    answers.sort_unstable_by_key(|(at, _)| *at);
    answers.into_iter().map(|(_, answer)| answer).collect()
}
