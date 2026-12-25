//! Whether a fix counts: its workarounds gone, none added, and a check it added that fails on the
//! old code and passes on the new, as the checking conversation's result line reports.
//!
//! The app hands in the workarounds of the files the change touched, read at the base commit and
//! in the fix's worktree, the check files the change added or changed, and the conversation's text.
//! A line is matched across the two sides by its shape and its text without spaces, in the same
//! file first and then anywhere, so a line that only moved, or only shifted down a file, is
//! neither removed nor added, and a timer wrapped behind a helper is one removed and one added.

use serde::{Deserialize, Serialize};

use crate::classify::is_test_folder;
use crate::{FixVerdict, NotRunReason, WorkaroundFinding};

/// The word that opens the checking conversation's result line.
pub const RESULT_PREFIX: &str = "ATLAS-CHECK-RESULT";

/// The result line as a brief spells it.
pub const RESULT_FORMAT: &str =
    r#"ATLAS-CHECK-RESULT {"check":"<command>","old":"fail|pass|error","new":"fail|pass|error"}"#;

/// How a check ended on one side.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CheckOutcome {
    Fail,
    Pass,
    Error,
}

/// `ATLAS-CHECK-RESULT {"check":"<command>","old":"fail|pass|error","new":"fail|pass|error"}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckLine {
    pub check: String,
    pub old: CheckOutcome,
    pub new: CheckOutcome,
}

/// What a check file checks with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckKind {
    /// A test file.
    Test,
    /// A lint configuration or a lint rule's own file.
    Lint,
}

/// Whether a changed file is a check, and of which kind. `path` is repository-relative.
pub fn check_kind(path: &str) -> Option<CheckKind> {
    let path = path.replace('\\', "/");
    let name = path.rsplit('/').next().unwrap_or(&path);
    let folders: Vec<&str> = path.split('/').rev().skip(1).collect();
    let lint_config = name.starts_with("eslint.config.")
        || name.starts_with(".eslintrc")
        || name.starts_with(".oxlintrc")
        || name.starts_with("oxlint.")
        || matches!(name, "biome.json" | "biome.jsonc");
    let lint_rule = folders.iter().any(|folder| {
        folder.starts_with("eslint-plugin")
            || folder.starts_with("eslint-rules")
            || folder.starts_with("eslint-local-rules")
            || folder.starts_with("lint-rules")
    });
    if lint_config || lint_rule {
        return Some(CheckKind::Lint);
    }
    let test_name = name.split('.').any(|part| matches!(part, "test" | "spec"))
        || name.ends_with("_test.rs")
        || name.ends_with("_tests.rs");
    let test_folder = folders.iter().any(|folder| is_test_folder(folder));
    (test_name || test_folder).then_some(CheckKind::Test)
}

/// The last result line in the checking conversation's text, when it is well-formed. A line may sit
/// in a code block or between backticks; anything else on it makes it malformed.
pub fn parse_check_line(text: &str) -> Option<CheckLine> {
    let line = text
        .lines()
        .map(|line| line.trim().trim_matches('`').trim())
        .rfind(|line| line.starts_with(RESULT_PREFIX))?;
    let body = line.strip_prefix(RESULT_PREFIX)?;
    if !body.starts_with(char::is_whitespace) {
        return None;
    }
    let parsed: CheckLine = serde_json::from_str(body.trim()).ok()?;
    (!parsed.check.trim().is_empty()).then_some(parsed)
}

/// Whether `command` holds `word` and not only as part of a longer one, as `a` is part of `vitest`.
fn names_whole(command: &str, word: &str) -> bool {
    let continues = |character: char| character.is_alphanumeric() || "_-".contains(character);
    !word.is_empty()
        && command.match_indices(word).any(|(at, _)| {
            let before = command.get(..at).and_then(|head| head.chars().next_back());
            let after = command
                .get(at + word.len()..)
                .and_then(|tail| tail.chars().next());
            !before.is_some_and(continues) && !after.is_some_and(continues)
        })
}

/// Whether the line's command runs a check the fix added: it names one of the test files by path
/// or file name, or, when the fix changed lint configuration or rules, it runs a linter.
pub fn names_a_check(line: &CheckLine, check_files: &[String]) -> bool {
    check_files.iter().any(|file| {
        let name = file.rsplit('/').next().unwrap_or(file);
        let stem = name.split('.').next().unwrap_or(name);
        match check_kind(file) {
            Some(CheckKind::Lint) => line.check.contains("lint"),
            _ => {
                line.check.contains(file.as_str())
                    || line.check.contains(name)
                    || names_whole(&line.check, stem)
            }
        }
    })
}

/// What the change did to the workarounds of the files it touched.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct FindingChange {
    /// On the base side with no match in the fix, in the base's order.
    pub removed: Vec<WorkaroundFinding>,
    /// In the fix with no match on the base side, in the fix's order.
    pub added: Vec<WorkaroundFinding>,
}

/// Matches the two sides line by line (see the module's note).
pub fn compare(before: &[WorkaroundFinding], after: &[WorkaroundFinding]) -> FindingChange {
    let key = |finding: &WorkaroundFinding| {
        let text: String = finding.text.split_whitespace().collect();
        (finding.shape.clone(), text)
    };
    let mut unmatched_after: Vec<Option<&WorkaroundFinding>> = after.iter().map(Some).collect();
    let mut unmatched_before: Vec<Option<&WorkaroundFinding>> = before.iter().map(Some).collect();
    for same_file in [true, false] {
        for slot in &mut unmatched_before {
            let Some(old) = *slot else { continue };
            let wanted = key(old);
            let found = unmatched_after.iter_mut().find(|candidate| {
                candidate
                    .is_some_and(|new| (!same_file || new.file == old.file) && key(new) == wanted)
            });
            if let Some(candidate) = found {
                *candidate = None;
                *slot = None;
            }
        }
    }
    FindingChange {
        removed: unmatched_before.into_iter().flatten().cloned().collect(),
        added: unmatched_after.into_iter().flatten().cloned().collect(),
    }
}

/// The verdict on a fix. `before` and `after` are the workarounds of the files the change touched,
/// at the base commit and in the fix; `check_files` the check files it added or changed
/// ([`check_kind`]); `line` the parsed result line, `None` when the conversation gave none.
///
/// In order: an added workaround is `newWorkaround`; no workaround removed is `nothingRemoved`; no
/// check file is `noCheck`; no line, or a line that runs none of the check files, is `notRun`
/// (`noReport`); a check that could not run on the old code is `notRun` (`failedToRun`); one
/// passing on the old code is `checkPassesOld`; failing on the old and passing on the new is
/// `fixed`; failing on the old and failing or not running on the new is `checkFailsNew`.
pub fn judge(
    before: &[WorkaroundFinding],
    after: &[WorkaroundFinding],
    check_files: &[String],
    line: Option<&CheckLine>,
) -> FixVerdict {
    let change = compare(before, after);
    if let Some(first) = change.added.first() {
        return FixVerdict::NewWorkaround {
            count: count(change.added.len()),
            first: first.clone(),
        };
    }
    if change.removed.is_empty() {
        return FixVerdict::NothingRemoved;
    }
    if check_files.is_empty() {
        return FixVerdict::NoCheck;
    }
    let Some(line) = line.filter(|line| names_a_check(line, check_files)) else {
        return FixVerdict::NotRun {
            reason: NotRunReason::NoReport,
        };
    };
    let check = line.check.clone();
    match (line.old, line.new) {
        (CheckOutcome::Error, _) => FixVerdict::NotRun {
            reason: NotRunReason::FailedToRun,
        },
        (CheckOutcome::Pass, _) => FixVerdict::CheckPassesOld { check },
        (CheckOutcome::Fail, CheckOutcome::Pass) => FixVerdict::Fixed {
            before: count(before.len()),
            after: count(after.len()),
            removed: change.removed,
            check,
        },
        (CheckOutcome::Fail, CheckOutcome::Fail | CheckOutcome::Error) => {
            FixVerdict::CheckFailsNew { check }
        }
    }
}

fn count(length: usize) -> u32 {
    u32::try_from(length).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    const VIEW: &str = "src/widgets/ontology-map/ui/Canvas.tsx";
    const TEST: &str = "src/widgets/ontology-map/ui/Canvas.test.tsx";
    const CHECK: &str = "pnpm vitest run src/widgets/ontology-map/ui/Canvas.test.tsx";

    fn finding(shape: &str, file: &str, line: u32, text: &str) -> WorkaroundFinding {
        WorkaroundFinding {
            shape: shape.to_string(),
            file: file.to_string(),
            line,
            text: text.to_string(),
            rule: None,
        }
    }

    fn focus_later(line: u32) -> WorkaroundFinding {
        finding(
            "focusLater",
            VIEW,
            line,
            "requestAnimationFrame(() => input.focus());",
        )
    }

    fn checked(old: CheckOutcome, new: CheckOutcome) -> CheckLine {
        CheckLine {
            check: CHECK.to_string(),
            old,
            new,
        }
    }

    fn tests() -> Vec<String> {
        vec![TEST.to_string()]
    }

    #[test]
    fn a_removal_with_a_check_that_fails_on_the_old_code_is_fixed() {
        let before = [focus_later(12), focus_later(40)];
        let verdict = judge(
            &before,
            &[],
            &tests(),
            Some(&checked(CheckOutcome::Fail, CheckOutcome::Pass)),
        );
        assert_eq!(
            verdict,
            FixVerdict::Fixed {
                before: 2,
                after: 0,
                removed: before.to_vec(),
                check: CHECK.to_string(),
            }
        );
    }

    #[test]
    fn a_removal_that_adds_no_check_is_no_check() {
        let verdict = judge(&[focus_later(12)], &[], &[], None);
        assert_eq!(verdict, FixVerdict::NoCheck);
        // A line the conversation sent anyway does not stand in for a check the change lacks.
        let line = checked(CheckOutcome::Fail, CheckOutcome::Pass);
        assert_eq!(
            judge(&[focus_later(12)], &[], &[], Some(&line)),
            FixVerdict::NoCheck
        );
    }

    #[test]
    fn a_change_that_removes_nothing_is_nothing_removed_whatever_the_check_says() {
        let line = checked(CheckOutcome::Fail, CheckOutcome::Pass);
        let kept = [focus_later(12)];
        assert_eq!(
            judge(&kept, &[focus_later(14)], &tests(), Some(&line)),
            FixVerdict::NothingRemoved
        );
        assert_eq!(judge(&[], &[], &[], None), FixVerdict::NothingRemoved);
    }

    #[test]
    fn a_check_that_passes_on_both_sides_is_check_passes_old() {
        let verdict = judge(
            &[focus_later(12)],
            &[],
            &tests(),
            Some(&checked(CheckOutcome::Pass, CheckOutcome::Pass)),
        );
        assert_eq!(
            verdict,
            FixVerdict::CheckPassesOld {
                check: CHECK.to_string()
            }
        );
    }

    #[test]
    fn a_timer_wrapped_behind_a_helper_is_a_new_workaround() {
        let wrapped = finding("focusLater", VIEW, 12, "focusLater(() => input.focus());");
        let verdict = judge(
            &[focus_later(12)],
            std::slice::from_ref(&wrapped),
            &tests(),
            Some(&checked(CheckOutcome::Fail, CheckOutcome::Pass)),
        );
        assert_eq!(
            verdict,
            FixVerdict::NewWorkaround {
                count: 1,
                first: wrapped
            }
        );
    }

    #[test]
    fn a_timer_added_elsewhere_is_a_new_workaround_whatever_the_check_says() {
        let added = finding(
            "stateLater",
            "src/views/home/ui/Home.tsx",
            8,
            "setTimeout(() => setOpen(true), 0);",
        );
        let verdict = judge(
            &[focus_later(12), focus_later(40)],
            std::slice::from_ref(&added),
            &tests(),
            Some(&checked(CheckOutcome::Fail, CheckOutcome::Pass)),
        );
        assert_eq!(
            verdict,
            FixVerdict::NewWorkaround {
                count: 1,
                first: added
            }
        );
    }

    #[test]
    fn a_line_that_only_shifted_or_moved_is_neither_removed_nor_added() {
        let moved = finding(
            "focusLater",
            "src/widgets/ontology-map/ui/Other.tsx",
            3,
            "requestAnimationFrame(()=>input.focus());",
        );
        let change = compare(
            &[focus_later(12), focus_later(40)],
            &[focus_later(15), moved],
        );
        assert_eq!(change, FindingChange::default());
    }

    #[test]
    fn a_same_file_match_wins_over_one_elsewhere() {
        let elsewhere = finding(
            "focusLater",
            "src/a.tsx",
            1,
            "requestAnimationFrame(() => input.focus());",
        );
        let change = compare(&[elsewhere.clone(), focus_later(12)], &[focus_later(14)]);
        assert_eq!(change.removed, vec![elsewhere]);
        assert!(change.added.is_empty());
    }

    #[test]
    fn a_missing_or_malformed_line_is_not_run_without_a_report() {
        let not_run = FixVerdict::NotRun {
            reason: NotRunReason::NoReport,
        };
        assert_eq!(judge(&[focus_later(12)], &[], &tests(), None), not_run);
        for text in [
            "All checks ran.",
            r#"ATLAS-CHECK-RESULT {"check":"pnpm test","old":"failed","new":"pass"}"#,
            r#"ATLAS-CHECK-RESULT {"check":"pnpm test","old":"fail"}"#,
            r#"ATLAS-CHECK-RESULT {"check":"pnpm test","old":"fail","new":"pass","note":"x"}"#,
            r#"ATLAS-CHECK-RESULT{"check":"pnpm test","old":"fail","new":"pass"}"#,
            r#"ATLAS-CHECK-RESULT {"check":" ","old":"fail","new":"pass"}"#,
            r#"ATLAS-CHECK-RESULT {"check":"pnpm test","old":"fail","new":"pass"} done"#,
        ] {
            assert_eq!(parse_check_line(text), None, "{text}");
        }
    }

    #[test]
    fn a_line_that_runs_none_of_the_added_checks_is_not_run() {
        let line = CheckLine {
            check: "pnpm vitest run src/shared/lib/other.test.ts".to_string(),
            old: CheckOutcome::Fail,
            new: CheckOutcome::Pass,
        };
        assert_eq!(
            judge(&[focus_later(12)], &[], &tests(), Some(&line)),
            FixVerdict::NotRun {
                reason: NotRunReason::NoReport
            }
        );
    }

    #[test]
    fn a_check_still_failing_on_the_new_code_is_check_fails_new() {
        for new in [CheckOutcome::Fail, CheckOutcome::Error] {
            assert_eq!(
                judge(
                    &[focus_later(12)],
                    &[],
                    &tests(),
                    Some(&checked(CheckOutcome::Fail, new))
                ),
                FixVerdict::CheckFailsNew {
                    check: CHECK.to_string()
                },
                "{new:?}"
            );
        }
    }

    #[test]
    fn a_check_that_could_not_run_on_the_old_code_failed_to_run() {
        for new in [CheckOutcome::Pass, CheckOutcome::Fail, CheckOutcome::Error] {
            assert_eq!(
                judge(
                    &[focus_later(12)],
                    &[],
                    &tests(),
                    Some(&checked(CheckOutcome::Error, new))
                ),
                FixVerdict::NotRun {
                    reason: NotRunReason::FailedToRun
                },
                "{new:?}"
            );
        }
    }

    #[test]
    fn the_last_result_line_counts_and_may_sit_in_backticks() {
        let text = format!(
            "Ran it.\n`ATLAS-CHECK-RESULT {{\"check\":\"first\",\"old\":\"pass\",\"new\":\"pass\"}}`\n```\nATLAS-CHECK-RESULT {{\"check\":\"{CHECK}\",\"old\":\"fail\",\"new\":\"pass\"}}\n```"
        );
        assert_eq!(
            parse_check_line(&text),
            Some(checked(CheckOutcome::Fail, CheckOutcome::Pass))
        );
    }

    #[test]
    fn the_format_a_brief_spells_parses_once_filled_in() {
        let filled = RESULT_FORMAT
            .replace("<command>", CHECK)
            .replace(r#""old":"fail|pass|error""#, r#""old":"fail""#)
            .replace(r#""new":"fail|pass|error""#, r#""new":"pass""#);
        assert_eq!(
            parse_check_line(&filled),
            Some(checked(CheckOutcome::Fail, CheckOutcome::Pass))
        );
    }

    #[test]
    fn a_lint_change_is_named_by_a_lint_run() {
        let files = vec!["eslint.config.mjs".to_string()];
        let line = CheckLine {
            check: "pnpm exec eslint src/widgets".to_string(),
            old: CheckOutcome::Fail,
            new: CheckOutcome::Pass,
        };
        assert!(names_a_check(&line, &files));
        assert!(!names_a_check(
            &checked(CheckOutcome::Fail, CheckOutcome::Pass),
            &files
        ));
    }

    #[test]
    fn a_short_test_name_is_not_named_by_a_command_that_only_holds_its_letters() {
        let files = vec!["src/a.test.ts".to_string()];
        let running = |check: &str| CheckLine {
            check: check.to_string(),
            old: CheckOutcome::Fail,
            new: CheckOutcome::Pass,
        };
        assert!(names_a_check(&running("pnpm vitest run a"), &files));
        assert!(!names_a_check(&running("cargo build"), &files));
    }

    #[test]
    fn a_file_of_tests_or_lint_rules_is_a_check_and_source_is_not() {
        for (path, kind) in [
            ("src/a/Canvas.test.tsx", Some(CheckKind::Test)),
            ("tests/e2e/map.spec.ts", Some(CheckKind::Test)),
            ("tests/contract/x.contract.test.ts", Some(CheckKind::Test)),
            ("src/a/__tests__/b.ts", Some(CheckKind::Test)),
            ("src-tauri/crates/c/tests/d.rs", Some(CheckKind::Test)),
            ("src-tauri/src/e/f_tests.rs", Some(CheckKind::Test)),
            ("eslint.config.mjs", Some(CheckKind::Lint)),
            ("packages/web/.eslintrc.json", Some(CheckKind::Lint)),
            ("tools/eslint-rules/no-late-focus.js", Some(CheckKind::Lint)),
            ("src/a/Canvas.tsx", None),
            ("src/a/latest.ts", None),
            ("docs/testing.md", None),
        ] {
            assert_eq!(check_kind(path), kind, "{path}");
        }
    }
}
