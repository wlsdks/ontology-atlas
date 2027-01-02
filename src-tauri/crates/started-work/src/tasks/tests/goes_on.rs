//! Two Atlases one after the other: the first closes while agents run, the second has them again.

use std::sync::Mutex;

use agent_programs::Codex;
use agent_talk::{
    Ended, FailedBy, Heard, ItemKey, LastWords, Part, PartPlace, RunsOn, Said, SaidAt,
};
use terminal_host::HearsTalk;

use machine_calls::process_key::ProcessKey;

use super::another_agent::{CODEXS_FILE, NAMED};
use super::ends::{agent_of, works};
use super::*;
use crate::report::AgentTold;
use crate::what_came::{HowItEnded, StillRuns};
use crate::{DidMeanwhile, WhileClosed};

/// Leaves once the file `leaves` is there.
const WORKS_ON: &str = r#"#!/usr/bin/env node
. "$HOME/bin/says-who"
[ "$1" != --version ] || { echo "2.1.358 (Claude Code)"; exit 0; }
case "$*" in *--session-id*|*--resume*) ;; *) exit 0 ;; esac
touch "$HOME/said/began-$2"
echo "at work"
while [ ! -e "$HOME/said/leaves" ]; do sleep 0.05; done
exit 0
"#;

/// What a program keeps of every conversation, and what was heard of the talks.
struct Files {
    hold: Mutex<Vec<Heard>>,
    told: Mutex<Vec<String>>,
    /// The program, the conversation and the name of the file that was looked for.
    asked: Mutex<Vec<String>>,
}

fn told(said: &Said) -> String {
    match said {
        Said::Works { turn } => format!("works {}", turn.as_str()),
        Said::Rests { turn, .. } => format!("rests {}", turn.as_str()),
        Said::Words { text, .. } => format!("words {text}"),
        _ => "other".to_owned(),
    }
}

impl Talks for Files {
    fn opened(&self, _: Uuid, _: &str, _: &str, _: &Path) {}

    fn hear(&self, _: Uuid, _: &str, said: Vec<Heard>, _: Instant) -> Option<Instant> {
        let said = said.iter().map(|heard| told(&heard.said));
        self.told.lock().unwrap().extend(said);
        None
    }

    fn said_until_now(&self, one: KeptConversation<'_>) -> Vec<Heard> {
        let file = one.file.and_then(Path::file_name);
        let file = file.map_or_default(|file| file.to_string_lossy());
        let asked = format!("{} {} {file}", one.agent, one.id);
        self.asked.lock().unwrap().push(asked);
        std::mem::take(&mut self.hold.lock().unwrap())
    }

    fn forgotten(&self, _: Uuid, _: &str) {}

    fn left_the_list(&self, _: Uuid) {}
}

fn now() -> u64 {
    epoch_milliseconds(SystemTime::now()).try_into().unwrap()
}

fn at(at: u64, said: Said) -> Heard {
    let at = SaidAt::epoch_micros(at * 1_000);
    Heard { at, said }
}

/// A turn as a file has it, `how` it ended included.
fn turn_of_file(began: u64, words: &str, how: Ended, ended: u64) -> Vec<Heard> {
    let turn = || ItemKey::new(format!("of-file-{began}"));
    let words = Said::Words {
        of: ItemKey::new(format!("words-{began}")),
        turn: turn(),
        part: Part {
            number: 0,
            place: PartPlace::Last,
        },
        text: words.to_owned(),
    };
    let rests = Said::Rests {
        turn: turn(),
        how,
        last: LastWords::NotTold,
        left_running: RunsOn::Nothing,
    };
    vec![
        at(began, Said::Works { turn: turn() }),
        at(began + 1, words),
        at(ended, rests),
    ]
}

fn holder() -> PathBuf {
    let test = std::env::current_exe().unwrap();
    let above = test.ancestors();
    let mut built = above.map(|folder| folder.join("examples/holds_terminals"));
    built
        .find(|program| program.is_file())
        .expect("the holder is built")
}

impl Desk {
    fn with_agents_at_work() -> Self {
        let desk = Self::new();
        desk.write_program("home/bin/claude", WORKS_ON);
        desk.reads(Vec::new());
        desk
    }

    fn reads(&self, said: Vec<Heard>) -> Arc<Files> {
        let files = Arc::new(Files {
            hold: Mutex::new(said),
            told: Mutex::default(),
            asked: Mutex::default(),
        });
        self.work.tell_talks(files.clone());
        files
    }

    fn open(&self, message: &str) -> Uuid {
        let task = self.started(message);
        self.wait_for_begin(task.id);
        self.wait_for_agent(task.id, Agent::Running);
        task.id
    }

    fn closes(&self) {
        // Else the time of a turn that is over and the time of the close may be one.
        thread::sleep(Duration::from_millis(5));
        self.work.stop();
        let shells = self.work.host.list().unwrap();
        let shells = shells
            .iter()
            .filter_map(|one| self.work.host.shell_of(&one.id));
        let shells: Vec<_> = shells.map(ProcessKey::pid).collect();
        self.work.leave(&holder(), &self.root).unwrap();
        // In the app the system's first process collects the shell of an Atlas that is gone.
        for shell in shells {
            let shell = rustix::process::Pid::from_raw(shell.cast_signed()).unwrap();
            thread::spawn(move || {
                let _ =
                    rustix::process::waitpid(Some(shell), rustix::process::WaitOptions::empty());
            });
        }
    }

    fn opens_again(&mut self, said: Vec<Heard>) -> Arc<Files> {
        self.work = self.another_atlas();
        let files = self.reads(said);
        self.work.takes_back_from(&self.root);
        files
    }

    #[track_caller]
    fn only_one_did(&self) -> DidMeanwhile {
        let WhileClosed { tasks, .. } = self.work.while_closed().expect("something came back");
        let [task] = tasks.as_slice() else {
            panic!("{tasks:?}")
        };
        task.did.clone()
    }

    fn cut_off(&self, id: Uuid) -> bool {
        let rows = self.work.list().unwrap();
        let mut rows = rows.iter();
        rows.find(|row| row.id == id).unwrap().cut_off.is_some()
    }

    fn lets_the_agents_leave(&self) {
        fs::write(self.at("home/said/leaves"), "").unwrap();
    }
}

#[test]
fn a_turn_that_ends_while_atlas_is_closed_is_an_end_of_the_same_task() {
    let mut desk = Desk::with_agents_at_work();
    let id = desk.open("fix login");
    let began = now();
    agent_of(&desk, id).hear("t", vec![works(began)], Instant::now());
    let before = desk.row(id);
    desk.closes();
    let ended = now() + 1;
    let files = desk.opens_again(turn_of_file(began, "All links work.", Ended::Whole, ended));

    let DidMeanwhile::Finished { at } = desk.only_one_did() else {
        panic!("{:?}", desk.only_one_did())
    };
    assert_eq!(at.epoch_ms(), i64::try_from(ended).unwrap());
    let after = desk.work.list().unwrap();
    assert_eq!(after[0].session, before.session);
    assert_eq!(after[0].terminals[0].id, before.terminals[0].id);
    assert_eq!(after[0].terminals[0].agent, Some(Agent::Running));
    assert!(!desk.cut_off(after[0].id));
    let ends = desk.work.ends().unwrap();
    let still_runs = StillRuns::Nothing;
    assert_eq!(ends[0].came.how, HowItEnded::AtRest { still_runs });
    let AgentTold::Words { text, .. } = &ends[0].came.told else {
        panic!("{ends:?}")
    };
    assert_eq!(text, "All links work.");
    let told = files.told.lock().unwrap().clone();
    let turn = format!("of-file-{began}");
    let expected = [
        format!("works {turn}"),
        "words All links work.".into(),
        format!("rests {turn}"),
    ];
    assert_eq!(told, expected, "whoever shows the talk is told all of it");
    let message = OwnMessage::new(Uuid::new_v4(), "Go on.").unwrap();
    let sent = desk.work.send(&after[0].terminals[0].id, &message);
    // The stand-in draws no input line.
    assert_eq!(
        sent.err(),
        Some(NotTyped::LineNotFound),
        "it was heard before"
    );
}

#[test]
fn a_turn_still_under_way_stays_the_one_turn_it_was_and_its_end_is_heard() {
    let mut desk = Desk::with_agents_at_work();
    let id = desk.open("fix login");
    let began = now();
    agent_of(&desk, id).hear("t", vec![works(began)], Instant::now());
    desk.closes();
    let files = desk.opens_again(turn_of_file(began, "Half.", Ended::NotTold, now()));
    assert_eq!(desk.only_one_did(), DidMeanwhile::Works {});
    assert_eq!(desk.work.ends().unwrap(), [], "nothing came of it yet");
    let told = files.told.lock().unwrap().clone();
    assert_eq!(
        told,
        [format!("works of-file-{began}"), "words Half.".into()]
    );

    desk.lets_the_agents_leave();
    let again = desk.work.list().unwrap()[0].id;
    desk.wait_for_agent(again, Agent::Ended { status: 0 });
    assert_eq!(desk.work.ends().unwrap().len(), 1, "it left before its end");
}

#[test]
fn what_the_service_gave_up_on_and_what_had_nothing_to_do_are_told_apart() {
    let mut desk = Desk::with_agents_at_work();
    let id = desk.open("fix login");
    let began = now();
    agent_of(&desk, id).hear("t", vec![works(began)], Instant::now());
    desk.closes();
    let by = FailedBy::RateLimit;
    let failed = turn_of_file(began, "No.", Ended::Failed { by }, now() + 1);
    desk.opens_again(failed);
    let did = desk.only_one_did();
    assert!(matches!(did, DidMeanwhile::Failed { .. }), "{did:?}");

    desk.closes();
    desk.opens_again(turn_of_file(began, "No.", Ended::Failed { by }, began + 2));
    assert_eq!(desk.only_one_did(), DidMeanwhile::Rested {});
    assert_eq!(desk.work.ends().unwrap().len(), 1, "it is noted once");
}

#[test]
fn an_agent_that_names_its_conversation_goes_on_with_that_one() {
    let mut desk = Desk::with_codex();
    let id = desk.started_with(&Codex, "fix login").id;
    desk.wait_for_name(id);
    let ends = || desk.work.ends().unwrap();
    until(|| ends().len() == 1, || format!("{:?}", ends()));
    desk.closes();
    let files = desk.opens_again(Vec::new());
    assert_eq!(desk.only_one_did(), DidMeanwhile::Rested {});
    let row = desk.work.list().unwrap().remove(0);
    assert_eq!(
        (row.program, row.session.to_string(), row.terminals[0].agent),
        ("codex", NAMED.into(), Some(Agent::Running))
    );
    let asked = files.asked.lock().unwrap().clone();
    assert_eq!(asked, [format!("codex {NAMED} {CODEXS_FILE}")]);
}

#[test]
fn a_task_without_a_file_is_still_at_work() {
    let mut desk = Desk::with_agents_at_work();
    let id = desk.open("fix login");
    agent_of(&desk, id).hear("t", vec![works(now())], Instant::now());
    desk.closes();
    let files = desk.opens_again(Vec::new());
    assert_eq!(desk.only_one_did(), DidMeanwhile::Works {});
    let told = files.told.lock().unwrap().clone();
    assert_eq!(told, ["other", "works of-before-1"]);
}

#[test]
fn an_agent_that_left_meanwhile_is_told_so_and_is_not_one_that_atlas_cut_off() {
    let mut desk = Desk::with_agents_at_work();
    desk.open("fix login");
    desk.closes();
    desk.lets_the_agents_leave();
    thread::sleep(Duration::from_millis(500));
    desk.opens_again(Vec::new());
    assert_eq!(desk.only_one_did(), DidMeanwhile::Left {});
    let row = desk.work.list().unwrap().remove(0);
    assert_eq!(row.terminals[0].agent, Some(Agent::Ended { status: 0 }));
    assert_eq!(row.cut_off, None);
}

#[test]
fn one_that_nobody_takes_back_is_cut_off_as_ever() {
    let mut desk = Desk::with_agents_at_work();
    let id = desk.open("fix login");
    agent_of(&desk, id).hear("t", vec![works(now())], Instant::now());
    desk.closes();
    fs::remove_dir_all(desk.at("home/kept")).unwrap();
    desk.opens_again(Vec::new());
    assert_eq!(desk.work.while_closed(), None);
    assert!(desk.work.list().unwrap().is_empty());
    assert_eq!(desk.running(), 0, "no agent runs that nobody can see");
}

#[test]
fn none_ends_because_it_is_asked_for_before_the_tasks_are_known() {
    let mut desk = Desk::with_agents_at_work();
    desk.open("fix login");
    desk.closes();
    desk.work = desk.one_that_knows_no_folder();
    desk.reads(Vec::new());
    desk.work.takes_back_from(&desk.root);
    assert_eq!(desk.work.take_back_what_was_left().came_back, 0);
    desk.keeps(&desk.work);
    assert_eq!(desk.work.take_back_what_was_left().came_back, 1);
}

/// Tests beside this one have holders too, and a folder says whose it is by a hash of this path.
fn holder_of(root: &Path) -> rustix::process::Pid {
    let hash = root.as_os_str().as_encoded_bytes().iter();
    let hash = hash.fold(0x811c_9dc5_u32, |hash, byte| {
        (hash ^ u32::from(*byte)).wrapping_mul(0x0100_0193)
    });
    let listed = std::process::Command::new("/usr/bin/pgrep")
        .args(["-f", &format!("atlas-{hash:08x}-")])
        .output()
        .unwrap();
    let pid = String::from_utf8(listed.stdout).unwrap();
    rustix::process::Pid::from_raw(pid.trim().parse().unwrap()).unwrap()
}

#[test]
fn while_their_holder_does_not_answer_nothing_is_opened_beside_them() {
    let mut desk = Desk::with_agents_at_work();
    let id = desk.open("fix login");
    agent_of(&desk, id).hear("t", vec![works(now())], Instant::now());
    desk.closes();
    let holder = holder_of(&desk.root);
    rustix::process::kill_process(holder, rustix::process::Signal::STOP).unwrap();
    desk.opens_again(Vec::new());
    let first = desk.work.take_back_what_was_left();
    rustix::process::kill_process(holder, rustix::process::Signal::CONT).unwrap();
    assert!(
        first.came_back == 0 && first.stays_held.is_some(),
        "{first:?}"
    );
    let row = desk.work.list().unwrap().remove(0);
    assert!(row.may_be_held && !row.can_continue && row.cut_off.is_none());

    let again = desk.work.take_back_what_was_left();
    assert!(
        again.came_back == 1 && again.stays_held.is_none(),
        "{again:?}"
    );
    assert!(desk.work.has_come_back_unseen());
    let row = desk.work.list().unwrap().remove(0);
    assert!(!row.may_be_held && !desk.work.has_come_back_unseen());
    assert_eq!(row.terminals[0].agent, Some(Agent::Running));
}

#[test]
fn a_server_in_a_project_s_own_folder_goes_on_and_an_idle_shell_does_not() {
    let mut desk = Desk::new();
    let project = desk.work.project_folder(&desk.at("shop")).unwrap();
    let [serves, idle] = [(); 2].map(|()| desk.work.open_terminal(project.id, SIZE).unwrap());
    let line = format!("touch '{}'; sleep 60\r", desk.at("began").display());
    desk.work.host.write(&serves, &line).unwrap();
    until(|| desk.at("began").exists(), || "it serves".into());
    desk.closes();
    desk.opens_again(Vec::new());
    let meanwhile = desk.work.while_closed().unwrap();
    assert_eq!(meanwhile.tasks, [], "no task did anything");
    let project = desk.work.project_folder(&desk.at("shop")).unwrap();
    let there: Vec<_> = project.terminals.iter().map(|one| &one.id).collect();
    assert_eq!(there, [&serves]);
    assert_ne!(serves, idle);
}
