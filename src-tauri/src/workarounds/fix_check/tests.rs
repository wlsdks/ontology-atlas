use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use tempfile::TempDir;
use workaround_count::{FixVerdict, NotRunReason, WorkaroundFinding};

use super::{base_worktree_of, judge_at, prepare_at};

const FIX: &str = "atlas/fix-focusLater-map";
const VIEW: &str = "src/map/View.tsx";
const TEST: &str = "src/map/View.test.tsx";
const LINT: &str = "eslint.config.mjs";
const LATE_FOCUS: &str = "requestAnimationFrame(() => input.focus());";

fn git(cwd: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args([
            "-c",
            "user.name=Atlas Test",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

fn write(root: &Path, path: &str, text: &str) {
    let full = root.join(path);
    fs::create_dir_all(full.parent().unwrap()).unwrap();
    fs::write(full, text).unwrap();
}

/// A line holding a deferred call is a `focusLater` workaround; enough to judge with.
fn classify(path: &str, text: &str) -> Vec<WorkaroundFinding> {
    text.lines()
        .enumerate()
        .filter(|(_, line)| line.contains("requestAnimationFrame") || line.contains("focusLater("))
        .map(|(index, line)| WorkaroundFinding {
            shape: "focusLater".to_string(),
            file: path.to_string(),
            line: u32::try_from(index + 1).unwrap(),
            text: line.trim().to_string(),
            rule: None,
        })
        .collect()
}

/// A repository with one late focus, and a fix worktree for it under the app's fixes folder.
struct Fixture {
    _dir: TempDir,
    repo: PathBuf,
    fixes: PathBuf,
    worktree: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        Self::with(|_| {})
    }

    /// `before_fix` adds to the repository before the fix's branch is made.
    fn with(before_fix: impl FnOnce(&Path)) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        let repo = root.join("repo");
        fs::create_dir_all(&repo).unwrap();
        git(&repo, &["init", "-q", "-b", "main"]);
        write(
            &repo,
            VIEW,
            &format!("export function open(input) {{\n  {LATE_FOCUS}\n}}\n"),
        );
        write(&repo, LINT, "export default [];\n");
        write(&repo, "README.md", "repo\n");
        git(&repo, &["add", "."]);
        git(&repo, &["commit", "-qm", "base"]);
        before_fix(&repo);
        let fixes = root.join("data").join("fix-worktrees");
        let worktree = fixes.join("repo-0123abcd").join("fix-focusLater-map");
        fs::create_dir_all(worktree.parent().unwrap()).unwrap();
        git(
            &repo,
            &[
                "worktree",
                "add",
                "-q",
                "-b",
                FIX,
                worktree.to_str().unwrap(),
                "HEAD",
            ],
        );
        Self {
            _dir: dir,
            repo,
            fixes,
            worktree,
        }
    }

    /// The cause fixed: the focus happens when the input mounts.
    fn remove_late_focus(&self) {
        write(
            &self.worktree,
            VIEW,
            "export function open(input) {\n  input.focus();\n}\n",
        );
    }

    fn add_test(&self) {
        write(&self.worktree, TEST, "test('focuses at once', () => {});\n");
    }

    fn base(&self) -> PathBuf {
        base_worktree_of(&self.worktree)
    }

    fn judge(&self, line: Option<&str>) -> FixVerdict {
        judge_at(&self.fixes, FIX, line, &classify).unwrap()
    }
}

fn result_line(old: &str, new: &str) -> String {
    format!(
        "Ran both.\nATLAS-CHECK-RESULT {{\"check\":\"pnpm vitest run {TEST}\",\"old\":\"{old}\",\"new\":\"{new}\"}}"
    )
}

#[test]
fn prepare_copies_the_added_test_and_the_changed_lint_config_into_a_worktree_of_the_base() {
    let fixture = Fixture::new();
    let status_before = git(&fixture.repo, &["status", "--porcelain"]);
    fixture.remove_late_focus();
    fixture.add_test();
    write(
        &fixture.worktree,
        LINT,
        "export default [{ rules: { 'no-late-focus': 'error' } }];\n",
    );
    git(&fixture.worktree, &["add", LINT]);
    git(&fixture.worktree, &["commit", "-qm", "lint the late focus"]);

    let prepared = prepare_at(&fixture.fixes, FIX).unwrap();

    assert_eq!(
        prepared.check_files,
        vec![LINT.to_string(), TEST.to_string()]
    );
    let base = fixture.base();
    assert_eq!(prepared.base_worktree, base.to_string_lossy());
    assert_eq!(prepared.worktree, fixture.worktree.to_string_lossy());
    // The base keeps the old code and carries the fix's checks.
    assert!(
        fs::read_to_string(base.join(VIEW))
            .unwrap()
            .contains(LATE_FOCUS)
    );
    assert_eq!(
        fs::read_to_string(base.join(TEST)).unwrap(),
        fs::read_to_string(fixture.worktree.join(TEST)).unwrap()
    );
    assert!(
        fs::read_to_string(base.join(LINT))
            .unwrap()
            .contains("no-late-focus")
    );
    let base_head = git(&base, &["rev-parse", "HEAD"]);
    assert_eq!(base_head, git(&fixture.repo, &["rev-parse", "main"]));
    assert!(prepared.brief.contains(&format!("- `{TEST}`")));
    assert_eq!(
        git(&fixture.repo, &["status", "--porcelain"]),
        status_before
    );
}

#[test]
fn a_second_prepare_resets_the_base_and_drops_checks_the_fix_no_longer_has() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    prepare_at(&fixture.fixes, FIX).unwrap();
    fs::remove_file(fixture.worktree.join(TEST)).unwrap();
    let other = "src/map/Other.test.tsx";
    write(&fixture.worktree, other, "test('x', () => {});\n");
    write(&fixture.base(), VIEW, "edited by the check\n");

    let prepared = prepare_at(&fixture.fixes, FIX).unwrap();

    assert_eq!(prepared.check_files, vec![other.to_string()]);
    assert!(!fixture.base().join(TEST).exists());
    assert!(
        fs::read_to_string(fixture.base().join(VIEW))
            .unwrap()
            .contains(LATE_FOCUS)
    );
}

#[test]
fn a_fix_without_a_check_prepares_no_worktree_and_is_judged_no_check() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();

    let prepared = prepare_at(&fixture.fixes, FIX).unwrap();

    assert!(prepared.check_files.is_empty());
    assert!(!fixture.base().exists());
    assert_eq!(fixture.judge(None), FixVerdict::NoCheck);
}

#[test]
fn a_removal_whose_check_fails_on_the_old_code_is_fixed_and_the_base_goes() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    prepare_at(&fixture.fixes, FIX).unwrap();

    let verdict = fixture.judge(Some(&result_line("fail", "pass")));

    let FixVerdict::Fixed {
        before,
        after,
        removed,
        ..
    } = verdict
    else {
        panic!("{verdict:?}");
    };
    assert_eq!((before, after), (1, 0));
    assert_eq!(removed.len(), 1);
    assert_eq!((removed[0].file.as_str(), removed[0].line), (VIEW, 2));
    assert!(!fixture.base().exists());
    assert!(!git(&fixture.repo, &["worktree", "list"]).contains("-base"));
}

#[test]
fn a_check_that_passes_on_the_old_code_is_check_passes_old() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();

    let verdict = fixture.judge(Some(&result_line("pass", "pass")));

    assert!(
        matches!(verdict, FixVerdict::CheckPassesOld { .. }),
        "{verdict:?}"
    );
}

#[test]
fn a_timer_wrapped_behind_a_helper_is_a_new_workaround() {
    let fixture = Fixture::new();
    write(
        &fixture.worktree,
        VIEW,
        "export function open(input) {\n  focusLater(() => input.focus());\n}\n",
    );
    fixture.add_test();

    let verdict = fixture.judge(Some(&result_line("fail", "pass")));

    let FixVerdict::NewWorkaround { count, first } = verdict else {
        panic!("{verdict:?}");
    };
    assert_eq!(count, 1);
    assert_eq!(first.text, "focusLater(() => input.focus());");
}

#[test]
fn a_missing_or_malformed_result_line_is_not_run_without_a_report() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    let no_report = FixVerdict::NotRun {
        reason: NotRunReason::NoReport,
    };

    assert_eq!(fixture.judge(None), no_report);
    assert_eq!(fixture.judge(Some("The check passed.")), no_report);
    assert_eq!(
        fixture.judge(Some(
            "ATLAS-CHECK-RESULT {\"check\":\"x\",\"old\":\"fail\"}"
        )),
        no_report
    );
}

#[test]
fn a_moved_worktree_is_gone_for_prepare_and_judge() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    let moved = fixture.worktree.with_file_name("elsewhere-moved");
    fs::rename(&fixture.worktree, &moved).unwrap();
    fs::rename(&moved, fixture.fixes.parent().unwrap().join("moved")).unwrap();

    assert_eq!(
        prepare_at(&fixture.fixes, FIX).map(|_| ()),
        Err("worktree-gone".to_string())
    );
    assert_eq!(fixture.judge(None), FixVerdict::WorktreeGone);
    assert_eq!(
        judge_at(&fixture.fixes, "main", None, &classify),
        Ok(FixVerdict::WorktreeGone)
    );
}

#[cfg(unix)]
#[test]
fn a_check_is_never_copied_through_a_link_out_of_the_base() {
    let outside_holder = tempfile::tempdir().unwrap();
    let outside = outside_holder.path().to_path_buf();
    let fixture = Fixture::with(|repo| {
        std::os::unix::fs::symlink(&outside, repo.join("checks")).unwrap();
        git(repo, &["add", "checks"]);
        git(repo, &["commit", "-qm", "link"]);
    });
    // The agent turns the link into a folder holding a test.
    fs::remove_file(fixture.worktree.join("checks")).unwrap();
    write(
        &fixture.worktree,
        "checks/view.test.ts",
        "test('x', () => {});\n",
    );

    let result = prepare_at(&fixture.fixes, FIX);

    assert!(
        matches!(&result, Err(code) if code.starts_with("worktree-failed:outside-base")),
        "{:?}",
        result.map(|prepared| prepared.check_files)
    );
    assert_eq!(fs::read_dir(&outside).unwrap().count(), 0);
}
