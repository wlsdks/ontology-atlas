use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use workaround_count::FixState;

use act_door::{Claim, Turn, Turns};

use super::{FixStarts, list_in, start_in};
use crate::test_folder::TestFolder;
use crate::workarounds::fix_check::FixVerdicts;

pub(super) const FOLDER: &str = "folder:src/views";
pub(super) const SHAPE: &str = "focusLater";

/// A turn of a table of its own, for what a command or a press lends.
pub(crate) fn turn_in(repo_root: &Path) -> Turn {
    let turns = Turns::shared_with_nobody();
    turns.wait([Claim::repository(repo_root)]).unwrap()
}

/// A repository whose checkout has a changed, a staged and an untracked file, and the app's fix
/// folder beside it.
pub(super) struct Scene {
    _repo_folder: TestFolder,
    _data_folder: TestFolder,
    _elsewhere_folder: TestFolder,
    pub(super) repo: PathBuf,
    pub(super) fixes: PathBuf,
    pub(super) elsewhere: PathBuf,
    pub(super) starts: Arc<FixStarts>,
}

impl Scene {
    /// Each folder spelled as the app hands it over: the checkout as a granted vault's repository
    /// (`std::fs::canonicalize`), the fix folder as `fixes_root` gives it, and the folder the test
    /// names on Git's command line as Git takes it (`TestFolder::plain`).
    pub(super) fn new() -> Self {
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
            starts: Arc::default(),
        };
        test_git_settings::ready("", &scene.repo, |repo| {
            // A worktree is checked out as committed: Windows's `core.autocrlf` would write CR LF.
            test_git_settings::repository(repo, &test_git_settings::TESTER);
            test_git_settings::set(repo, &[("core.autocrlf", "false")]);
            fs::write(repo.join("a.ts"), "one\n").unwrap();
            fs::write(repo.join("b.ts"), "two\n").unwrap();
            scene.git_in(repo, &["add", "."]);
            scene.git_in(repo, &["commit", "-qm", "start"]);
        });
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
    pub(super) fn git_in(&self, cwd: &Path, args: &[&str]) -> String {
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

    pub(super) fn git(&self, args: &[&str]) -> String {
        self.git_in(&self.repo, args)
    }

    fn status(&self) -> String {
        self.git(&["status", "--porcelain"])
    }

    pub(super) fn has_branch(&self, branch: &str) -> bool {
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

    pub(super) fn start(
        &self,
        place: &str,
        shape: &str,
    ) -> Result<workaround_count::FixStarted, String> {
        start_in(
            &turn_in(&self.repo),
            &self.starts,
            &self.fixes,
            &self.repo,
            place,
            shape,
        )
    }

    pub(super) fn state_of(&self, fix_id: &str) -> FixState {
        list_in(
            &self.starts,
            &FixVerdicts::default(),
            &self.fixes,
            &self.repo,
        )
        .unwrap()
        .into_iter()
        .find(|record| record.fix_id == fix_id)
        .expect("listed")
        .state
    }
}

#[test]
fn a_start_makes_a_worktree_and_a_branch_and_leaves_the_checkout_alone() {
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

    let records = list_in(
        &scene.starts,
        &FixVerdicts::default(),
        &scene.fixes,
        &scene.repo,
    )
    .unwrap();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].place_id, FOLDER);
    assert_eq!(records[0].shape, SHAPE);
    assert_eq!(records[0].state, FixState::Open);
    assert_eq!(records[0].worktree, started.worktree);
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
    let settings = scene.git(&["config", "--local", "--list"]);
    assert!(!settings.contains("atlas-fix"), "{settings}");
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
    let records = list_in(
        &scene.starts,
        &FixVerdicts::default(),
        &scene.fixes,
        &scene.repo,
    )
    .unwrap();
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
    let records = list_in(
        &scene.starts,
        &FixVerdicts::default(),
        &scene.fixes,
        &scene.repo,
    )
    .unwrap();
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

/// Its files are written while others change the repository, and one that fails goes whole.
#[test]
fn a_start_that_cannot_write_its_files_is_taken_back() {
    let scene = Scene::new();
    let turn = turn_in(&scene.repo);
    let (starts, fixes) = (&scene.starts, &scene.fixes);
    let made = super::make_in(&turn, starts, fixes, &scene.repo, FOLDER, SHAPE).unwrap();
    assert!(!made.worktree.join("a.ts").exists());
    let index_lock =
        super::pinned_args(&scene.repo, &made.worktree).unwrap()[0].replace("--git-dir=", "");
    let index_lock = Path::new(&index_lock).join("index.lock");
    fs::write(&index_lock, "").unwrap();
    assert!(made.fill(&turn).is_err());
    fs::remove_file(index_lock).unwrap();
    made.fill(&turn).unwrap();
    assert_eq!(
        fs::read_to_string(made.worktree.join("a.ts")).unwrap(),
        "one\n"
    );
    assert_eq!(scene.git_in(&made.worktree, &["status", "--porcelain"]), "");

    made.take_back(&turn);
    assert_eq!(fs::read_dir(fixes).unwrap().count(), 0);
    assert!(!made.worktree.exists() && !scene.has_branch(&made.branch));
    assert!(starts.known_repository_of(&made.branch).is_err());
}

/// The repository is free while the files are written, and the wait for it again can last.
#[test]
fn a_start_that_somebody_worked_in_meanwhile_is_not_taken_back() {
    let commits = |scene: &Scene, worktree: &Path| {
        fs::write(worktree.join("theirs.ts"), "theirs\n").unwrap();
        scene.git_in(worktree, &["add", "theirs.ts"]);
        scene.git_in(worktree, &["commit", "--quiet", "-m", "theirs"]);
    };
    let writes = |_: &Scene, worktree: &Path| {
        fs::write(worktree.join("theirs.ts"), "theirs\n").unwrap();
    };
    for work in [&commits as &dyn Fn(&Scene, &Path), &writes] {
        let scene = Scene::new();
        let turn = turn_in(&scene.repo);
        let (starts, fixes) = (&scene.starts, &scene.fixes);
        let made = super::make_in(&turn, starts, fixes, &scene.repo, FOLDER, SHAPE).unwrap();
        made.fill(&turn).unwrap();
        work(&scene, &made.worktree);
        let tip = scene.git(&["rev-parse", &made.branch]);

        made.take_back(&turn);
        let kept = fs::read_to_string(made.worktree.join("theirs.ts"));
        assert_eq!(kept.unwrap(), "theirs\n");
        assert_eq!(scene.git(&["rev-parse", &made.branch]), tip);
    }
}

#[test]
fn a_start_with_no_file_yet_is_taken_back_with_its_settings() {
    let scene = Scene::new();
    let turn = turn_in(&scene.repo);
    let (starts, fixes) = (&scene.starts, &scene.fixes);
    let made = super::make_in(&turn, starts, fixes, &scene.repo, FOLDER, SHAPE).unwrap();
    made.take_back(&turn);
    assert!(!made.worktree.exists() && !scene.has_branch(&made.branch));
    assert!(
        !scene
            .git(&["config", "--local", "--list"])
            .contains(&made.branch)
    );
}

/// Git writes CR LF on Windows, which no commit holds.
#[test]
fn a_start_cut_off_where_git_changes_line_ends_loses_no_file_of_the_commit() {
    let scene = Scene::new();
    scene.git(&["config", "core.autocrlf", "true"]);
    let turn = turn_in(&scene.repo);
    let (starts, fixes) = (&scene.starts, &scene.fixes);
    let made = super::make_in(&turn, starts, fixes, &scene.repo, FOLDER, SHAPE).unwrap();
    fs::write(made.worktree.join("a.ts"), "one\r\n").unwrap();
    fs::write(made.worktree.join("b.ts"), "tw").unwrap();
    fs::write(made.worktree.join("unsaved.ts"), "mine\n").unwrap();
    let branch = made.branch.clone();
    drop(made);
    let group = super::group_of(fixes, &scene.repo);
    let held = super::holdings::Holdings::read(&scene.repo, &group, &branch).unwrap();
    assert_eq!(held.changes.kept, ["unsaved.ts"]);
}

#[test]
fn what_a_start_left_before_it_had_a_branch_is_cleared_and_nothing_else() {
    let scene = Scene::new();
    let kept = scene.start(FOLDER, SHAPE).unwrap();
    let group = super::group_of(&scene.fixes, &scene.repo);
    let settings = || scene.git(&["config", "--local", "--list"]);
    let mark = |name: &str, key: &str| {
        let setting = format!("branch.atlas/{name}.{key}");
        scene.git(&["config", "--local", &setting, "true"]);
    };
    for name in ["fix-cut", "fix-holds", "fix-by-hand"] {
        fs::create_dir_all(group.join(name).join("fix-1")).unwrap();
    }
    mark("fix-cut", "atlas-fix-starting");
    mark("fix-no-folder", "atlas-fix-starting");
    mark("fix-holds", "atlas-fix-starting");
    mark("fix-by-hand", "description");
    let note = group.join("fix-holds/fix-1/note.md");
    fs::write(&note, "mine\n").unwrap();
    // A fix whose worktree went by hand still has its branch.
    let gone = scene.start("folder:src/widgets", SHAPE).unwrap();
    fs::remove_dir_all(&gone.worktree).unwrap();

    super::start_in(
        &turn_in(&scene.repo),
        &scene.starts,
        &scene.fixes,
        &scene.repo,
        "folder:src/other",
        SHAPE,
    )
    .unwrap();
    let left = settings();
    assert!(
        !left.contains("fix-cut") && !left.contains("fix-no-folder"),
        "{left}"
    );
    assert!(
        left.contains("fix-holds") && left.contains("fix-by-hand"),
        "{left}"
    );
    assert!(
        left.contains(&kept.branch) && left.contains(&gone.branch),
        "{left}"
    );
    assert!(!group.join("fix-cut").exists() && !group.join("fix-by-hand").exists());
    assert!(note.is_file());
    assert_eq!(scene.state_of(&kept.fix_id), FixState::Open);
    assert_eq!(scene.state_of(&gone.fix_id), FixState::WorktreeGone);
}
