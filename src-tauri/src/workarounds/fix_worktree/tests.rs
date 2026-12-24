use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use workaround_count::FixState;

use super::{FixStarts, discard_in, list_in, remove_in, start_in};
use crate::test_folder::TestFolder;

const FOLDER: &str = "folder:src/views";
const SHAPE: &str = "focusLater";

/// A repository whose checkout has a changed, a staged and an untracked file, and the app's fix
/// folder beside it.
struct Scene {
    _repo_folder: TestFolder,
    _data_folder: TestFolder,
    _elsewhere_folder: TestFolder,
    repo: PathBuf,
    fixes: PathBuf,
    elsewhere: PathBuf,
    starts: FixStarts,
}

impl Scene {
    /// Each folder spelled as the app hands it over: the checkout as a granted vault's repository
    /// (`std::fs::canonicalize`), the fix folder as `fixes_root` gives it, and the folder the test
    /// names on Git's command line as Git takes it (`TestFolder::plain`).
    fn new() -> Self {
        let repo_folder = TestFolder::canonical("fix-repo");
        let data_folder = TestFolder::plain("fix-data");
        let elsewhere_folder = TestFolder::plain("fix-elsewhere");
        let repo = repo_folder.join("my repo");
        let fixes = data_folder.join("fix-worktrees");
        fs::create_dir_all(&repo).unwrap();
        fs::create_dir_all(&fixes).unwrap();
        let scene = Self {
            repo,
            fixes,
            elsewhere: elsewhere_folder.to_path_buf(),
            _repo_folder: repo_folder,
            _data_folder: data_folder,
            _elsewhere_folder: elsewhere_folder,
            starts: FixStarts::default(),
        };
        scene.git(&["init", "-q", "-b", "main"]);
        scene.git(&["config", "user.email", "test@example.invalid"]);
        scene.git(&["config", "user.name", "atlas test"]);
        scene.git(&["config", "commit.gpgsign", "false"]);
        // A worktree is checked out as committed: Windows's `core.autocrlf` would write CR LF.
        scene.git(&["config", "core.autocrlf", "false"]);
        fs::write(scene.repo.join("a.ts"), "one\n").unwrap();
        fs::write(scene.repo.join("b.ts"), "two\n").unwrap();
        scene.git(&["add", "."]);
        scene.git(&["commit", "-qm", "start"]);
        scene
    }

    fn dirty(self) -> Self {
        fs::write(self.repo.join("a.ts"), "changed\n").unwrap();
        fs::write(self.repo.join("staged.ts"), "staged\n").unwrap();
        self.git(&["add", "staged.ts"]);
        fs::write(self.repo.join("untracked.ts"), "new\n").unwrap();
        self
    }

    #[expect(
        clippy::unused_self,
        reason = "a step of the fixture, called on it like the others"
    )]
    fn git_in(&self, cwd: &Path, args: &[&str]) -> String {
        let out = Command::new("git")
            .args(args)
            .current_dir(cwd)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).into_owned()
    }

    fn git(&self, args: &[&str]) -> String {
        self.git_in(&self.repo, args)
    }

    fn status(&self) -> String {
        self.git(&["status", "--porcelain"])
    }

    fn has_branch(&self, branch: &str) -> bool {
        Command::new("git")
            .args([
                "rev-parse",
                "--verify",
                "--quiet",
                &format!("refs/heads/{branch}"),
            ])
            .current_dir(&self.repo)
            .output()
            .unwrap()
            .status
            .success()
    }

    fn start(&self, place: &str, shape: &str) -> Result<workaround_count::FixStarted, String> {
        start_in(&self.starts, &self.fixes, &self.repo, place, shape)
    }

    fn state_of(&self, fix_id: &str) -> FixState {
        list_in(&self.starts, &self.fixes, &self.repo)
            .unwrap()
            .into_iter()
            .find(|record| record.fix_id == fix_id)
            .expect("listed")
            .state
    }
}

#[test]
fn start_makes_a_worktree_and_branch_and_discard_takes_both_back_leaving_the_checkout_alone() {
    let scene = Scene::new().dirty();
    let before = scene.status();
    let head = scene.git(&["rev-parse", "HEAD"]).trim().to_string();

    let started = scene.start(FOLDER, SHAPE).unwrap();

    assert_eq!(started.branch, "atlas/fix-focusLater-src-views");
    assert_eq!(started.fix_id, started.branch);
    assert_eq!(started.base_commit, head);
    let worktree = PathBuf::from(&started.worktree);
    // `<group>/<branch-leaf>/fix-<id>`: the fix's own folder holds its worktree at a new name.
    let folder = worktree.parent().unwrap();
    assert_eq!(folder.file_name().unwrap(), "fix-focusLater-src-views");
    let group = folder.parent().unwrap();
    assert_eq!(group.parent().unwrap(), scene.fixes);
    let group_name = group.file_name().unwrap().to_string_lossy().into_owned();
    assert!(group_name.starts_with("my-repo-"), "{group_name}");
    assert_eq!(group_name.len(), "my-repo-".len() + 8);
    let place = worktree.file_name().unwrap().to_string_lossy().into_owned();
    assert!(
        place.starts_with("fix-") && place.len() == "fix-".len() + 12,
        "{place}"
    );
    assert!(worktree.join(".git").is_file());
    assert_eq!(fs::read_to_string(worktree.join("a.ts")).unwrap(), "one\n");
    assert_eq!(
        scene.git(&["rev-parse", &started.branch]).trim(),
        head,
        "the branch starts at the checked-out commit"
    );
    assert_eq!(scene.status(), before, "the checkout's status is unchanged");

    let records = list_in(&scene.starts, &scene.fixes, &scene.repo).unwrap();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].place_id, FOLDER);
    assert_eq!(records[0].shape, SHAPE);
    assert_eq!(records[0].state, FixState::Open);
    assert_eq!(records[0].worktree, started.worktree);

    discard_in(&scene.starts, &scene.fixes, &started.fix_id).unwrap();

    assert!(!worktree.exists());
    assert!(
        !folder.exists() && !group.exists(),
        "the empty fix and repository folders go too"
    );
    assert!(!scene.has_branch(&started.branch));
    assert!(scene.has_branch("main"));
    assert_eq!(
        scene.status(),
        before,
        "the checkout's status is still unchanged"
    );
    assert!(
        !scene
            .git(&["config", "--local", "--list"])
            .contains("atlas-fix"),
        "the branch's settings go with it"
    );
    assert_eq!(
        scene
            .git(&["worktree", "list", "--porcelain"])
            .matches("worktree ")
            .count(),
        1
    );
}

/// As a tool that encrypts files in Git leaves it, with letters shifted instead: the worktree would
/// hold the stored form.
#[test]
fn a_repository_whose_own_filter_covers_a_file_starts_no_fix_and_leaves_nothing() {
    let scene = Scene::new();
    scene.git(&["config", "filter.shift.clean", "tr a-z b-za"]);
    scene.git(&["config", "filter.shift.smudge", "tr b-za a-z"]);
    fs::write(scene.repo.join(".gitattributes"), "*.key filter=shift\n").unwrap();
    fs::write(scene.repo.join("a.key"), "secret\n").unwrap();
    scene.git(&["add", "."]);
    scene.git(&["commit", "-qm", "secret"]);
    let refused = scene.start(FOLDER, SHAPE).err();
    assert_eq!(refused.as_deref(), Some("git-repository-filter: a.key"));
    assert_eq!(scene.git(&["branch", "--list", "atlas/*"]), "");
    assert_eq!(scene.git(&["worktree", "list"]).lines().count(), 1);
}

/// What such a setting names would be read for the new worktree alone, where nobody looked.
#[test]
fn a_repository_whose_own_settings_hold_under_a_condition_starts_no_fix_and_leaves_nothing() {
    let scene = Scene::new();
    let mark = scene.repo.join(".git/ran");
    let program = format!("touch '{}'; cat", mark.display());
    let named = format!("[filter \"mark\"]\n\tsmudge = {program:?}\n");
    fs::write(scene.repo.join(".git/named.cfg"), named).unwrap();
    fs::write(scene.repo.join(".gitattributes"), "* filter=mark\n").unwrap();
    scene.git(&["add", "."]);
    scene.git(&["commit", "-qm", "attributes"]);
    let setting = "includeIf.gitdir:**/worktrees/**.path";
    scene.git(&["config", setting, "named.cfg"]);
    let refused = scene.start(FOLDER, SHAPE).err();
    assert_eq!(refused.as_deref(), Some("git-conditional-settings"));
    assert!(!mark.exists(), "the program ran");
    assert_eq!(scene.git(&["branch", "--list", "atlas/*"]), "");
    assert_eq!(scene.git(&["worktree", "list"]).lines().count(), 1);
}

/// The fix's commit would be refused once the agent is done, so it is said before.
#[test]
fn a_repository_without_a_name_or_an_email_to_commit_under_starts_no_fix_and_leaves_nothing() {
    let scene = Scene::new();
    scene.git(&["config", "--unset", "user.email"]);
    let refused = scene.start(FOLDER, SHAPE).err();
    assert_eq!(refused.as_deref(), Some("git-identity-missing"));
    assert_eq!(scene.git(&["branch", "--list", "atlas/*"]), "");
    assert_eq!(scene.git(&["worktree", "list"]).lines().count(), 1);
}

#[test]
fn a_second_start_for_the_same_place_is_already_running() {
    let scene = Scene::new();
    let first = scene.start(FOLDER, SHAPE).unwrap();

    assert_eq!(scene.start(FOLDER, SHAPE).unwrap_err(), "already-running");
    assert_eq!(
        scene.start(FOLDER, "lintOff").unwrap_err(),
        "already-running"
    );
    let other = scene.start("folder:src/widgets", SHAPE).unwrap();
    assert_ne!(other.worktree, first.worktree);
}

#[test]
fn a_taken_name_gets_a_number_and_a_branch_atlas_did_not_mark_is_no_fix() {
    let scene = Scene::new();
    scene.git(&["branch", "atlas/fix-focusLater-src-views"]);

    let started = scene.start(FOLDER, SHAPE).unwrap();

    assert_eq!(started.branch, "atlas/fix-focusLater-src-views-2");
    let records = list_in(&scene.starts, &scene.fixes, &scene.repo).unwrap();
    assert_eq!(records.len(), 1, "the person's own branch is not listed");
    assert_eq!(records[0].fix_id, started.branch);
}

#[test]
fn odd_characters_in_a_place_make_a_valid_branch_and_the_place_reads_back_whole() {
    let scene = Scene::new();
    let odd = "folder:src/Ünïcode folder/../x y~^:?*[\\";

    let started = scene.start(odd, SHAPE).unwrap();

    assert_eq!(started.branch, "atlas/fix-focusLater-src-n-code-folder-x-y");
    scene.git(&["check-ref-format", "--branch", &started.branch]);
    let records = list_in(&scene.starts, &scene.fixes, &scene.repo).unwrap();
    assert_eq!(records[0].place_id, odd);

    let concept = scene.start("concept:땜질", SHAPE).unwrap();
    assert_eq!(concept.branch, "atlas/fix-focusLater-place");
    let root = scene.start("folder:", SHAPE).unwrap();
    assert_eq!(root.branch, "atlas/fix-focusLater-root");
    let long = scene
        .start(&format!("folder:{}", "ab/".repeat(40)), SHAPE)
        .unwrap();
    assert!(long.branch.len() <= "atlas/fix-focusLater-".len() + 48);
    assert!(!long.branch.ends_with('-'));
}

#[test]
fn an_unknown_shape_or_place_starts_nothing() {
    let scene = Scene::new();

    assert_eq!(
        scene.start(FOLDER, "notAShape").unwrap_err(),
        "worktree-failed:unknown-shape"
    );
    assert_eq!(
        scene.start("src/views", SHAPE).unwrap_err(),
        "worktree-failed:unknown-place"
    );
    assert_eq!(
        scene.start("folder:a\nb", SHAPE).unwrap_err(),
        "worktree-failed:unknown-place"
    );
    assert_eq!(scene.git(&["branch", "--list", "atlas/*"]), "");
}

#[test]
fn a_worktree_deleted_by_hand_is_gone_and_its_branch_stays() {
    let scene = Scene::new();
    let started = scene.start(FOLDER, SHAPE).unwrap();
    fs::remove_dir_all(&started.worktree).unwrap();

    assert_eq!(scene.state_of(&started.fix_id), FixState::WorktreeGone);
    assert_eq!(
        discard_in(&scene.starts, &scene.fixes, &started.fix_id).unwrap_err(),
        "worktree-gone"
    );
    assert!(scene.has_branch(&started.branch));
}

#[test]
fn a_worktree_moved_by_git_out_of_the_fix_folder_is_gone_and_nothing_is_deleted() {
    let scene = Scene::new();
    let started = scene.start(FOLDER, SHAPE).unwrap();
    let moved = scene.elsewhere.join("moved");
    scene.git(&[
        "worktree",
        "move",
        &started.worktree,
        &moved.to_string_lossy(),
    ]);

    assert_eq!(scene.state_of(&started.fix_id), FixState::WorktreeGone);
    assert_eq!(
        discard_in(&scene.starts, &scene.fixes, &started.fix_id).unwrap_err(),
        "worktree-gone"
    );
    assert!(moved.join(".git").is_file());
    assert!(scene.has_branch(&started.branch));
}

#[cfg(unix)]
#[test]
fn a_worktree_renamed_by_hand_or_swapped_for_a_link_is_gone_and_nothing_is_deleted() {
    let scene = Scene::new();
    let started = scene.start(FOLDER, SHAPE).unwrap();
    let renamed = PathBuf::from(format!("{}-renamed", started.worktree));
    fs::rename(&started.worktree, &renamed).unwrap();

    assert_eq!(
        discard_in(&scene.starts, &scene.fixes, &started.fix_id).unwrap_err(),
        "worktree-gone"
    );

    std::os::unix::fs::symlink(&renamed, &started.worktree).unwrap();
    assert_eq!(scene.state_of(&started.fix_id), FixState::WorktreeGone);
    assert_eq!(
        discard_in(&scene.starts, &scene.fixes, &started.fix_id).unwrap_err(),
        "worktree-gone"
    );
    assert!(renamed.join(".git").is_file());
    assert!(scene.has_branch(&started.branch));
}

#[test]
fn discard_refuses_a_branch_atlas_did_not_make_even_when_asked() {
    let scene = Scene::new();
    scene.git(&["branch", "feature"]);
    scene.git(&["branch", "atlas/fix-mine"]);
    for name in ["main", "feature", "atlas/fix-mine", "atlas/fix-../main"] {
        scene.starts.remember(name, &scene.repo);
    }

    for name in ["main", "feature", "atlas/fix-../main"] {
        assert_eq!(
            discard_in(&scene.starts, &scene.fixes, name).unwrap_err(),
            "worktree-failed:not-a-fix",
            "{name}"
        );
    }
    assert_eq!(
        discard_in(&scene.starts, &scene.fixes, "atlas/fix-mine").unwrap_err(),
        "worktree-failed:not-a-fix",
        "a branch without Atlas's settings"
    );
    assert_eq!(
        discard_in(&scene.starts, &scene.fixes, "atlas/fix-never-started").unwrap_err(),
        "worktree-failed:unknown-fix"
    );
    for branch in ["main", "feature", "atlas/fix-mine"] {
        assert!(scene.has_branch(branch), "{branch}");
    }
}

#[test]
fn discard_refuses_a_marked_fix_whose_worktree_lies_outside_the_fix_folder() {
    let scene = Scene::new();
    let outside = scene.elsewhere.join("fix-focusLater-src-views");
    let branch = "atlas/fix-focusLater-src-views";
    scene.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        branch,
        &outside.to_string_lossy(),
    ]);
    for (key, value) in [("atlas-fix-place", FOLDER), ("atlas-fix-shape", SHAPE)] {
        scene.git(&["config", &format!("branch.{branch}.{key}"), value]);
    }

    assert_eq!(scene.state_of(branch), FixState::WorktreeGone);
    assert_eq!(
        discard_in(&scene.starts, &scene.fixes, branch).unwrap_err(),
        "worktree-gone"
    );
    assert!(outside.join(".git").is_file());
    assert!(scene.has_branch(branch));
}

#[test]
fn remove_takes_a_merged_fix_and_refuses_an_open_one() {
    let scene = Scene::new();
    let started = scene.start(FOLDER, SHAPE).unwrap();
    let worktree = PathBuf::from(&started.worktree);

    assert_eq!(
        remove_in(&scene.starts, &scene.fixes, &started.fix_id).unwrap_err(),
        "worktree-failed:not-merged"
    );

    fs::write(worktree.join("a.ts"), "fixed\n").unwrap();
    scene.git_in(&worktree, &["commit", "-qam", "fix"]);
    assert_eq!(scene.state_of(&started.fix_id), FixState::Open);
    scene.git(&["merge", "-q", "--ff-only", &started.branch]);
    assert_eq!(scene.state_of(&started.fix_id), FixState::Merged);
    let before = scene.status();

    remove_in(&scene.starts, &scene.fixes, &started.fix_id).unwrap();

    assert!(!worktree.exists());
    assert!(!scene.has_branch(&started.branch));
    assert_eq!(scene.status(), before);
}

/// Adds a check worktree in the fix's folder, as the check does: at a new place, detached at the
/// base commit, holding a copied check file Git does not track.
fn add_check_worktree(scene: &Scene, started: &workaround_count::FixStarted) -> PathBuf {
    let base = super::new_check_place(Path::new(&started.worktree)).unwrap();
    scene.git(&[
        "worktree",
        "add",
        "-q",
        "--detach",
        &base.to_string_lossy(),
        &started.base_commit,
    ]);
    fs::write(base.join("copied.test.ts"), "check\n").unwrap();
    base
}

#[test]
fn discard_and_remove_take_the_check_worktree_beside_the_fix() {
    let scene = Scene::new();
    let discarded = scene.start(FOLDER, SHAPE).unwrap();
    let discarded_base = add_check_worktree(&scene, &discarded);
    let merged = scene.start("folder:src/widgets", SHAPE).unwrap();
    let merged_base = add_check_worktree(&scene, &merged);

    discard_in(&scene.starts, &scene.fixes, &discarded.fix_id).unwrap();

    assert!(!discarded_base.exists());
    assert!(merged_base.exists(), "another fix's check stays");

    let worktree = PathBuf::from(&merged.worktree);
    fs::write(worktree.join("a.ts"), "fixed\n").unwrap();
    scene.git_in(&worktree, &["commit", "-qam", "fix"]);
    scene.git(&["merge", "-q", "--ff-only", &merged.branch]);
    remove_in(&scene.starts, &scene.fixes, &merged.fix_id).unwrap();

    assert!(!merged_base.exists());
    assert!(!worktree.exists());
    assert_eq!(
        scene
            .git(&["worktree", "list", "--porcelain"])
            .matches("worktree ")
            .count(),
        1
    );
}

/// Atlas deletes a fix's folders itself, after its conversations end: a link a job left inside
/// the worktree, or in place of a check worktree, goes as a link, and what it leads to stays.
#[cfg(unix)]
#[test]
fn discard_follows_no_link_left_in_the_fix() {
    let scene = Scene::new();
    let started = scene.start(FOLDER, SHAPE).unwrap();
    let outside = scene.elsewhere.join("kept");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("note.txt"), "kept\n").unwrap();
    let worktree = PathBuf::from(&started.worktree);
    std::os::unix::fs::symlink(&outside, worktree.join("linked")).unwrap();
    let check = super::new_check_place(&worktree).unwrap();
    fs::remove_dir(&check).unwrap();
    std::os::unix::fs::symlink(&outside, &check).unwrap();

    discard_in(&scene.starts, &scene.fixes, &started.fix_id).unwrap();

    assert!(!worktree.exists());
    assert!(fs::symlink_metadata(&check).is_err());
    assert_eq!(
        fs::read_to_string(outside.join("note.txt")).unwrap(),
        "kept\n"
    );
}

/// Remove, unlike Discard, keeps a worktree holding a change not committed.
#[test]
fn remove_keeps_a_worktree_with_uncommitted_changes() {
    let scene = Scene::new();
    let started = scene.start(FOLDER, SHAPE).unwrap();
    let worktree = PathBuf::from(&started.worktree);
    fs::write(worktree.join("a.ts"), "fixed\n").unwrap();
    scene.git_in(&worktree, &["commit", "-qam", "fix"]);
    scene.git(&["merge", "-q", "--ff-only", &started.branch]);
    fs::write(worktree.join("later.ts"), "not committed\n").unwrap();

    assert!(remove_in(&scene.starts, &scene.fixes, &started.fix_id).is_err());
    assert!(worktree.join("later.ts").exists());
    assert!(scene.has_branch(&started.branch));
}

/// The settings a fix's commit left out do not keep a merged fix from being removed.
#[test]
fn remove_takes_a_worktree_holding_only_settings_left_out() {
    let scene = Scene::new();
    let started = scene.start(FOLDER, SHAPE).unwrap();
    let worktree = PathBuf::from(&started.worktree);
    fs::write(worktree.join("a.ts"), "fixed\n").unwrap();
    scene.git_in(&worktree, &["commit", "-qam", "fix"]);
    scene.git(&["merge", "-q", "--ff-only", &started.branch]);
    fs::create_dir_all(worktree.join(".codex")).unwrap();
    fs::write(worktree.join(".codex/config.toml"), "left out\n").unwrap();

    remove_in(&scene.starts, &scene.fixes, &started.fix_id).unwrap();

    assert!(!worktree.exists());
    assert!(!scene.has_branch(&started.branch));
}

#[test]
fn the_report_names_a_fix_branch_as_a_start_makes_it() {
    let scene = Scene::new();
    let odd = "folder:src/Ünïcode folder/../x y~^:?*[\\";
    let finding = workaround_count::WorkaroundFinding {
        shape: SHAPE.to_string(),
        file: "src/x.ts".to_string(),
        line: 1,
        text: "requestAnimationFrame(() => focus());".to_string(),
        rule: None,
    };
    let mut places = vec![workaround_count::WorkaroundPlace {
        id: odd.to_string(),
        concept_id: None,
        folder: "src/Ünïcode folder/../x y~^:?*[\\".to_string(),
        count: 1,
        count_eight_weeks_ago: None,
        rank: Some(1),
        shapes: vec![workaround_count::ShapeCount {
            shape: SHAPE.to_string(),
            count: 1,
            rule: None,
            example: finding,
            fix_branch: String::new(),
        }],
        files: Vec::new(),
    }];

    crate::workarounds::count::name_fix_branches(&mut places);
    let started = scene.start(odd, SHAPE).unwrap();

    assert_eq!(places[0].shapes[0].fix_branch, started.branch);
    assert_eq!(started.branch, "atlas/fix-focusLater-src-n-code-folder-x-y");
}

/// Git for Windows prints `/` between names. A worktree read back from `git worktree list` takes
/// the platform's separator, so the list names a fix's worktree as its start did and a check place
/// joined to it is spelled one way. Fed Windows output on every platform.
#[test]
fn a_worktree_git_prints_with_slashes_reads_back_with_the_platforms_separator() {
    let listing = "worktree D:/my repo\0HEAD 1111\0branch refs/heads/main\0\0\
                   worktree D:/data/fix-worktrees/my-repo-1/fix-x/fix-a1\0HEAD 2222\0\
                   branch refs/heads/atlas/fix-x\0\0\
                   worktree D:/data/fix-worktrees/my-repo-1/fix-x/check-b2\0HEAD 1111\0detached\0\0";
    let entries = super::repository::parse_worktree_list(listing, '\\');
    let read: Vec<(&str, Option<&str>, bool)> = entries
        .iter()
        .map(|entry| {
            (
                entry.path.to_str().unwrap(),
                entry.branch.as_deref(),
                entry.detached,
            )
        })
        .collect();
    assert_eq!(
        read,
        [
            ("D:\\my repo", Some("main"), false),
            (
                "D:\\data\\fix-worktrees\\my-repo-1\\fix-x\\fix-a1",
                Some("atlas/fix-x"),
                false
            ),
            (
                "D:\\data\\fix-worktrees\\my-repo-1\\fix-x\\check-b2",
                None,
                true
            ),
        ]
    );
    // Where `/` is the separator nothing changes, a `\` in a name included.
    let unix = super::repository::parse_worktree_list("worktree /srv/a\\b/fix-1\0\0", '/');
    assert_eq!(unix[0].path, PathBuf::from("/srv/a\\b/fix-1"));
}
