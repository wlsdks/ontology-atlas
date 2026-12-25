//! Which sessions count for a repository: by their first working folder, inside the checkout
//! or its listed worktrees, and never through a planted Git file.

use super::*;

#[test]
fn a_session_counts_by_its_first_cwd_not_its_folder_name() {
    let world = World::new("boundary");
    // `a-b` and `a_b` encode to one folder name.
    let mine = world.base.join("a-b");
    let other = world.base.join("a_b");
    std::fs::create_dir_all(&mine).expect("mine");
    std::fs::create_dir_all(&other).expect("other");
    let folder = world.project_folder(&mine);
    assert_eq!(folder, world.project_folder(&other));
    world.granted.lock().unwrap().insert(mine.clone());
    let my_session = world.session_in(&folder, &mine.join("src"), &id(1), "{}\n", T0 - HOUR_MS);
    let their_session = world.session_in(&folder, &other, &id(2), "{}\n", T0 - HOUR_MS);
    for (session, n) in [(id(1), 1), (id(2), 2)] {
        let subagents = folder.join(&session).join("subagents");
        std::fs::create_dir_all(&subagents).expect("subagents");
        let agent = subagents.join(format!("agent-{n}.jsonl"));
        std::fs::write(&agent, "{\"type\":\"user\"}\n").expect("agent");
        set_changed(&agent, T0 - HOUR_MS);
    }

    let runtime = world.runtime();
    actions::notice_shown(&runtime, &mine).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    assert!(started(&runtime.look()));
    let ledger = world.store().ledger(&repo_key(&mine)).expect("read");
    assert_eq!(ledger.sessions.len(), 2, "my session and its subagent run");
    assert_eq!(ledger.sessions.iter().filter(|row| row.subagent).count(), 1);
    let opened = world.fs.opened();
    let count = |path: &Path| opened.iter().filter(|opened| *opened == path).count();
    assert_eq!(count(&my_session), 2, "its first cwd, then the read");
    assert_eq!(count(&their_session), 1, "closed at its first cwd");
    assert!(!opened.iter().any(|path| path.ends_with("agent-2.jsonl")));
}

#[test]
fn a_session_still_being_written_waits_and_counts_only_inside_the_repository() {
    let world = World::new("waiting");
    let elsewhere = world.base.join("elsewhere");
    std::fs::create_dir_all(&elsewhere).expect("elsewhere");
    let folder = world.project_folder(&world.repo);
    world.session(&id(1), T0 - HOUR_MS);
    world.session(&id(2), T0 - MINUTE_MS);
    let subagents = folder.join(id(2)).join("subagents");
    std::fs::create_dir_all(&subagents).expect("subagents");
    let agent = subagents.join("agent-1.jsonl");
    std::fs::write(&agent, "{\"type\":\"user\"}\n").expect("agent");
    set_changed(&agent, T0 - MINUTE_MS);
    let theirs = world.session_in(&folder, &elsewhere, &id(3), "{}\n", T0 - MINUTE_MS);

    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    assert!(started(&runtime.look()));
    let read = world.state().read;
    assert_eq!(
        (read.sessions, read.subagents),
        (1, 0),
        "only the idle session"
    );
    assert_eq!(
        (read.waiting_sessions, read.waiting_subagents),
        (1, 1),
        "the active session and its subagent run wait; the one outside is not counted"
    );
    let opened = world.fs.opened();
    assert_eq!(
        opened.iter().filter(|path| **path == theirs).count(),
        1,
        "closed at its first cwd"
    );

    world.clock.set(T0 + 3 * MINUTE_MS + SESSION_IDLE_MS);
    assert_eq!(check_now_ends(&world, &runtime).len(), 1);
    let read = world.state().read;
    assert_eq!((read.sessions, read.subagents), (2, 1), "idle now, so read");
    assert_eq!((read.waiting_sessions, read.waiting_subagents), (0, 0));
}

/// `repo` as a Git checkout whose `.git/worktrees/<name>/gitdir` names `<worktree>/.git`; the
/// worktree's own `.git` file names the record back when the worktree exists.
fn list_worktree(repo: &Path, name: &str, worktree: &Path) {
    let record = repo.join(".git").join("worktrees").join(name);
    std::fs::create_dir_all(&record).expect("record");
    let dot_git = worktree.join(".git");
    std::fs::write(record.join("gitdir"), format!("{}\n", dot_git.display())).expect("gitdir");
    if worktree.is_dir() {
        std::fs::write(&dot_git, format!("gitdir: {}\n", record.display())).expect(".git");
    }
}

#[test]
fn a_worktree_outside_the_checkout_counts_and_a_lookalike_repository_does_not() {
    let world = World::new("outside-worktree");
    // `side-wt` is this repository's worktree; `side_wt` is another repository whose path
    // encodes to the same folder name.
    let side = world.base.join("side-wt");
    let lookalike = world.base.join("side_wt");
    std::fs::create_dir_all(&side).expect("side");
    std::fs::create_dir_all(&lookalike).expect("lookalike");
    list_worktree(&world.repo, "side-wt", &side);
    let folder = world.project_folder(&side);
    assert_eq!(folder, world.project_folder(&lookalike));
    assert_ne!(folder, world.project_folder(&world.repo));
    world.session(&id(1), T0 - HOUR_MS);
    let mine = world.session_in(&folder, &side.join("src"), &id(2), "{}\n", T0 - HOUR_MS);
    let theirs = world.session_in(&folder, &lookalike, &id(3), "{}\n", T0 - HOUR_MS);
    let subagents = folder.join(id(2)).join("subagents");
    std::fs::create_dir_all(&subagents).expect("subagents");
    let agent = subagents.join("agent-1.jsonl");
    std::fs::write(&agent, "{\"type\":\"user\"}\n").expect("agent");
    set_changed(&agent, T0 - HOUR_MS);

    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    assert!(started(&runtime.look()));
    let ledger = world.store().ledger(&world.key()).expect("read");
    assert_eq!(
        ledger.sessions.len(),
        3,
        "the checkout's session, the worktree's, and its subagent run"
    );
    assert_eq!(ledger.sessions.iter().filter(|row| row.subagent).count(), 1);
    let opened = world.fs.opened();
    let count = |path: &Path| opened.iter().filter(|opened| *opened == path).count();
    assert_eq!(count(&mine), 2, "its first cwd, then the read");
    assert_eq!(count(&theirs), 1, "closed at its first cwd");
}

#[test]
fn a_worktree_record_whose_folder_is_gone_is_skipped() {
    let world = World::new("gone-worktree");
    let gone = world.base.join("gone-wt");
    list_worktree(&world.repo, "gone-wt", &gone);
    // A session folder named after the missing worktree, as one left behind would be.
    let folder = world.project_folder(&gone);
    world.session_in(&folder, &gone, &id(1), "{}\n", T0 - HOUR_MS);
    world.session(&id(2), T0 - HOUR_MS);

    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    assert!(started(&runtime.look()));
    assert_eq!(
        world
            .store()
            .ledger(&world.key())
            .expect("read")
            .sessions
            .len(),
        1
    );
    assert!(
        !world.fs.touched_below(&folder),
        "its folder is never opened"
    );
}

#[test]
fn worktree_records_past_the_limit_are_not_read() {
    use crate::harness_improve::runtime::roots::{WORKTREE_MAX, repo_roots};
    let base = confined_files::verbatim::canonicalize(scratch("worktree-limit")).expect("scratch");
    let repo = base.join("repo");
    std::fs::create_dir_all(&repo).expect("repo");
    for n in 0..=WORKTREE_MAX {
        let worktree = base.join(format!("wt-{n:04}"));
        std::fs::create_dir_all(&worktree).expect("worktree");
        list_worktree(&repo, &format!("wt-{n:04}"), &worktree);
    }
    let roots = repo_roots(&RecordingConfigFs::new(), &repo);
    assert_eq!(
        roots.len(),
        1 + WORKTREE_MAX,
        "the checkout and the first records"
    );
    assert!(!roots.contains(&base.join(format!("wt-{WORKTREE_MAX:04}"))));
    std::fs::remove_dir_all(base).ok();
}

/// What `repo_roots` finds from `granted` under `base`.
fn roots_from(base: &Path, granted: &Path) -> Vec<PathBuf> {
    crate::harness_improve::runtime::roots::repo_roots(&SystemConfigFs, &base.join(granted))
}

/// `name` as a linked worktree of `repo`, its record carrying `commondir` as Git writes it.
fn link_worktree(repo: &Path, name: &str, worktree: &Path) {
    std::fs::create_dir_all(worktree).expect("worktree");
    list_worktree(repo, name, worktree);
    let record = repo.join(".git").join("worktrees").join(name);
    std::fs::write(record.join("commondir"), "../..\n").expect("commondir");
}

#[test]
fn a_granted_submodule_does_not_reach_its_superproject() {
    let base = confined_files::verbatim::canonicalize(scratch("roots-submodule")).expect("scratch");
    let sub = base.join("super").join("sub");
    std::fs::create_dir_all(base.join("super/.git/modules/sub")).expect("modules");
    std::fs::create_dir_all(&sub).expect("sub");
    std::fs::write(sub.join(".git"), "gitdir: ../.git/modules/sub\n").expect(".git");
    assert_eq!(roots_from(&base, Path::new("super/sub")), vec![sub]);
    std::fs::remove_dir_all(base).ok();
}

#[test]
fn a_planted_git_file_reaches_no_other_folder() {
    let base = confined_files::verbatim::canonicalize(scratch("roots-planted")).expect("scratch");
    let any = base.join("any");
    std::fs::create_dir_all(any.join(".git/worktrees/none")).expect("any");
    let plain = base.join("plain");
    std::fs::create_dir_all(&plain).expect("plain");
    std::fs::write(
        plain.join(".git"),
        format!("gitdir: {}\n", any.join(".git/worktrees/none").display()),
    )
    .expect(".git");
    assert_eq!(roots_from(&base, Path::new("plain")), vec![plain.clone()]);

    // Another checkout's own `.git` named straight: its worktrees are not this folder's.
    let sibling = base.join("any-wt");
    link_worktree(&any, "any-wt", &sibling);
    std::fs::write(
        plain.join(".git"),
        format!("gitdir: {}\n", any.join(".git").display()),
    )
    .expect(".git");
    assert_eq!(roots_from(&base, Path::new("plain")), vec![plain]);
    std::fs::remove_dir_all(base).ok();
}

#[test]
fn a_planted_git_file_with_commondir_reaches_no_other_checkout() {
    let base = confined_files::verbatim::canonicalize(scratch("roots-commondir")).expect("scratch");
    let other = base.join("other");
    std::fs::create_dir_all(other.join(".git")).expect("other");
    link_worktree(&other, "other-wt", &base.join("other-wt"));
    let crafted = base.join("crafted");
    std::fs::create_dir_all(crafted.join("adm")).expect("adm");
    std::fs::write(crafted.join(".git"), "gitdir: adm\n").expect(".git");
    std::fs::write(
        crafted.join("adm/commondir"),
        format!("{}\n", other.join(".git").display()),
    )
    .expect("commondir");
    assert_eq!(
        roots_from(&base, Path::new("crafted")),
        vec![crafted.clone()]
    );

    // A record of the other checkout's named as this folder's: it does not name it back.
    std::fs::write(
        crafted.join(".git"),
        format!(
            "gitdir: {}\n",
            other.join(".git/worktrees/other-wt").display()
        ),
    )
    .expect(".git");
    assert_eq!(roots_from(&base, Path::new("crafted")), vec![crafted]);
    std::fs::remove_dir_all(base).ok();
}

#[test]
fn a_granted_linked_worktree_finds_its_checkout_and_siblings() {
    let base = confined_files::verbatim::canonicalize(scratch("roots-linked")).expect("scratch");
    let main = base.join("main");
    std::fs::create_dir_all(main.join(".git")).expect("main");
    link_worktree(&main, "a-wt", &base.join("a-wt"));
    link_worktree(&main, "b-wt", &base.join("b-wt"));
    assert_eq!(
        roots_from(&base, Path::new("a-wt")),
        vec![base.join("a-wt"), main.clone(), base.join("b-wt")]
    );
    assert_eq!(
        roots_from(&base, Path::new("main")),
        vec![main, base.join("a-wt"), base.join("b-wt")]
    );
    std::fs::remove_dir_all(base).ok();
}

/// A teammate's file as Claude Code's agent teams write it beside its lead's: its type on the
/// first line, then records that carry its team, for a team its lead started `session-` and the
/// lead's first 8 characters. It makes `calls` tool calls, a round of work each.
fn teammate_body(own: &str, team: &str, cwd: &Path, calls: u32) -> String {
    let cwd = cwd.to_string_lossy();
    let at = |second: u32| format!("2027-01-14T10:{:02}:{:02}.000Z", second / 60, second % 60);
    let mut records = vec![
        serde_json::json!({ "type": "agent-setting", "agentSetting": "implementer", "sessionId": own }),
        serde_json::json!({ "type": "session-owner", "sessionId": own }),
        serde_json::json!({
            "type": "user", "sessionId": own, "teamName": team, "agentName": "builder",
            "cwd": cwd, "timestamp": at(0),
            "message": { "role": "user", "content": "Build it" },
        }),
    ];
    for n in 1..=calls {
        records.push(serde_json::json!({
            "type": "assistant", "sessionId": own, "teamName": team, "cwd": cwd,
            "timestamp": at(2 * n),
            "message": {
                "id": format!("m{n}"), "role": "assistant",
                "usage": { "input_tokens": 1000, "output_tokens": 5 },
                "content": [{
                    "type": "tool_use", "id": format!("t{n}"), "name": "Bash",
                    "input": { "command": format!("echo {n}") },
                }],
            },
        }));
        records.push(serde_json::json!({
            "type": "user", "sessionId": own, "teamName": team, "cwd": cwd,
            "timestamp": at(2 * n + 1),
            "message": {
                "role": "user",
                "content": [{ "type": "tool_result", "tool_use_id": format!("t{n}"), "content": "ok" }],
            },
        }));
    }
    records.iter().map(|record| format!("{record}\n")).collect()
}

fn team_of(lead: &str) -> String {
    format!("session-{}", &lead[..8])
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
#[test]
fn a_teammate_is_a_run_of_its_leads_session_not_a_session_of_its_own() {
    let world = World::new("teammates");
    let runtime = world.runtime_with(Arc::new(KeyedContractParts {
        keys: Mutex::new(Vec::new()),
    }));
    let folder = world.project_folder(&world.repo);
    let lead = id(1);
    let turn = |own: &str| {
        format!(
            "{}\n{}\n",
            serde_json::json!({
                "type": "user", "sessionId": own, "timestamp": "2027-01-14T09:00:00.000Z",
                "message": { "role": "user", "content": "Plan it" },
            }),
            serde_json::json!({
                "type": "assistant", "sessionId": own, "timestamp": "2027-01-14T09:00:05.000Z",
                "message": {
                    "id": "m1", "role": "assistant",
                    "usage": { "input_tokens": 900, "output_tokens": 5 },
                    "content": [{ "type": "text", "text": "Planned" }],
                },
            })
        )
    };
    world.session_of(&world.repo.clone(), &lead, &turn(&lead), T0 - HOUR_MS);
    let teammate = folder.join(format!("{}.jsonl", id(2)));
    // As many calls as a real teammate made over its rounds: past the 80 a subagent brief allows.
    std::fs::write(
        &teammate,
        teammate_body(&id(2), &team_of(&lead), &world.repo, 101),
    )
    .expect("teammate");
    set_changed(&teammate, T0 - HOUR_MS);
    // A teammate still being written waits as a run, not as a session.
    let going = folder.join(format!("{}.jsonl", id(3)));
    std::fs::write(
        &going,
        teammate_body(&id(3), &team_of(&lead), &world.repo, 1),
    )
    .expect("going");
    set_changed(&going, T0 + 2 * MINUTE_MS);
    for (session, n) in [(lead.clone(), 1), (id(2), 2)] {
        let subagents = folder.join(&session).join("subagents");
        std::fs::create_dir_all(&subagents).expect("subagents");
        let agent = subagents.join(format!("agent-{n}.jsonl"));
        std::fs::write(&agent, turn(&session)).expect("agent");
        set_changed(&agent, T0 - HOUR_MS);
    }

    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    check(&world, &runtime);
    let ledger = world.store().ledger(&world.key()).expect("read");
    assert_eq!(
        ledger.sessions.len(),
        4,
        "the lead, its run, the teammate and its run"
    );
    assert_eq!(
        ledger.sessions.iter().filter(|row| !row.subagent).count(),
        1,
        "only the lead is a session"
    );
    assert!(
        ledger.sessions.iter().all(|row| row.session8 == lead[..8]),
        "every file attaches to the lead's session: {:?}",
        ledger
            .sessions
            .iter()
            .map(|row| &row.session8)
            .collect::<Vec<_>>()
    );
    assert!(
        ledger.sessions.iter().any(|row| row
            .largest
            .iter()
            .any(|instance| instance.kind == Kind::WideSubagent && instance.name == "implementer")),
        "the teammate's run carries the type its first line names"
    );
    let teammate_row = ledger
        .sessions
        .iter()
        .find(|row| row.teammate)
        .expect("the teammate's row");
    assert_eq!(teammate_row.tool_calls, 101);
    assert!(
        !teammate_row
            .figures
            .iter()
            .any(|figure| figure.kind == Kind::WideSubagent),
        "a teammate's rounds never judge a subagent brief"
    );
    assert_eq!(
        view::figures(&ledger, Kind::WideSubagent).len(),
        2,
        "only the two subagent runs are briefs"
    );
    let read = world.state().read;
    assert_eq!((read.sessions, read.subagents), (1, 3));
    assert_eq!((read.waiting_sessions, read.waiting_subagents), (0, 1));
    let opened = world.fs.opened();
    assert_eq!(
        opened.iter().filter(|path| **path == teammate).count(),
        2,
        "the lines up to its first cwd, then the read: telling a teammate opens nothing more"
    );
}

#[test]
fn a_teammate_whose_lead_is_unnamed_or_gone_is_still_no_session() {
    let world = World::new("teammates-alone");
    let folder = world.project_folder(&world.repo);
    std::fs::create_dir_all(&folder).expect("folder");
    // A team given its own name names no lead: the run stays under its own session id.
    let named = folder.join(format!("{}.jsonl", id(2)));
    std::fs::write(
        &named,
        teammate_body(&id(2), "release-team", &world.repo, 1),
    )
    .expect("named");
    set_changed(&named, T0 - HOUR_MS);
    // The lead's file is gone, as after Claude Code's cleanup: the run still attaches to it.
    let gone_lead = id(9);
    let orphan = folder.join(format!("{}.jsonl", id(3)));
    std::fs::write(
        &orphan,
        teammate_body(&id(3), &team_of(&gone_lead), &world.repo, 1),
    )
    .expect("orphan");
    set_changed(&orphan, T0 - HOUR_MS);
    let runtime = world.runtime_with(Arc::new(KeyedContractParts {
        keys: Mutex::new(Vec::new()),
    }));

    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    check(&world, &runtime);
    let ledger = world.store().ledger(&world.key()).expect("read");
    let mut places: Vec<(&str, bool, bool)> = ledger
        .sessions
        .iter()
        .map(|row| (row.session8.as_str(), row.subagent, row.teammate))
        .collect();
    places.sort_unstable();
    assert_eq!(
        places,
        vec![(&id(2)[..8], true, true), (&gone_lead[..8], true, true)]
    );
    let read = world.state().read;
    assert_eq!((read.sessions, read.subagents), (0, 2));
}
