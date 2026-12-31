mod further_reach;
mod stopped;
mod through_the_door;
mod work_at_risk;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

use super::occupants::{Holder, HolderKind, holders_of};
use super::plan::{self, Census, FetchOutcome, Guard, Plan};
use super::plan::{fetch_and_plan, plan_without_fetch};
use crate::operations::{FetchState, KeptReason};
use act_door::Turns;
use machine_calls::processes::KernelProcesses;
use machine_facts::{AgentTool, ProcessFacts, with_folders};

/// Git cannot take a Windows verbatim path as an argument.
pub(super) fn arg(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

pub(super) fn git_in(cwd: &Path, args: &[&str]) -> String {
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
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// A process with its working folder inside a worktree, ended when the test ends.
pub(super) struct Running(Child);

impl Running {
    pub(super) fn sleep_in(folder: &Path) -> Self {
        Self(
            Command::new("sleep")
                .arg("120")
                .current_dir(folder)
                .spawn()
                .unwrap(),
        )
    }

    /// An idle shell, as a terminal tab leaves one: it waits on its input.
    pub(super) fn shell_in(folder: &Path) -> Self {
        let shell = if Path::new("/bin/zsh").exists() {
            "/bin/zsh"
        } else {
            "/bin/sh"
        };
        Self(
            Command::new(shell)
                .current_dir(folder)
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .spawn()
                .unwrap(),
        )
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

pub(super) struct Repo {
    pub(super) dir: crate::test_folder::TestFolder,
    pub(super) main: PathBuf,
    origin: PathBuf,
}

impl Repo {
    pub(super) fn new(name: &str) -> Self {
        let dir = crate::test_folder::TestFolder::canonical(&format!("cleanup-{name}"));
        let origin = dir.join("origin.git");
        let main = dir.join("main");
        test_git_settings::ready("", &dir, |folder| {
            let (main, origin) = (folder.join("main"), folder.join("origin.git"));
            test_git_settings::repository(&main, &test_git_settings::TESTER);
            git_in(
                folder,
                &["init", "-q", "--bare", "-b", "main", "origin.git"],
            );
            git_in(&main, &["remote", "add", "origin", &arg(&origin)]);
            let ignored = ".env.local\nnotes/\ntarget/\ninner/\n";
            fs::write(main.join(".gitignore"), ignored).unwrap();
            git_in(&main, &["add", ".gitignore"]);
            git_in(&main, &["commit", "-qm", "start"]);
            git_in(&main, &["push", "-q", "origin", "main"]);
            git_in(&main, &["fetch", "-q", "origin"]);
            test_git_settings::forget_addresses(&main);
        });
        test_git_settings::set(&main, &[("remote.origin.url", &arg(&origin))]);
        Self { dir, main, origin }
    }

    pub(super) fn git(&self, args: &[&str]) -> String {
        git_in(&self.main, args)
    }

    fn push(&self) {
        self.git(&["push", "-q", "origin", "main"]);
        self.git(&["fetch", "-q", "origin"]);
    }

    #[expect(
        clippy::unused_self,
        reason = "a step of the fixture, called on it like the others"
    )]
    fn commit_in(&self, cwd: &Path, file: &str) -> String {
        fs::write(cwd.join(file), file).unwrap();
        git_in(cwd, &["add", file]);
        git_in(cwd, &["commit", "-qm", file]);
        git_in(cwd, &["rev-parse", "HEAD"])
    }

    /// A worktree nested in the main checkout, as agent worktrees are, with one commit.
    fn worktree(&self, branch: &str) -> PathBuf {
        let path = self
            .main
            .join(".claude")
            .join("worktrees")
            .join(branch.replace('/', "-"));
        self.worktree_at(branch, &path)
    }

    fn worktree_at(&self, branch: &str, path: &Path) -> PathBuf {
        self.git(&["worktree", "add", "-q", "-b", branch, &arg(path)]);
        self.commit_in(path, &format!("{}.md", branch.replace('/', "-")));
        path.to_path_buf()
    }

    /// Merged into `main` off its first-parent line, then pushed.
    fn merge(&self, branch: &str) {
        self.git(&[
            "merge",
            "-q",
            "--no-ff",
            "-m",
            &format!("merge {branch}"),
            branch,
        ]);
        self.push();
    }

    fn merged_worktree(&self, branch: &str) -> PathBuf {
        let path = self.worktree(branch);
        self.merge(branch);
        path
    }

    fn branch_only(&self, branch: &str) {
        let path = self.worktree(branch);
        self.git(&["worktree", "remove", &arg(&path)]);
        self.merge(branch);
    }

    fn lock(&self, path: &Path, reason: &str) {
        self.git(&["worktree", "lock", "--reason", reason, &arg(path)]);
    }

    fn head_of(&self, branch: &str) -> Option<String> {
        Command::new("git")
            .args([
                "rev-parse",
                "--verify",
                "--quiet",
                &format!("refs/heads/{branch}"),
            ])
            .current_dir(&self.main)
            .output()
            .ok()
            .filter(|out| out.status.success())
            .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_string())
    }
}

/// The person's processes as the app would list them. The test runner may itself run under an
/// agent program; its own ancestors lose their tool, so a process the test starts reads as the
/// person's own, as one in a terminal tab would.
fn live_holders() -> Option<Vec<Holder>> {
    let mut facts = with_folders(&KernelProcesses).ok()?;
    let parents: std::collections::HashMap<u32, u32> =
        facts.iter().map(|fact| (fact.pid, fact.parent)).collect();
    let mut ancestors = std::collections::HashSet::new();
    let mut current = std::process::id();
    while let Some(parent) = parents
        .get(&current)
        .copied()
        .filter(|parent| *parent > 1 && ancestors.insert(*parent))
    {
        current = parent;
    }
    for fact in &mut facts {
        if ancestors.contains(&fact.pid) {
            fact.tool = None;
        }
    }
    Some(holders_of(&facts))
}

/// As the tools that make a cache write it.
pub(super) const CACHE_TAG: &str = "Signature: 8a477f597d28d172789f06886806bc55\n";

fn census(repo: &Repo) -> Census {
    Census::read(
        &repo.main,
        live_holders(),
        Some(Vec::new()),
        FetchState::Fetched,
    )
    .unwrap()
}

fn fetched() -> FetchOutcome {
    FetchOutcome {
        state: FetchState::Fetched,
        at: None,
    }
}

/// Each listed item's key with `None` for removal or its kept reason.
fn verdicts(plan: &Plan) -> BTreeMap<String, Option<KeptReason>> {
    plan.remove
        .iter()
        .map(|item| (item.key.clone(), None))
        .chain(
            plan.kept
                .iter()
                .map(|(item, reason)| (item.key.clone(), Some(reason.clone()))),
        )
        .collect()
}

const ROW_KEYS: &[&str] = &[
    "branch:feat/stale-lock",
    "branch:feat/branch-only",
    "branch:feat/sleep",
    "branch:feat/shell",
    "branch:feat/live-lock",
    "branch:feat/env",
    "branch:feat/notes",
    "branch:feat/nested-git",
    "branch:feat/outside",
    "branch:feat/origin-ahead",
    "branch:feat/squashed",
    "branch:feat/dirty",
];

/// One planted item per never-remove rule, plus two that may go.
struct Planted {
    repo: Repo,
    _running: Vec<Running>,
}

fn plant_rule_three() -> Planted {
    let repo = Repo::new("rule-three");
    // The main checkout has the same ignored build folder, `.env.local` and `inner/`, so only the
    // guard under test keeps each worktree that holds them.
    for folder in ["target", "inner"] {
        fs::create_dir_all(repo.main.join(folder)).unwrap();
        fs::write(repo.main.join(folder).join("keep"), "x").unwrap();
    }
    fs::write(repo.main.join(".env.local"), "TOKEN=main").unwrap();

    let stale = repo.merged_worktree("feat/stale-lock");
    fs::create_dir_all(stale.join("target")).unwrap();
    fs::write(stale.join("target").join("build.o"), "x").unwrap();
    repo.lock(
        &stale,
        "claude agent agent-x (pid 999999 start Sat Nov 21 09:47:42 2026)",
    );
    repo.branch_only("feat/branch-only");

    let mut running = Vec::new();
    let sleep = repo.merged_worktree("feat/sleep");
    running.push(Running::sleep_in(&sleep));
    let shell = repo.merged_worktree("feat/shell");
    running.push(Running::shell_in(&shell));
    let live = repo.merged_worktree("feat/live-lock");
    let agents_at_work::lock::ProcessStart::StartedAt(start) =
        agents_at_work::lock::process_start(std::process::id())
    else {
        panic!("the test reads its own start")
    };
    let at = time::OffsetDateTime::from_unix_timestamp(start).unwrap();
    let ctime = format!(
        "{} {} {:>2} {:02}:{:02}:{:02} {}",
        &at.weekday().to_string()[..3],
        &at.month().to_string()[..3],
        at.day(),
        at.hour(),
        at.minute(),
        at.second(),
        at.year()
    );
    repo.lock(
        &live,
        &format!(
            "claude agent agent-y (pid {} start {ctime})",
            std::process::id()
        ),
    );
    let env = repo.merged_worktree("feat/env");
    fs::write(env.join(".env.local"), "TOKEN=worktree").unwrap();
    let notes = repo.merged_worktree("feat/notes");
    fs::create_dir_all(notes.join("notes")).unwrap();
    fs::write(notes.join("notes").join("idea.md"), "mine").unwrap();
    let nested = repo.merged_worktree("feat/nested-git");
    git_in(&repo.dir, &["init", "-q", &arg(&nested.join("inner"))]);
    repo.merged_worktree_outside("feat/outside");
    plant_origin_ahead(&repo);
    repo.worktree("feat/squashed");
    repo.git(&["merge", "-q", "--squash", "feat/squashed"]);
    repo.git(&["commit", "-qm", "squash feat/squashed"]);
    repo.push();
    let dirty = repo.merged_worktree("feat/dirty");
    fs::write(dirty.join("draft.md"), "unsaved").unwrap();
    // Created at a merged commit and never moved: nothing of its own to lose or to list.
    let merged_head = repo.head_of("feat/dirty").unwrap();
    repo.git(&["branch", "review/never-moved", &merged_head]);
    Planted {
        repo,
        _running: running,
    }
}

impl Repo {
    fn merged_worktree_outside(&self, branch: &str) {
        let path = self.dir.join("elsewhere").join("outside");
        self.worktree_at(branch, &path);
        self.merge(branch);
    }
}

/// Merged at A, while origin's copy of the branch moved on to B.
fn plant_origin_ahead(repo: &Repo) {
    let path = repo.merged_worktree("feat/origin-ahead");
    let merged = git_in(&path, &["rev-parse", "HEAD"]);
    repo.commit_in(&path, "later.md");
    git_in(&path, &["push", "-q", "origin", "feat/origin-ahead"]);
    git_in(&path, &["reset", "-q", "--hard", &merged]);
    repo.git(&["fetch", "-q", "origin"]);
}

/// A branch whose origin copy is ahead stays kept only while the read of origin's refs answers:
/// when that read does not finish, nothing is judged, and nothing is removed.
#[cfg(unix)]
#[test]
fn a_read_of_origins_refs_that_never_ends_leaves_nothing_to_remove() {
    let repo = Repo::new("origin-read-hangs");
    plant_origin_ahead(&repo);
    assert!(Census::read(&repo.main, None, Some(Vec::new()), FetchState::Fetched).is_ok());

    let stand_ins = repo.dir.join("stand-ins");
    fs::create_dir_all(&stand_ins).unwrap();
    test_git_settings::git_that_never_finishes(&stand_ins, "refs/remotes/origin");
    let _installed =
        crate::test_git::stand_in::install(&stand_ins, std::time::Duration::from_secs(1));
    let census = Census::read(&repo.main, None, Some(Vec::new()), FetchState::Fetched);
    assert_eq!(census.err(), Some("unreadable"));
}

fn expected_rule_three() -> BTreeMap<String, Option<KeptReason>> {
    let files = |path: &str| KeptReason::Files {
        paths: vec![path.into()],
        more: 0,
    };
    let secret = |path: &str| KeptReason::Secret {
        paths: vec![path.into()],
        more: 0,
    };
    [
        ("branch:feat/stale-lock", None),
        ("branch:feat/branch-only", None),
        ("branch:feat/sleep", Some(KeptReason::Program)),
        ("branch:feat/shell", Some(KeptReason::Terminal)),
        ("branch:feat/live-lock", Some(KeptReason::LiveLock)),
        ("branch:feat/env", Some(secret(".env.local"))),
        ("branch:feat/notes", Some(files("notes"))),
        ("branch:feat/nested-git", Some(secret("inner/.git"))),
        ("branch:feat/outside", None),
        ("branch:feat/origin-ahead", Some(KeptReason::OriginAhead)),
        (
            "branch:feat/squashed",
            Some(KeptReason::InBaseAsOtherCommits),
        ),
        ("branch:feat/dirty", Some(KeptReason::Uncommitted)),
        ("listed:0", Some(KeptReason::Main)),
    ]
    .into_iter()
    .map(|(key, reason)| (key.to_string(), reason))
    .collect()
}

#[test]
fn rule_three_keeps_each_planted_item_with_its_reason() {
    let planted = plant_rule_three();
    let repo = &planted.repo;
    let plan = plan::plan(&repo.main, &census(repo), fetched());
    assert_eq!(verdicts(&plan), expected_rule_three());
    assert_eq!(ROW_KEYS.len() + 1, expected_rule_three().len());
}

#[test]
fn dropping_any_guard_lets_its_planted_item_go_or_changes_its_reason() {
    let planted = plant_rule_three();
    let repo = &planted.repo;
    let expected = expected_rule_three();
    for (guard, keys) in [
        (Guard::InBase, &["branch:feat/squashed"][..]),
        (Guard::Lock, &["branch:feat/live-lock"][..]),
        (
            Guard::Holders,
            &["branch:feat/sleep", "branch:feat/shell"][..],
        ),
        (Guard::Uncommitted, &["branch:feat/dirty"][..]),
        (
            Guard::Secret,
            &["branch:feat/env", "branch:feat/nested-git"][..],
        ),
        (Guard::Files, &["branch:feat/notes"][..]),
        (Guard::OriginAhead, &["branch:feat/origin-ahead"][..]),
    ] {
        let plan = plan::plan(&repo.main, &census(repo).without(guard), fetched());
        let now = verdicts(&plan);
        for key in keys {
            assert_ne!(
                now.get(*key),
                expected.get(*key),
                "{guard:?} is what keeps {key}"
            );
        }
    }
    let plan = plan::plan(&repo.main, &census(repo).without(Guard::Moved), fetched());
    assert!(
        verdicts(&plan).contains_key("branch:review/never-moved"),
        "the moved check is what leaves a never-moved branch unlisted"
    );
}

/// As a tool that encrypts files in Git leaves it, with letters shifted instead. Put back would
/// have to write the file, which Atlas refuses, so the worktree is not offered for removal.
#[test]
fn a_worktree_with_a_file_only_the_repository_filters_stays_edited_or_not() {
    let repo = Repo::new("filtered");
    repo.git(&["config", "filter.shift.clean", "tr a-z b-za"]);
    repo.git(&["config", "filter.shift.smudge", "tr b-za a-z"]);
    let other = repo.merged_worktree("feat/before");
    fs::write(repo.main.join(".gitattributes"), "*.secret filter=shift\n").unwrap();
    repo.git(&["add", ".gitattributes"]);
    repo.commit_in(&repo.main, "plan.secret");
    repo.push();
    let path = repo.merged_worktree("feat/filtered");
    let kept = Some(KeptReason::Filtered {
        paths: vec!["plan.secret".into()],
        more: 0,
    });
    // The commit of `feat/before` has other attributes than the index, and a Git before 2.40 cannot be
    // asked for those: its worktree stays.
    let answers_for_a_commit = git_calls::runner::git_version_numbers().unwrap() >= (2, 40);
    let before = (!answers_for_a_commit).then_some(KeptReason::GitStopped);
    for text in ["plan.secret", "edited"] {
        fs::write(path.join("plan.secret"), text).unwrap();
        let plan = plan::plan(&repo.main, &census(&repo), fetched());
        let now = verdicts(&plan);
        assert_eq!(now.get("branch:feat/filtered"), Some(&kept), "{now:?}");
        assert_eq!(now.get("branch:feat/before"), Some(&before), "{now:?}");
    }
    assert!(other.exists());
}

/// Removing the worktree, or putting it back, would have Git read settings nobody read for it. The
/// branch without a worktree needs neither.
#[test]
fn a_worktree_stays_while_the_repositorys_settings_hold_under_a_condition() {
    let repo = Repo::new("conditional");
    let path = repo.merged_worktree("feat/kept");
    repo.branch_only("feat/alone");
    let setting = "includeIf.gitdir:**/worktrees/**.path";
    repo.git(&["config", setting, "absent.cfg"]);
    let plan = plan::plan(&repo.main, &census(&repo), fetched());
    let now = verdicts(&plan);
    let kept = Some(KeptReason::Settings);
    assert_eq!(now.get("branch:feat/kept"), Some(&kept), "{now:?}");
    assert_eq!(now.get("branch:feat/alone"), Some(&None), "{now:?}");
    assert!(path.exists());
}

/// Git looks for changes in the worktree by that worktree's own settings.
#[test]
fn a_removed_worktree_starts_no_program_that_only_its_own_settings_name() {
    let repo = Repo::new("own-settings");
    fs::write(repo.main.join(".gitattributes"), "* filter=mark\n").unwrap();
    repo.git(&["add", ".gitattributes"]);
    repo.git(&["commit", "-qm", "attributes"]);
    repo.push();
    let path = repo.merged_worktree("feat/kept");
    let mark = repo.main.join(".git/ran");
    repo.git(&["config", "extensions.worktreeConfig", "true"]);
    let program = format!("touch '{}'; cat", arg(&mark).replace('\\', "/"));
    git_in(
        &path,
        &["config", "--worktree", "filter.mark.clean", &program],
    );
    let attributes = path.join(".gitattributes");
    fs::write(&attributes, "* filter=mark\n").unwrap();
    git_in(&path, &["status"]);
    assert!(mark.exists(), "a terminal starts it");
    fs::remove_file(&mark).unwrap();
    fs::write(&attributes, "* filter=mark\n").unwrap();

    let atlas = through_the_door::Atlas::over(&repo.dir.join("atlas"));
    assert_eq!(atlas.ends(&atlas.removal_of(&repo)), ["nothing"]);
    assert!(!path.exists());
    assert!(!mark.exists(), "the program ran");
}

#[test]
fn a_merge_on_origin_counts_only_after_a_fetch_and_a_failed_fetch_keeps_it() {
    let repo = Repo::new("fetch");
    let path = repo.worktree("feat/x");
    git_in(&path, &["push", "-q", "origin", "feat/x"]);
    // Another clone merges it on origin after this clone's last fetch.
    let other = repo.dir.join("other");
    git_in(
        &repo.dir,
        &["clone", "-q", &arg(&repo.origin), &arg(&other)],
    );
    git_in(&other, &["config", "user.email", "test@example.invalid"]);
    git_in(&other, &["config", "user.name", "atlas test"]);
    git_in(
        &other,
        &["merge", "-q", "--no-ff", "-m", "merge x", "origin/feat/x"],
    );
    git_in(&other, &["push", "-q", "origin", "main"]);

    repo.git(&[
        "remote",
        "set-url",
        "origin",
        &arg(&repo.dir.join("unreachable.git")),
    ]);
    let offline = fetch_and_plan(
        &Turns::shared_with_nobody(),
        &repo.main,
        live_holders(),
        Some(Vec::new()),
    )
    .unwrap();
    assert_eq!(offline.fetch.state, FetchState::Failed);
    assert!(offline.fetch.at.is_some(), "the last fetch time is named");
    assert_eq!(
        verdicts(&offline).get("branch:feat/x"),
        Some(&Some(KeptReason::NotSeenInBase))
    );

    let unasked = plan_without_fetch(&repo.main, live_holders(), Some(Vec::new())).unwrap();
    assert_eq!(unasked.fetch.state, FetchState::NotFetched);
    assert_eq!(unasked.fetch.at, offline.fetch.at);
    assert_eq!(verdicts(&unasked), verdicts(&offline));

    repo.git(&["remote", "set-url", "origin", &arg(&repo.origin)]);
    let online = fetch_and_plan(
        &Turns::shared_with_nobody(),
        &repo.main,
        live_holders(),
        Some(Vec::new()),
    )
    .unwrap();
    assert_eq!(online.fetch.state, FetchState::Fetched);
    assert_eq!(verdicts(&online).get("branch:feat/x"), Some(&None));
}

/// Git cannot compare two histories that do not meet, as an old Git cannot try the merges.
#[test]
fn a_branch_git_cannot_tell_of_stays_and_is_not_called_merged() {
    let repo = Repo::new("alone");
    let alone = repo.git(&["commit-tree", "HEAD^{tree}", "-m", "alone"]);
    repo.git(&["branch", "feat/alone", alone.trim()]);
    let plan = plan::plan(&repo.main, &census(&repo), fetched());
    assert_eq!(
        verdicts(&plan).get("branch:feat/alone"),
        Some(&Some(KeptReason::NotSeenInBase))
    );
}

/// The one way a stale origin offers more: nobody can tell without asking that a branch moved there.
#[test]
fn a_merged_branch_that_moved_on_origin_since_stays_once_origin_is_asked() {
    let repo = Repo::new("moved-on-origin");
    let path = repo.worktree("feat/x");
    git_in(&path, &["push", "-q", "origin", "feat/x"]);
    repo.merge("feat/x");
    let other = repo.dir.join("other");
    git_in(
        &repo.dir,
        &["clone", "-q", "-b", "feat/x", &arg(&repo.origin), "other"],
    );
    git_in(&other, &["config", "user.email", "test@example.invalid"]);
    git_in(&other, &["config", "user.name", "atlas test"]);
    repo.commit_in(&other, "later.md");
    git_in(&other, &["push", "-q", "origin", "feat/x"]);

    let of_x = |plan: &Plan| verdicts(plan).get("branch:feat/x").cloned().unwrap();
    let unasked = plan_without_fetch(&repo.main, live_holders(), Some(Vec::new())).unwrap();
    assert_eq!(of_x(&unasked), None);
    let asked = fetch_and_plan(
        &Turns::shared_with_nobody(),
        &repo.main,
        live_holders(),
        Some(Vec::new()),
    )
    .unwrap();
    assert_eq!(of_x(&asked), Some(KeptReason::OriginAhead));
}

#[test]
fn an_offer_never_fetches_beside_another_run_with_the_remote() {
    let repo = Repo::new("fetch-turn");
    repo.git(&["push", "-q", "origin", "HEAD:refs/heads/late"]);
    repo.git(&["update-ref", "-d", "refs/remotes/origin/late"]);
    let late = || {
        repo.git(&[
            "for-each-ref",
            "--format=%(refname)",
            "refs/remotes/origin/late",
        ])
    };
    let turns = Turns::waiting_at_most(std::time::Duration::from_millis(50));
    let config = act_door::Claim::file(&repo.main.join(".git/config"));
    let offer = || {
        std::thread::scope(|scope| {
            let offer = scope
                .spawn(|| fetch_and_plan(&turns, &repo.main, live_holders(), Some(Vec::new())));
            offer.join().unwrap().unwrap().fetch.state
        })
    };

    let held = turns.wait([config]).unwrap();
    assert_eq!((offer(), late()), (FetchState::Failed, String::new()));
    drop(held);
    let fetched = (FetchState::Fetched, "refs/remotes/origin/late".to_string());
    assert_eq!((offer(), late()), fetched);
}

#[test]
fn the_owners_census_keeps_every_idle_worktree_and_names_the_integration_branch() {
    let repo = Repo::new("owner");
    // Two branches that never moved, on main's first-parent line.
    repo.git(&["branch", "wlsdks/main"]);
    repo.git(&["branch", "worktree-agent-a6d2"]);
    let integration = repo.worktree("integration/lens");
    let mut slices = Vec::new();
    for index in 0..11 {
        let branch = format!("feat/lens-{index}");
        slices.push(repo.worktree(&branch));
        git_in(
            &integration,
            &["merge", "-q", "--no-ff", "-m", "slice", &branch],
        );
    }
    fs::write(integration.join("draft.md"), "unsaved").unwrap();
    let posts = repo.worktree("docs/lens-posts");
    fs::write(posts.join("draft.md"), "unsaved").unwrap();

    let plan = plan::plan(&repo.main, &census(&repo), fetched());
    assert!(plan.remove.is_empty(), "{:?}", plan.remove);
    let found = verdicts(&plan);
    for index in 0..11 {
        assert_eq!(
            found.get(&format!("branch:feat/lens-{index}")),
            Some(&Some(KeptReason::InOther {
                branch: "integration/lens".into()
            }))
        );
    }
    assert_eq!(
        found.get("branch:integration/lens"),
        Some(&Some(KeptReason::NotSeenInBase))
    );
    assert_eq!(
        found.get("branch:docs/lens-posts"),
        Some(&Some(KeptReason::NotSeenInBase))
    );
    assert!(
        !found.contains_key("branch:wlsdks/main")
            && !found.contains_key("branch:worktree-agent-a6d2")
    );
    assert!(
        !found.contains_key("branch:main"),
        "the base is never listed"
    );
    assert_eq!(found.len(), 14, "and the main checkout");
}

#[test]
fn every_worktree_git_lists_has_an_answer() {
    let repo = Repo::new("every-worktree");
    let fresh = repo.dir.join("fresh");
    let started = repo.dir.join("started");
    let detached = repo.dir.join("detached");
    let second = repo.dir.join("second-main");
    let add = |rest: &[&str]| {
        repo.git(&[&["worktree", "add", "-q"], rest].concat());
    };
    add(&["-b", "fix/fresh", fresh.to_str().unwrap()]);
    add(&["-b", "fix/started", started.to_str().unwrap()]);
    add(&["--detach", detached.to_str().unwrap()]);
    add(&["--force", second.to_str().unwrap(), "main"]);
    fs::write(started.join("draft.md"), "unsaved").unwrap();
    let gone = repo.merged_worktree("feat/gone");
    fs::remove_dir_all(&gone).unwrap();

    let plan = plan::plan(&repo.main, &census(&repo), fetched());
    assert!(plan.remove.is_empty(), "{:?}", plan.remove);
    let kept: BTreeMap<String, KeptReason> = plan
        .kept
        .iter()
        .filter_map(|(item, reason)| {
            let path = &item.worktree.as_ref()?.path;
            let name = path.file_name()?.to_string_lossy().into_owned();
            Some((name, reason.clone()))
        })
        .collect();
    let name_of = |path: &Path| path.file_name().unwrap().to_string_lossy().into_owned();
    assert_eq!(
        kept,
        BTreeMap::from([
            (name_of(&repo.main), KeptReason::Main),
            (name_of(&fresh), KeptReason::NoWork),
            (name_of(&started), KeptReason::Uncommitted),
            (name_of(&detached), KeptReason::NoWork),
            (name_of(&second), KeptReason::Base),
            (name_of(&gone), KeptReason::FolderGone),
        ])
    );
}

#[test]
fn holders_are_agents_shells_or_programs_and_never_atlas_itself() {
    let fact = |pid, parent, name: &str, tool, folder: Option<&str>| ProcessFacts {
        pid,
        parent,
        started_at: None,
        tool,
        folder: folder.map(PathBuf::from),
        name: name.into(),
    };
    let own = std::process::id();
    let facts = vec![
        fact(10, 1, "claude", Some(AgentTool::ClaudeCode), None),
        fact(11, 10, "node", None, Some("/w/agent")),
        fact(20, 1, "-zsh", None, Some("/w/shell")),
        fact(30, 1, "node", None, Some("/w/dev")),
        fact(own, 1, "atlas", None, Some("/w/atlas")),
        fact(50, own, "git", None, Some("/w/read")),
    ];
    let kinds: Vec<(String, HolderKind)> = holders_of(&facts)
        .into_iter()
        .map(|holder| (holder.folder.to_string_lossy().into_owned(), holder.kind))
        .collect();
    assert_eq!(
        kinds,
        vec![
            ("/w/agent".to_string(), HolderKind::Agent),
            ("/w/shell".to_string(), HolderKind::Terminal),
            ("/w/dev".to_string(), HolderKind::Program),
        ]
    );
}
