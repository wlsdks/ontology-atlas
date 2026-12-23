use serde::Serialize;
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;
use vault_document::frontmatter::{Margin, unquote};

use super::classify::first_nonempty_line;
use super::document::withheld::{is_reached_without_links, is_secret_name};
use super::runner::{filtered_files, is_refused_by_settings, run_git};
use crate::coded_error::coded;

#[cfg(test)]
mod tests;

pub(super) struct PorcelainRow {
    pub(super) index: char,
    pub(super) worktree: char,
    pub(super) path: String,
    pub(super) renamed_from: Option<String>,
}

/// The arguments of a `status` whose rows [`parse_porcelain`] reads. With `-z` Git prints every
/// name as it is on disk; the line form quotes one holding a space, a tab or a quote.
pub(super) const PORCELAIN_STATUS: [&str; 3] = ["status", "--porcelain=v1", "-z"];

/// Reads `git status --porcelain=v1 -z`: each row is `XY name` ended by a NUL, and a renamed or
/// copied row is followed by its source name as one more NUL-ended field.
pub(super) fn parse_porcelain(out: &str) -> Vec<PorcelainRow> {
    let mut rows = Vec::new();
    let mut fields = out.split('\0');
    while let Some(field) = fields.next() {
        // Read with `get`, not sliced, so an unrecognized field is skipped, not a panic.
        let bytes = field.as_bytes();
        let (Some(&index), Some(&worktree), Some(path)) =
            (bytes.first(), bytes.get(1), field.get(3..))
        else {
            continue;
        };
        let (index, worktree) = (index as char, worktree as char);
        let renamed_from = if matches!(index, 'R' | 'C') || matches!(worktree, 'R' | 'C') {
            fields.next().map(str::to_string)
        } else {
            None
        };
        if path.is_empty() {
            continue;
        }
        rows.push(PorcelainRow {
            index,
            worktree,
            path: path.to_string(),
            renamed_from,
        });
    }
    rows
}

/// The changes below a pathspec, with the documents Git could only say something about by running
/// a filter Atlas does not run (`hardened_git::Filtered`).
pub(super) struct FolderChanges {
    pub(super) rows: Vec<PorcelainRow>,
    /// Of `rows`, the documents whose content cannot be compared: new, staged or deleted, which Git
    /// knows without it.
    pub(super) filtered: Vec<String>,
    /// No row: Git holds other times for the file than the disk does, which an edit and a mere
    /// touch both leave, and only the filter could tell them apart.
    pub(super) uncompared: Vec<String>,
}

pub(super) fn get_folder_changes(
    repo_root: &Path,
    pathspec: &str,
) -> Result<FolderChanges, String> {
    let rows = read_porcelain_status(repo_root, pathspec)?;
    let names: Vec<String> = rows.iter().map(|row| row.path.clone()).collect();
    let stored = hardened_git::Filtered::Stored(&names);
    let carrying = if names.is_empty() {
        Vec::new()
    } else {
        filtered_files(repo_root, &[], stored)?
    };
    let (unknown, rows): (Vec<_>, Vec<_>) = rows.into_iter().partition(|row| {
        (row.index, row.worktree) == (' ', 'M') && carrying.binary_search(&row.path).is_ok()
    });
    let uncompared: Vec<String> = unknown.into_iter().map(|row| row.path).collect();
    Ok(FolderChanges {
        rows,
        filtered: carrying
            .into_iter()
            .filter(|name| !uncompared.contains(name))
            .collect(),
        uncompared,
    })
}

pub(super) fn get_porcelain_status(
    repo_root: &Path,
    pathspec: &str,
) -> Result<Vec<PorcelainRow>, String> {
    get_folder_changes(repo_root, pathspec).map(|changes| changes.rows)
}

fn read_porcelain_status(repo_root: &Path, pathspec: &str) -> Result<Vec<PorcelainRow>, String> {
    let mut args = PORCELAIN_STATUS.to_vec();
    args.extend(["--untracked-files=all", "--", pathspec]);
    let out = run_git(repo_root, &args)?;
    if !out.success {
        return Err(coded(
            "git-status-failed",
            first_nonempty_line(&out.stderr).unwrap_or_else(|| "unknown error".into()),
        ));
    }
    Ok(parse_porcelain(&out.stdout))
}

/// The files staged outside the vault, which a commit from here leaves alone. Asked of the index and
/// not of `git status`, which would look at every file of a repository the vault is a corner of.
/// Empty when the repository's own settings refuse the question.
pub(super) fn staged_outside_vault(
    repo_root: &Path,
    pathspec: &str,
) -> Result<Vec<String>, String> {
    if pathspec == "." {
        return Ok(Vec::new());
    }
    let staged = ["diff", "--cached", "--name-only", "-z", "--find-renames"];
    let out = match run_git(repo_root, &staged) {
        Ok(out) if out.success => out,
        Ok(_) => return Ok(Vec::new()),
        Err(error) if is_refused_by_settings(&error) => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let names = out.stdout.split('\0').filter(|name| !name.is_empty());
    let outside = names.filter(|name| !is_under_pathspec(name, pathspec));
    Ok(outside.map(str::to_string).collect())
}

pub(super) fn classify_change(row: &PorcelainRow) -> &'static str {
    if row.index == 'D' || row.worktree == 'D' {
        return "deleted";
    }
    if row.index == 'R' {
        return "renamed";
    }
    if (row.index == '?' && row.worktree == '?') || row.index == 'A' {
        return "added";
    }
    "modified"
}

pub(super) type KindSlug = (Option<String>, Option<String>);

// Best-effort top-level `kind:`/`slug:` from the leading `---` block; never
// blocks a commit.
fn read_kind_slug(abs_path: &Path) -> KindSlug {
    use std::io::BufRead;

    let Ok(file) = fs::File::open(abs_path) else {
        return (None, None);
    };
    let mut lines = std::io::BufReader::new(file).lines();
    if !matches!(lines.next(), Some(Ok(first)) if first.trim_end() == "---") {
        return (None, None);
    }
    let mut kind = None;
    let mut slug = None;
    let mut margin = Margin::default();
    for line in lines {
        let Ok(line) = line else {
            return (None, None);
        };
        let trimmed = line.trim_end();
        if trimmed == "---" {
            break;
        }
        let Some(line) = margin.top_level(&line) else {
            continue;
        };
        if let Some(rest) = line.strip_prefix("kind:") {
            let value = unquote(rest.trim());
            if !value.is_empty() {
                kind = Some(value);
            }
        } else if let Some(rest) = line.strip_prefix("slug:") {
            let value = unquote(rest.trim());
            if !value.is_empty() {
                slug = Some(value);
            }
        }
    }
    (kind, slug)
}

/// The `kind:` and `slug:` of the document at `path` as it is on disk, none when a read would show
/// a secret-named file or follow a link.
pub(super) fn shown_kind_slug(path: &str, abs_path: &Path, vault_dir: &Path) -> KindSlug {
    let is_read = path.ends_with(".md")
        && !is_secret_name(path)
        && fs::symlink_metadata(abs_path).is_ok_and(|found| found.is_file())
        && is_reached_without_links(vault_dir, abs_path);
    if is_read {
        read_kind_slug(abs_path)
    } else {
        (None, None)
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ChangeEntry {
    pub(super) path: String,
    pub(super) status: String,
    pub(super) kind: Option<String>,
    pub(super) slug: String,
    pub(super) renamed_from: Option<String>,
    /// The modification time, in milliseconds, of the file this row was read from, which a restore
    /// gives back. `None` when no file is there, and for a commit's own rows.
    pub(super) read_at: Option<f64>,
}

/// The time of the file at `path` as a row carries it, `None` when there is none.
#[expect(
    clippy::cast_precision_loss,
    reason = "a file time in milliseconds is far below 2^53"
)]
pub(super) fn file_time(path: &Path) -> Option<f64> {
    let modified = fs::symlink_metadata(path).ok()?.modified().ok()?;
    Some(crate::vault::read::whole_milliseconds_since_epoch(modified) as f64)
}

pub(super) fn build_change_summary(
    rows: &[PorcelainRow],
    repo_root: &Path,
    vault_dir: &Path,
    withheld: &BTreeSet<String>,
) -> Vec<ChangeEntry> {
    rows.iter()
        .map(|row| {
            let abs_path = repo_root.join(&row.path);
            let read_at = file_time(&abs_path);
            let status = classify_change(row);
            let mut kind = None;
            let mut slug = path_based_slug(vault_dir, &abs_path);
            if status != "deleted" && !withheld.contains(&row.path) {
                let (k, s) = shown_kind_slug(&row.path, &abs_path, vault_dir);
                if k.is_some() {
                    kind = k;
                }
                if let Some(s) = s {
                    slug = s;
                }
            }
            let renamed_from = if status == "renamed" {
                row.renamed_from.clone()
            } else {
                None
            };
            ChangeEntry {
                path: row.path.clone(),
                status: status.to_string(),
                kind,
                slug,
                renamed_from,
                read_at,
            }
        })
        .collect()
}

pub(super) fn path_based_slug(vault_dir: &Path, abs_path: &Path) -> String {
    let rel = abs_path
        .strip_prefix(vault_dir)
        .unwrap_or(abs_path)
        .to_string_lossy()
        .replace('\\', "/");
    rel.strip_suffix(".md").unwrap_or(&rel).to_string()
}

/// The changes by status, from the same entries the list and the summary read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotCounts {
    pub(super) added: usize,
    pub(super) modified: usize,
    pub(super) deleted: usize,
    pub(super) renamed: usize,
    pub(super) total: usize,
}

/// Every entry falls in one of the four statuses: `classify_change` and the history reader
/// return no other, so `total` is their sum.
pub(super) fn count_by_status(changes: &[ChangeEntry]) -> SnapshotCounts {
    let of = |status: &str| changes.iter().filter(|c| c.status == status).count();
    SnapshotCounts {
        added: of("added"),
        modified: of("modified"),
        deleted: of("deleted"),
        renamed: of("renamed"),
        total: changes.len(),
    }
}

/// Kind counts plus up to three representative slugs. An added file that is no Markdown note, such
/// as an agent's settings, is counted as a file: only a note is a concept.
pub(super) fn format_snapshot_summary(changes: &[ChangeEntry]) -> String {
    let SnapshotCounts {
        added,
        modified,
        deleted: removed,
        renamed,
        ..
    } = count_by_status(changes);

    let mut parts: Vec<String> = Vec::new();
    let is_note =
        |change: &&ChangeEntry| Path::new(&change.path).extension() == Some("md".as_ref());
    let notes = changes
        .iter()
        .filter(|change| change.status == "added")
        .filter(is_note)
        .count();
    for (count, noun) in [(notes, "concept"), (added - notes, "file")] {
        if count > 0 {
            let plural = if count == 1 { "" } else { "s" };
            parts.push(format!("+{count} {noun}{plural}"));
        }
    }
    if modified > 0 {
        parts.push(format!("~{modified} updated"));
    }
    if renamed > 0 {
        parts.push(format!("→{renamed} renamed"));
    }
    if removed > 0 {
        parts.push(format!("-{removed} removed"));
    }

    let headline = if parts.is_empty() {
        "ontology snapshot: no concept changes".to_string()
    } else {
        format!("ontology snapshot: {}", parts.join(", "))
    };

    let slugs: Vec<&str> = changes.iter().map(|c| c.slug.as_str()).collect();
    let shown = slugs.get(..slugs.len().min(3)).unwrap_or_default();
    let overflow = slugs.len() - shown.len();
    if shown.is_empty() {
        headline
    } else {
        let overflow_text = if overflow > 0 {
            format!(", +{overflow}")
        } else {
            String::new()
        };
        format!("{headline} ({}{overflow_text})", shown.join(", "))
    }
}

fn status_mark(status: &str) -> char {
    match status {
        "added" => 'A',
        "modified" => 'M',
        "deleted" => 'D',
        "renamed" => 'R',
        _ => '?',
    }
}

/// A custom message keeps the auto summary in the body.
pub(super) fn build_commit_message(
    subject: &str,
    auto_summary: &str,
    changes: &[ChangeEntry],
    has_custom_message: bool,
) -> String {
    let mut body: Vec<String> = Vec::new();
    if has_custom_message {
        body.push(auto_summary.to_string());
        body.push(String::new());
    }
    for c in changes {
        body.push(format!("  {}  {}", status_mark(&c.status), c.path));
    }
    format!("{subject}\n\n{}", body.join("\n"))
}

fn is_under_pathspec(path: &str, pathspec: &str) -> bool {
    path == pathspec || path.starts_with(&format!("{pathspec}/"))
}
