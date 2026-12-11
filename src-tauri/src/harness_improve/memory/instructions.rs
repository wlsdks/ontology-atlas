//! Claude Code's always-loaded instruction bytes for a repository, the rule `claudeSessionBytes`
//! in `src/widgets/harness-setup/model/harness-setup.ts` applies: `CLAUDE.md`, every
//! `.claude/rules/**/*.md` with no `paths:`, and root `AGENTS.md` when `CLAUDE.md` imports it;
//! `None` without a `CLAUDE.md`. `fixtures/instruction-bytes.json` holds the cases both sides run.

use super::super::contract::{ConfigFs, EntryKind};
use std::io::Read;
use std::path::{Path, PathBuf};

const RULES_FOLDER: &str = ".claude/rules";
/// Rule files and folders looked at, and how deep, so a planted tree cannot stall a check.
const RULES_CAP: usize = 2000;
const RULES_DEPTH: usize = 8;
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
        match end {
            Some(offset) => {
                out.push_str(&rest[..start]);
                rest = &after[offset + close.len()..];
            }
            None => {
                let step = start + open.chars().next().map_or(1, char::len_utf8);
                out.push_str(&rest[..step]);
                rest = &rest[step..];
            }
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
    let claude = files.iter().find(|file| file.path == "CLAUDE.md")?;
    let agents = files.iter().find(|file| file.path == "AGENTS.md");
    let rules: u64 = files
        .iter()
        .filter(|file| {
            file.path
                .strip_prefix(".claude/rules/")
                .is_some_and(|rest| rest.len() > ".md".len() && rest.ends_with(".md"))
                && !has_rule_globs(&file.text)
        })
        .map(|file| file.bytes)
        .sum();
    let imported = agents
        .filter(|_| imports_agents_md(&claude.text))
        .map_or(0, |file| file.bytes);
    Some(claude.bytes + rules + imported)
}

/// `path` under `root`, a link followed only when its target stays inside `root`.
fn resolve(fs: &dyn ConfigFs, root: &Path, path: &Path) -> Option<(PathBuf, EntryKind)> {
    let meta = fs.metadata(path).ok()?;
    if meta.kind != EntryKind::Link {
        return Some((path.to_path_buf(), meta.kind));
    }
    let target = std::fs::canonicalize(path).ok()?;
    let inside = std::fs::canonicalize(root)
        .ok()
        .is_some_and(|root| target.starts_with(root));
    let kind = fs.metadata(&target).ok()?.kind;
    (inside && kind != EntryKind::Link).then_some((target, kind))
}

fn read_file(fs: &dyn ConfigFs, root: &Path, relative: &str) -> Option<InstructionFile> {
    let (path, kind) = resolve(fs, root, &root.join(relative))?;
    if kind != EntryKind::File {
        return None;
    }
    let mut bytes = Vec::new();
    fs.open_read(&path)
        .ok()?
        .take(FILE_MAX_BYTES)
        .read_to_end(&mut bytes)
        .ok()?;
    Some(InstructionFile {
        path: relative.to_owned(),
        bytes: bytes.len() as u64,
        text: String::from_utf8_lossy(&bytes).into_owned(),
    })
}

fn rule_files(fs: &dyn ConfigFs, root: &Path) -> Vec<InstructionFile> {
    let mut out = Vec::new();
    let mut pending = vec![(RULES_FOLDER.to_owned(), 0_usize)];
    let mut seen = 0_usize;
    while let Some((relative, depth)) = pending.pop() {
        let Some((folder, EntryKind::Dir)) = resolve(fs, root, &root.join(&relative)) else {
            continue;
        };
        let Ok(entries) = fs.read_dir(&folder) else {
            continue;
        };
        for entry in entries {
            seen += 1;
            if seen > RULES_CAP {
                return out;
            }
            let Some(name) = entry.name.to_str() else {
                continue;
            };
            let child = format!("{relative}/{name}");
            match entry.kind {
                EntryKind::Dir if depth < RULES_DEPTH => pending.push((child, depth + 1)),
                EntryKind::File | EntryKind::Link if name.ends_with(".md") => {
                    out.extend(read_file(fs, root, &child));
                }
                EntryKind::Link if depth < RULES_DEPTH => pending.push((child, depth + 1)),
                _ => {}
            }
        }
    }
    out
}

/// The always-loaded instruction bytes of the repository at `repo_root`.
pub fn instruction_bytes(fs: &dyn ConfigFs, repo_root: &Path) -> Option<u64> {
    let claude = read_file(fs, repo_root, "CLAUDE.md")?;
    let mut files = vec![claude];
    files.extend(read_file(fs, repo_root, "AGENTS.md"));
    files.extend(rule_files(fs, repo_root));
    instruction_bytes_of(&files)
}
