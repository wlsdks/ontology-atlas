use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use tempfile::TempDir;
use workaround_count::{FixVerdict, NotRunReason, WorkaroundFinding};

use super::super::fix_worktree::{FixStarts, start_in};
use super::{base_worktree_of, judge_at, prepare_at};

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
    starts: FixStarts,
    fix_id: String,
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
        // The person's own identity, which Atlas's commit of the fix uses.
        for (key, value) in [
            ("user.name", "Atlas Test"),
            ("user.email", "test@example.invalid"),
            ("commit.gpgsign", "false"),
        ] {
            git(&repo, &["config", key, value]);
        }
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
        fs::create_dir_all(&fixes).unwrap();
        let starts = FixStarts::default();
        let started = start_in(&starts, &fixes, &repo, "folder:src/map", "focusLater").unwrap();
        Self {
            _dir: dir,
            repo,
            fixes,
            worktree: PathBuf::from(started.worktree),
            starts,
            fix_id: started.fix_id,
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
        judge_at(&self.starts, &self.fixes, &self.fix_id, line, &classify).unwrap()
    }

    fn prepare(&self) -> Result<workaround_count::CheckPrepared, String> {
        prepare_at(&self.starts, &self.fixes, &self.fix_id)
    }
}

fn result_line(old: &str, new: &str) -> String {
    format!(
        "Ran both.\nATLAS-CHECK-RESULT {{\"check\":\"pnpm vitest run {TEST}\",\"old\":\"{old}\",\"new\":\"{new}\"}}"
    )
}

/// The agent's own sandbox keeps Git's folders closed, so its changes are uncommitted when its
/// turn ends; preparing the check commits them on the fix branch, a hook the fix adds unrun.
#[test]
fn prepare_commits_what_the_agent_left_on_the_fix_branch() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    let hook = fixture.repo.join(".git/hooks/pre-commit");
    write(&fixture.worktree, ".husky/pre-commit", "#!/bin/sh
touch ran
");
    git(&fixture.repo, &["config", "core.hooksPath", ".husky"]);
    fixture.prepare().unwrap();
    assert_eq!(git(&fixture.worktree, &["status", "--porcelain"]), "");
    let shown = git(&fixture.repo, &["show", &format!("{}:{VIEW}", fixture.fix_id)]);
    assert!(shown.contains("input.focus();") && !shown.contains(LATE_FOCUS), "{shown}");
    assert!(!fixture.worktree.join("ran").exists() && !hook.exists());
    // Nothing changed since: no second commit.
    let tip = git(&fixture.repo, &["rev-parse", &fixture.fix_id]);
    fixture.prepare().unwrap();
    assert_eq!(git(&fixture.repo, &["rev-parse", &fixture.fix_id]), tip);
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

    let prepared = fixture.prepare().unwrap();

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
    fixture.prepare().unwrap();
    fs::remove_file(fixture.worktree.join(TEST)).unwrap();
    let other = "src/map/Other.test.tsx";
    write(&fixture.worktree, other, "test('x', () => {});\n");
    write(&fixture.base(), VIEW, "edited by the check\n");

    let prepared = fixture.prepare().unwrap();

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

    let prepared = fixture.prepare().unwrap();

    assert!(prepared.check_files.is_empty());
    assert!(!fixture.base().exists());
    assert_eq!(fixture.judge(None), FixVerdict::NoCheck);
}

#[test]
fn a_removal_whose_check_fails_on_the_old_code_is_fixed_and_the_base_goes() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    fixture.prepare().unwrap();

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
        fixture.prepare().map(|_| ()),
        Err("worktree-gone".to_string())
    );
    assert_eq!(fixture.judge(None), FixVerdict::WorktreeGone);
    assert_eq!(
        judge_at(&fixture.starts, &fixture.fixes, "main", None, &classify),
        Err("worktree-failed:not-a-fix".to_string())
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

    let result = fixture.prepare();

    assert!(
        matches!(&result, Err(code) if code.starts_with("worktree-failed:outside-base")),
        "{:?}",
        result.map(|prepared| prepared.check_files)
    );
    assert_eq!(fs::read_dir(&outside).unwrap().count(), 0);
}

/// The review's reproduction: a check conversation rewrites the base worktree's `.git` file to lead
/// into the person's own repository. The next check and the judge must not run `git` there: the
/// checked-out branch stays checked out, and the base is made again from the record.
#[test]
fn a_base_whose_git_file_leads_into_the_checkout_is_remade_without_touching_it() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    fixture.prepare().unwrap();
    let main_git = fixture.repo.join(".git");
    let head_before = fs::read_to_string(main_git.join("HEAD")).unwrap();
    let main_tip = git(&fixture.repo, &["rev-parse", "main"]);
    fs::write(
        fixture.base().join(".git"),
        format!("gitdir: {}\n", main_git.display()),
    )
    .unwrap();

    fixture.prepare().unwrap();

    assert_eq!(
        fs::read_to_string(main_git.join("HEAD")).unwrap(),
        head_before
    );
    assert_eq!(git(&fixture.repo, &["rev-parse", "main"]), main_tip);
    assert_eq!(git(&fixture.repo, &["status", "--porcelain"]), "");
    let pointer = fs::read_to_string(fixture.base().join(".git")).unwrap();
    assert!(pointer.contains(".git/worktrees/"), "{pointer}");

    fs::write(
        fixture.base().join(".git"),
        format!("gitdir: {}\n", main_git.display()),
    )
    .unwrap();
    fixture.judge(None);
    assert_eq!(
        fs::read_to_string(main_git.join("HEAD")).unwrap(),
        head_before
    );
    assert!(!fixture.base().exists());
    // The record of the base went with it, so the next check can make it again.
    let listed = git(&fixture.repo, &["worktree", "list", "--porcelain"]);
    assert!(
        !listed.contains(&fixture.base().to_string_lossy().into_owned()),
        "{listed}"
    );
}

/// A fix whose own `.git` file leads elsewhere is gone to every caller that would run `git` in it.
#[test]
fn a_fix_whose_git_file_leads_elsewhere_is_gone() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fs::write(
        fixture.worktree.join(".git"),
        format!("gitdir: {}\n", fixture.repo.join(".git").display()),
    )
    .unwrap();
    assert_eq!(fixture.judge(None), FixVerdict::WorktreeGone);
    assert_eq!(fixture.prepare().err().as_deref(), Some("worktree-gone"));
}
