use std::path::Path;
use std::time::{Duration, Instant};

use super::running::Kept;
use super::*;
use crate::acp::session::fix_scope::fixture::{FixFixture, git};

const SESSION: &str = "fix-session";

fn sessions_for(fix: &FixFixture) -> AcpSessions {
    let sessions = AcpSessions::default();
    sessions
        .insert_with_fix(
            SESSION.to_string(),
            41,
            fix.worktree.clone(),
            Some(fix.session()),
            std::io::sink(),
        )
        .unwrap();
    sessions
}

fn shell(script: &str, cwd: Option<&Path>) -> RunPlan {
    RunPlan {
        command: "/bin/sh".to_string(),
        args: vec!["-c".to_string(), script.to_string()],
        env: Vec::new(),
        cwd: cwd.map(|cwd| cwd.to_str().unwrap().to_string()),
        output_limit: OUTPUT_LIMIT_BYTES,
    }
}

struct Run<'a> {
    fix: &'a FixFixture,
    sessions: AcpSessions,
    terminals: AcpTerminals,
}

impl<'a> Run<'a> {
    fn new(fix: &'a FixFixture) -> Self {
        Self {
            fix,
            sessions: sessions_for(fix),
            terminals: AcpTerminals::default(),
        }
    }

    fn create(&self, plan: RunPlan, approval: Option<&str>) -> Result<TerminalCreated, String> {
        create_terminal(
            &self.sessions,
            &self.fix.starts,
            &self.terminals,
            SESSION,
            plan,
            approval,
            Some(&self.fix.home),
        )
    }

    /// The output once the command has ended.
    fn finished(&self, created: TerminalCreated) -> TerminalOutput {
        let TerminalCreated::Started { terminal_id } = created else {
            panic!("expected a start without a card, got {created:?}");
        };
        let terminal = self.terminals.terminal(SESSION, &terminal_id).unwrap();
        let deadline = Instant::now() + Duration::from_secs(20);
        loop {
            let output = terminal.output();
            if output.exit_status.is_some() {
                return output;
            }
            assert!(Instant::now() < deadline, "the command did not end");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn card(&self, plan: RunPlan) -> (String, CardReason) {
        match self.create(plan, None).unwrap() {
            TerminalCreated::NeedsCard { token, reason } => (token, reason),
            started => panic!("expected a card, got {started:?}"),
        }
    }
}

fn succeeded(output: &TerminalOutput) -> bool {
    output.exit_status.as_ref().and_then(|exit| exit.exit_code) == Some(0)
}

#[test]
fn a_session_without_a_fix_has_no_terminal() {
    let fix = FixFixture::new();
    let sessions = AcpSessions::default();
    sessions
        .insert_with_fix(
            "plain".to_string(),
            42,
            fix.elsewhere.clone(),
            None,
            std::io::sink(),
        )
        .unwrap();
    let terminals = AcpTerminals::default();
    let plan = shell("echo hi", Some(&fix.elsewhere));
    let refused = create_terminal(
        &sessions,
        &fix.starts,
        &terminals,
        "plain",
        plan.clone(),
        None,
        None,
    );
    assert_eq!(refused.unwrap_err(), "not-a-fix-session");
    let unknown = create_terminal(
        &sessions,
        &fix.starts,
        &terminals,
        "invented",
        plan,
        None,
        None,
    );
    assert_eq!(unknown.unwrap_err(), "session-not-found");
}

/// ba95a928's first falsifier: no command runs unasked from a folder outside the fix.
#[test]
fn a_command_from_outside_the_fix_asks_and_runs_nothing() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let marker = fix.elsewhere.join("ran.txt");
    let script = format!("echo ran > {}", marker.display());
    for cwd in [&fix.checkout, &fix.elsewhere] {
        let (_, reason) = run.card(shell(&script, Some(cwd)));
        assert_eq!(reason, CardReason::CwdOutsideFix);
    }
    let mut relative = shell(&script, None);
    relative.cwd = Some("src".to_string());
    assert_eq!(run.card(relative).1, CardReason::CwdOutsideFix);
    std::thread::sleep(Duration::from_millis(200));
    assert!(!marker.exists());
}

/// ba95a928's second falsifier: no push or merge, nor any other reach for a remote, unasked.
#[test]
fn push_merge_and_every_remote_reach_ask() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let git_plan = |args: &[&str]| RunPlan {
        command: "git".to_string(),
        args: args.iter().map(|arg| arg.to_string()).collect(),
        env: Vec::new(),
        cwd: None,
        output_limit: OUTPUT_LIMIT_BYTES,
    };
    for args in [
        &["push", "origin", "HEAD"][..],
        &["merge", "main"],
        &["-C", ".", "fetch"],
        &["remote", "add", "x", "https://example.invalid/x.git"],
        &["pull"],
    ] {
        assert_eq!(
            run.card(git_plan(args)).1,
            CardReason::GitRemoteOrMerge,
            "{args:?}"
        );
    }
    for script in [
        "git push",
        "npm test && /usr/bin/git merge atlas/other",
        "cd sub; git -c core.x=y fetch origin",
    ] {
        assert_eq!(
            run.card(shell(script, None)).1,
            CardReason::GitRemoteOrMerge,
            "{script}"
        );
    }
    assert_eq!(
        run.card(shell("gh pr create --fill", None)).1,
        CardReason::Gh
    );
    assert_eq!(
        run.card(RunPlan {
            command: "/opt/homebrew/bin/gh".to_string(),
            ..shell("", None)
        })
        .1,
        CardReason::Gh
    );
}

#[test]
fn the_card_words_only_what_it_must() {
    for (command, args) in [
        ("git", &["status"][..]),
        ("git", &["diff", "--stat"]),
        ("pnpm", &["vitest", "run", "src/a.test.ts"]),
        ("sh", &["-c", "cargo test -p x && echo ghost"]),
    ] {
        let args: Vec<String> = args.iter().map(|arg| arg.to_string()).collect();
        assert_eq!(
            needs_card::card_reason(command, &args),
            None,
            "{command} {args:?}"
        );
    }
}

/// ba95a928's third falsifier: after a run, nothing in the checked-out folder has changed.
#[test]
fn a_command_inside_the_fix_runs_unasked_and_writes_only_there() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let script = format!(
        "echo ok > made.txt; echo leak > {checkout}/leak.txt; echo leak > {checkout}/app.ts; \
         echo leak > {elsewhere}/leak.txt; git -C {checkout} commit -q --allow-empty -m x; true",
        checkout = fix.checkout.display(),
        elsewhere = fix.elsewhere.display(),
    );
    let output = run.finished(run.create(shell(&script, None), None).unwrap());
    assert!(succeeded(&output), "{output:?}");
    assert!(
        output.output.contains("Operation not permitted"),
        "{}",
        output.output
    );
    assert_eq!(
        std::fs::read_to_string(fix.worktree.join("made.txt")).unwrap(),
        "ok\n"
    );
    assert!(!fix.checkout.join("leak.txt").exists());
    assert!(!fix.elsewhere.join("leak.txt").exists());
    assert_eq!(git(&fix.checkout, &["status", "--porcelain"]), "");
    assert_eq!(
        git(&fix.checkout, &["rev-list", "--count", "HEAD"]).trim(),
        "1"
    );
}

#[test]
fn a_link_out_of_the_worktree_cannot_carry_a_write_out() {
    let fix = FixFixture::new();
    std::os::unix::fs::symlink(&fix.checkout, fix.worktree.join("escape")).unwrap();
    let run = Run::new(&fix);
    let output = run.finished(
        run.create(shell("echo leak > escape/leak.txt", None), None)
            .unwrap(),
    );
    assert!(!succeeded(&output));
    assert!(!fix.checkout.join("leak.txt").exists());
    // Started from the link, the command is outside the fix and asks.
    let (_, reason) = run.card(shell("true", Some(&fix.worktree.join("escape"))));
    assert_eq!(reason, CardReason::CwdOutsideFix);
}

#[test]
fn a_network_call_fails_in_the_sandbox_and_only_there() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let connect = |cwd: Option<&Path>| RunPlan {
        command: "/bin/bash".to_string(),
        args: vec![
            "-c".to_string(),
            format!("exec 3<>/dev/tcp/127.0.0.1/{port} && echo connected"),
        ],
        ..shell("", cwd)
    };
    let sandboxed = run.finished(run.create(connect(None), None).unwrap());
    assert!(
        !sandboxed.output.contains("connected"),
        "{}",
        sandboxed.output
    );
    assert!(!succeeded(&sandboxed));
    // The same call the person allowed on a card reaches the listener: the sandbox made the difference.
    let (token, _) = run.card(connect(Some(&fix.elsewhere)));
    let allowed = run.finished(
        run.create(connect(Some(&fix.elsewhere)), Some(&token))
            .unwrap(),
    );
    assert!(allowed.output.contains("connected"), "{allowed:?}");
}

#[test]
fn an_allowed_card_runs_the_kept_command_once_for_its_own_session() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let (token, _) = run.card(shell("echo kept", Some(&fix.elsewhere)));
    // What runs is what was kept, not what the screen sends along with the token.
    let output = run.finished(
        run.create(shell("echo replaced", None), Some(&token))
            .unwrap(),
    );
    assert_eq!(output.output, "kept\n");
    assert_eq!(
        run.create(shell("true", None), Some(&token)).unwrap_err(),
        "card-not-found"
    );
    let (other, _) = run.card(shell("echo kept", Some(&fix.elsewhere)));
    run.sessions
        .insert_with_fix(
            "second".to_string(),
            43,
            fix.worktree.clone(),
            Some(fix.session()),
            std::io::sink(),
        )
        .unwrap();
    let stolen = create_terminal(
        &run.sessions,
        &fix.starts,
        &run.terminals,
        "second",
        shell("", None),
        Some(&other),
        None,
    );
    assert_eq!(stolen.unwrap_err(), "card-not-found");
}

#[test]
fn credentials_and_atlas_data_stay_unreadable_while_the_fix_is_read() {
    let fix = FixFixture::new();
    std::fs::create_dir_all(fix.home.join(".ssh")).unwrap();
    std::fs::write(fix.home.join(".ssh/id_test"), "ssh-secret").unwrap();
    std::fs::create_dir_all(fix.app_data.join("agent-config")).unwrap();
    std::fs::write(fix.app_data.join("agent-config/token"), "atlas-secret").unwrap();
    let run = Run::new(&fix);
    let script = format!(
        "cat {home}/.ssh/id_test; cat {data}/agent-config/token; cat app.ts",
        home = fix.home.display(),
        data = fix.app_data.display(),
    );
    let output = run.finished(run.create(shell(&script, None), None).unwrap());
    assert!(!output.output.contains("secret"), "{}", output.output);
    assert!(
        output.output.contains("export const a"),
        "{}",
        output.output
    );
}

#[test]
fn a_discarded_fix_runs_nothing_more() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let (token, _) = run.card(shell("true", Some(&fix.elsewhere)));
    git(
        &fix.checkout,
        &[
            "worktree",
            "remove",
            "--force",
            fix.worktree.to_str().unwrap(),
        ],
    );
    assert_eq!(
        run.create(shell("true", None), None).unwrap_err(),
        "worktree-gone"
    );
    assert_eq!(
        run.create(shell("true", None), Some(&token)).unwrap_err(),
        "worktree-gone"
    );
}

#[test]
fn release_ends_the_whole_command_and_removes_its_temporary_folder() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let created = run
        .create(shell("sleep 30 & echo $TMPDIR; wait", None), None)
        .unwrap();
    let TerminalCreated::Started { terminal_id } = created else {
        panic!("expected a start");
    };
    let terminal = run.terminals.terminal(SESSION, &terminal_id).unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    let temp = loop {
        let printed = terminal.output().output;
        if !printed.trim().is_empty() {
            break std::path::PathBuf::from(printed.trim());
        }
        assert!(Instant::now() < deadline, "no output");
        std::thread::sleep(Duration::from_millis(20));
    };
    assert!(temp.is_dir());
    run.terminals.release_session(SESSION);
    let deadline = Instant::now() + Duration::from_secs(10);
    while terminal.output().exit_status.is_none() {
        assert!(
            Instant::now() < deadline,
            "the command outlived its release"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(!temp.exists());
    assert_eq!(
        run.terminals
            .terminal(SESSION, &terminal_id)
            .err()
            .as_deref(),
        Some("terminal-not-found")
    );
}

#[test]
fn kept_output_drops_the_front_at_a_character_boundary() {
    let mut kept = Kept::new(5);
    kept.push("ab".as_bytes());
    assert_eq!(kept.text(), ("ab".to_string(), false));
    kept.push("가나".as_bytes());
    // Eight bytes, five kept: the cut lands inside the first syllable, which is dropped whole.
    assert_eq!(kept.text(), ("나".to_string(), true));
}

/// A fix's own commit runs in the sandbox: its worktree's administrative folder, the objects and
/// the fix branch open, and nothing else of the repository's `.git`.
#[test]
fn a_commit_on_the_fix_branch_runs_and_no_other_ref_or_setting_moves() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let main_before = git(&fix.checkout, &["rev-parse", "refs/heads/main"]);
    let config_before = std::fs::read_to_string(fix.checkout.join(".git/config")).unwrap();
    let script =
        "echo fixed > app.ts && git add app.ts && git commit -q -m fix && git rev-parse HEAD";
    let committed = run.finished(run.create(shell(script, None), None).unwrap());
    assert!(succeeded(&committed), "{}", committed.output);
    let branch_tip = git(&fix.checkout, &["rev-parse", &fix.fix_id]);
    // Git also prints that `packed-refs.lock` was refused; the commit goes on without it.
    assert_eq!(committed.output.lines().last(), Some(branch_tip.trim()));
    assert_ne!(branch_tip, main_before);
    for attempt in [
        "git update-ref refs/heads/main HEAD",
        "git branch -f main HEAD",
        "git branch atlas/fix-other HEAD",
        "git config --local core.hooksPath /tmp",
        "git tag v-fix",
    ] {
        let output = run.finished(run.create(shell(attempt, None), None).unwrap());
        assert!(!succeeded(&output), "{attempt} ran: {}", output.output);
    }
    let into_objects = format!(
        "echo x > {}/objects/info/alternates",
        fix.checkout.join(".git").display()
    );
    let objects = run.finished(run.create(shell(&into_objects, None), None).unwrap());
    assert!(!succeeded(&objects));
    assert_eq!(
        git(&fix.checkout, &["rev-parse", "refs/heads/main"]),
        main_before
    );
    assert_eq!(
        std::fs::read_to_string(fix.checkout.join(".git/config")).unwrap(),
        config_before
    );
    assert_eq!(git(&fix.checkout, &["status", "--porcelain"]), "");
}

#[test]
fn a_command_keeps_its_temporary_folder_beside_the_fix_outside_git() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let output = run.finished(
        run.create(shell("echo $TMPDIR; touch $TMPDIR/scratch", None), None)
            .unwrap(),
    );
    assert!(succeeded(&output), "{}", output.output);
    let temp = std::path::PathBuf::from(output.output.trim());
    let places = fix.session().places(&fix.starts).unwrap();
    assert_eq!(temp.parent(), Some(places.temp_parent.as_path()));
    assert!(temp.starts_with(&fix.fixes_root));
    assert!(!places.folders.iter().any(|folder| temp.starts_with(folder)));
    assert_eq!(git(&fix.worktree, &["status", "--porcelain"]), "");
}

/// Discarding a fix ends its commands before its folders go, and its waiting cards with them.
#[test]
fn ending_a_fix_ends_its_running_commands_and_cards() {
    let fix = FixFixture::new();
    let run = Run::new(&fix);
    let TerminalCreated::Started { terminal_id } =
        run.create(shell("sleep 30", None), None).unwrap()
    else {
        panic!("expected a start");
    };
    let (token, _) = run.card(shell("true", Some(&fix.elsewhere)));
    let terminal = run.terminals.terminal(SESSION, &terminal_id).unwrap();
    run.terminals.release_fix("atlas/fix-another");
    assert!(
        terminal.output().exit_status.is_none(),
        "another fix ended this one"
    );
    run.terminals.release_fix(&fix.fix_id);
    let deadline = Instant::now() + Duration::from_secs(10);
    while terminal.output().exit_status.is_none() {
        assert!(Instant::now() < deadline, "the command outlived its fix");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(
        run.create(shell("true", None), Some(&token)).unwrap_err(),
        "card-not-found"
    );
    let places = fix.session().places(&fix.starts).unwrap();
    assert!(!places.temp_parent.exists());
}
