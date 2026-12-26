//! SPIKE. One made-up task told by hooks, through both seams.
#![allow(
    clippy::all,
    clippy::pedantic,
    clippy::unwrap_used,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::disallowed_methods,
    reason = "a throwaway"
)]

mod as_a_program;
mod right_data;
mod script;
mod through_talk;

use std::time::Instant;

use as_a_program::AsAProgram;
use script::{Step, the_rows, the_task};
use through_talk::ThroughTalk;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Claims {
    Rests,
    Works,
    Asks,
    NotKnown,
    Gone,
}

pub trait Way {
    fn does(&mut self, step: &Step);
    fn rows(&self) -> Vec<String>;
    fn claims(&self) -> Claims;
}

fn plays<W: Way>(mut way: W, steps: &[Step]) -> W {
    steps.iter().for_each(|step| way.does(step));
    way
}

/// Each claim that is false: a row that is none of the truth and does not say so of itself, the same row
/// twice, a wrong order, a wrong standing.
fn false_claims(way: &impl Way) -> Vec<String> {
    let truth = the_rows();
    let mut wrong = Vec::new();
    let mut from = 0;
    for row in way.rows() {
        if row.contains("[NotTaken]") {
            wrong.push(row);
            continue;
        }
        let says_so = row.contains("Interrupted")
            || row.ends_with(']')
            || row.contains("QuestionWithdrawn")
            || row.contains("EndedEarly");
        if says_so {
            continue;
        }
        match truth.iter().skip(from).position(|known| *known == row) {
            Some(at) => from += at + 1,
            // Whole messages run together in one row: counted once, apart, so that it hides nothing else.
            None if joined(&row, from) => {}
            None => wrong.push(row),
        }
    }
    if !matches!(way.claims(), Claims::Rests | Claims::NotKnown) {
        wrong.push(format!("stands as {:?}", way.claims()));
    }
    wrong
}

/// The words of several messages, whole and in order, with no line between them.
fn joined(row: &str, from: usize) -> bool {
    let Some(mut rest) = row.strip_prefix("agent: ") else {
        return false;
    };
    let mut parts = 0;
    for said in the_rows()
        .into_iter()
        .skip(from)
        .filter_map(|row| row.strip_prefix("agent: "))
    {
        if let Some(after) = rest.strip_prefix(said) {
            (rest, parts) = (after, parts + 1);
        }
    }
    rest.is_empty() && parts > 1
}

/// A row of the truth that is not there, where nothing says that something is missing.
fn silent_gaps(way: &impl Way, full: &[String]) -> usize {
    let rows = way.rows();
    let says_so = rows
        .iter()
        .any(|row| row.ends_with(']') || row.contains("Interrupted"));
    let all = rows.join("\n");
    let missing = full
        .iter()
        .filter(|row| !all.contains(row.split_once(": ").map_or(row.as_str(), |(_, text)| text)));
    if says_so || way.claims() == Claims::NotKnown {
        0
    } else {
        missing.count()
    }
}

fn report(name: &str, way: &impl Way) -> (usize, usize) {
    let (rows, wrong) = (way.rows(), false_claims(way));
    let missing = the_rows()
        .iter()
        .filter(|row| !rows.iter().any(|shown| shown == *row))
        .count();
    println!(
        "{name}: {} rows, {missing} of {} missing, {} false, stands {:?}",
        rows.len(),
        the_rows().len(),
        wrong.len(),
        way.claims()
    );
    rows.iter().for_each(|row| println!("    {row:?}"));
    wrong.iter().for_each(|row| println!("  ! {row:?}"));
    (missing, wrong.len())
}

#[test]
fn the_task_as_it_was() {
    let now = Instant::now();
    let a = plays(AsAProgram::new(now), &the_task());
    report("A", &a);
    println!(
        "  refused {:?}, entered {:?}, allowed {:?}",
        a.refused, a.program.entered, a.program.allowed
    );
    let b = plays(ThroughTalk::new(now), &the_task());
    report("B", &b);
    assert_eq!(b.rows(), the_rows());
    assert_eq!(
        b.terminal.entered,
        ["How many lamps are there?", "And which are lit?"]
    );
    assert_eq!(b.terminal.answered.len(), 1);
}

/// Every single hook lost, and every two neighbours in the other order, and each word said twice.
#[test]
fn what_goes_wrong_on_the_way() {
    let now = Instant::now();
    let task = the_task();
    let hooks: Vec<usize> = (0..task.len())
        .filter(|at| matches!(task[*at], Step::Hook(_)))
        .collect();
    let mut table = [[0_usize; 3]; 2];
    let mut silent = [0_usize; 2];
    let full = (
        plays(AsAProgram::new(now), &task).rows(),
        plays(ThroughTalk::new(now), &task).rows(),
    );
    let mut without: Vec<(String, Vec<Step>)> = Vec::new();
    for at in &hooks[1..] {
        let mut steps = task.clone();
        steps.remove(*at);
        without.push((format!("lost {at}"), steps));
    }
    let lost = without.len();
    for pair in hooks
        .windows(2)
        .filter(|pair| pair[1] == pair[0] + 1 && pair[0] > 0)
    {
        // Two that Claude Code waits for cannot swap; a line shown beside anything can.
        let shown = |at: usize| matches!(&task[at], Step::Hook(report) if report["hook_event_name"] == "MessageDisplay");
        if shown(pair[0]) || shown(pair[1]) {
            let mut steps = task.clone();
            steps.swap(pair[0], pair[1]);
            without.push((format!("swapped {}", pair[0]), steps));
        }
    }
    for (n, (name, steps)) in without.iter().enumerate() {
        let kind = usize::from(n >= lost);
        let (a, b) = (
            plays(AsAProgram::new(now), steps),
            plays(ThroughTalk::new(now), steps),
        );
        let (wrong_a, wrong_b) = (false_claims(&a), false_claims(&b));
        table[0][kind] += usize::from(!wrong_a.is_empty());
        table[1][kind] += usize::from(!wrong_b.is_empty());
        if kind == 0 {
            silent[0] += usize::from(silent_gaps(&a, &full.0) > 0);
            silent[1] += usize::from(silent_gaps(&b, &full.1) > 0);
        }
        println!(
            "{name}: A {wrong_a:?}\n    B {wrong_b:?} {:?}, silent {} {}",
            b.claims(),
            silent_gaps(&a, &full.0),
            silent_gaps(&b, &full.1)
        );
    }
    let mut twice = (AsAProgram::new(now), ThroughTalk::new(now));
    (twice.0.twice, twice.1.twice) = (true, true);
    let (a, b) = (plays(twice.0, &task), plays(twice.1, &task));
    table[0][2] = false_claims(&a).len();
    table[1][2] = false_claims(&b).len();
    println!(
        "runs with a false claim: of {lost} lost, of {} swapped; false claims with each word twice",
        without.len() - lost
    );
    println!(
        "A {:?}\nB {:?}\nlosses nothing says of: A {} B {}",
        table[0], table[1], silent[0], silent[1]
    );
    assert_eq!(b.rows(), the_rows());
}

/// Stop is pressed and Claude Code says nothing of it. The program is the person's own.
#[test]
fn a_stop_nobody_answers() {
    let now = Instant::now();
    let mut a = plays(AsAProgram::new(now), &the_task()[..6]);
    a.conversation.stop(a.now);
    a.does(&Step::Passes(6));
    let mut b = plays(ThroughTalk::new(now), &the_task()[..6]);
    b.talk.stop(b.now);
    b.follow();
    b.passes(6);
    println!(
        "A would end the person's program {} times, B {} times; B pressed Escape {}",
        a.ends_the_program, 0, b.terminal.escapes
    );
    assert_eq!(
        (a.ends_the_program, b.terminal.escapes, b.claims()),
        (1, 1, Claims::Works)
    );
    b.passes(60);
    assert_eq!(b.claims(), Claims::NotKnown);
}

/// Its end is told before its last line: it is not over until that line, or what the end read, is there.
#[test]
fn an_end_before_its_last_line() {
    let whole = "agent: There are three lamps.\nI wrote it down.";
    let mut steps = the_task()[..17].to_vec();
    steps.drain(13..15);
    let mut way = plays(ThroughTalk::new(Instant::now()), &steps);
    assert_eq!(way.claims(), Claims::Works);
    way.does(&the_task()[17]);
    assert_eq!((way.claims(), way.rows().last().unwrap().as_str()), (Claims::Rests, whole));
    let mut way = plays(ThroughTalk::new(Instant::now()), &steps);
    way.passes(3);
    assert_eq!((way.claims(), way.rows().last().unwrap().as_str()), (Claims::Rests, whole));
    // The line comes after all, and says nothing new.
    way.does(&the_task()[17]);
    assert_eq!((way.claims(), way.rows().last().unwrap().as_str()), (Claims::Rests, whole));
}
