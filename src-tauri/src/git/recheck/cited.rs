//! The lines a document gives as its evidence, as they stood when it was last checked and as they
//! stand now. A cite's line numbers are those of the commit that wrote it, so they are first
//! carried to the commit the document is compared from, and what changed since is told of those
//! lines alone.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use build_depth::{Cite, cites_in};
use folder_answers::evidence::{AROUND, CodeFacts, CodeSource};
use serde::{Deserialize, Serialize};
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
/// Documents read at once: each runs a few short Git reads of its own.
const READERS: usize = 6;
/// The whole of one file with its changes, before it is cut to the cited lines.
const WHOLE_FILE: DiffExtent = DiffExtent {
    context: "-U1000000",
    max_lines: 60_000,
    max_bytes: DIFF_READ_CEILING,
};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CitedRequest {
    /// Vault-relative.
    document: String,
    /// The connected code folder its files are in; `null` for the repository around the vault.
    source: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CitedCode {
    document: String,
    /// What the document on disk says above its first section; `None` when it says nothing there or
    /// the lines were not asked for.
    says: Option<String>,
    /// When the document last changed, which is when its places were last held to be right.
    compared_at: Option<String>,
    /// In the order the document cites them; empty for one that cites no line.
    places: Vec<CitedPlace>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CitedPlace {
    /// Its name and lines when the document was last checked.
    path: String,
    start: usize,
    end: usize,
    /// Its name now; `None` for a file that is gone.
    path_now: Option<String>,
    /// Of those lines, how many are no longer there as they were.
    changed: usize,
    /// Lines written between them, in place of none.
    added: usize,
    /// The lines and what stands in their place, as one hunk of a diff; `None` when they were not
    /// asked for, did not change, or may not be shown.
    patch: Option<String>,
    /// The code reader refuses the file, or its text may hold a secret.
    refused: bool,
}

/// For each document, the lines it cites and how many of them changed. With `with_lines`, the lines
/// too.
#[tauri::command(async)]
pub fn git_recheck_cited(
    app: tauri::AppHandle,
    vault_path: String,
    documents: Vec<CitedRequest>,
    with_lines: bool,
) -> Result<Vec<CitedCode>, String> {
    use tauri::Manager;
    crate::blocking::in_place(|| {
        let kept = app.state::<KeptDates>();
        let mut cited = cited_code(&kept, &vault_path, documents, with_lines)?;
        if with_lines {
            let vault = GrantedVault::named(&vault_path)?
                .open()
                .map_err(|error| error.to_string())?;
            for code in &mut cited {
                code.says = description_in(&vault, &code.document);
            }
        }
        Ok(cited)
    })
}

/// A cite and the commit of the vault's repository that wrote its line.
struct WrittenCite {
    cite: Cite,
    commit: String,
}

struct CitingDocument {
    request: CitedRequest,
    /// The place of its code in `CodeSources::sources`.
    source: usize,
    cites: Vec<WrittenCite>,
}

fn cited_code(
    kept: &KeptDates,
    vault_path: &str,
    documents: Vec<CitedRequest>,
    with_lines: bool,
) -> Result<Vec<CitedCode>, String> {
    let code = CodeRoots::of(vault_path)?;
    let vault = Path::new(vault_path);
    let sources = CodeSources::of(vault)?.sources;
    let documents: Vec<CitingDocument> = in_parallel(
        documents.into_iter().take(MARKS_MAX).collect(),
        |request: CitedRequest| {
            let source = place_of(&sources, request.source.as_deref())?;
            Some(CitingDocument {
                cites: written_cites(vault, &request.document),
                request,
                source,
            })
        },
    )
    .into_iter()
    .flatten()
    .collect();
    let Some(history) = history_of(kept, vault, &sources, &documents)? else {
        return Ok(Vec::new());
    };
    let baselines = baselines_of_cites(&code, &history, &documents);
    let heads: Vec<Option<String>> = sources
        .iter()
        .map(|source| read_head(Path::new(&source.root)).ok().flatten())
        .collect();
    Ok(in_parallel(documents, |document| {
        let facts = &history.facts;
        let dated = facts.documents.get(&document.request.document);
        let compared_at = dated.and_then(|dated| dated.last_changed_at.clone());
        let compared = || {
            let code_facts = facts.code.get(document.source)?;
            Some(Compared {
                code: &code,
                facts: code_facts,
                head: heads.get(document.source)?.as_deref()?,
                from: code_facts.compared_from(dated?.last_commit.as_deref()?)?,
                source: document.request.source.as_deref(),
                baselines: baselines.get(document.source)?.as_ref(),
            })
        };
        let places = compared().map_or_else(Vec::new, |compared| {
            compared.places(&document.cites, with_lines)
        });
        CitedCode {
            document: document.request.document,
            says: None,
            compared_at,
            places,
        }
    }))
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
        .map(|document| document.request.document.clone())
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
            start: lines.start,
            end: lines.end,
            path_now,
            changed,
            added,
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
