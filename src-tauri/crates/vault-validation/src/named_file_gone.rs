//! Which files a document's text names, and which of them Git says were deleted. Git is the judge
//! of what a token means: a path it never held is no file, whatever the text looks like.

use std::collections::HashMap;

use confined_files::names_hidden_or_credential_file;
use hardened_git::{CommitId, GitReadError, RepoPath, Repository, TouchedCommit};
use source_scan::{DATING_WINDOW_COMMITS, follow_moves};

use crate::history_pages::in_pages;

const MAX_NAMED_BYTES: usize = 256;
const OPENING_MARKS: [char; 6] = ['(', '[', '<', '"', '\'', '*'];
const CLOSING_MARKS: [char; 10] = ['.', ',', ':', ';', ')', ']', '>', '"', '\'', '*'];

/// The paths `body` names, as often as it names them: text between spaces and backticks, or the
/// target of a Markdown link, without a `:L12-L30` suffix and the marks around it. One with a hidden or credential part is left out here, so
/// no caller can ask Git about it or repeat it. O(body).
pub(crate) fn named_files(body: &str) -> impl Iterator<Item = &str> {
    body.split(|letter: char| letter == '`' || letter.is_whitespace())
        .filter_map(named_file)
}

fn named_file(token: &str) -> Option<&str> {
    let token = token.rsplit_once("](").map_or(token, |(_, target)| target);
    let token = token.trim_start_matches(OPENING_MARKS);
    let path =
        without_line_suffix(token.trim_end_matches(CLOSING_MARKS)).trim_end_matches(CLOSING_MARKS);
    if path.len() > MAX_NAMED_BYTES {
        return None;
    }
    let (folders, name) = path.rsplit_once('/')?;
    let has_extension = name
        .rsplit_once('.')
        .is_some_and(|(stem, extension)| !stem.is_empty() && !extension.is_empty());
    let is_path = has_extension
        && folders
            .split('/')
            .all(|part| !part.is_empty() && part != "..")
        && !names_hidden_or_credential_file(path);
    (is_path && RepoPath::new(path).is_some()).then_some(path)
}

/// `token` without a trailing `:L12` or `:L12-L30`.
fn without_line_suffix(token: &str) -> &str {
    let is_line = |text: &str| {
        text.strip_prefix('L').is_some_and(|digits| {
            !digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_digit())
        })
    };
    match token.rsplit_once(':') {
        Some((path, lines))
            if is_line(lines)
                || lines
                    .split_once('-')
                    .is_some_and(|(first, last)| is_line(first) && is_line(last)) =>
        {
            path
        }
        _ => token,
    }
}

/// When each of `missing` was deleted, in the order asked: `None` unless the newest commit that
/// touched it, in the window of its page, deleted it, and `None` for a file that commit moved to a
/// name it still has. `missing` holds only paths with no file now, so the window counts the commits
/// that touch them and no others.
pub(crate) fn deletion_dates(
    repository: &Repository,
    from: &CommitId,
    missing: &[RepoPath],
) -> Result<Vec<Option<String>>, GitReadError> {
    in_pages(missing, &|page| {
        let commits = repository.touch_history(Some(from), page, DATING_WINDOW_COMMITS)?;
        let mut deleted = newest_touch_deleted(page, &commits);
        let removed: Vec<RepoPath> = page
            .iter()
            .zip(&deleted)
            .filter(|(_, date)| date.is_some())
            .map(|(path, _)| path.clone())
            .collect();
        let moved = follow_moves(repository, from, &removed, DATING_WINDOW_COMMITS)?;
        for (path, date) in page.iter().zip(&mut deleted) {
            if moved.contains_key(path) {
                *date = None;
            }
        }
        Ok(deleted)
    })
}

/// O(paths + touches).
fn newest_touch_deleted(page: &[RepoPath], commits: &[TouchedCommit]) -> Vec<Option<String>> {
    let mut untouched: HashMap<&str, usize> = page
        .iter()
        .enumerate()
        .map(|(position, path)| (path.as_str(), position))
        .collect();
    let mut deleted = vec![None; page.len()];
    for commit in commits {
        for touch in &commit.touches {
            let Some(position) = untouched.remove(touch.path.as_str()) else {
                continue;
            };
            let is_deletion = touch.blob.bytes().all(|digit| digit == b'0');
            if let Some(slot) = deleted.get_mut(position).filter(|_| is_deletion) {
                *slot = Some(commit.committed_at.clone());
            }
        }
    }
    deleted
}

#[cfg(test)]
mod tests {
    use super::*;

    fn named(body: &str) -> Vec<&str> {
        named_files(body).collect()
    }

    #[test]
    fn a_path_is_read_out_of_the_marks_around_it() {
        for text in [
            "`src/a.ts`",
            "src/a.ts.",
            "`src/a.ts:L12-L30`.",
            "src/a.ts:L12);",
            "`src/a.ts`:L12",
            // A particle written against the closing backtick, as Korean and Japanese do.
            "`src/a.ts`\u{c758}",
            "(src/a.ts:L12-L30)",
            "\"src/a.ts\",",
            "**src/a.ts**",
            "<src/a.ts>",
            "[src/a.ts]",
            "[rules](src/a.ts).",
            "[the rules](src/a.ts:L12)",
        ] {
            assert_eq!(named(text), ["src/a.ts"], "{text}");
        }
        assert_eq!(named("src/a.ts:Lx"), ["src/a.ts:Lx"], "no line suffix");
        assert_eq!(named("src/(app)/[id].ts"), ["src/(app)/[id].ts"]);
    }

    #[test]
    fn what_is_no_path_or_must_not_be_named_is_left_out() {
        let long = format!("src/{}.ts", "a".repeat(300));
        for text in [
            "a.ts",
            "and/or",
            "/etc/hosts.txt",
            "../src/a.ts",
            "src/../a.ts",
            "src//a.ts",
            "https://example.com/a.html",
            "src/.ts",
            "src/a.",
            "-x/a.ts",
            "secrets/.env",
            "src/.env.local",
            ".github/workflows/ci.yml",
            "deploy/secrets/prod.yml",
            "keys/server.pem",
            long.as_str(),
        ] {
            assert_eq!(named(text), [""; 0], "{text}");
        }
    }
}
