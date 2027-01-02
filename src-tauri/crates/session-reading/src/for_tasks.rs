//! Which checks a command runs, for what is told of a task once its agent rests.

pub use crate::command_line::OnFiles;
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
    pub checks: Vec<CheckRun>,
    /// The command ends well only if each of them did. A pipe, `;`, `||`, `&`, `!` or a second line can end
    /// well after a check that failed, and so can a `grep` behind it.
    pub end_is_proof: bool,
    /// There is one check, and the sum its program prints comes back whole: nothing but `tail` stands between.
    pub sum_is_proof: bool,
    /// The end of the command is the end of a check, and not of what runs behind it.
    pub ends_with_a_check: bool,
    pub files: OnFiles,
    /// The whole paths of other folders than the agent's in which Git puts files back, as far as the words name them.
    pub puts_back_in: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CheckRun {
    pub check: Check,
    /// It, or a command before it, may write files, so what was written while the command ran was there for it.
    pub edits_first: bool,
}

pub fn checks_run(command: &str) -> ChecksRun {
    let run = command_line::kinds_run(command);
    let mut checks: Vec<CheckRun> = Vec::new();
    for one in run.runs {
        let Some(check) = check_of(one.kind) else {
            continue;
        };
        // Of one that runs twice, files may have changed behind the first time.
        match checks.iter_mut().find(|known| known.check == check) {
            Some(known) => known.edits_first &= one.edits_first,
            None => checks.push(CheckRun {
                check,
                edits_first: one.edits_first,
            }),
        }
    }
    ChecksRun {
        checks,
        end_is_proof: run.end_is_proof,
        sum_is_proof: run.sum_is_proof,
        ends_with_a_check: run.ends_with_a_check,
        files: run.files,
        puts_back_in: run.puts_back_in,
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
        let run = checks_run(command);
        let named: Vec<Check> = run.checks.iter().map(|one| one.check).collect();
        assert_eq!(
            (&*named, run.end_is_proof),
            (checks, end_is_proof),
            "{command}"
        );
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
            "pnpm test && grep -rn TODO src",
            "npm test --if-present",
        ] {
            runs(command, &[Check::Test], false);
        }
        runs("pnpm test 2>&1", &[Check::Test], true);
        runs("pnpm test -t 'a | b; c' > out.txt", &[Check::Test], true);
    }

    #[test]
    fn a_sum_is_proof_only_where_its_end_comes_back_and_it_is_the_only_one() {
        for command in [
            "pnpm test 2>&1 | tail -20",
            "cd web && pnpm test | tee out.txt | tail -n 20",
            "timeout 120 pnpm test 2>&1 | tail -30",
            "pnpm test; echo done",
            "pnpm test || true",
            "bash -c 'pnpm test | tail -5'",
        ] {
            assert!(checks_run(command).sum_is_proof, "{command}");
        }
        for command in [
            "pnpm test | grep Tests",
            "pnpm test | head -20",
            "pnpm test | tail -5 | grep passed",
            "pnpm test | tail -c 40",
            "pnpm test &",
            "(pnpm test; pnpm build) | tail",
            "cargo test -p a; cargo test -p b 2>&1 | tail -5",
            "pnpm test; cargo test | tail",
            "pnpm -r --no-bail test | tail",
            "cargo test --no-fail-fast | tail",
            "npx turbo test | tail",
            "make test | tail",
            "timeout 120 cargo test 2>&1 | tail -30",
        ] {
            assert!(!checks_run(command).sum_is_proof, "{command}");
        }
    }

    #[test]
    fn what_was_written_before_a_check_was_there_for_it() {
        let edits_first = |command: &str| -> Vec<bool> {
            let run = checks_run(command);
            run.checks.iter().map(|one| one.edits_first).collect()
        };
        for command in [
            "pnpm lint --fix && pnpm test",
            "sed -i '' s/a/b/ a.ts && pnpm lint && pnpm test",
            "git pull && pnpm lint && pnpm test",
        ] {
            assert_eq!(edits_first(command), [true, true], "{command}");
        }
        for command in [
            "cd web && git status && pnpm test",
            "pnpm test && pnpm format",
            "pnpm test && sed -i '' s/a/b/ a.ts",
            "git stash && pnpm test && git stash pop",
            "sed -i '' s/a/b/ a.ts && pnpm test && npx prettier --write .",
            "sed -i '' s/a/b/ a.ts && pnpm test && rm src/old.ts",
        ] {
            assert_eq!(edits_first(command), [false], "{command}");
        }
        assert_eq!(edits_first("pnpm lint && pnpm test -u"), [false, true]);
        let logged = "sed -i '' s/a/b/ a.ts && pnpm test | tee out.txt | tail";
        assert_eq!(edits_first(logged), [true]);
    }

    #[test]
    fn words_that_only_name_a_check_run_none() {
        for command in [
            "echo 'pnpm test'",
            "npx playwright test --list",
            "cargo test --no-run",
            "npx tsc -v",
            "npx tsc --showConfig",
            "pytest --co -q",
            "pnpm vitest -h",
            "npx vitest list",
            "for i in 1 2; do pnpm test; done",
            "git commit -m 'run pnpm test'",
            "grep -r 'cargo test' docs",
            "cat <<'EOF' > notes.md\npnpm test\nEOF",
        ] {
            assert_eq!(checks_run(command).checks, [], "{command}");
        }
        runs("pytest -v", &[Check::Test], true);
    }

    #[test]
    fn git_in_another_folder_is_told_with_that_folder() {
        let whole = [
            "git -C /dev/shop merge --no-ff cart",
            "cd /dev/shop && git merge cart",
            "cd /dev/shop && git status && git pull",
            "sh -c 'cd /dev/shop && git merge cart'",
        ];
        for command in whole {
            let run = checks_run(command);
            let told = (run.files, run.puts_back_in);
            let expected = (OnFiles::Nothing, vec!["/dev/shop".to_owned()]);
            assert_eq!(told, expected, "{command}");
        }
        let open = [
            "cd ../shop && git merge cart",
            "cd /dev/shop; git merge cart",
            "cd /dev/shop && cd cart && git merge main",
            "cd /dev/shop && git -C ../cart restore .",
            "git -C $MAIN merge cart",
            "cd \"$MAIN\" && git merge cart",
            "git -C /dev/shop merge cart && git restore .",
            "for one in a b; do git -C /dev/shop merge $one; done",
        ];
        for command in open {
            assert_eq!(checks_run(command).files, OnFiles::PutsBack, "{command}");
        }
    }

    #[test]
    fn what_a_command_does_to_files_is_known() {
        let all = [
            (
                OnFiles::TakesAway,
                &[
                    "rm -rf src/old",
                    "cd web && git rm a.ts",
                    "mv a.ts b.ts",
                    "sh -c 'rm a'",
                    "git clean -fd",
                ][..],
            ),
            (
                OnFiles::PutsBack,
                &[
                    "git checkout src/b.ts",
                    "for f in src/b.ts; do git checkout $f; done",
                    "git -C web restore a.ts",
                    "git stash",
                    "git reset --hard HEAD",
                    "rm a && git pull",
                ][..],
            ),
            (
                OnFiles::Nothing,
                &[
                    "git status",
                    "echo rm",
                    "npm run rm",
                    "git checkout -b fix/a",
                    "git restore --staged a.ts",
                    "git reset HEAD a.ts",
                    "git stash list",
                ][..],
            ),
        ];
        for (does, commands) in all {
            for command in commands {
                assert_eq!(checks_run(command).files, does, "{command}");
            }
        }
    }
}
