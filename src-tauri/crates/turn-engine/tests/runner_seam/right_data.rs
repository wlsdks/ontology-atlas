//! The data stays right: each case says who owns it and what a crash, a reload or a second hand leaves.

use std::fs::{File, OpenOptions};
use std::io::{BufRead as _, BufReader, Write as _};
use std::path::PathBuf;
use std::time::Instant;

use turn_engine::CallState;
use turn_engine::talk::terminal::FromTerminal;
use turn_engine::talk::*;

use super::script::{Step, the_task};
use super::through_talk::{Notes, ThroughTalk};
use super::{Way, plays};

/// The task until its first question stands open.
fn asked(now: Instant) -> ThroughTalk {
    let way = plays(ThroughTalk::new(now), &the_task()[..7]);
    assert_eq!(way.page.stands, Standing::WaitsForPerson);
    way
}

fn ended_call(way: &mut ThroughTalk) {
    way.does(&the_task()[8]);
}

/// Two lines for a leave on the disk, as the act log has them.
struct OnDisk(PathBuf);

impl OnDisk {
    fn line(&self, line: &str) -> std::io::Result<()> {
        let mut file = OpenOptions::new().create(true).append(true).open(&self.0)?;
        writeln!(file, "{line}")?;
        file.sync_data()
    }

    /// What a later Atlas reads: a leave without an outcome is unknown, and never "nothing happened".
    fn unknown(&self) -> Vec<String> {
        let Ok(file) = File::open(&self.0) else {
            return Vec::new();
        };
        let lines: Vec<String> = BufReader::new(file).lines().map_while(Result::ok).collect();
        let done = |ask: &str| {
            lines.iter().any(|line| {
                line.strip_prefix("did ")
                    .is_some_and(|rest| rest.starts_with(ask))
            })
        };
        lines
            .iter()
            .filter_map(|line| line.strip_prefix("will "))
            .filter(|ask| !done(ask))
            .map(ToString::to_string)
            .collect()
    }
}

impl NoteBook for OnDisk {
    fn will(&mut self, ask: &ItemKey, _: &Answer) -> std::io::Result<()> {
        self.line(&format!("will {ask:?}"))
    }
    fn did(&mut self, ask: &ItemKey, how: &str) {
        let _ = self.line(&format!("did {ask:?} {how}"));
    }
}

#[test]
fn the_app_dies_between_a_leave_and_what_came_of_it() {
    let folder = tempdir("dies");
    for dies_at in 0..3 {
        let path = folder.join(format!("record-{dies_at}"));
        let mut way = asked(Instant::now());
        let mut book = OnDisk(path.clone());
        if dies_at > 0 {
            let (ask, _) = way.page.cards[0].clone();
            assert_eq!(
                way.talk.answer(&ask, Answer::AllowOnce, &mut book),
                Answered::Handed
            );
        }
        if dies_at == 2 {
            ended_call(&mut way);
            // `follow` gave the outcome to the notes in memory; the same words go to the disk.
            book.did(&ItemKey::new("ask-6"), "Completed");
        }
        drop(way);
        let unknown = OnDisk(path).unknown().len();
        // Before the line nothing was let go; after it, it is unknown until its outcome stands beside it.
        assert_eq!(unknown, [0, 1, 0][dies_at], "{dies_at}");
    }
    std::fs::remove_dir_all(folder).unwrap();
}

#[test]
fn the_page_reloads_between_an_allow_and_hearing_of_it() {
    let mut way = asked(Instant::now());
    assert_eq!(way.answers(Answer::AllowOnce), Answered::Handed);
    // The page is gone, and nobody reads: the outcome is recorded all the same.
    ended_call(&mut way);
    assert_eq!(way.notes.lines.len(), 2, "{:?}", way.notes.lines);
    assert!(way.notes.lines[1].contains("Completed"));
    // A new page is given what the fold holds, and draws the same as one that never left.
    let mut late = way.talk.page().clone();
    let from = way.shown.len();
    the_task()[9..].iter().for_each(|step| way.does(step));
    way.shown[from..].iter().for_each(|shown| late.take(shown));
    assert_eq!(late, way.page);
}

#[test]
fn a_leave_whose_end_is_never_told_is_unknown() {
    let mut way = asked(Instant::now());
    way.answers(Answer::AllowOnce);
    way.hears(FromTerminal::Ended(GoneBy::Itself));
    assert!(
        way.notes.lines[1].contains("Interrupted"),
        "{:?}",
        way.notes.lines
    );
    let Body::Call(call) = &way.page.lines[2].body else {
        panic!()
    };
    assert_eq!(call.state, CallState::Interrupted);
}

#[test]
fn two_hands_answer_one_question() {
    // Two windows.
    let mut way = asked(Instant::now());
    let (ask, _) = way.page.cards[0].clone();
    assert_eq!(way.answers(Answer::AllowOnce), Answered::Handed);
    assert_eq!(
        way.talk
            .answer(&ask, Answer::Refuse { reason: None }, &mut Notes::default()),
        Answered::NotWaiting
    );
    way.follow();
    assert_eq!(way.terminal.answered.len(), 1);
    // The terminal first.
    let mut way = asked(Instant::now());
    way.hears(FromTerminal::TouchedThere);
    assert_eq!(way.page.stands, Standing::WaitsElsewhere);
    assert_eq!(way.answers(Answer::AllowOnce), Answered::NotWaiting);
    assert!(way.terminal.answered.is_empty() && way.notes.lines.is_empty());
    // The terminal between the press and the line: it was noted, it did not arrive, and it says so.
    let mut way = asked(Instant::now());
    way.terminal.hook_is_gone = true;
    way.answers(Answer::AllowOnce);
    assert_eq!(way.page.stands, Standing::WaitsElsewhere);
}

#[test]
fn a_full_disk_lets_nothing_go() {
    let mut way = asked(Instant::now());
    way.notes.disk_is_full = true;
    assert_eq!(way.answers(Answer::AllowOnce), Answered::NotNoted);
    assert!(way.terminal.answered.is_empty());
    assert_eq!(way.page.stands, Standing::WaitsForPerson);
    // Its question still stands in the terminal, and a refusal needs the disk as little as that does.
    way.notes.disk_is_full = false;
    assert_eq!(way.answers(Answer::AllowOnce), Answered::Handed);
}

#[test]
fn the_computer_sleeps_in_a_turn() {
    let mut way = plays(ThroughTalk::new(Instant::now()), &the_task()[..6]);
    assert_eq!(way.page.stands, Standing::Works);
    way.talk.woke();
    way.follow();
    assert_eq!(way.page.stands, Standing::NotHeard);
    ended_call(&mut way);
    assert_eq!(way.page.stands, Standing::Works);
}

#[test]
fn its_own_file_is_right_where_the_two_differ() {
    let mut way = plays(ThroughTalk::new(Instant::now()), &the_task());
    let person = |of: &str, text: &str| Kept::Person {
        of: ItemKey::new(of),
        text: text.to_string(),
    };
    let words = |of: &str, text: &str| Kept::Words {
        of: ItemKey::new(of),
        voice: Voice::Agent,
        text: text.to_string(),
    };
    let file = || {
        vec![
            person("f1", "How many lamps are there?"),
            words("f2", "Four."),
            person("f3", "Turn them off"),
            words("f4", "They are off."),
        ]
    };
    way.says(vec![Said::Before(file())]);
    assert_eq!(way.page.lines.len(), 4);
    assert!(matches!(&way.page.lines[1].body, Body::Words { text, .. } if text == "Four."));
    // Read again, it changes nothing.
    let shown = way.shown.len();
    way.says(vec![Said::Before(file())]);
    assert_eq!(way.shown.len(), shown);
    // The file is read while a turn is open: what is being said stays.
    way.does(&Step::Sends("More?"));
    let mut said = file();
    said.remove(0);
    way.says(vec![
        Said::Works(Some(ItemKey::new("turn-9"))),
        Said::Before(said),
    ]);
    assert!(way.page.lines.len() >= 3);
}

#[test]
fn never_sent_into_a_menu() {
    for before in [None, Some("half a ".to_string())] {
        let mut way = plays(ThroughTalk::new(Instant::now()), &the_task()[..1]);
        way.terminal.input = before;
        way.does(&Step::Sends("1"));
        assert!(way.terminal.entered.is_empty());
        assert_eq!(way.rows(), ["person: 1 [NotTaken]"]);
        assert_eq!(way.page.stands, Standing::WaitsElsewhere);
    }
    // Taken by the keys and never said back: not "sent".
    let mut way = plays(ThroughTalk::new(Instant::now()), &the_task()[..2]);
    way.passes(4);
    assert_eq!(
        way.rows(),
        ["person: How many lamps are there? [NotConfirmed]"]
    );
}

fn tempdir(name: &str) -> PathBuf {
    let folder = std::env::temp_dir().join(format!("runner-seam-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    folder
}

/// No word of the vocabulary changes a question that stands open, so an answer is for what was shown.
#[test]
fn a_question_that_stands_is_not_changed() {
    let mut way = asked(Instant::now());
    let (ask, what) = way.page.cards[0].clone();
    let other = Wanted::Leave {
        tool: "Bash".to_string(),
        input: None,
    };
    way.says(vec![Said::Asks(Ask {
        right: RightToAnswer::of(ask.clone()),
        what: other,
    })]);
    assert_eq!(way.page.cards, [(ask.clone(), what)]);
    way.answers(Answer::AllowOnce);
    // Said again after its answer, it does not stand up again.
    way.says(vec![Said::Asks(Ask {
        right: RightToAnswer::of(ask),
        what: Wanted::Plan {
            plan: String::new(),
        },
    })]);
    assert!(way.page.cards.is_empty());
}
