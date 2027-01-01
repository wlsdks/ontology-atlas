use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use atlas_contract::{Budget, Halt};

#[cfg(unix)]
use crate::test_git::PlantedPipe;

use super::Unread;
use super::remote::host_and_slug;
use super::{
    Base, KnownHeads, Listing, Standing, WorktreeRow, ZeroAheadEvidence, list_repository,
    measure_heads, parse_porcelain, read_repository, standing_of,
};
#[cfg(unix)]
use super::{RepositoryRead, known_heads::WORKERS};
use crate::work_status::fingerprint::admin_fingerprint;
use agents_at_work::agent_processes::{AgentProcess, TerminalProgram, credit_to_agents, table_of};
use agents_at_work::agent_roll::{Agents, Left, Program};
use agents_at_work::lock::{
    LockState, LockTool, ProcessStart, judge_lock, parse_lock_reason, process_start,
};
use machine_facts::{AgentTool, ProcessFacts};
#[cfg(any(target_os = "macos", target_os = "linux"))]
use machine_facts::{Known, MachineFacts};

/// Git cannot take a Windows verbatim path (`\\?\C:\...`) as an argument, and the canonical
/// fixture root is one there.
fn git_arg(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    text.strip_prefix(r"\\?\")
        .map(str::to_owned)
        .unwrap_or(text)
}

fn at_work(at_work: Vec<AgentProcess>) -> Agents {
    Agents {
        at_work,
        left: vec![],
    }
}

fn unhurried() -> Budget {
    Budget::of(Duration::from_mins(1))
}

struct Repo {
    dir: crate::test_folder::TestFolder,
    main: PathBuf,
}

impl Repo {
    fn new(name: &str) -> Self {
        let dir = crate::test_folder::TestFolder::canonical(&format!("work-status-{name}"));
        let main = dir.join("main");
        let repo = Self { dir, main };
        test_git_settings::ready("", &repo.main, |main| {
            test_git_settings::repository(main, &test_git_settings::TESTER);
            repo.commit(main, "one.md");
        });
        repo
    }

    #[expect(
        clippy::unused_self,
        reason = "a step of the fixture, called on it like the others"
    )]
    fn git(&self, cwd: &Path, args: &[&str]) -> String {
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

    fn commit(&self, cwd: &Path, file: &str) {
        fs::write(cwd.join(file), file).unwrap();
        self.git(cwd, &["add", file]);
        self.git(cwd, &["commit", "-qm", file]);
    }

    /// Nested inside the main checkout, as agent worktrees are.
    fn worktree(&self, branch: &str) -> PathBuf {
        let path = self.main.join("worktrees").join(branch.replace('/', "-"));
        let target = git_arg(&path);
        self.git(
            &self.main,
            &["worktree", "add", "-q", "-b", branch, &target],
        );
        path
    }

    fn lock(&self, path: &Path, reason: &str) {
        let target = git_arg(path);
        self.git(
            &self.main,
            &["worktree", "lock", "--reason", reason, &target],
        );
    }

    fn rows(&self) -> Vec<WorktreeRow> {
        read_repository(&self.main, &Agents::default(), &unhurried())
            .expect("repository reads")
            .rows
    }
}

fn row<'a>(rows: &'a [WorktreeRow], branch: &str) -> &'a WorktreeRow {
    rows.iter()
        .find(|row| row.branch.as_deref() == Some(branch))
        .unwrap_or_else(|| panic!("no row for {branch}"))
}

#[test]
fn a_worktree_in_a_folder_called_main_has_a_row_of_its_own() {
    let repo = Repo::new("called-main");
    let to = repo.main.join("worktrees").join("main");
    let target = git_arg(&to);
    repo.git(
        &repo.main,
        &["worktree", "add", "-q", "-b", "topic", &target],
    );
    repo.lock(&to, "kept");
    let rows = repo.rows();
    assert_eq!(rows[0].id, "main");
    let topic = row(&rows, "topic");
    assert_eq!(topic.id, "main/");
    assert!(topic.lock.as_ref().unwrap().locked_at.is_some());
}

fn ctime_utc(epoch: i64) -> String {
    // `%a %b %e %H:%M:%S %Y`, the day padded with a space.
    let at = time::OffsetDateTime::from_unix_timestamp(epoch).unwrap();
    format!(
        "{} {} {:>2} {:02}:{:02}:{:02} {}",
        &at.weekday().to_string()[..3],
        &at.month().to_string()[..3],
        at.day(),
        at.hour(),
        at.minute(),
        at.second(),
        at.year()
    )
}

fn own_start() -> i64 {
    match process_start(std::process::id()) {
        ProcessStart::StartedAt(started) => started,
        _ => panic!("the test process must be able to read its own start time"),
    }
}

#[test]
fn only_a_head_merged_off_the_first_parent_line_is_merged() {
    let repo = Repo::new("standing");
    let zero = repo.worktree("feat/zero-commit");
    let merged = repo.worktree("feat/merged");
    repo.commit(&merged, "merged.md");
    repo.git(
        &repo.main,
        &["merge", "-q", "--no-ff", "-m", "merge", "feat/merged"],
    );
    let forwarded = repo.worktree("fix/fast-forwarded");
    repo.commit(&forwarded, "forwarded.md");
    repo.git(
        &repo.main,
        &["merge", "-q", "--ff-only", "fix/fast-forwarded"],
    );
    let ahead = repo.worktree("feat/ahead");
    repo.commit(&ahead, "ahead.md");
    let _ = zero;

    let rows = repo.rows();
    assert_eq!(rows.len(), 5);
    let main = rows.iter().find(|row| row.main_checkout).unwrap();
    assert_eq!(main.standing, Standing::Base);
    assert_eq!(row(&rows, "feat/merged").standing, Standing::Merged);
    assert_eq!(row(&rows, "feat/zero-commit").standing, Standing::NoCommits);
    assert_eq!(row(&rows, "fix/fast-forwarded").standing, Standing::Merged);
    assert_eq!(row(&rows, "feat/ahead").standing, Standing::Ahead);
    assert_eq!(row(&rows, "feat/ahead").ahead, Some(1));
    assert_eq!(
        row(&rows, "feat/ahead").last_commit_author.as_deref(),
        Some("atlas test")
    );
    let merged_rows = rows
        .iter()
        .filter(|row| row.standing == Standing::Merged)
        .count();
    assert_eq!(merged_rows, 2);
}

fn against(head: &str) -> Base<'_> {
    Base {
        branch: Some("main"),
        head: Some(head),
    }
}

#[test]
fn git_is_asked_only_about_a_head_or_a_base_that_moved() {
    let repo = Repo::new("known-heads");
    let still = repo.worktree("feat/still");
    let moved = repo.worktree("feat/moved");
    repo.commit(&still, "a.md");
    repo.commit(&moved, "b.md");
    let base = repo.git(&repo.main, &["rev-parse", "HEAD"]);
    let mut first = repo.rows();
    let (known, is_whole) = measure_heads(
        &repo.main,
        &mut first,
        against(&base),
        &KnownHeads::default(),
        &unhurried(),
    );
    assert!(is_whole);

    repo.commit(&moved, "c.md");
    let mut again = repo.rows();
    assert_eq!(row(&again, "feat/moved").ahead, Some(2));
    let no_repository = repo.dir.join("no-repository");
    fs::create_dir(&no_repository).unwrap();
    let mut measured_without_git = |base_head: &str| {
        for row in &mut again {
            (row.ahead, row.last_commit_at) = (None, None);
        }
        measure_heads(
            &no_repository,
            &mut again,
            against(base_head),
            &known,
            &unhurried(),
        );
        let facts = |branch| {
            let row = row(&again, branch);
            (row.ahead, row.last_commit_at.is_some())
        };
        (facts("feat/still"), facts("feat/moved"))
    };
    assert_eq!(
        measured_without_git(&base),
        ((Some(1), true), (None, false))
    );
    let another_base = "1".repeat(40);
    assert_eq!(
        measured_without_git(&another_base),
        ((None, true), (None, false))
    );
}

#[test]
fn a_listing_holds_until_git_or_a_folder_changes() {
    let repo = Repo::new("kept-listing");
    let worktree = repo.worktree("feat/kept");
    let listed = || list_repository(&repo.main, &unhurried()).expect("repository reads");
    let holds = |listing: &Listing| listing.holds(&repo.main, listing.read_at);

    let listing = listed();
    assert!(holds(&listing));
    assert!(!listing.holds(&worktree, listing.read_at));
    assert!(!listing.holds(&repo.main, listing.read_at + Duration::from_secs(60)));

    repo.commit(&worktree, "a.md");
    assert!(!holds(&listing));

    let listing = listed();
    repo.commit(&repo.main, "b.md");
    assert!(!holds(&listing));

    let listing = listed();
    repo.git(&repo.main, &["worktree", "lock", &git_arg(&worktree)]);
    assert!(!holds(&listing));

    let listing = listed();
    fs::remove_dir_all(&worktree).unwrap();
    assert!(!holds(&listing));
}

#[test]
fn a_branch_merged_between_two_reads_reads_as_merged() {
    let repo = Repo::new("merged-between");
    let branch = repo.worktree("feat/done");
    repo.commit(&branch, "a.md");
    assert_eq!(row(&repo.rows(), "feat/done").standing, Standing::Ahead);
    repo.git(
        &repo.main,
        &["merge", "-q", "--no-ff", "--no-edit", "feat/done"],
    );
    let merged = repo.rows();
    assert_eq!(row(&merged, "feat/done").ahead, Some(0));
    assert_eq!(row(&merged, "feat/done").standing, Standing::Merged);
}

#[test]
fn the_standing_rule_never_merges_the_base_and_keeps_zero_commits_apart() {
    let evidence = |on_first_parent, moved_since_created| ZeroAheadEvidence {
        on_first_parent,
        moved_since_created,
        is_made_there: false,
    };
    let forwarded = ZeroAheadEvidence {
        is_made_there: true,
        ..evidence(Some(true), true)
    };
    assert_eq!(standing_of(false, Some(0), forwarded), Standing::Merged);
    assert_eq!(standing_of(true, Some(0), forwarded), Standing::Base);
    let off_line_moved = evidence(Some(false), true);
    assert_eq!(standing_of(true, Some(0), off_line_moved), Standing::Base);
    assert_eq!(
        standing_of(false, Some(0), evidence(Some(true), true)),
        Standing::NoCommits
    );
    assert_eq!(
        standing_of(false, Some(0), off_line_moved),
        Standing::Merged
    );
    assert_eq!(
        standing_of(false, Some(0), evidence(Some(false), false)),
        Standing::NoCommits
    );
    assert_eq!(
        standing_of(false, Some(0), evidence(None, true)),
        Standing::Unknown
    );
    assert_eq!(standing_of(false, Some(3), off_line_moved), Standing::Ahead);
    assert_eq!(standing_of(false, None, off_line_moved), Standing::Unknown);
}

/// A pull moves a branch up to commits of the base that were made elsewhere.
#[test]
fn a_branch_that_only_followed_the_base_has_no_commits() {
    let repo = Repo::new("followed");
    let follows = repo.worktree("feat/follows");
    repo.commit(&repo.main, "later.md");
    repo.git(&follows, &["merge", "-q", "--ff-only", "main"]);
    let detached = repo.worktree("feat/detached");
    repo.git(&detached, &["switch", "-q", "--detach"]);
    repo.commit(&detached, "detached.md");
    let head = repo.git(&detached, &["rev-parse", "HEAD"]);
    repo.git(&repo.main, &["merge", "-q", "--ff-only", head.trim()]);

    let rows = repo.rows();
    assert_eq!(row(&rows, "feat/follows").standing, Standing::NoCommits);
    let detached = rows.iter().find(|row| row.branch.is_none()).unwrap();
    assert_eq!(detached.standing, Standing::Merged);
}

/// Work goes to the branch of the main checkout where neither a remote nor a usual name says otherwise.
#[test]
fn a_repository_with_a_base_of_its_own_name_and_no_remote_is_measured() {
    let repo = Repo::new("trunk");
    repo.git(&repo.main, &["branch", "-m", "trunk"]);
    let task = repo.worktree("feat/task");
    repo.commit(&task, "three.md");
    repo.commit(&task, "two.md");
    let base_of = |repo: &Repo| read_within(repo, Duration::from_secs(60)).base_branch;
    assert_eq!(base_of(&repo).as_deref(), Some("trunk"));
    let rows = repo.rows();
    assert_eq!(row(&rows, "feat/task").ahead, Some(2));
    assert_eq!(row(&rows, "feat/task").standing, Standing::Ahead);
    assert_eq!(row(&rows, "trunk").standing, Standing::Base);

    repo.git(&repo.main, &["switch", "-q", "--detach"]);
    assert_eq!(base_of(&repo), None);
    repo.git(&repo.main, &["switch", "-q", "trunk"]);
    repo.git(&repo.main, &["remote", "add", "origin", "nowhere"]);
    assert_eq!(base_of(&repo), None, "a remote may have another");
}

/// Every commit on this repository's main is a merge, so a branch created at a merged commit
/// sits off the first-parent line with nothing of its own; it never moved, so it is not merged.
#[test]
fn a_branch_that_never_moved_from_a_merged_commit_has_no_commits_rather_than_merged() {
    let repo = Repo::new("never-moved");
    let side = repo.worktree("feat/side");
    repo.commit(&side, "side.md");
    let side_head = repo.git(&side, &["rev-parse", "HEAD"]);
    repo.git(
        &repo.main,
        &["merge", "-q", "--no-ff", "-m", "merge", "feat/side"],
    );
    let created_there = repo.dir.join("main/worktrees/integration");
    let target = git_arg(&created_there);
    repo.git(
        &repo.main,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "integration",
            &target,
            &side_head,
        ],
    );

    let rows = repo.rows();
    assert_eq!(row(&rows, "feat/side").standing, Standing::Merged);
    assert_eq!(row(&rows, "integration").standing, Standing::NoCommits);
}

#[test]
fn a_planted_gitdir_that_leaves_the_folder_by_dot_dot_or_symlink_is_not_shown() {
    let repo = Repo::new("planted");
    let unrelated = repo.dir.join("unrelated");
    fs::create_dir_all(&unrelated).unwrap();
    fs::write(unrelated.join(".git"), "gitdir: /nowhere\n").unwrap();
    let admin = repo.main.join(".git/worktrees");
    let plant = |id: &str, gitdir: PathBuf| {
        let record = admin.join(id);
        fs::create_dir_all(&record).unwrap();
        fs::write(record.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(record.join("commondir"), "../..\n").unwrap();
        fs::write(record.join("gitdir"), format!("{}\n", git_arg(&gitdir))).unwrap();
    };
    plant("dotdot", repo.main.join("../unrelated/.git"));
    // Windows needs a privilege to create a directory symlink, so only Unix plants that one.
    #[cfg(unix)]
    {
        let link = repo.main.join("linked");
        std::os::unix::fs::symlink(&unrelated, &link).unwrap();
        plant("symlinked", link.join(".git"));
    }

    let rows = repo.rows();
    assert!(
        rows.iter()
            .all(|row| row.id != "dotdot" && row.id != "symlinked"),
        "{:?}",
        rows.iter().map(|row| &row.path).collect::<Vec<_>>()
    );
}

/// A reason read in local time would be hours off and read stale wherever the zone is not UTC.
#[test]
fn lock_times_are_utc_a_reused_pid_is_stale_and_an_unparsed_reason_is_held() {
    let repo = Repo::new("locks");
    let live = repo.worktree("feat/live");
    let reused = repo.worktree("feat/reused");
    let unparsed = repo.worktree("feat/unparsed");
    let pid = std::process::id();
    let started = own_start();
    repo.lock(
        &live,
        &format!(
            "claude agent agent-a1b2c3 (pid {pid} start {})",
            ctime_utc(started)
        ),
    );
    repo.lock(
        &reused,
        &format!(
            "claude agent agent-d4e5f6 (pid {pid} start {})",
            ctime_utc(started - 3_600)
        ),
    );
    repo.lock(&unparsed, "held by hand while rebasing");

    let rows = repo.rows();
    let live = row(&rows, "feat/live").lock.as_ref().unwrap();
    assert_eq!(live.state, LockState::Live);
    assert_eq!(live.tool, LockTool::ClaudeCode);
    assert_eq!(live.agent_id.as_deref(), Some("a1b2c3"));
    assert_eq!(live.pid, Some(pid));
    assert!(
        live.locked_at.is_some(),
        "the lock time comes from the locked file"
    );
    assert_eq!(
        row(&rows, "feat/reused").lock.as_ref().unwrap().state,
        LockState::Stale
    );
    assert_eq!(
        row(&rows, "feat/unparsed").lock.as_ref().unwrap().state,
        LockState::Unparsed
    );
    assert!(row(&rows, "main").lock.is_none());
}

#[test]
fn a_lock_whose_pid_has_ended_is_stale() {
    let reason = parse_lock_reason("claude agent agent-x (pid 42 start Sat Nov 21 09:47:42 2026)");
    assert_eq!(
        judge_lock(reason.as_ref(), |_| ProcessStart::Gone),
        LockState::Stale
    );
    assert_eq!(
        judge_lock(None, |_| ProcessStart::Gone),
        LockState::Unparsed
    );
}

#[test]
fn a_lock_reason_reads_its_pid_and_utc_start_with_a_space_padded_day() {
    let reason =
        parse_lock_reason("claude agent agent-a163e0c6 (pid 95607 start Sun Nov  1 09:47:42 2026)")
            .unwrap();
    assert_eq!(reason.pid, 95607);
    assert_eq!(reason.agent_id.as_deref(), Some("a163e0c6"));
    assert_eq!(
        reason.started_at,
        time::PrimitiveDateTime::new(
            time::Date::from_calendar_date(2026, time::Month::November, 1).unwrap(),
            time::Time::from_hms(9, 47, 42).unwrap()
        )
        .assume_utc()
        .unix_timestamp()
    );
    assert!(
        parse_lock_reason("claude agent agent-x (pid 0 start Sun Nov  1 09:47:42 2026)").is_none()
    );
    assert!(parse_lock_reason("claude agent agent-x (pid 7 start yesterday)").is_none());
}

#[test]
fn a_record_outside_the_chosen_folder_needs_its_worktree_to_point_back() {
    let repo = Repo::new("outside");
    let outside = repo.dir.join("outside");
    let target = git_arg(&outside);
    repo.git(
        &repo.main,
        &["worktree", "add", "-q", "-b", "feat/outside", &target],
    );
    assert!(
        repo.rows()
            .iter()
            .any(|row| row.branch.as_deref() == Some("feat/outside"))
    );

    fs::write(
        outside.join(".git"),
        "gitdir: /elsewhere/.git/worktrees/other\n",
    )
    .unwrap();
    assert!(
        repo.rows()
            .iter()
            .all(|row| row.branch.as_deref() != Some("feat/outside"))
    );
}

#[test]
fn a_repository_says_whether_it_has_a_remote_whatever_its_name() {
    let read = |repo: &Repo| {
        read_repository(&repo.main, &Agents::default(), &unhurried()).expect("repository reads")
    };
    let alone = Repo::new("no-remote");
    assert_eq!(read(&alone).has_remote, Some(false));
    let other = Repo::new("other-remote");
    other.git(&other.main, &["remote", "add", "backup", "/srv/backup.git"]);
    assert_eq!(read(&other).has_remote, Some(true));
    assert_eq!(read(&other).host, None);
    let url = "https://github.com/owner/name.git";
    other.git(&other.main, &["remote", "add", "origin", url]);
    let named = read(&other);
    assert_eq!(named.host.as_deref(), Some("github.com"));
    assert_eq!(named.repository, "owner/name");
}

#[test]
fn a_missing_folder_keeps_its_row() {
    let repo = Repo::new("missing");
    let gone = repo.worktree("feat/gone");
    fs::remove_dir_all(&gone).unwrap();
    let rows = repo.rows();
    assert!(row(&rows, "feat/gone").missing);
}

#[test]
fn porcelain_records_keep_lock_reasons_with_spaces() {
    let text = "worktree /r\0HEAD abc\0branch refs/heads/main\0\0worktree /r/w\0HEAD def\0detached\0locked claude agent agent-1 (pid 2 start x)\0\0";
    let entries = parse_porcelain(text);
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0].branch.as_deref(), Some("main"));
    assert_eq!(entries[1].branch, None);
    assert_eq!(
        entries[1].locked.as_deref(),
        Some("claude agent agent-1 (pid 2 start x)")
    );
}

#[test]
fn the_remote_host_never_carries_user_information() {
    assert_eq!(
        host_and_slug("https://user:token@github.com/wlsdks/ontology-atlas.git"),
        (
            Some("github.com".into()),
            Some("wlsdks/ontology-atlas".into())
        )
    );
    assert_eq!(
        host_and_slug("git@github.com:owner/name.git"),
        (Some("github.com".into()), Some("owner/name".into()))
    );
    assert_eq!(host_and_slug("/srv/origin.git"), (None, None));
    assert_eq!(host_and_slug("C:/repos/origin.git"), (None, None));
    assert_eq!(host_and_slug(r"D:\repos\origin.git"), (None, None));
    assert_eq!(host_and_slug("https://host.example/../../user").1, None);
}

/// Every worktree `git worktree list` reports has its row: twelve linked ones made here, one locked
/// and one whose folder is gone. A repository of its own, so another session adding or removing a
/// worktree of this one cannot change the count between the listing and the read.
#[test]
fn every_worktree_the_listing_reports_has_a_row() {
    let repo = Repo::new("listing");
    let made: Vec<PathBuf> = (0..12)
        .map(|index| repo.worktree(&format!("feat/w{index}")))
        .collect();
    repo.lock(&made[0], "held by a session");
    fs::remove_dir_all(&made[1]).unwrap();
    let listing = repo.git(&repo.main, &["worktree", "list", "--porcelain", "-z"]);
    let expected = parse_porcelain(&listing).len();
    assert_eq!(
        expected, 13,
        "the main checkout and twelve linked worktrees"
    );

    let started = std::time::Instant::now();
    let read =
        read_repository(&repo.main, &Agents::default(), &unhurried()).expect("repository reads");
    let elapsed = started.elapsed();
    assert_eq!(read.rows.len(), expected);
    for index in 0..12 {
        row(&read.rows, &format!("feat/w{index}"));
    }
    // Measured on this repository: 34 worktrees in 0.7 s at load 50 (2026-11-21).
    assert!(elapsed < std::time::Duration::from_secs(10), "{elapsed:?}");
}

#[test]
fn a_command_is_credited_to_the_agent_session_above_it() {
    let fact = |pid, parent, tool, folder: Option<&str>| ProcessFacts {
        pid,
        parent,
        started_at: Some(i64::from(pid)),
        tool,
        folder: folder.map(PathBuf::from),
        name: String::new(),
    };
    let credited = credit_to_agents(&table_of([
        fact(1, 0, None, Some("/")),
        fact(2, 1, None, None),
        fact(10, 2, Some(AgentTool::Codex), Some("/repo")),
        fact(11, 10, None, Some("/repo/wt/a")),
        fact(12, 11, None, Some("/repo/wt/a/src")),
        fact(13, 11, None, Some("/repo/wt/a")),
        fact(20, 1, None, Some("/repo/wt/b")),
        fact(30, 99, None, Some("/repo/wt/c")),
        fact(40, 2, Some(AgentTool::ClaudeCode), None),
        fact(41, 40, Some(AgentTool::ClaudeCode), Some("/repo/wt/d")),
        // The Codex app's server: launched by the system, idle in the repository root.
        fact(60, 1, Some(AgentTool::Codex), Some("/repo")),
        fact(61, 60, Some(AgentTool::Codex), Some("/repo")),
        fact(62, 61, None, Some("/repo/wt/f")),
    ]));
    let seen: Vec<(u32, &str)> = credited
        .iter()
        .map(|p| (p.pid, p.folder.to_str().unwrap()))
        .collect();
    assert_eq!(
        seen,
        vec![
            (10, "/repo"),
            (10, "/repo/wt/a"),
            (10, "/repo/wt/a/src"),
            (40, "/repo/wt/d"),
            (60, "/repo/wt/f")
        ]
    );
    assert!(
        credited[..3]
            .iter()
            .all(|p| p.tool == AgentTool::Codex && p.started_at == Some(10))
    );
}

#[test]
fn an_agent_program_belongs_to_the_deepest_worktree_holding_its_folder() {
    let repo = Repo::new("process-place");
    let nested = repo.worktree("feat/nested");
    let inner = nested.join("src");
    fs::create_dir_all(&inner).unwrap();
    let outside = repo.dir.join("elsewhere");
    fs::create_dir_all(&outside).unwrap();
    let process = |pid, folder: &Path| AgentProcess {
        pid,
        tool: AgentTool::Codex,
        started_at: Some(1),
        folder: folder.to_path_buf(),
        stands_here: true,
        terminal: None,
    };
    let read = read_repository(
        &repo.main,
        &at_work(vec![
            process(7, &inner),
            process(8, &repo.main),
            process(9, &outside),
        ]),
        &unhurried(),
    )
    .expect("repository reads");
    let pids = |row: &WorktreeRow| {
        row.agent_processes
            .iter()
            .map(|p| p.pid)
            .collect::<Vec<_>>()
    };
    assert_eq!(pids(row(&read.rows, "feat/nested")), vec![7]);
    let main = read.rows.iter().find(|row| row.main_checkout).unwrap();
    assert_eq!(pids(main), vec![8]);
}

/// A lead agent looks into its workers' folders all day; only its own folder says where it stands.
#[test]
fn a_command_in_a_worktree_does_not_say_its_agent_stands_there() {
    let repo = Repo::new("process-visit");
    let task = repo.worktree("feat/task");
    let inner = task.join("src");
    fs::create_dir_all(&inner).unwrap();
    let process = |pid, parent, tool, folder: &Path| ProcessFacts {
        pid,
        parent,
        started_at: Some(i64::from(pid)),
        tool,
        folder: Some(folder.to_path_buf()),
        name: "program".into(),
    };
    let claude = Some(AgentTool::ClaudeCode);
    let table = table_of(vec![
        process(20, 2, claude, &repo.main),
        process(21, 20, None, &task),
        process(30, 2, claude, &inner),
        process(31, 30, None, &task),
    ]);
    let at_work = at_work(credit_to_agents(&table));
    let read = read_repository(&repo.main, &at_work, &unhurried()).expect("repository reads");
    let standing = |row: &WorktreeRow| {
        let agents = row.agent_processes.iter();
        agents
            .map(|agent| (agent.pid, agent.stands_here))
            .collect::<Vec<_>>()
    };
    let main = read.rows.iter().find(|row| row.main_checkout).unwrap();
    assert_eq!(standing(main), [(20, true)]);
    assert_eq!(
        standing(row(&read.rows, "feat/task")),
        [(20, false), (30, true)]
    );
}

/// A small program named `codex` stands in for the real program: the kernel names a process
/// after its executable, so this is the same evidence a Codex session gives.
#[cfg(any(target_os = "macos", target_os = "linux"))]
#[test]
fn a_running_program_named_codex_is_found_in_its_worktree() {
    let repo = Repo::new("process-live");
    let held = repo.worktree("feat/codex-held");
    let bin = repo.dir.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let codex = bin.join("codex");
    crate::test_program::place_program(&codex);
    let mut child = Command::new(&codex)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .current_dir(&held)
        .spawn()
        .expect("the stand-in starts");
    let runtime = tauri::async_runtime::handle();
    let machine = MachineFacts::of_this_computer(runtime.inner(), |_, _| None);
    let table = tauri::async_runtime::block_on(machine.processes(unhurried().left().unwrap()));
    let _ = child.kill();
    let _ = child.wait();
    let Known::Yes(table) = table else {
        panic!("this computer tells its processes");
    };
    let read = read_repository(&repo.main, &at_work(credit_to_agents(&table)), &unhurried())
        .expect("repository reads");
    let codex_row = row(&read.rows, "feat/codex-held");
    assert!(
        codex_row
            .agent_processes
            .iter()
            .any(|p| p.tool == super::AgentTool::Codex
                && p.started_at.is_some()
                && p.terminal == Some(TerminalProgram::Atlas)),
        "{:?}",
        codex_row.agent_processes
    );
}

#[test]
fn an_agent_that_left_is_told_once_in_each_worktree_it_worked_in() {
    let repo = Repo::new("process-left");
    let nested = repo.worktree("feat/left");
    let left = |folder: PathBuf, last_here_ms| Left {
        agent: AgentProcess {
            pid: 7,
            tool: AgentTool::ClaudeCode,
            started_at: Some(1),
            folder,
            stands_here: true,
            terminal: Some(TerminalProgram::Atlas),
        },
        last_here_ms,
        program: Program::Ended,
    };
    let outside = Agents {
        at_work: vec![],
        left: vec![
            left(nested.join("src"), 30),
            left(repo.main.clone(), 20),
            left(nested, 10),
        ],
    };
    let read = read_repository(&repo.main, &outside, &unhurried()).expect("repository reads");
    let told = |row: &WorktreeRow| serde_json::to_value(row).unwrap()["leftAgents"].clone();
    let one = |last_here_ms| {
        serde_json::json!([{
            "pid": 7, "tool": "claudeCode", "startedAt": 1, "lastHereMs": last_here_ms,
            "program": "ended", "terminal": "atlas",
        }])
    };
    assert_eq!(told(row(&read.rows, "feat/left")), one(30));
    let main = read.rows.iter().find(|row| row.main_checkout).unwrap();
    assert_eq!(told(main), one(20));
}

#[test]
fn the_fingerprint_moves_when_an_agent_leaves_and_again_when_its_program_ends() {
    let repo = Repo::new("process-left-digest");
    let codex = AgentProcess {
        pid: 7,
        tool: AgentTool::Codex,
        started_at: Some(1),
        folder: repo.main.clone(),
        stands_here: true,
        terminal: None,
    };
    let digest = |agents: &Agents| admin_fingerprint(&repo.main, agents).expect("a digest");
    let left = |program| {
        digest(&Agents {
            at_work: vec![],
            left: vec![Left {
                agent: codex.clone(),
                last_here_ms: 10,
                program,
            }],
        })
    };
    let working = digest(&at_work(vec![codex.clone()]));
    let running = left(Program::Running);
    assert_eq!(running, left(Program::Running));
    let ended = left(Program::Ended);
    assert!(working != running && running != ended && working != ended);
}

#[test]
fn the_fingerprint_moves_with_a_commit_where_git_keeps_its_references_in_a_reftable() {
    let repo = Repo::new("reftable-digest");
    // A Git before 2.46 does not know the word.
    let migrated = Command::new("git")
        .args(["refs", "migrate", "--ref-format=reftable"])
        .current_dir(&repo.main)
        .output()
        .unwrap();
    if !migrated.status.success() {
        return;
    }
    let topic = repo.worktree("feat/topic");
    // On a branch the commit moves the shared table as well, and the worktree's own proves nothing.
    repo.git(&topic, &["checkout", "-q", "--detach"]);
    let digest = || admin_fingerprint(&repo.main, &Agents::default()).expect("a digest");
    for checkout in [&repo.main, &topic] {
        let before = digest();
        assert_eq!(digest(), before);
        repo.commit(checkout, "two.md");
        assert_ne!(digest(), before, "{}", checkout.display());
    }
}

#[test]
fn work_in_a_removed_nested_worktree_never_falls_to_the_main_checkout() {
    let repo = Repo::new("process-removed");
    let gone = repo.worktree("feat/gone");
    let inside = gone.join("src");
    fs::remove_dir_all(&gone).unwrap();
    let read = read_repository(
        &repo.main,
        &at_work(vec![AgentProcess {
            pid: 5,
            tool: AgentTool::Codex,
            started_at: Some(1),
            folder: inside,
            stands_here: true,
            terminal: None,
        }]),
        &unhurried(),
    )
    .expect("repository reads");
    assert!(read.rows.iter().all(|row| row.agent_processes.is_empty()));
}

#[test]
fn a_repository_git_refuses_is_not_called_a_folder_without_one() {
    let repo = Repo::new("refused");
    let plain = repo.dir.join("plain");
    fs::create_dir_all(&plain).unwrap();
    let status = |folder: &Path| read_repository(folder, &Agents::default(), &unhurried()).err();
    assert_eq!(status(&repo.main), None);
    assert_eq!(status(&plain), Some(Halt::Refused(Unread::NotRepository)));
    let inner = repo.main.join("inner");
    fs::create_dir_all(&inner).unwrap();
    fs::write(repo.main.join(".git/config"), "[core\n").unwrap();
    assert_eq!(status(&repo.main), Some(Halt::Refused(Unread::GitRefused)));
    assert_eq!(status(&inner), Some(Halt::Refused(Unread::GitRefused)));
}

#[cfg(unix)]
fn read_within(repo: &Repo, limit: Duration) -> RepositoryRead {
    read_repository(&repo.main, &Agents::default(), &Budget::of(limit))
        .expect("the rest of the board is answered in time")
}

/// The board without the head Git cannot read, and the next ask reads that one alone.
#[cfg(unix)]
#[test]
fn a_head_git_cannot_read_costs_its_own_row_and_the_next_read_asks_only_about_it() {
    let repo = Repo::new("planted-head");
    let [stuck, other] = ["feat/stuck", "feat/other"].map(|branch| {
        let path = repo.worktree(branch);
        repo.commit(&path, &branch.replace('/', "-"));
        repo.git(&path, &["rev-parse", "HEAD"])
    });
    let pipe = PlantedPipe::over(&repo.main, &stuck);
    let read = read_within(&repo, Duration::from_secs(3));
    assert!(!read.is_whole);
    let rows = read.rows;
    assert_eq!(row(&rows, "feat/stuck").standing, Standing::Unknown);
    assert_eq!(row(&rows, "feat/other").ahead, Some(1));
    assert!(row(&rows, "feat/other").last_commit_at.is_some());

    let started = std::time::Instant::now();
    let again = read_within(&repo, Duration::from_secs(3));
    assert!(!again.is_whole);
    assert!(
        started.elapsed() < Duration::from_secs(1),
        "nothing changed, and Git ran for the stuck head again"
    );

    pipe.lift();
    repo.git(&repo.main, &["config", "atlas.moved", "lifted"]);
    let _answered_before = PlantedPipe::over(&repo.main, &other);
    let read = read_within(&repo, Duration::from_secs(3));
    assert!(read.is_whole);
    let rows = read.rows;
    assert_eq!(
        row(&rows, "feat/stuck").ahead,
        Some(1),
        "it was not asked again"
    );
    assert_eq!(
        row(&rows, "feat/other").ahead,
        Some(1),
        "what Git answered was lost"
    );
}

/// More heads than Git runs at once wait for ever: the ones behind them have their turn next time.
#[cfg(unix)]
#[test]
fn heads_git_cannot_read_go_last_in_the_next_read() {
    let repo = Repo::new("many-planted");
    let heads: Vec<String> = (0..=WORKERS)
        .map(|index| {
            let path = repo.worktree(&format!("feat/{index}"));
            repo.commit(&path, &format!("{index}.md"));
            repo.git(&path, &["rev-parse", "HEAD"])
        })
        .collect();
    let (last, stuck) = heads.split_last().unwrap();
    for head in stuck {
        let _pipe = PlantedPipe::over(&repo.main, head);
    }
    let last_row = |rows: Vec<WorktreeRow>| {
        let found = rows.into_iter().find(|row| row.head.as_ref() == Some(last));
        found.expect("its row").ahead
    };
    let behind_them = last_row(read_within(&repo, Duration::from_secs(2)).rows);
    assert_eq!(
        behind_them, None,
        "every turn was held, or this proves nothing"
    );
    repo.git(&repo.main, &["config", "atlas.moved", "again"]);
    assert_eq!(
        last_row(read_within(&repo, Duration::from_secs(2)).rows),
        Some(1)
    );
}

/// Naming the base asks Git some six things. A Git of most of a second each names it still.
#[cfg(unix)]
#[test]
fn a_slow_git_still_names_the_base() {
    let repo = Repo::new("slow");
    let ahead = repo.worktree("feat/ahead");
    repo.commit(&ahead, "a.md");
    let stand_ins = repo.dir.join("stand-ins");
    fs::create_dir_all(&stand_ins).unwrap();
    test_git_settings::git_that_waits(&stand_ins, "--verify", "2");
    let _installed = crate::test_git::stand_in::install(&stand_ins, Duration::from_secs(30));
    let read = read_within(&repo, Duration::from_secs(30));
    assert_eq!(read.base_branch.as_deref(), Some("main"));
    assert_eq!(row(&read.rows, "feat/ahead").ahead, Some(1));
}

/// Each step the listing can do without, on the thread that asks: its rows are unknown for this
/// answer alone.
#[cfg(unix)]
#[test]
fn a_late_base_leaves_rows_unknown_and_the_counts_git_gave_kept() {
    let repo = Repo::new("late");
    let ahead = repo.worktree("feat/ahead");
    repo.commit(&ahead, "a.md");
    let head = repo.git(&ahead, &["rev-parse", "HEAD"]);
    repo.worktree("feat/fresh");
    assert_eq!(row(&repo.rows(), "feat/ahead").ahead, Some(1));

    let stand_ins = repo.dir.join("stand-ins");
    fs::create_dir_all(&stand_ins).unwrap();
    let budget = Duration::from_secs(2);
    let without = |hung_on: &str| {
        repo.git(&repo.main, &["config", "atlas.moved", hung_on]);
        test_git_settings::git_that_never_finishes(&stand_ins, hung_on);
        let _installed = crate::test_git::stand_in::install(&stand_ins, budget);
        read_repository(&repo.main, &Agents::default(), &Budget::of(budget))
    };
    let no_base = without("refs/heads/main").expect("the rows are answered");
    assert_eq!(no_base.base_branch, None);
    assert!(!no_base.is_whole);
    assert_eq!(row(&no_base.rows, "feat/ahead").standing, Standing::Unknown);
    assert!(row(&no_base.rows, "feat/ahead").last_commit_at.is_some());

    let no_line = without("--first-parent").expect("the rows are answered");
    assert!(!no_line.is_whole);
    assert_eq!(row(&no_line.rows, "feat/ahead").standing, Standing::Ahead);
    assert_eq!(row(&no_line.rows, "feat/fresh").standing, Standing::Unknown);

    assert_eq!(without("list").err(), Some(Halt::Late));

    let _counted_before = PlantedPipe::over(&repo.main, &head);
    let read = read_within(&repo, Duration::from_secs(3));
    assert!(read.is_whole);
    let rows = read.rows;
    assert_eq!(row(&rows, "feat/ahead").standing, Standing::Ahead);
    assert_eq!(row(&rows, "feat/fresh").standing, Standing::NoCommits);
}

mod terminal {
    use std::path::PathBuf;

    use agents_at_work::agent_processes::{TerminalProgram, credit_to_agents, terminal_for_name};
    use machine_facts::{AgentTool, ProcessFacts, ProcessTable};

    fn fact(pid: u32, parent: u32, name: &str, tool: Option<AgentTool>) -> ProcessFacts {
        ProcessFacts {
            pid,
            parent,
            started_at: Some(1),
            tool,
            folder: Some(PathBuf::from("/repo")),
            name: name.to_string(),
        }
    }

    /// The chains measured on this Mac on 2026-12-21: Terminal → login (root, outside the
    /// person's listing) → zsh → claude.
    fn terminal_chain() -> Vec<ProcessFacts> {
        vec![
            fact(50, 1, "Terminal", None),
            fact(52, 51, "zsh", None),
            fact(53, 52, "2.1.330", Some(AgentTool::ClaudeCode)),
        ]
    }

    fn terminal(processes: Vec<ProcessFacts>, logins: &[(u32, u32)]) -> Option<TerminalProgram> {
        let table = ProcessTable {
            logins: logins.iter().copied().collect(),
            ..super::table_of(processes)
        };
        credit_to_agents(&table).first().expect("an agent").terminal
    }

    #[test]
    fn a_shell_under_a_root_login_reads_its_terminal_across_it() {
        let above_login = terminal(terminal_chain(), &[(51, 50)]);
        assert_eq!(above_login, Some(TerminalProgram::Terminal));
        assert_eq!(terminal(terminal_chain(), &[]), None);
    }

    #[test]
    fn an_agent_below_this_app_is_in_atlas_whatever_started_atlas() {
        let atlas = std::process::id();
        let facts = vec![
            fact(10, 1, "Code", None),
            fact(atlas, 10, "ontology-atlas", None),
            fact(12, atlas, "zsh", None),
            fact(13, 12, "2.1.330", Some(AgentTool::ClaudeCode)),
        ];
        assert_eq!(terminal(facts, &[]), Some(TerminalProgram::Atlas));
    }

    #[test]
    fn only_one_login_is_ever_crossed() {
        let facts = vec![
            fact(49, 1, "Terminal", None),
            fact(52, 51, "zsh", None),
            fact(53, 52, "claude", Some(AgentTool::ClaudeCode)),
        ];
        assert_eq!(terminal(facts, &[(51, 50), (50, 49)]), None);
    }

    #[test]
    fn a_chain_inside_the_listing_needs_no_login_and_tmux_names_no_terminal() {
        let vscode = vec![
            fact(10, 1, "Code", None),
            fact(11, 10, "Code Helper (Plu", None),
            fact(12, 11, "zsh", None),
            fact(13, 12, "claude", Some(AgentTool::ClaudeCode)),
        ];
        assert_eq!(terminal(vscode, &[]), Some(TerminalProgram::Vscode));
        let tmux = vec![
            fact(20, 1, "tmux", None),
            fact(21, 20, "zsh", None),
            fact(22, 21, "claude", Some(AgentTool::ClaudeCode)),
        ];
        assert_eq!(terminal(tmux, &[]), None);
        let looped = vec![
            fact(30, 31, "zsh", None),
            fact(31, 30, "zsh", None),
            fact(32, 30, "claude", Some(AgentTool::ClaudeCode)),
        ];
        assert_eq!(terminal(looped, &[]), None);
    }

    #[test]
    fn the_names_form_a_closed_list() {
        for (name, terminal) in [
            ("Terminal", TerminalProgram::Terminal),
            ("iTerm2", TerminalProgram::Iterm),
            ("iTermServer-3.5.", TerminalProgram::Iterm),
            ("ghostty", TerminalProgram::Ghostty),
            ("Code", TerminalProgram::Vscode),
            ("Cursor Helper (P", TerminalProgram::Cursor),
            ("stable", TerminalProgram::Warp),
            ("wezterm-gui", TerminalProgram::Wezterm),
            ("kitty", TerminalProgram::Kitty),
            ("alacritty", TerminalProgram::Alacritty),
            ("orca-terminal-ho", TerminalProgram::Orca),
            ("Orca Helper (Ren", TerminalProgram::Orca),
            ("cmux", TerminalProgram::Cmux),
        ] {
            assert_eq!(terminal_for_name(name), Some(terminal), "{name}");
        }
        for name in [
            "zsh",
            "login",
            "tmux",
            "Orca Agents",
            "orca-menu-bar",
            "launchd",
            "Codex",
        ] {
            assert_eq!(terminal_for_name(name), None, "{name}");
        }
        let sent = serde_json::to_value([TerminalProgram::Iterm, TerminalProgram::Vscode])
            .expect("serializes");
        assert_eq!(sent, serde_json::json!(["iterm", "vscode"]));
    }
}
