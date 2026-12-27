//! Made-up turns in which calls overlap and a person saves between them, each with its own order of writes and
//! of ends. What one press leaves is held against the order in which the texts were really written.

use super::tests::{Folder, begins, receipt};
use super::*;

const STORIES: u64 = 40;
const FIRST: &str = "0";

/// Marsaglia's xorshift: the same story for the same number, on every machine.
struct Chance(u64);

impl Chance {
    fn of_story(number: u64) -> Self {
        let mut chance = Self(number.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
        for _ in 0..5 {
            chance.below(2);
        }
        chance
    }

    fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        let drawn = usize::try_from(self.0 >> 33).unwrap();
        drawn % limit
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Texts {
    EachOnce,
    /// So that a text comes back.
    OfFew,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Looks {
    AfterEachCall,
    /// As in a folder that takes long to read.
    AtTheEndAlone,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    FileTool,
    MapTool,
    Command,
}

struct Running {
    name: String,
    kind: Kind,
    /// Its texts before and after.
    wrote: Option<(String, String)>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum By {
    /// A tool that says what it wrote.
    TheAgent,
    SomebodyElse,
}

struct Story {
    keeper: TurnKeeper,
    folder: Folder,
    chance: Chance,
    texts: Texts,
    written: Vec<(By, String)>,
    running: Vec<Running>,
    told: Vec<String>,
}

impl Story {
    fn stands(&self) -> String {
        self.written.last().unwrap().1.clone()
    }

    fn writes(&mut self, by: By) -> (String, String) {
        let before = self.stands();
        let text = match self.texts {
            Texts::EachOnce => format!("t{}", self.written.len()),
            Texts::OfFew => [FIRST, "a", "b"][self.chance.below(3)].to_owned(),
        };
        self.folder.write("n.md", &text);
        self.written.push((by, text.clone()));
        (before, text)
    }

    fn begins(&mut self, number: usize) {
        let (kind, may) = match self.chance.below(4) {
            0 => (Kind::Command, CallMay::RunACommand),
            1 => (Kind::MapTool, CallMay::ChangeWithReceipts),
            _ => {
                let path = "n.md".to_owned();
                (Kind::FileTool, CallMay::ChangeFiles { paths: vec![path] })
            }
        };
        let name = format!("{kind:?} {number}");
        self.keeper.before_a_write(&name, may);
        self.told.push(format!("{name} begins"));
        let wrote = None;
        self.running.push(Running { name, kind, wrote });
    }

    fn goes_on(&mut self) {
        let place = self.chance.below(self.running.len());
        if self.running[place].wrote.is_none() {
            let by = match self.running[place].kind {
                Kind::Command => By::SomebodyElse,
                Kind::FileTool | Kind::MapTool => By::TheAgent,
            };
            let (before, after) = self.writes(by);
            let name = &self.running[place].name;
            self.told.push(format!("{name}: {before} to {after}"));
            self.running[place].wrote = Some((before, after));
            return;
        }
        let ended = self.running.remove(place);
        self.told.push(format!("{} ends", ended.name));
        let (before, after) = ended.wrote.unwrap();
        let rewrote = Rewrote {
            path: "n.md",
            before: Some(before.as_bytes()),
            before_is: BeforeIs::AsItStood,
            after: Some(after.as_bytes()),
        };
        let (rewrote, receipts) = match ended.kind {
            Kind::FileTool => (Some(&rewrote), Receipts::default()),
            Kind::Command => (None, Receipts::default()),
            Kind::MapTool => {
                let written = vec![receipt("n.md", Some(&before), Some(&after))];
                let finished_calls = 1;
                let receipts = Receipts {
                    written,
                    finished_calls,
                };
                (None, receipts)
            }
        };
        self.keeper.ended(&ended.name, rewrote, receipts);
    }

    fn of_number(number: u64, texts: Texts, looks: Looks) -> Self {
        let folder = Folder::new();
        folder.write("n.md", FIRST);
        let mut keeper = folder.keeper("one");
        begins(&mut keeper);
        if looks == Looks::AtTheEndAlone {
            keeper.open.as_mut().unwrap().last_scan = SLOW_SCAN * 2;
        }
        let mut story = Self {
            keeper,
            folder,
            chance: Chance::of_story(number),
            texts,
            written: vec![(By::SomebodyElse, FIRST.to_owned())],
            running: Vec::new(),
            told: Vec::new(),
        };
        let mut calls = 1 + story.chance.below(4);
        while calls > 0 || !story.running.is_empty() {
            match story.chance.below(6) {
                0 => {
                    let (before, after) = story.writes(By::SomebodyElse);
                    story.told.push(format!("person: {before} to {after}"));
                }
                1 | 2 if calls > 0 && story.running.len() < 3 => {
                    calls -= 1;
                    story.begins(calls);
                }
                _ if !story.running.is_empty() => story.goes_on(),
                _ => {}
            }
        }
        story.keeper.end();
        story
    }

    /// The last text that no tool of the agent wrote.
    fn somebodys(&self) -> usize {
        let mut texts = self.written.iter();
        texts.rposition(|(by, _)| *by != By::TheAgent).unwrap()
    }

    /// Nobody else wrote since the agent began to. A receipt gives no text, so the person is out of those of the
    /// map.
    fn can_go_back_whole(&self) -> bool {
        let is_told_of = |by: &str| self.told.iter().any(|line| line.starts_with(by));
        let agents = self.written.iter().position(|(by, _)| *by == By::TheAgent);
        agents.is_some_and(|first| self.somebodys() < first)
            && !is_told_of("Command")
            && !(is_told_of("MapTool") && is_told_of("person"))
    }
}

fn holds_in_each_story(texts: Texts, looks: Looks) {
    for number in 1..=STORIES {
        let story = Story::of_number(number, texts, looks);
        let changes = story.folder.changes("one");
        let is_listed = !changes.cannot_tell.is_empty() || !changes.changed_by_others.is_empty();
        let somebodys = story.somebodys();
        let expected = &story.written[somebodys].1;
        if !changes.groups.is_empty() {
            story.folder.undoes("one", None);
        }
        let left = story.folder.read("n.md");
        let told = format!("{number}: {:?} leaves {left}", story.told);
        if left == *expected {
            continue;
        }
        let is_the_agents_too =
            (story.written.iter()).any(|(by, text)| *by == By::TheAgent && text == expected);
        assert!(
            is_listed || is_the_agents_too,
            "it is lost and in no list: {told}"
        );
        if texts == Texts::EachOnce {
            let place = story.written.iter().position(|(_, text)| *text == left);
            assert!(place > Some(somebodys), "it is lost: {told}");
            assert!(
                !story.can_go_back_whole(),
                "all of it is the agent's: {told}"
            );
        }
    }
}

#[test]
fn no_order_of_calls_loses_a_person_s_text() {
    holds_in_each_story(Texts::EachOnce, Looks::AfterEachCall);
}

#[test]
fn no_order_of_calls_loses_a_person_s_text_in_a_folder_that_is_looked_at_once() {
    holds_in_each_story(Texts::EachOnce, Looks::AtTheEndAlone);
}

#[test]
fn no_text_that_comes_back_hides_a_person_s() {
    holds_in_each_story(Texts::OfFew, Looks::AfterEachCall);
}

#[test]
fn no_text_that_comes_back_hides_a_person_s_in_a_folder_that_is_looked_at_once() {
    holds_in_each_story(Texts::OfFew, Looks::AtTheEndAlone);
}
