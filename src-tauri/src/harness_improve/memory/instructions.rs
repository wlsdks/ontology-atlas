//! Claude Code's always-loaded instruction bytes for a repository, the rule `claudeSessionBytes`
//! in `src/widgets/harness-setup/model/harness-setup.ts` applies: `CLAUDE.md`, every
//! `.claude/rules/**/*.md` with no `paths:`, and root `AGENTS.md` when `CLAUDE.md` imports it or
//! there is no `CLAUDE.md`; `None` when none of them is read. Claude Code loads those rules with or without a `CLAUDE.md`. Files are listed and read as the Harness scan reads them
//! (`agent-file-scan` over `harness_source`). `fixtures/instruction-bytes.json` is run by this
//! module's tests from disk and by `instruction-bytes.fixture.test.ts` through the scan.

use super::super::contract::{ConfigFs, EntryKind};
use crate::harness_source::scope::is_denied_name;
use std::io::Read;
use std::path::{Path, PathBuf};

const RULES_FOLDER: &str = ".claude/rules";
/// `MAX_DEPTH` of `agent-file-scan`'s scan: files four folders below the rules folder are read.
const RULES_DEPTH: usize = 4;
/// `SKIPPED_FOLDERS` of `agent-file-scan`'s scan.
const SKIPPED_DIRS: [&str; 9] = [
    "node_modules",
    ".git",
    ".next",
    "dist",
    "build",
    "out",
    "target",
    "coverage",
    ".turbo",
];
/// Entries one listing may hold, as `harness_source` lists them.
const LISTING_MAX_ENTRIES: usize = 20_000;
/// `HARNESS_TEXT_MAX_BYTES`: a larger file is not text the scan reads.
const FILE_MAX_BYTES: u64 = 4 * 1024 * 1024;

/// One repository file by its `/`-separated relative path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstructionFile {
    pub path: String,
    pub text: String,
    pub bytes: u64,
}

/// JavaScript's `\s`.
fn is_js_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\u{0B}' | '\u{0C}' | '\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
    )
}

/// A JavaScript line terminator, where `.` stops and multiline `^` and `$` match.
fn is_js_line_end(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

fn js_trim(text: &str) -> &str {
    text.trim_matches(is_js_space)
}

/// `text` with each match of `open…close` removed, shortest first, as a global lazy regex does.
fn without_spans(text: &str, open: &str, close: &str, inner: impl Fn(char) -> bool) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find(open) {
        let after = &rest[start + open.len()..];
        let mut end = None;
        for (offset, c) in after.char_indices() {
            if after[offset..].starts_with(close) {
                end = Some(offset);
                break;
            }
            if !inner(c) {
                break;
            }
        }
        if let Some(offset) = end {
            out.push_str(&rest[..start]);
            rest = &after[offset + close.len()..];
        } else {
            let step = start + open.chars().next().map_or(1, char::len_utf8);
            out.push_str(&rest[..step]);
            rest = &rest[step..];
        }
    }
    out.push_str(rest);
    out
}

/// `/(^|\s)@AGENTS\.md(?=\s|$)/m` outside fenced blocks and inline code.
pub(crate) fn imports_agents_md(claude_md: &str) -> bool {
    let without_fences = without_spans(claude_md, "```", "```", |_| true);
    let text = without_spans(&without_fences, "`", "`", |c| c != '`' && c != '\n');
    let needle = "@AGENTS.md";
    text.match_indices(needle).any(|(at, _)| {
        let before = text[..at].chars().next_back();
        let after = text[at + needle.len()..].chars().next();
        before.is_none_or(|c| is_js_space(c) || is_js_line_end(c))
            && after.is_none_or(|c| is_js_space(c) || is_js_line_end(c))
    })
}

/// Line starts of `text` as multiline `^` sees them.
fn line_starts(text: &str) -> impl Iterator<Item = usize> + '_ {
    std::iter::once(0).chain(
        text.char_indices()
            .filter(|(_, c)| is_js_line_end(*c))
            .map(|(at, c)| at + c.len_utf8()),
    )
}

/// The line from `at` up to its terminator, and the index just past that terminator if any.
fn line_at(text: &str, at: usize) -> (&str, Option<usize>) {
    let rest = &text[at..];
    match rest.char_indices().find(|(_, c)| is_js_line_end(*c)) {
        Some((offset, c)) => (&rest[..offset], Some(at + offset + c.len_utf8())),
        None => (rest, None),
    }
}

fn is_tab_or_space(c: char) -> bool {
    c == ' ' || c == '\t'
}

/// `[ \t]+-[ \t]*.*`: a list line; `Some(item)` holds what follows the dash.
fn list_line(line: &str) -> Option<&str> {
    let rest = line.trim_start_matches(is_tab_or_space);
    if rest.len() == line.len() {
        return None;
    }
    rest.strip_prefix('-')
}

fn unquote(glob: &str) -> &str {
    let glob = js_trim(glob);
    let glob = glob.strip_prefix(['"', '\'']).unwrap_or(glob);
    glob.strip_suffix(['"', '\'']).unwrap_or(glob)
}

/// The frontmatter's body: `/^---\n([\s\S]*?)\n---/`.
fn frontmatter(text: &str) -> Option<&str> {
    let rest = text.strip_prefix("---\n")?;
    let end = rest.find("\n---")?;
    Some(&rest[..end])
}

/// Whether `ruleGlobs` in `scope-declarations.ts` finds any glob: a rule with none is always
/// loaded.
pub(crate) fn has_rule_globs(text: &str) -> bool {
    let Some(head) = frontmatter(text) else {
        return false;
    };
    // `^paths:[ \t]*\n((?:[ \t]+-[ \t]*.*\n?)+)`: the first block form decides.
    for start in line_starts(head) {
        let (line, next) = line_at(head, start);
        let Some(after) = line.strip_prefix("paths:") else {
            continue;
        };
        let ends_in_newline = next.is_some_and(|next| head[..next].ends_with('\n'));
        if !after.chars().all(is_tab_or_space) || !ends_in_newline {
            continue;
        }
        let mut at = next;
        let mut items = Vec::new();
        while let Some(position) = at {
            let (line, next) = line_at(head, position);
            let Some(item) = list_line(line) else {
                break;
            };
            items.push(item);
            if !next.is_some_and(|next| head[..next].ends_with('\n')) {
                break;
            }
            at = next;
        }
        if items.is_empty() {
            continue;
        }
        // `^[ \t]+-[ \t]*(.+?)[ \t]*$` needs one character after the dash.
        return items.iter().any(|item| !item.is_empty());
    }
    // `^paths:[ \t]*(\S.*?)[ \t]*$`: the inline forms.
    for start in line_starts(head) {
        let (line, _) = line_at(head, start);
        let Some(after) = line.strip_prefix("paths:") else {
            continue;
        };
        let value = after.trim_start_matches(is_tab_or_space);
        if value.chars().next().is_none_or(is_js_space) {
            continue;
        }
        let value = value.trim_end_matches(is_tab_or_space);
        let value = value.strip_prefix('[').unwrap_or(value);
        let value = value.strip_suffix(']').unwrap_or(value);
        return unquote(value)
            .split(',')
            .any(|glob| !unquote(glob).is_empty());
    }
    false
}

/// The rule over files already read: the TypeScript rule's own inputs.
pub fn instruction_bytes_of(files: &[InstructionFile]) -> Option<u64> {
    let claude = files.iter().find(|file| file.path == "CLAUDE.md");
    let agents = files.iter().find(|file| file.path == "AGENTS.md");
    let rules: Vec<u64> = files
        .iter()
        .filter(|file| {
            file.path
                .strip_prefix(".claude/rules/")
                .is_some_and(|rest| rest.len() > ".md".len() && rest.ends_with(".md"))
                && !has_rule_globs(&file.text)
        })
        .map(|file| file.bytes)
        .collect();
    let agents = agents.filter(|_| claude.is_none_or(|claude| imports_agents_md(&claude.text)));
    if claude.is_none() && agents.is_none() && rules.is_empty() {
        return None;
    }
    let root = claude.into_iter().chain(agents).map(|file| file.bytes);
    Some(root.chain(rules).sum())
}

/// `path` under `root`, a link followed only when its target stays inside `root`, as
/// `harness_source` resolves a requested root file or folder.
fn resolve(fs: &dyn ConfigFs, root: &Path, path: &Path) -> Option<(PathBuf, EntryKind)> {
    let meta = fs.metadata(path).ok()?;
    if meta.kind != EntryKind::Link {
        return Some((path.to_path_buf(), meta.kind));
    }
    let target = confined_files::real_path(path).ok()?;
    let inside = confined_files::real_path(root).is_ok_and(|root| target.starts_with(root));
    let kind = fs.metadata(&target).ok()?.kind;
    (inside && kind != EntryKind::Link).then_some((target, kind))
}

/// A file's text as the scan reads it: at most 4 MiB, UTF-8 and no NUL, else not read at all.
fn read_text(fs: &dyn ConfigFs, path: &Path, relative: &str) -> Option<InstructionFile> {
    let mut bytes = Vec::new();
    fs.open_read(path)
        .ok()?
        .take(FILE_MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > FILE_MAX_BYTES || bytes.contains(&0) {
        return None;
    }
    let bytes_read = bytes.len() as u64;
    Some(InstructionFile {
        path: relative.to_owned(),
        bytes: bytes_read,
        text: String::from_utf8(bytes).ok()?,
    })
}

fn read_root_file(fs: &dyn ConfigFs, root: &Path, relative: &str) -> Option<InstructionFile> {
    match resolve(fs, root, &root.join(relative))? {
        (path, EntryKind::File) => read_text(fs, &path, relative),
        _ => None,
    }
}

/// `walk` of `repo-scan.ts` over the rules folder: real files and folders only (a link below the
/// folder is dropped), no denied or non-UTF-8 name, no skipped folder, four folders deep.
fn rule_files(fs: &dyn ConfigFs, root: &Path) -> Vec<InstructionFile> {
    let mut out = Vec::new();
    let Some((start, EntryKind::Dir)) = resolve(fs, root, &root.join(RULES_FOLDER)) else {
        return out;
    };
    let mut pending = vec![(start, RULES_FOLDER.to_owned(), 0_usize)];
    while let Some((folder, relative, depth)) = pending.pop() {
        let Ok(entries) = fs.read_dir(&folder) else {
            continue;
        };
        if entries.len() > LISTING_MAX_ENTRIES {
            continue;
        }
        for entry in entries {
            let Some(name) = entry.name.to_str() else {
                continue;
            };
            if is_denied_name(name) {
                continue;
            }
            let path = folder.join(name);
            let child = format!("{relative}/{name}");
            match entry.kind {
                EntryKind::Dir if depth < RULES_DEPTH && !SKIPPED_DIRS.contains(&name) => {
                    pending.push((path, child, depth + 1));
                }
                EntryKind::File if name.ends_with(".md") => {
                    out.extend(read_text(fs, &path, &child));
                }
                _ => {}
            }
        }
    }
    out
}

/// The always-loaded instruction bytes of the repository at `repo_root`.
pub fn instruction_bytes(fs: &dyn ConfigFs, repo_root: &Path) -> Option<u64> {
    let mut files: Vec<InstructionFile> = read_root_file(fs, repo_root, "CLAUDE.md")
        .into_iter()
        .collect();
    // A CLAUDE.md that stands but is not read here, such as a link out of the repository, still
    // keeps Claude Code from falling back to AGENTS.md.
    let is_claude_absent = fs
        .metadata(&repo_root.join("CLAUDE.md"))
        .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound);
    if !files.is_empty() || is_claude_absent {
        files.extend(read_root_file(fs, repo_root, "AGENTS.md"));
    }
    files.extend(rule_files(fs, repo_root));
    instruction_bytes_of(&files)
}
