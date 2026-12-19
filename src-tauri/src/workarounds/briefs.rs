//! The first message of each conversation the lens starts (fix, check, put on map): Atlas's own
//! English text, shown to the person as the conversation's first message.
//!
//! Each brief says what Atlas counted and where, what counts as done, what the agent may do
//! without a card and what still asks. The check brief carries the result line's format from
//! `workaround-count`, the same constant the verdict parses.

use std::fmt::Write as _;

use fix_sandbox::COMMAND_TOOL;
use tauri::AppHandle;
use workaround_count::WorkaroundFinding;
use workaround_count::verdict::RESULT_FORMAT;

/// The counted lines a fix brief lists; the rest are counted in one line.
const LISTED_FINDINGS: usize = 30;

/// A fix or base worktree holds no installed dependencies; this installs them from the local store,
/// which works with the sandbox's network turned off.
const INSTALL: &str = "pnpm install --frozen-lockfile --offline";

/// What the fixing conversation is told.
pub(crate) struct FixBrief<'a> {
    /// The place as the person sees it: the concept's title, or the folder.
    pub(crate) place: &'a str,
    /// The repository-relative folder the place's files share.
    pub(crate) folder: &'a str,
    pub(crate) shape: &'a str,
    /// The place's workarounds of that shape.
    pub(crate) findings: &'a [WorkaroundFinding],
    /// Absolute path of the fix's worktree.
    pub(crate) worktree: &'a str,
    pub(crate) branch: &'a str,
}

/// What the checking conversation is told.
pub(crate) struct CheckBrief<'a> {
    /// Absolute path of the detached worktree of the base commit, holding the fix's checks.
    pub(crate) base_worktree: &'a str,
    /// Absolute path of the fix's worktree.
    pub(crate) worktree: &'a str,
    pub(crate) branch: &'a str,
    /// Repository-relative check files the fix added or changed.
    pub(crate) check_files: &'a [String],
}

/// What a shape is, in a clause.
fn shape_clause(shape: &str) -> String {
    const DEFERRED: &str = "a setTimeout, requestAnimationFrame, queueMicrotask or \
                            requestIdleCallback, raw or through a helper,";
    match shape {
        "focusLater" => format!("{DEFERRED} whose callback focuses or scrolls"),
        "stateLater" => format!("{DEFERRED} whose callback only sets state"),
        "waitLayout" => format!("{DEFERRED} whose callback reads layout"),
        "waitStore" => format!("{DEFERRED} that hops between store writes"),
        "retryFrames" => "a callback that reschedules itself with a counter".to_string(),
        "swallowed" => {
            "a `.catch(() => null)`, `undefined` or `{}` that drops an error".to_string()
        }
        "emptyCatch" => "an empty `catch {}` with no comment".to_string(),
        "lintOff" => "an `eslint-disable` comment".to_string(),
        other => format!("a line Atlas counts as `{other}`"),
    }
}

fn finding_line(finding: &WorkaroundFinding) -> String {
    format!(
        "- `{}:{}` `{}`",
        finding.file,
        finding.line,
        finding.text.replace('`', "'")
    )
}

/// The fixing conversation's first message.
#[cfg_attr(
    not(test),
    expect(dead_code, reason = "the fix start sends it once it is built")
)]
pub(crate) fn fix(brief: &FixBrief<'_>) -> String {
    let FixBrief {
        place,
        folder,
        shape,
        findings,
        worktree,
        branch,
    } = brief;
    let mut text = format!(
        "Fix the cause of the `{shape}` workarounds in {place}.\n\n\
         Atlas counted {count} `{shape}` workarounds in {place} (folder `{folder}`): each is {clause}, \
         which puts a problem off instead of fixing its cause.\n",
        count = findings.len(),
        clause = shape_clause(shape),
    );
    for finding in findings.iter().take(LISTED_FINDINGS) {
        let _ = writeln!(text, "{}", finding_line(finding));
    }
    if findings.len() > LISTED_FINDINGS {
        let _ = writeln!(
            text,
            "- and {} more in the same place.",
            findings.len() - LISTED_FINDINGS
        );
    }
    let _ = write!(
        text,
        "\nWork in `{worktree}`, on branch `{branch}`, made from the commit the person has checked out. \
         It has no installed dependencies: run `{INSTALL}` in it before any test or lint.\n\n\
         1. Find what makes each wait or each silenced error necessary, and change that. Moving the \
         call into a helper, renaming it, or adding a timer, a catch or a lint disable elsewhere is \
         still a workaround.\n\
         2. Add a check that fails on the old code and passes on yours: a test file, or a lint rule \
         with its configuration.\n\
         3. Change nothing outside this worktree.\n\n\
         When your turn ends Atlas recounts the files you changed. The fix counts only when these \
         workarounds are gone, the change adds none, and a separate conversation finds that your \
         check fails on the old commit and passes on yours.\n\n\
         Run every command, the install, tests, lint and Git included, through Atlas's \
         `{COMMAND_TOOL}` tool; its `cwd` starts in this worktree. It runs without a card, \
         sandboxed with no network and writes only inside the worktree, and it can commit on \
         `{branch}`. A command through your own shell asks the person each time. Edits inside \
         this worktree need no card; any write outside it asks. `{COMMAND_TOOL}` refuses push, \
         pull, merge, fetch, remote and `gh`: do not push or merge, bringing the fix into the main \
         branch is the person's choice.\n"
    );
    text
}

/// The checking conversation's first message.
pub(crate) fn check(brief: &CheckBrief<'_>) -> String {
    let CheckBrief {
        base_worktree,
        worktree,
        branch,
        check_files,
    } = brief;
    let mut text = format!(
        "Check a fix another conversation made on branch `{branch}`. You did not write it; change \
         no file in either worktree.\n\n\
         Old code: `{base_worktree}`, the commit the fix started from, with the fix's checks copied in.\n\
         New code: `{worktree}`, the fix.\n\n\
         The checks the fix added or changed:\n"
    );
    for file in check_files.iter() {
        let _ = writeln!(text, "- `{file}`");
    }
    let _ = write!(
        text,
        "\n1. Neither worktree has installed dependencies: run `{INSTALL}` in each first. If it \
         fails in either, run nothing more and report `error` for both sides.\n\
         2. Pick the one command that runs these checks, such as the test runner on these files, \
         or the linter when a lint rule changed.\n\
         3. Run it from the root of the old code, then from the root of the new code, the same \
         command both times.\n\
         4. For each side, `fail` means the check ran and failed, `pass` that it ran and passed, \
         `error` that it could not run.\n\n\
         Run every command, the install included, through Atlas's `{COMMAND_TOOL}` tool with \
         `cwd` set to that worktree's root. It runs without a card, sandboxed with no network. A \
         command through your own shell asks the person each time. `{COMMAND_TOOL}` refuses push, \
         pull, merge, fetch, remote and `gh`; do none of them.\n\n\
         End your answer with exactly this line, filled in, as its last line:\n\
         {RESULT_FORMAT}\n"
    );
    text
}

/// Whether `folder` is a repository-relative folder: no root, no `..`, no empty part.
fn is_repository_folder(folder: &str) -> bool {
    !folder.is_empty()
        && !folder.starts_with('/')
        && !folder.contains('\\')
        && folder
            .trim_end_matches('/')
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
}

/// The first message of a conversation that writes concepts for a folder no concept covers.
pub(crate) fn map_folder(
    _app: &AppHandle,
    vault_root: &str,
    folder: &str,
) -> Result<String, String> {
    map_folder_text(vault_root, folder)
}

fn map_folder_text(vault_root: &str, folder: &str) -> Result<String, String> {
    if !is_repository_folder(folder) {
        return Err("invalid-folder".to_string());
    }
    let folder = folder.trim_end_matches('/');
    Ok(format!(
        "Put the folder `{folder}` on the map of the vault at `{vault_root}`.\n\n\
         Atlas counted workarounds in `{folder}`, and no concept's `path` covers it yet, so they \
         show as a folder instead of a place on the map.\n\n\
         1. Read the vault's kinds and domains with `list_concepts` and its `census`. If a concept \
         already means what this folder builds, give it the folder's entry file as `path` with \
         `patch_concept` instead of adding another.\n\
         2. Read the code in `{folder}` and name what it builds: a capability, or an element of an \
         existing capability.\n\
         3. Write them with `add_concepts`, each with a `path` inside `{folder}` and a parent that \
         exists.\n\
         4. Write nothing outside the vault and change no code.\n\n\
         Your Markdown writes in the vault apply at once and the person can undo them.\n"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn finding(line: u32) -> WorkaroundFinding {
        WorkaroundFinding {
            shape: "focusLater".to_string(),
            file: "src/widgets/ontology-map/ui/Canvas.tsx".to_string(),
            line,
            text: "requestAnimationFrame(() => input.focus());".to_string(),
            rule: None,
        }
    }

    const WORKTREE: &str = "/data/fix-worktrees/repo-0123abcd/fix-focusLater-map-canvas";
    const BRANCH: &str = "atlas/fix-focusLater-map-canvas";

    #[test]
    fn the_fix_brief_names_every_counted_line_its_worktree_and_branch() {
        let findings: Vec<_> = (1..=3).map(finding).collect();
        let text = fix(&FixBrief {
            place: "Map canvas",
            folder: "src/widgets/ontology-map",
            shape: "focusLater",
            findings: &findings,
            worktree: WORKTREE,
            branch: BRANCH,
        });
        for line in 1..=3 {
            assert!(
                text.contains(&format!("`src/widgets/ontology-map/ui/Canvas.tsx:{line}`")),
                "{text}"
            );
        }
        assert!(text.contains("counted 3 `focusLater`"));
        assert!(text.contains(&format!("`{WORKTREE}`")));
        assert!(text.contains(&format!("`{BRANCH}`")));
        // The verdict counts a test file or a lint rule with its configuration, nothing else.
        assert!(text.contains("a test file, or a lint rule"));
        assert!(text.contains(&format!("run `{INSTALL}` in it")));
        // Every command goes through Atlas's sandboxed tool; the agent's own shell asks each time.
        assert!(text.contains(&format!("Run every command, the install, tests, lint and Git included, through Atlas's `{COMMAND_TOOL}`")));
        assert!(text.contains("your own shell asks the person each time"));
    }

    #[test]
    fn the_fix_brief_lists_thirty_lines_and_counts_the_rest() {
        let findings: Vec<_> = (1..=34).map(finding).collect();
        let text = fix(&FixBrief {
            place: "Map canvas",
            folder: "src/widgets/ontology-map",
            shape: "focusLater",
            findings: &findings,
            worktree: WORKTREE,
            branch: BRANCH,
        });
        assert!(text.contains("Canvas.tsx:30`"));
        assert!(!text.contains("Canvas.tsx:31`"));
        assert!(text.contains("- and 4 more in the same place."));
    }

    #[test]
    fn the_check_brief_names_both_worktrees_the_checks_and_the_result_line() {
        let files = vec![
            "src/widgets/ontology-map/ui/Canvas.test.tsx".to_string(),
            "eslint.config.mjs".to_string(),
        ];
        let text = check(&CheckBrief {
            base_worktree: &format!("{WORKTREE}-base"),
            worktree: WORKTREE,
            branch: BRANCH,
            check_files: &files,
        });
        assert!(text.contains(&format!("Old code: `{WORKTREE}-base`")));
        assert!(text.contains(&format!("New code: `{WORKTREE}`")));
        for file in &files {
            assert!(text.contains(&format!("- `{file}`")));
        }
        assert_eq!(text.trim_end().lines().last(), Some(RESULT_FORMAT));
        // An install that fails is reported as an error on both sides, which judges as not run.
        assert!(text.contains(&format!("run `{INSTALL}` in each first")));
        assert!(text.contains("report `error` for both sides"));
        assert!(text.contains(&format!(
            "through Atlas's `{COMMAND_TOOL}` tool with `cwd` set"
        )));
        assert!(text.contains("your own shell asks the person each time"));
    }

    #[test]
    fn the_folder_brief_names_the_folder_and_refuses_one_outside_the_repository() {
        let text = map_folder_text("/repo/docs", "src/views/change-briefing/").unwrap();
        assert!(text.contains("`src/views/change-briefing` on the map"));
        assert!(text.contains("`/repo/docs`"));
        for folder in ["", "/etc", "src/../..", "src//x", "./src", "src\\x"] {
            assert_eq!(
                map_folder_text("/repo", folder),
                Err("invalid-folder".to_string()),
                "{folder}"
            );
        }
    }
}
