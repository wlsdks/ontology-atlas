//! The last finished work that changed code: the commits the checked-out branch adds, else the
//! newest first-parent commit or merge of the integration branch.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use atlas_contract::{Budget, Count, Halt, Late, Moment, wire};
use repository_survey::names_written_code;
use sha2::{Digest, Sha256};

use super::{
    BoundedOutput, BriefingCommit, HISTORY_BYTES, Identity, PATH_LIMIT, ParsedCommit,
    READ_DEADLINE, Receipt, Refusal, digest_of, issue, parse_nul_git_history, picked_identity,
    read_bounded_git_within,
};
use crate::git::code_sources::CodeSources;
use crate::git::enclosing::{Enclosing, enclosing};
use crate::lower_hex::lower_hex;
use crate::vault::GrantedVault;

#[cfg(test)]
mod tests;

/// How far back a work that changed code is looked for.
const WORKS_LOOKED_AT: usize = 200;
const FILES_LISTED: usize = 400;
/// A hosted merge says its title on a line after the subject; the rest is not shown.
const MESSAGE_CHARS: usize = 1_000;

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
#[expect(
    clippy::large_enum_variant,
    reason = "one is made per read, and a wire type holds no Box"
)]
pub(crate) enum LastWorkRead {
    Found {
        work: FinishedWork,
    },
    /// None of the newest works changed code.
    NoCode {
        passed_over: Count,
    },
    Unread {
        why: UnreadWork,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum UnreadWork {
    /// The folder has no connected code and lies in no repository, or that has no commit yet.
    NoHistory,
    /// Only the newest commits were cloned, and what the work changed is not told without the one
    /// before it.
    HistoryCut,
    /// A code folder is connected and cannot be read now.
    CodeUnreached,
    Unreadable,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct FinishedWork {
    pub(crate) source_root: String,
    /// The tip of the integration branch, which a patch is asked with.
    pub(crate) head: String,
    /// The commit the work is compared from; `null` when it began the history.
    pub(crate) base: Option<String>,
    pub(crate) tip: String,
    pub(crate) branch: Option<String>,
    /// How many commits the checked-out branch adds; `null` for a work already on the integration
    /// branch.
    pub(crate) commits_ahead: Option<Count>,
    /// The newest commit's.
    pub(crate) subject: String,
    pub(crate) message: String,
    pub(crate) committed_at: Moment,
    /// The most changed first.
    pub(crate) files: Vec<ChangedCode>,
    /// Code files past the most that are listed.
    pub(crate) files_left_out: Count,
    /// Newer works that changed no code.
    pub(crate) passed_over: Count,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ChangedCode {
    pub(crate) path: String,
    /// `null` for a file Git counts no lines of.
    pub(crate) lines: Option<ChangedLines>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ChangedLines {
    pub(crate) added: u32,
    pub(crate) removed: u32,
}

impl From<&Refusal> for UnreadWork {
    fn from(refusal: &Refusal) -> Self {
        match refusal.status() {
            "not-repository" | "no-commits" => Self::NoHistory,
            _ if refusal.ungranted.is_some() => Self::CodeUnreached,
            _ => Self::Unreadable,
        }
    }
}

/// Of several connected code folders, the one whose last work is the newest.
pub(crate) fn last_work_of(vault: &GrantedVault, budget: &Budget) -> Result<LastWorkRead, Late> {
    let roots = match code_roots(vault) {
        Ok(roots) => roots,
        Err(why) => return Ok(LastWorkRead::Unread { why }),
    };
    let mut newest: Option<LastWorkRead> = None;
    for root in roots {
        let read = match last_work_in(&root, budget) {
            Ok(read) => read,
            Err(Halt::Refused(why)) => LastWorkRead::Unread { why },
            Err(Halt::Late) => return Err(Late),
        };
        if newest
            .as_ref()
            .is_none_or(|held| finished_at(&read) > finished_at(held))
        {
            newest = Some(read);
        }
    }
    Ok(newest.unwrap_or(LastWorkRead::Unread {
        why: UnreadWork::NoHistory,
    }))
}

fn finished_at(read: &LastWorkRead) -> Option<Moment> {
    match read {
        LastWorkRead::Found { work } => Some(work.committed_at),
        LastWorkRead::NoCode { .. } | LastWorkRead::Unread { .. } => None,
    }
}

/// The connected code folders that can be read, or the repository around a folder with none.
fn code_roots(vault: &GrantedVault) -> Result<Vec<PathBuf>, UnreadWork> {
    let code = CodeSources::of_any(vault);
    if code.sources.iter().any(|source| source.connected) {
        let reached: Vec<PathBuf> = code.reached_folders().map(Path::to_path_buf).collect();
        return if reached.is_empty() {
            Err(UnreadWork::CodeUnreached)
        } else {
            Ok(reached)
        };
    }
    match enclosing(vault, "") {
        Enclosing::WorkTree(root) => Ok(vec![root]),
        Enclosing::UntrackedProject(_) | Enclosing::Nothing => Err(UnreadWork::NoHistory),
    }
}

fn last_work_in(root: &Path, budget: &Budget) -> Result<LastWorkRead, Halt<UnreadWork>> {
    let identity = picked_identity(&root.to_string_lossy())
        .map_err(|refusal| Halt::Refused(UnreadWork::from(&refusal)))?;
    let repository = Repository {
        root: &identity.root,
        budget,
    };
    let checked_out = repository.said(&["symbolic-ref", "--quiet", "--short", "HEAD"])?;
    let mut passed_over = 0;
    if let Some((base, tip)) = repository.ahead_of(&identity.head)? {
        let added = format!("{}..{tip}", identity.head);
        if let Some(newest) = repository
            .commits(&["--no-merges", "--max-count=1", &added])?
            .pop()
        {
            repository.refuse_cut(base.as_deref())?;
            let changed = repository.changed_code(base.as_deref(), &tip)?;
            if !changed.is_empty() {
                let count = repository.said(&["rev-list", "--count", "--no-merges", &added])?;
                let count = count.and_then(|count| count.parse().ok());
                let span = Span {
                    base,
                    tip,
                    branch: checked_out,
                    commits_ahead: Some(Count::of(
                        count.ok_or(Halt::Refused(UnreadWork::Unreadable))?,
                    )),
                };
                let work = told(
                    identity,
                    span,
                    newest.commit,
                    changed,
                    passed_over,
                    "last-work",
                )?;
                return Ok(LastWorkRead::Found { work });
            }
            passed_over += 1;
        }
    }
    let max = format!("--max-count={WORKS_LOOKED_AT}");
    let line = ["--first-parent", &max, &identity.head];
    let (read_whole, is_cut) = repository.commits_with_files(&line)?;
    // One read of many works ends at a limit; the works past it are asked one at a time.
    let unnamed = if is_cut {
        repository.commits(&line)?.split_off(read_whole.len())
    } else {
        vec![]
    };
    let works = read_whole
        .into_iter()
        .map(|work| (work, true))
        .chain(unnamed.into_iter().map(|work| (work, false)));
    for (work, is_named) in works {
        repository.refuse_cut(work.parent.as_deref())?;
        let names = &work.commit.paths;
        if is_named && !names.iter().any(|path| names_written_code(path)) {
            passed_over += 1;
            continue;
        }
        let changed = repository.changed_code(work.parent.as_deref(), &work.commit.hash)?;
        if changed.is_empty() {
            passed_over += 1;
            continue;
        }
        let span = Span {
            base: work.parent,
            tip: work.commit.hash.clone(),
            branch: identity.line.clone().or(checked_out),
            commits_ahead: None,
        };
        let work = told(
            identity,
            span,
            work.commit,
            changed,
            passed_over,
            "last-work",
        )?;
        return Ok(LastWorkRead::Found { work });
    }
    Ok(LastWorkRead::NoCode {
        passed_over: Count::of(passed_over as u64),
    })
}

pub(super) struct Span {
    pub(super) base: Option<String>,
    pub(super) tip: String,
    pub(super) branch: Option<String>,
    pub(super) commits_ahead: Option<Count>,
}

/// The work as the page is told it; from here on its patches may be asked for. `asked` names the
/// question, whose newer answer takes the place of its older one.
pub(super) fn told(
    identity: Identity,
    span: Span,
    newest: BriefingCommit,
    mut files: Vec<ChangedCode>,
    passed_over: usize,
    asked: &str,
) -> Result<FinishedWork, Halt<UnreadWork>> {
    let committed_at =
        Moment::parse(&newest.committed_at).ok_or(Halt::Refused(UnreadWork::Unreadable))?;
    let size = |file: &ChangedCode| {
        file.lines
            .map_or(0, |lines| lines.added.saturating_add(lines.removed))
    };
    files.sort_by(|a, b| size(b).cmp(&size(a)).then_with(|| a.path.cmp(&b.path)));
    let left_out = files.len().saturating_sub(FILES_LISTED);
    files.truncate(FILES_LISTED);
    let paths: HashSet<[u8; 32]> = files.iter().map(|file| digest_of(&file.path)).collect();
    let work = FinishedWork {
        source_root: identity.root.to_string_lossy().into_owned(),
        head: identity.head.clone(),
        base: span.base.clone(),
        tip: span.tip.clone(),
        branch: span.branch,
        commits_ahead: span.commits_ahead,
        subject: newest.subject,
        message: newest.message.chars().take(MESSAGE_CHARS).collect(),
        committed_at,
        files,
        files_left_out: Count::of(left_out as u64),
        passed_over: Count::of(passed_over as u64),
    };
    let snapshot = lower_hex(&Sha256::digest(format!(
        "{asked}\0{}\0{}\0{:?}\0{:?}\0{}",
        work.source_root, identity.head, identity.object, span.base, span.tip
    )));
    issue(Receipt {
        identity,
        base: span.base,
        tip: Some(span.tip),
        start: 0,
        end: 0,
        bytes: paths.len() * size_of::<[u8; 32]>(),
        paths,
        commits: vec![],
        snapshot,
    });
    Ok(work)
}

pub(super) struct Repository<'a> {
    pub(super) root: &'a Path,
    pub(super) budget: &'a Budget,
}

impl Repository<'_> {
    fn print(&self, args: &[&str], limit: usize) -> Result<BoundedOutput, Halt<UnreadWork>> {
        let deadline = self.budget.at_most(READ_DEADLINE)?;
        let printed = read_bounded_git_within(self.root, args, limit, deadline);
        printed.map_err(|_| match self.budget.left() {
            Ok(_) => Halt::Refused(UnreadWork::Unreadable),
            Err(Late) => Halt::Late,
        })
    }

    /// One line, or nothing where Git exits with a failure, as it does for "there is none".
    fn said(&self, args: &[&str]) -> Result<Option<String>, Late> {
        match self.print(args, 4096) {
            Ok(printed) => Ok(String::from_utf8(printed.bytes)
                .ok()
                .map(|text| text.trim().to_string())
                .filter(|text| !text.is_empty())),
            Err(Halt::Refused(_)) => Ok(None),
            Err(Halt::Late) => Err(Late),
        }
    }

    /// Refuses a work without the commit it is compared from, unless it began the history.
    pub(super) fn refuse_cut(&self, base: Option<&str>) -> Result<(), Halt<UnreadWork>> {
        if base.is_none()
            && self
                .said(&["rev-parse", "--is-shallow-repository"])?
                .is_some_and(|said| said == "true")
        {
            return Err(Halt::Refused(UnreadWork::HistoryCut));
        }
        Ok(())
    }

    /// Where the checkout left the integration branch at `head`, or nothing where they share no
    /// commit, and its own tip, when it adds commits to it.
    fn ahead_of(&self, head: &str) -> Result<Option<(Option<String>, String)>, Late> {
        let tip = self.said(&["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])?;
        let Some(tip) = tip.filter(|tip| tip != head) else {
            return Ok(None);
        };
        let base = self.said(&["merge-base", head, &tip])?;
        Ok((base.as_ref() != Some(&tip)).then_some((base, tip)))
    }

    /// Without the files each changed.
    pub(super) fn commits(&self, which: &[&str]) -> Result<Vec<ParsedCommit>, Halt<UnreadWork>> {
        self.log(&[], which).map(|(commits, _)| commits)
    }

    /// The first of the commits, each with every file it changed, and whether more were asked than
    /// one read holds.
    fn commits_with_files(
        &self,
        which: &[&str],
    ) -> Result<(Vec<ParsedCommit>, bool), Halt<UnreadWork>> {
        let (mut commits, is_cut) = self.log(&["--raw", "--no-abbrev", "--no-renames"], which)?;
        if is_cut {
            let mut files = 0;
            let whole = commits.iter().take_while(|read| {
                files += read.commit.paths.len();
                files < PATH_LIMIT
            });
            let whole = whole.count();
            commits.truncate(whole);
        }
        Ok((commits, is_cut))
    }

    fn log(
        &self,
        shown: &[&str],
        which: &[&str],
    ) -> Result<(Vec<ParsedCommit>, bool), Halt<UnreadWork>> {
        let mut args = vec!["-c", "log.showRoot=true", "log", "-z"];
        args.extend([
            "--diff-merges=first-parent",
            "--format=%H%x00%P%x00%ct%x00%B",
        ]);
        args.extend(shown);
        args.extend(which);
        args.push("--");
        let printed = self.print(&args, HISTORY_BYTES)?;
        let (commits, limits) =
            parse_nul_git_history(&printed.bytes, printed.truncated, i64::MIN, i64::MAX)
                .map_err(|_| Halt::Refused(UnreadWork::Unreadable))?;
        let is_cut = limits
            .iter()
            .any(|limit| limit == "path-limit" || limit == "byte-limit");
        Ok((commits, is_cut))
    }

    /// The code files that differ between two commits, with their lines.
    fn changed_code(
        &self,
        base: Option<&str>,
        tip: &str,
    ) -> Result<Vec<ChangedCode>, Halt<UnreadWork>> {
        let mut changed = self.changed_files(base, tip)?;
        changed.retain(|file| names_written_code(&file.path));
        Ok(changed)
    }

    /// The files that differ between two commits, with their lines.
    pub(super) fn changed_files(
        &self,
        base: Option<&str>,
        tip: &str,
    ) -> Result<Vec<ChangedCode>, Halt<UnreadWork>> {
        let unreadable = || Halt::Refused(UnreadWork::Unreadable);
        let from = match base {
            Some(base) => base.to_string(),
            None => self
                .said(&["hash-object", "-t", "tree", "--stdin"])?
                .ok_or_else(unreadable)?,
        };
        let printed = self.print(
            &["diff", "--numstat", "-z", "--no-renames", &from, tip, "--"],
            HISTORY_BYTES,
        )?;
        if printed.truncated {
            return Err(unreadable());
        }
        Ok(printed
            .bytes
            .split(|byte| *byte == 0)
            .filter_map(|record| changed_file(std::str::from_utf8(record).ok()?))
            .collect())
    }
}

/// `added<TAB>removed<TAB>path`, with `-` for both counts of a file Git takes for binary.
fn changed_file(record: &str) -> Option<ChangedCode> {
    let mut parts = record.splitn(3, '\t');
    let (added, removed, path) = (parts.next()?, parts.next()?, parts.next()?);
    let lines = added
        .parse()
        .ok()
        .zip(removed.parse().ok())
        .map(|(added, removed)| ChangedLines { added, removed });
    Some(ChangedCode {
        path: path.to_string(),
        lines,
    })
}
