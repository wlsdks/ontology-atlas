//! Which checks a command runs, for what is told of a task once its agent rests.

use crate::command_line::{self, StepKind};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Check {
    Test,
    BrowserTest,
    RustTest,
    Typecheck,
    Lint,
}

/// The checks of one command, each named once, in the order it runs them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChecksRun {
    pub checks: Vec<Check>,
    /// The command ends well only if each of them did. A pipe, `;`, `||`, `&`, `!` or a second line can end
    /// well after a check that failed.
    pub end_is_proof: bool,
    /// It also removes or moves files, which the time of no file tells.
    pub takes_away: bool,
}

pub fn checks_run(command: &str) -> ChecksRun {
    let run = command_line::kinds_run(command);
    let mut checks = Vec::new();
    for check in run.kinds.into_iter().filter_map(check_of) {
        if !checks.contains(&check) {
            checks.push(check);
        }
    }
    ChecksRun {
        checks,
        end_is_proof: run.end_is_proof,
        takes_away: run.takes_away,
    }
}

const fn check_of(kind: StepKind) -> Option<Check> {
    match kind {
        StepKind::Test => Some(Check::Test),
        StepKind::BrowserTest => Some(Check::BrowserTest),
        StepKind::RustTest => Some(Check::RustTest),
        StepKind::Typecheck => Some(Check::Typecheck),
        StepKind::Lint => Some(Check::Lint),
        StepKind::Build | StepKind::RustBuild | StepKind::Install | StepKind::Preview => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[track_caller]
    fn runs(command: &str, checks: &[Check], end_is_proof: bool) {
        let expected = ChecksRun {
            checks: checks.to_vec(),
            end_is_proof,
            takes_away: false,
        };
        assert_eq!(checks_run(command), expected, "{command}");
    }

    #[test]
    fn every_check_of_a_chain_is_named_once() {
        runs("pnpm test", &[Check::Test], true);
        runs(
            "cd web && pnpm lint && npx tsc --noEmit && pnpm test -- cart && pnpm test",
            &[Check::Lint, Check::Typecheck, Check::Test],
            true,
        );
        runs(
            "CI=1 timeout 60 cargo test -p shop",
            &[Check::RustTest],
            true,
        );
        runs("pnpm build && git status", &[], true);
    }

    #[test]
    fn an_end_that_can_hide_a_failure_is_no_proof() {
        for command in [
            "pnpm test | tail -20",
            "pnpm test 2>&1 | tail -20",
            "pnpm test; echo done",
            "pnpm test || true",
            "pnpm test &",
            "! pnpm test",
            "pnpm test\necho done",
            "bash -c 'pnpm test | tail -5'",
        ] {
            runs(command, &[Check::Test], false);
        }
        runs("pnpm test 2>&1", &[Check::Test], true);
        runs("pnpm test -t 'a | b; c' > out.txt", &[Check::Test], true);
    }

    #[test]
    fn words_that_only_name_a_check_run_none() {
        for command in [
            "echo 'pnpm test'",
            "npx playwright test --list",
            "cargo test --no-run",
            "for i in 1 2; do pnpm test; done",
            "git commit -m 'run pnpm test'",
            "grep -r 'cargo test' docs",
            "cat <<'EOF' > notes.md\npnpm test\nEOF",
        ] {
            assert_eq!(checks_run(command).checks, [], "{command}");
        }
    }

    #[test]
    fn a_command_that_removes_or_moves_files_is_known() {
        for command in [
            "rm -rf src/old",
            "cd web && git rm a.ts",
            "mv a.ts b.ts",
            "sh -c 'rm a'",
        ] {
            assert!(checks_run(command).takes_away, "{command}");
        }
        for command in ["git status", "echo rm", "npm run rm"] {
            assert!(!checks_run(command).takes_away, "{command}");
        }
    }
}
