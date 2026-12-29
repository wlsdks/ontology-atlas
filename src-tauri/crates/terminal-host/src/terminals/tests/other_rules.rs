use super::*;

/// Claude Code as far as its rules go: it tells how it was called and what its settings say, and runs until a
/// line is typed.
const TELLS_ITS_CALL: &str = r#"#!/usr/bin/env node
use strict;
$| = 1;
if ("@ARGV" eq "--version") { print "2.1.239 (Claude Code)\n"; exit 0 }
my ($settings) = map { /^--settings=(.*)/s ? $1 : () } @ARGV;
my $text = "nothing";
if (defined $settings) { open(my $file, "<", $settings) or die; $text = join "", <$file>; }
open(my $starts, ">>", "starts") or die;
print $starts join(" ", map { /^--settings=/ ? "--settings" : $_ } @ARGV), "|$text\n";
close $starts;
print "it runs\r\n";
my $typed = <STDIN>;
exit 0;
"#;

struct Laid(Arc<AtomicBool>);

impl Drop for Laid {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Relaxed);
    }
}

impl Desk {
    /// Has the next start read other rules. Whether they lie there.
    fn lays_other_rules(&mut self) -> Arc<AtomicBool> {
        let lies = Arc::new(AtomicBool::new(true));
        self.other_rules = Some(OtherRules {
            leaves_out: vec!["/work/CLAUDE.md".into()],
            unwritten: vec!["/work/copy/**".into()],
            laid: Arc::new(Laid(Arc::clone(&lies))),
        });
        lies
    }

    fn is_claude(&self) {
        self.draws_as("claude");
        self.program("claude", TELLS_ITS_CALL);
    }

    /// Opens it with other rules that this desk holds no more.
    fn open_with_other_rules(&mut self, start: TalkStart) -> (String, Arc<AtomicBool>) {
        let lies = self.lays_other_rules();
        let id = self.open(Program::Talk(&ClaudeCode, start));
        self.other_rules = None;
        (id, lies)
    }
}

fn each_start() -> [(TalkStart, &'static str); 4] {
    let (session, spare) = (Uuid::from_u128(1), Uuid::from_u128(2));
    let message = || "hello".to_owned();
    [
        (first_of("hello"), "--session-id"),
        (continued(session, "hello"), "--resume"),
        (
            TalkStart::GoOnWith {
                session,
                message: message(),
            },
            "--resume",
        ),
        (TalkStart::ContinueOrSpare { session, spare }, "--resume"),
    ]
}

#[test]
fn every_start_names_the_same_model_and_rules_and_lets_go_of_them_as_the_agent_leaves() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let mut desk = Desk::with(shell);
        desk.is_claude();
        desk.model = ModelName::read("opus");
        for (start, how) in each_start() {
            let _ = fs::remove_file(desk.work().join("starts"));
            let (id, lies) = desk.open_with_other_rules(start);
            let screen = desk.watch(&id);
            screen.wait_for("it runs");
            assert!(lies.load(Ordering::Relaxed), "{shell} {how}");
            let started = starts(&desk).join("\n");
            assert!(started.starts_with(how), "{started}");
            assert!(started.contains(" --model opus --settings"), "{started}");
            let rules = r#"{"claudeMdExcludes":["/work/CLAUDE.md"],"permissions":{"deny":["Edit(//work/copy/**)"]}}"#;
            assert!(started.ends_with(&format!("|{rules}")), "{started}");
            desk.run(&id, "");
            screen.wait_for("ready> ");
            until(
                "the rules to go",
                || !lies.load(Ordering::Relaxed),
                || screen.text(),
            );
            let listed = desk.listed(&id);
            assert!(!listed.takes_no_other_rules);
            desk.terminals.end(&id).unwrap();
        }
    }
}

#[test]
fn a_claude_that_may_not_take_other_rules_is_not_started_and_the_person_keeps_a_shell() {
    let hides = [
        "alias claude='claude --settings /mine.json'",
        "claude() { $HOME/bin/real \"$@\"; }",
    ];
    for shell in ["/bin/zsh", "/bin/bash"] {
        for startup in hides {
            for (start, how) in each_start() {
                let mut desk = Desk::with(shell);
                desk.is_claude();
                desk.program("real", TELLS_ITS_CALL);
                desk.starts_with(startup);
                let (id, lies) = desk.open_with_other_rules(start);
                let screen = desk.watch(&id);
                screen.wait_for("ready> ");
                let shown = format!("{shell} {startup} {how}: {}", screen.text());
                assert!(starts(&desk).is_empty(), "{shown}");
                let listed = desk.listed(&id);
                assert_eq!(listed.agent, Some(Agent::Left(126)), "{shown}");
                assert!(listed.takes_no_other_rules && !listed.began_anew, "{shown}");
                until(
                    "the rules to go",
                    || !lies.load(Ordering::Relaxed),
                    || screen.text(),
                );
                desk.run(&id, "echo \"left[$ATLAS_FIRST$ATLAS_SETTINGS]\"");
                screen.wait_for("left[]");
            }
        }
    }
}

#[test]
fn a_claude_older_than_the_first_that_keeps_to_them_is_not_started() {
    for (says, starts_it) in [
        ("2.1.238 (Claude Code)", false),
        ("2.0.999", false),
        ("1.9.999", false),
        ("", false),
        ("no version", false),
        ("2.1.1000", true),
        ("2.2.0", true),
        ("3.0.0-beta.1", true),
    ] {
        let mut desk = Desk::with("/bin/zsh");
        desk.draws_as("claude");
        desk.program(
            "claude",
            &TELLS_ITS_CALL.replace("2.1.239 (Claude Code)", says),
        );
        let (id, _) = desk.open_with_other_rules(a_start());
        let screen = desk.watch(&id);
        screen.wait_for(if starts_it { "it runs" } else { "ready> " });
        assert_eq!(starts(&desk).len(), usize::from(starts_it), "{says}");
        assert_eq!(desk.listed(&id).takes_no_other_rules, !starts_it, "{says}");
        desk.terminals.end(&id).unwrap();
    }
}

#[test]
fn a_killed_terminal_lets_go_of_the_rules_too() {
    let mut desk = Desk::with("/bin/zsh");
    desk.is_claude();
    let (id, lies) = desk.open_with_other_rules(a_start());
    let screen = desk.watch(&id);
    screen.wait_for("it runs");
    desk.terminals.end(&id).unwrap();
    until(
        "the rules to go",
        || !lies.load(Ordering::Relaxed),
        || screen.text(),
    );
}

#[test]
fn a_program_that_cannot_leave_files_out_is_not_started() {
    let mut desk = Desk::with("/bin/zsh");
    let lies = desk.lays_other_rules();
    let refused = desk.try_open(Program::Talk(&agent_programs::Codex, a_start()));
    desk.other_rules = None;
    assert!(matches!(refused, Err(Refusal::NotStarted(_))));
    assert!(!lies.load(Ordering::Relaxed));
}
