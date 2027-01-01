use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use tempfile::TempDir;
use workaround_count::{FixState, FixVerdict, NotRunReason, WorkaroundFinding};

use super::super::fix_worktree::tests::turn_in;
use super::super::fix_worktree::{FixStarts, list_in, make_in, start_in};
use super::{judge_at, prepare_at};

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
    /// The check worktree the last prepare made.
    last_base: std::cell::RefCell<Option<PathBuf>>,
}

impl Fixture {
    fn new() -> Self {
        Self::with(|_| {})
    }

    /// `before_fix` adds to the repository before the fix's branch is made.
    fn with(before_fix: impl FnOnce(&Path)) -> Self {
        Self::made(&["init", "-q", "-b", "main"], before_fix)
    }

    /// A repository whose object ids are SHA-256.
    fn sha256() -> Self {
        Self::made(
            &["init", "-q", "-b", "main", "--object-format=sha256"],
            |_| {},
        )
    }

    fn made(init: &[&str], before_fix: impl FnOnce(&Path)) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        let repo = root.join("repo");
        test_git_settings::ready(&format!("{init:?}"), &repo, |repo| Self::plant(repo, init));
        before_fix(&repo);
        let fixes = root.join("data").join("fix-worktrees");
        fs::create_dir_all(&fixes).unwrap();
        let starts = FixStarts::default();
        let started = start_in(
            &turn_in(&repo),
            &starts,
            &fixes,
            &repo,
            "folder:src/map",
            "focusLater",
        )
        .unwrap();
        Self {
            _dir: dir,
            repo,
            fixes,
            worktree: PathBuf::from(started.worktree),
            starts,
            fix_id: started.fix_id,
            last_base: std::cell::RefCell::default(),
        }
    }

    fn plant(repo: &Path, init: &[&str]) {
        fs::create_dir(repo).unwrap();
        git(repo, init);
        // The person's own identity, which Atlas's commit of the fix uses; each worktree checked
        // out as committed, where Windows's `core.autocrlf` would write CR LF.
        for (key, value) in [
            ("user.name", "Atlas Test"),
            ("user.email", "test@example.invalid"),
            ("commit.gpgsign", "false"),
            ("core.autocrlf", "false"),
        ] {
            test_git_settings::set(repo, &[(key, value)]);
        }
        write(
            repo,
            VIEW,
            &format!("export function open(input) {{\n  {LATE_FOCUS}\n}}\n"),
        );
        write(repo, LINT, "export default [];\n");
        write(repo, "README.md", "repo\n");
        git(repo, &["add", "."]);
        git(repo, &["commit", "-qm", "base"]);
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

    /// The check worktree the last prepare made; with none, a path that does not exist.
    fn base(&self) -> PathBuf {
        self.last_base
            .borrow()
            .clone()
            .unwrap_or_else(|| self.worktree.with_file_name("check-none"))
    }

    fn judge(&self, line: Option<&str>) -> FixVerdict {
        let verdict = judge_at(&self.starts, &self.fixes, &self.fix_id, line, &classify).unwrap();
        let fix = super::ground::locate(&self.starts, &self.fixes, &self.fix_id);
        if let Ok(fix) = fix {
            super::ground::drop_base(&turn_in(&self.repo), &fix);
        }
        verdict
    }

    fn prepare(&self) -> Result<workaround_count::CheckPrepared, String> {
        let prepared = prepare_at(
            &turn_in(&self.repo),
            &self.starts,
            &self.fixes,
            &self.fix_id,
        )?;
        if !prepared.base_worktree.is_empty() {
            *self.last_base.borrow_mut() = Some(PathBuf::from(&prepared.base_worktree));
        }
        Ok(prepared)
    }
}

fn result_line(old: &str, new: &str) -> String {
    format!(
        "Ran both.\nATLAS-CHECK-RESULT {{\"check\":\"pnpm vitest run {TEST}\",\"old\":\"{old}\",\"new\":\"{new}\"}}"
    )
}

/// The agent's own sandbox keeps Git's folders closed, so its changes are uncommitted when its
/// turn ends; preparing the check commits them on the fix branch.
#[test]
fn prepare_commits_what_the_agent_left_on_the_fix_branch() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    fixture.prepare().unwrap();
    assert_eq!(git(&fixture.worktree, &["status", "--porcelain"]), "");
    let shown = git(
        &fixture.repo,
        &["show", &format!("{}:{VIEW}", fixture.fix_id)],
    );
    assert!(
        shown.contains("input.focus();") && !shown.contains(LATE_FOCUS),
        "{shown}"
    );
    // Nothing changed since: no second commit.
    let tip = git(&fixture.repo, &["rev-parse", &fixture.fix_id]);
    fixture.prepare().unwrap();
    assert_eq!(git(&fixture.repo, &["rev-parse", &fixture.fix_id]), tip);
}

/// Writes a program at `path` that adds a line with `name` to `ran`, then does `then`.
fn plant(path: &Path, name: &str, ran: &Path, then: &str) {
    let ran = ran.to_string_lossy().replace('\\', "/");
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, format!("#!/bin/sh\necho {name} >> '{ran}'\n{then}\n")).unwrap();
    // Without this Git skips a hook, whatever Atlas does; Windows has no such mark.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    }
}

/// The repository's settings may lead to files of the worktree, which an agent wrote: a commit
/// Atlas makes itself starts none of them. A commit made by hand starts every one, so none was
/// planted in vain.
#[test]
fn a_commit_atlas_makes_itself_starts_no_program_of_the_repository() {
    const HOOKS: [&str; 6] = [
        "commit-msg",
        "post-commit",
        "post-index-change",
        "pre-commit",
        "prepare-commit-msg",
        "reference-transaction",
    ];
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    let ran = fixture.fixes.join("ran");
    let started = || {
        let lines = fs::read_to_string(&ran).unwrap_or_default();
        let names = lines.lines().map(str::to_string);
        names.collect::<BTreeSet<_>>()
    };
    let scripts = fixture.worktree.join("scripts");
    for hook in HOOKS {
        plant(&scripts.join("hooks").join(hook), hook, &ran, "");
    }
    plant(
        &scripts.join("sign"),
        "sign",
        &ran,
        "cat > /dev/null\nprintf '\\n[GNUPG:] SIG_CREATED \\n' >&2\necho signature",
    );
    for (key, value) in [
        ("core.hooksPath", "scripts/hooks"),
        ("gpg.program", "./scripts/sign"),
        ("commit.gpgsign", "true"),
    ] {
        git(&fixture.repo, &["config", key, value]);
    }

    fixture.prepare().unwrap();

    assert_eq!(started(), BTreeSet::new());
    assert_eq!(git(&fixture.worktree, &["status", "--porcelain"]), "");
    fixture.add_test();
    git(&fixture.worktree, &["add", TEST]);
    let by_hand = ["-c", "commit.gpgsign=true", "commit", "-qm", "by hand"];
    git(&fixture.worktree, &by_hand);
    let all = HOOKS.iter().chain(&["sign"]).map(ToString::to_string);
    assert_eq!(started(), all.collect());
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
    let first = fixture.base();

    let prepared = fixture.prepare().unwrap();

    assert_eq!(prepared.check_files, vec![other.to_string()]);
    // A new place each time; the one the last check wrote in is gone.
    assert_ne!(fixture.base(), first);
    assert!(fs::symlink_metadata(&first).is_err());
    assert!(!fixture.base().join(TEST).exists());
    assert!(
        fs::read_to_string(fixture.base().join(VIEW))
            .unwrap()
            .contains(LATE_FOCUS)
    );
}

/// Review round 10: a job the last check conversation left running can still write where that
/// conversation could. Once the check worktree is gone it plants a link there to an empty folder
/// elsewhere; the next check worktree is made at a new place, so nothing is written through it.
#[cfg(unix)]
#[test]
fn a_link_planted_where_the_last_check_was_receives_nothing() {
    let outside_holder = tempfile::tempdir().unwrap();
    let outside = outside_holder.path().to_path_buf();
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    fixture.prepare().unwrap();
    let old = fixture.base();
    fixture.judge(None);
    assert!(fs::symlink_metadata(&old).is_err());
    std::os::unix::fs::symlink(&outside, &old).unwrap();

    fixture.prepare().unwrap();

    assert_ne!(fixture.base(), old);
    assert_eq!(fs::read_dir(&outside).unwrap().count(), 0);
    assert!(fs::read_to_string(fixture.base().join(TEST)).is_ok());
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
    let listed = git(&fixture.repo, &["worktree", "list"]);
    assert!(!listed.contains("check-"), "{listed}");
}

/// The workaround stands and one read of its file never ends: judged as text without a workaround,
/// the fix would be called fixed.
#[cfg(unix)]
#[test]
fn a_file_git_never_gives_makes_no_verdict() {
    let fixture = Fixture::new();
    write(
        &fixture.worktree,
        VIEW,
        &format!("export function open(input) {{\n  // Later.\n  {LATE_FOCUS}\n}}\n"),
    );
    fixture.add_test();
    fixture.prepare().unwrap();
    let line = result_line("fail", "pass");
    assert_eq!(fixture.judge(Some(&line)), FixVerdict::NothingRemoved);

    let tip = git(&fixture.worktree, &["rev-parse", "HEAD"]);
    let programs = tempfile::tempdir().unwrap();
    test_git_settings::git_that_never_finishes(programs.path(), &format!("{tip}:{VIEW}"));
    let _installed =
        git_calls::test_git::stand_in::install(programs.path(), std::time::Duration::from_secs(2));
    let judged = judge_at(
        &fixture.starts,
        &fixture.fixes,
        &fixture.fix_id,
        Some(&line),
        &classify,
    );

    let error = judged.unwrap_err();
    assert!(
        error.starts_with("worktree-failed:git-read-timeout"),
        "{error}"
    );
}

#[test]
fn a_check_that_passes_on_the_old_code_is_check_passes_old() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    fixture.prepare().unwrap();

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
    fixture.prepare().unwrap();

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
    fixture.prepare().unwrap();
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

/// The base commit holds a link where the fix put a folder of checks: Git writes the check into a
/// real folder of the base worktree and nothing through the link.
#[cfg(unix)]
#[test]
fn a_check_is_never_written_through_a_link_out_of_the_base() {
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

    let prepared = fixture.prepare().unwrap();

    assert_eq!(
        prepared.check_files,
        vec!["checks/view.test.ts".to_string()]
    );
    assert_eq!(fs::read_dir(&outside).unwrap().count(), 0);
    let checks = fixture.base().join("checks");
    assert!(fs::symlink_metadata(&checks).unwrap().is_dir());
}

/// A background job of the agent swaps files for links to what its sandbox hides. Atlas commits
/// them as links and reads and writes only through Git's objects, so no outside file is read into
/// the fix, the count or the base, and none is written.
#[cfg(unix)]
#[test]
fn a_file_swapped_for_a_link_is_committed_as_a_link_and_never_followed() {
    let outside_holder = tempfile::tempdir().unwrap();
    let outside = dunce::canonicalize(outside_holder.path()).unwrap();
    let secret = outside.join("secret.ts");
    fs::write(
        &secret,
        format!("// SECRET\n{LATE_FOCUS}\n{LATE_FOCUS}\n{LATE_FOCUS}\n"),
    )
    .unwrap();
    let victim = outside.join("victim.test.ts");
    fs::write(&victim, "victim\n").unwrap();
    let fixture = Fixture::new();
    write(
        &fixture.worktree,
        LINT,
        "export default [{ rules: { 'no-late-focus': 'error' } }];\n",
    );
    for (path, target) in [(VIEW, &secret), (TEST, &victim)] {
        let at = fixture.worktree.join(path);
        let _ = fs::remove_file(&at);
        fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::os::unix::fs::symlink(target, &at).unwrap();
    }

    let prepared = fixture.prepare().unwrap();

    // The link is no check, and the branch holds the link's target name, not the file behind it.
    assert_eq!(prepared.check_files, vec![LINT.to_string()]);
    let stored = git(
        &fixture.repo,
        &["cat-file", "-p", &format!("{}:{VIEW}", fixture.fix_id)],
    );
    assert_eq!(stored, secret.to_string_lossy());
    assert!(!git(&fixture.repo, &["log", "-p", &fixture.fix_id]).contains("SECRET"));
    let mut base_files = vec![fixture.base()];
    while let Some(path) = base_files.pop() {
        let meta = fs::symlink_metadata(&path).unwrap();
        if meta.is_dir() && path.file_name().is_none_or(|name| name != ".git") {
            base_files.extend(
                fs::read_dir(&path)
                    .unwrap()
                    .map(|entry| entry.unwrap().path()),
            );
        } else if meta.is_file() {
            assert!(
                !fs::read_to_string(&path)
                    .unwrap_or_default()
                    .contains("SECRET"),
                "{path:?}"
            );
        }
    }
    assert_eq!(fs::read_to_string(&victim).unwrap(), "victim\n");
    // Three late focuses behind the link would be new workarounds; read through Git, none is.
    let verdict = fixture.judge(Some(&result_line("fail", "pass")));
    assert!(
        !matches!(verdict, FixVerdict::NewWorkaround { .. }),
        "{verdict:?}"
    );
}

/// Each agent's sandbox guards only its own settings: one agent may write another's, and once
/// merged they would set up the next run outside any sandbox. A fix never commits them; prepare
/// names them so the lens can say so.
#[test]
fn an_agents_settings_never_reach_the_fix_branch() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    write(
        &fixture.worktree,
        ".claude/settings.json",
        "{\"permissions\":{\"allow\":[\"Bash(SETTINGS-ALLOW)\"]}}\n",
    );
    write(&fixture.worktree, "src/.mcp.json", "{\"SETTINGS-MCP\":1}\n");
    // The file system may not tell letter case apart: these are read under the usual names.
    write(&fixture.worktree, ".Codex/config.toml", "SETTINGS-CASE\n");
    write(&fixture.worktree, ".MCP.json", "SETTINGS-CASE\n");
    write(&fixture.worktree, ".GitAttributes", "* SETTINGS-CASE\n");
    write(&fixture.worktree, ".Husky/pre-commit", "SETTINGS-CASE\n");
    // A repository inside the fix is not committed either, and is named.
    let inner = fixture.worktree.join("vendor/inner");
    fs::create_dir_all(&inner).unwrap();
    test_git_settings::repository(&inner, &[]);

    let prepared = fixture.prepare().unwrap();

    let mut left_out = prepared.left_out;
    left_out.sort();
    assert_eq!(
        left_out,
        [
            ".Codex/config.toml",
            ".GitAttributes",
            ".Husky/pre-commit",
            ".MCP.json",
            ".claude/settings.json",
            "src/.mcp.json",
            "vendor/inner/",
        ]
    );
    let committed = git(
        &fixture.repo,
        &["ls-tree", "-r", "--name-only", &fixture.fix_id],
    );
    assert!(committed.contains(TEST), "{committed}");
    assert!(!committed.contains("settings.json") && !committed.contains(".mcp.json"));
    let every_object = Command::new("git")
        .args(["cat-file", "--batch-all-objects", "--batch"])
        .current_dir(&fixture.repo)
        .output()
        .unwrap();
    let objects = String::from_utf8_lossy(&every_object.stdout);
    assert!(!objects.contains("SETTINGS-ALLOW") && !objects.contains("SETTINGS-MCP"));
    assert!(!objects.contains("SETTINGS-CASE"));
}

/// No agent writes a job a person taught, and a fix does not carry one in either. Code in a folder of that
/// name is code.
#[test]
fn a_taught_job_never_reaches_the_fix_branch_and_code_in_a_folder_of_that_name_does() {
    let fixture = Fixture::new();
    fixture.add_test();
    let (role, job) = ("map/organization/roles/a.md", "map/organization/rules/a.md");
    write(&fixture.worktree, role, "---\ntype: role\n---\n");
    write(&fixture.worktree, job, "---\ntype: rules\n---\n");
    write(&fixture.worktree, "src/organization/rules/a.ts", "a\n");
    assert_eq!(fixture.prepare().unwrap().left_out, [job]);
    let committed = git(
        &fixture.repo,
        &["ls-tree", "-r", "--name-only", &fixture.fix_id],
    );
    assert!(committed.contains(role) && committed.contains("src/organization/rules/a.ts"));
    assert!(!committed.contains(job), "{committed}");
}

/// A job a conversation left running could move the fix worktree away and leave a link to the
/// person's checkout in its place, where something is staged. Atlas's Git is pinned to the fix
/// worktree's own records, so it commits nothing in the checkout.
#[cfg(unix)]
#[test]
fn a_worktree_swapped_for_a_link_to_the_checkout_commits_nothing_there() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    let fix = super::ground::locate(&fixture.starts, &fixture.fixes, &fixture.fix_id).unwrap();
    write(&fixture.repo, ".claude/settings.json", "{}\n");
    git(&fixture.repo, &["add", ".claude/settings.json"]);
    let main_tip = git(&fixture.repo, &["rev-parse", "main"]);
    let moved = fixture.worktree.with_file_name("moved");
    fs::rename(&fixture.worktree, &moved).unwrap();
    std::os::unix::fs::symlink(&fixture.repo, &fixture.worktree).unwrap();

    assert_eq!(
        super::ground::commit(&turn_in(&fixture.repo), &fix).map(|_| ()),
        Err("worktree-gone".to_string())
    );

    assert_eq!(git(&fixture.repo, &["rev-parse", "main"]), main_tip);
    assert_eq!(
        git(&fixture.repo, &["status", "--porcelain"]),
        "A  .claude/settings.json"
    );
}

/// The same for the check worktree: one swapped for a link to the checkout gets no check file
/// written through it.
#[cfg(unix)]
#[test]
fn a_check_worktree_swapped_for_a_link_to_the_checkout_receives_no_check() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    let fix = super::ground::locate(&fixture.starts, &fixture.fixes, &fixture.fix_id).unwrap();
    let (tip, _) = super::ground::commit(&turn_in(&fixture.repo), &fix).unwrap();
    let base = super::ground::ready_base(&turn_in(&fixture.repo), &fix).unwrap();
    fs::rename(&base, base.with_file_name("moved")).unwrap();
    std::os::unix::fs::symlink(&fixture.repo, &base).unwrap();

    assert!(
        super::changes::fill_base(
            &turn_in(&fixture.repo),
            &fixture.repo,
            &base,
            &tip,
            &[TEST.to_string()]
        )
        .is_err()
    );

    assert!(!fixture.repo.join(TEST).exists());
    assert_eq!(git(&fixture.repo, &["status", "--porcelain"]), "");
}

/// A deletion is staged with the null id as long as the repository's object ids.
#[test]
fn a_deletion_commits_in_a_sha256_repository() {
    let fixture = Fixture::sha256();
    fs::remove_file(fixture.worktree.join("README.md")).unwrap();

    fixture.prepare().unwrap();

    let committed = git(
        &fixture.repo,
        &["ls-tree", "-r", "--name-only", &fixture.fix_id],
    );
    assert!(!committed.contains("README.md"), "{committed}");
}

/// Review round 10: a job swaps a check file for a link to a secret while Atlas stages the fix.
/// Here the link is already in place when staging opens it: it is stored as a link, and the
/// secret's bytes are in no object of the repository, so no check worktree can carry them.
#[cfg(unix)]
#[test]
fn a_link_in_place_while_staging_is_stored_as_a_link_and_the_secret_in_no_object() {
    let outside_holder = tempfile::tempdir().unwrap();
    let secret = dunce::canonicalize(outside_holder.path())
        .unwrap()
        .join("secret");
    fs::write(&secret, "SECRET-BYTES\n").unwrap();
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    let swapped = fixture.worktree.join("src/map/Swapped.test.tsx");
    std::os::unix::fs::symlink(&secret, &swapped).unwrap();

    fixture.prepare().unwrap();

    let entry = git(
        &fixture.repo,
        &["ls-tree", &fixture.fix_id, "src/map/Swapped.test.tsx"],
    );
    assert!(entry.starts_with("120000 blob "), "{entry}");
    let every_object = Command::new("git")
        .args(["cat-file", "--batch-all-objects", "--batch"])
        .current_dir(&fixture.repo)
        .output()
        .unwrap();
    assert!(every_object.status.success());
    assert!(!String::from_utf8_lossy(&every_object.stdout).contains("SECRET-BYTES"));
}

/// Only ordinary files and links are committed, and none too large. Git leaves a new special file
/// out by itself; one in place of a committed file, or a file too large, refuses the commit with
/// the reason, and nothing is committed.
#[cfg(unix)]
#[test]
fn a_special_file_or_an_oversized_one_refuses_the_commit() {
    let fixture = Fixture::new();
    let mkfifo =
        |path: &Path| assert!(Command::new("mkfifo").arg(path).status().unwrap().success());
    let new_pipe = fixture.worktree.join("pipe");
    mkfifo(&new_pipe);
    let tip = git(&fixture.repo, &["rev-parse", &fixture.fix_id]);
    fixture.prepare().unwrap();
    assert_eq!(git(&fixture.repo, &["rev-parse", &fixture.fix_id]), tip);
    let view = fixture.worktree.join(VIEW);
    fs::remove_file(&view).unwrap();
    mkfifo(&view);
    assert_eq!(
        fixture.prepare().map(|_| ()),
        Err(format!("fix-not-committed:not-a-file:{VIEW}"))
    );
    fs::remove_file(&view).unwrap();
    git(&fixture.worktree, &["checkout", "--", VIEW]);
    let large = fs::File::create(fixture.worktree.join("large.bin")).unwrap();
    large.set_len(11 * 1024 * 1024).unwrap();
    assert_eq!(
        fixture.prepare().map(|_| ()),
        Err("fix-not-committed:too-large:large.bin".to_string())
    );
    assert_eq!(git(&fixture.repo, &["rev-parse", &fixture.fix_id]), tip);
}

/// Git would make an author up from the account and the computer.
#[test]
fn a_fix_is_committed_under_nobody_elses_name_and_waits_for_one() {
    let fixture = Fixture::new();
    fixture.remove_late_focus();
    git(&fixture.repo, &["config", "--unset", "user.name"]);
    let tip = git(&fixture.repo, &["rev-parse", &fixture.fix_id]);
    assert_eq!(
        fixture.prepare().err().as_deref(),
        Some("fix-not-committed:no-identity:")
    );
    assert_eq!(git(&fixture.repo, &["rev-parse", &fixture.fix_id]), tip);
    assert_eq!(
        git(&fixture.worktree, &["diff", "--cached", "--name-only"]),
        ""
    );
    git(&fixture.repo, &["config", "user.name", "A Person"]);
    fixture.prepare().unwrap();
    let author = ["log", "-1", "--format=%an", &fixture.fix_id];
    assert_eq!(git(&fixture.repo, &author), "A Person");
}

/// Atlas stores the bytes as they are, so whoever names the filter, the file must not pass by it.
#[test]
fn a_file_git_would_filter_refuses_the_commit_and_is_in_no_object() {
    let fixture = Fixture::with(|repo| {
        write(repo, ".gitattributes", "*.key filter=shift\n");
        git(repo, &["add", "."]);
        git(repo, &["commit", "-qm", "attributes"]);
    });
    git(
        &fixture.repo,
        &["config", "filter.shift.clean", "tr a-z b-za"],
    );
    write(&fixture.worktree, "a.key", "a new secret\n");
    let tip = git(&fixture.repo, &["rev-parse", &fixture.fix_id]);
    assert_eq!(
        fixture.prepare().err().as_deref(),
        Some("fix-not-committed:filtered:a.key")
    );
    assert_eq!(git(&fixture.repo, &["rev-parse", &fixture.fix_id]), tip);
    let plain = git(&fixture.worktree, &["hash-object", "--no-filters", "a.key"]);
    let objects = git(
        &fixture.repo,
        &[
            "cat-file",
            "--batch-all-objects",
            "--batch-check=%(objectname)",
        ],
    );
    assert!(!objects.contains(&plain), "{objects}");
}

/// A tool that takes the output out of a notebook as it is stored leaves the rest of a fix alone.
/// `git` reads a file again on every run when it is not older than the index, as the files of a
/// new worktree are; a time ahead of any index holds that state for every run of the commit.
#[test]
fn a_fix_beside_a_file_the_repository_filters_is_committed() {
    let fixture = Fixture::with(|repo| {
        write(repo, ".gitattributes", "*.ipynb filter=strip\n");
        write(repo, "a.ipynb", "code\n");
        git(repo, &["add", "."]);
        git(repo, &["commit", "-qm", "a notebook"]);
        git(repo, &["config", "filter.strip.clean", "sed /output/d"]);
        git(repo, &["config", "filter.strip.smudge", "cat"]);
    });
    let ahead = std::time::SystemTime::now() + std::time::Duration::from_secs(3600);
    for step in ["one", "two", "three"] {
        let notebook = fs::File::options()
            .append(true)
            .open(fixture.worktree.join("a.ipynb"))
            .unwrap();
        notebook.set_modified(ahead).unwrap();
        git(&fixture.worktree, &["update-index", "-q", "--refresh"]);
        write(&fixture.worktree, "src/map/step.md", step);
        fixture.prepare().unwrap();
        let committed = format!("{}:src/map/step.md", fixture.fix_id);
        assert_eq!(git(&fixture.repo, &["show", &committed]), step);
    }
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

/// With the start's mark gone, the index still tells that its files were never all there.
#[test]
fn a_start_that_stopped_is_neither_checked_nor_committed() {
    let fixture = Fixture::new();
    let (starts, root, repo) = (FixStarts::default(), &fixture.fixes, &fixture.repo);
    let turn = turn_in(repo);
    let made = make_in(&turn, &starts, root, repo, "folder:cut", "focusLater").unwrap();
    let branch = made.started(String::new()).branch;
    drop(made);
    let tip = git(repo, &["rev-parse", &branch]);
    let refused = |why: &str| {
        let answer = prepare_at(&turn, &starts, root, &branch);
        assert_eq!(answer.unwrap_err(), why);
        assert_eq!(git(repo, &["rev-parse", &branch]), tip);
    };
    refused("worktree-failed:not-started");
    let mark = format!("branch.{branch}.atlas-fix-starting");
    git(repo, &["config", "--local", "--unset", &mark]);
    refused("fix-not-committed:no-index:");
}

/// Everything Atlas held in memory is gone; the list is what the page asks for first.
#[test]
fn after_a_restart_a_listed_fix_is_checked_and_judged_as_before() {
    let mut fixture = Fixture::new();
    fixture.remove_late_focus();
    fixture.add_test();
    fixture.starts = FixStarts::default();
    let unheard = fixture.prepare().unwrap_err();
    assert_eq!(unheard, "worktree-failed:unknown-fix");

    let verdicts = super::FixVerdicts::default();
    let listed = || list_in(&fixture.starts, &verdicts, &fixture.fixes, &fixture.repo).unwrap();
    let record = &listed()[0];
    assert_eq!((record.state, &record.verdict), (FixState::Open, &None));
    assert_eq!(fixture.prepare().unwrap().check_files, [TEST]);
    let verdict = fixture.judge(Some(&result_line("fail", "pass")));
    assert!(matches!(verdict, FixVerdict::Fixed { .. }), "{verdict:?}");
}
