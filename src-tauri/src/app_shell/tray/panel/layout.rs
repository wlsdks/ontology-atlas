//! Where everything in the panel stands and what it says there: numbers and words, and nothing drawn.
//! The numbers are points from the top left corner of what holds them.

mod card;
mod plan_use;
#[cfg(test)]
pub(super) mod tests;
mod this_mac;

use atlas_contract::Moment;
use objc2_foundation::{NSPoint, NSRect, NSSize};
use unicode_segmentation::UnicodeSegmentation;

use super::super::by_itself::Cleared;
use super::super::rows::{Named, Session, Shown, State, Statement, named};
use super::super::words::Language;
use super::asked::Cards;
use super::keys::Stop;
use super::leaders::Figures;
use super::moru::{self, Pose};
use super::words::asked::Status;
use super::words::{Length, Said, Waited, listed};
use crate::app_shell::asks_of_tasks::Answer;
use agent_programs::plan_use::Plan;

pub(super) use self::card::RING_AROUND;
pub(super) use crate::app_shell::paint::rect;

pub(super) const WIDTH: f64 = 420.0;
const PADDING: f64 = 8.0;
const ROW_WIDTH: f64 = WIDTH - 2.0 * PADDING;
const TWO_LINES: f64 = 56.0;
const ONE_LINE: f64 = 28.0;
const UNFOLDED: f64 = 24.0;
/// More scroll in their own place, so that one group never pushes the other out of sight.
const UNFOLDED_AT_ONCE: usize = 8;
const BELOW_UNFOLDED: f64 = 6.0;
const BETWEEN_RAISED: f64 = 6.0;
const BETWEEN_KINDS: f64 = 8.0;
/// Between the sunken ground, which ends the rows by itself, and the foot.
const BELOW_WELL: f64 = 4.0;
const HAIRLINE: f64 = 1.0;
const FOOT: f64 = 33.0;
const FOOT_BELOW_LEAVES: f64 = 30.0;
/// Where the foot's words begin and end, and the hairline over them with one.
const FOOT_LEFT: f64 = 18.0;
const RIGHT: f64 = 402.0;
/// How much wider than its word a press at the foot is, on each side.
const AROUND_WORD: f64 = 8.0;
/// Of a row: its compass, below the middle of Moru in the first, and the text beside it.
const MORU_LEFT: f64 = 5.0;
const COMPASS_LEFT: f64 = 26.0;
const COMPASS: f64 = 30.0;
const TEXT_LEFT: f64 = 78.0;
/// Where what a line is about begins, at the left of the panel.
const LABEL_LEFT: f64 = FOOT_LEFT - PADDING;
const TEXT_RIGHT: f64 = RIGHT - PADDING;
const BESIDE_BUTTON: f64 = 11.0;
const BUTTON_HEIGHT: f64 = 28.0;
const BESIDE_BUTTON_WORD: f64 = 12.0;
const BESIDE_PROJECT: f64 = 6.0;
const BESIDE_LABEL: f64 = 10.0;
const WORKTREE_AT_LEAST: f64 = 80.0;
const NAME_LINE: f64 = 19.0;
const LINE: f64 = 17.0;
/// Where a row has a second line under it.
const FIRST_LINE_TOP: f64 = (TWO_LINES - NAME_LINE - LINE) / 2.0;

/// What tells one part from every other for as long as the panel stands open.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Name {
    /// A wait that ended is another part in the same place, so that the one fades into the other.
    Session {
        agent: String,
        waits_no_more: bool,
    },
    /// Of a task that asks to run a command, by its session here.
    Card(String),
    Of(String, Piece),
    Statement,
    Group(Group),
    Unfolded(Group, String),
    /// What Atlas did with nobody pressing.
    ByItself,
    /// What the figures of this Mac stand on.
    Well,
    /// By its place among them.
    Plan(usize),
    PlansWell,
    Figure(Figure),
    Hairline,
    Leaves,
    Cancel,
    Window,
    Quit,
}

/// A part of a card. One that looks otherwise is another, so that the one fades into the other; the
/// number is that of the request, from the top.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Piece {
    Ground { is_raised: bool },
    Box(usize),
    Compass(Compass),
    Names,
    Folder { is_settled: bool },
    Command { at: usize, is_settled: bool },
    Note(usize),
    Unusual(usize),
    Allow(usize),
    Deny(usize),
    Status(usize, Status),
    Divider(usize),
    Others,
    Open,
}

impl Name {
    /// The other part in the same place, of a session whose wait began or ended.
    pub(super) fn as_it_was(&self) -> Option<Self> {
        let Self::Session {
            agent,
            waits_no_more,
        } = self
        else {
            return None;
        };
        Some(Self::Session {
            agent: agent.clone(),
            waits_no_more: !waits_no_more,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Group {
    Works,
    Idle,
    Ports,
}

/// What this Mac spends, but for its ports, which unfold as a group does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Figure {
    Cpu,
    Memory,
    Disk,
    Heat,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Press {
    /// That session, by its agent.
    Session(String),
    Fold(Group),
    Answer {
        ask: String,
        answer: Answer,
    },
    ReadAgain,
    /// Moru was poked often enough.
    Show,
    Resources,
    Agents,
    Window,
    SessionStatus,
    Stay,
    Quit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Compass {
    NeedsYou,
    Trouble,
    NothingKnown,
    Quiet,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Style {
    Name,
    Worktree,
    Line,
    /// A line whose figures are all as wide.
    Figures,
    Button,
    /// Every letter as wide.
    Command,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Ink {
    First,
    Second,
    Third,
    /// Something the person should know of now.
    Alarm,
}

/// A colour without a word of its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Ground {
    Named,
    Others,
}

/// How much of a whole is used, in cells: by the one that is named, then by all others.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Bar {
    pub(super) frame: NSRect,
    pub(super) cells: u32,
    /// Each from 0 to 1.
    pub(super) named: f64,
    pub(super) others: f64,
    /// What is used is more than it should be.
    pub(super) is_alarm: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Text {
    pub(super) words: String,
    pub(super) frame: NSRect,
    pub(super) style: Style,
    pub(super) ink: Ink,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Shape {
    /// A row on a ground of its own: a session that waits.
    Raised,
    /// Two lines on the panel itself.
    Plain,
    /// Something of one line, which takes a ground under the pointer.
    Flat,
    /// The same within the ground of this Mac's figures.
    Sunk,
    Well,
    Hairline,
    /// It holds other parts and draws nothing.
    Card,
    /// What the parts of a card stand on.
    Ground {
        is_raised: bool,
    },
    /// What a command stands on.
    Box,
    /// Only what stands in it.
    Bare,
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Part {
    pub(super) name: Name,
    pub(super) frame: NSRect,
    pub(super) shape: Shape,
    pub(super) compass: Option<(Compass, NSRect)>,
    /// In place of the compass, in the first row alone.
    pub(super) moru: Option<(Pose, NSRect)>,
    pub(super) texts: Vec<Text>,
    /// Beside a word, the colour that stands for it in the bar.
    pub(super) squares: Vec<(NSRect, Ground)>,
    pub(super) bars: Vec<Bar>,
    /// Where the sign stands that tells apart what is wrong.
    pub(super) alarm: Option<NSRect>,
    pub(super) button: Option<Text>,
    /// Whether what it holds is unfolded, where it holds something.
    pub(super) unfolds: Option<bool>,
    pub(super) press: Option<Press>,
    /// What Return does where a pointer does nothing.
    pub(super) returns: Option<Press>,
    /// Its button was pressed, and what came of it is not known yet.
    pub(super) is_held: bool,
    /// Where a word goes on in the next row, though no space stands there.
    pub(super) marks: Vec<NSPoint>,
    /// It never touches what stands above or below it, however either looks.
    pub(super) keeps_apart: bool,
    /// Read aloud, whole.
    pub(super) spoken: String,
    pub(super) help: Option<String>,
    /// Of a card, each at its place in it.
    pub(super) parts: Vec<Self>,
}

impl Part {
    /// Where a pointer counts, if not all over it: the ring goes around the button of a card.
    pub(super) fn takes(&self) -> Option<NSRect> {
        let button = self.button.as_ref();
        let button = button.filter(|_| matches!(self.name, Name::Of(..)));
        button.map(|button| button.frame)
    }

    /// As it leaves a card: other words stand in its place at once, over its ground.
    pub(super) fn without_words(&self) -> Self {
        Self {
            compass: None,
            moru: None,
            texts: vec![],
            marks: vec![],
            press: None,
            button: self.button.as_ref().map(|button| Text {
                words: String::new(),
                ..button.clone()
            }),
            ..self.clone()
        }
    }

    const fn at(name: Name, frame: NSRect, shape: Shape) -> Self {
        Self {
            name,
            frame,
            shape,
            compass: None,
            moru: None,
            texts: vec![],
            squares: vec![],
            bars: vec![],
            alarm: None,
            button: None,
            unfolds: None,
            press: None,
            returns: None,
            is_held: false,
            marks: vec![],
            keeps_apart: false,
            spoken: String::new(),
            help: None,
            parts: vec![],
        }
    }

    const fn can_be_reached(&self) -> bool {
        self.press.is_some() || self.returns.is_some()
    }
}

/// Parts that scroll together where they are higher than their frame.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Area {
    pub(super) frame: NSRect,
    pub(super) content: f64,
    pub(super) parts: Vec<Part>,
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Layout {
    pub(super) height: f64,
    pub(super) rows: Area,
    /// Within the rows, each below its own line.
    pub(super) unfolded: Vec<(Group, Area)>,
    pub(super) foot: Area,
}

impl Layout {
    /// Every part a key can come to, from the top.
    pub(super) fn stops(&self) -> Vec<Stop<'_>> {
        let row = |part| Stop {
            part,
            is_inside: false,
        };
        let mut stops = vec![];
        for part in &self.rows.parts {
            stops.push(row(part));
            stops.extend(part.parts.iter().map(|part| Stop {
                part,
                is_inside: true,
            }));
            for (group, area) in &self.unfolded {
                if part.name == Name::Group(*group) {
                    stops.extend(area.parts.iter().map(row));
                }
            }
        }
        stops.extend(self.foot.parts.iter().map(row));
        stops.retain(|stop| stop.part.can_be_reached());
        stops
    }
}

impl Layout {
    /// The card that holds the answers to `ask`, and what of it must be in sight for a leave: all of it, or
    /// from its command to its answers where the whole is higher than `room`.
    pub(super) fn asked_in(&self, ask: &str, room: f64) -> Option<(&Name, NSRect)> {
        let is_its =
            |part: &&Part| matches!(&part.press, Some(Press::Answer { ask: of, .. }) if of == ask);
        let (card, answer) = self.rows.parts.iter().find_map(|card| {
            let answer = card.parts.iter().find(is_its)?;
            Some((card, answer))
        })?;
        let NSSize { width, height } = card.frame.size;
        if height <= room {
            return Some((&card.name, rect(0.0, 0.0, width, height)));
        }
        let Name::Of(_, Piece::Allow(at) | Piece::Deny(at)) = answer.name else {
            return None;
        };
        let is_box = |part: &&Part| matches!(part.name, Name::Of(_, Piece::Box(of)) if of == at);
        let top = card.parts.iter().find(is_box)?.frame.origin.y;
        let foot = answer.frame.origin.y + answer.frame.size.height;
        Some((&card.name, rect(0.0, top, width, foot - top)))
    }
}

/// What the layout is made with, besides what it shows.
pub(super) struct Setting<'a> {
    pub(super) language: Language,
    pub(super) now: Moment,
    pub(super) clock: &'a dyn Fn(Moment) -> String,
    /// The same of a moment to come.
    pub(super) ahead: &'a dyn Fn(Moment) -> String,
    /// How wide words are, drawn on one line.
    pub(super) width: &'a dyn Fn(&str, Style) -> f64,
    pub(super) unfolded: &'a [Group],
    pub(super) cards: &'a Cards,
    pub(super) cleared: Option<Cleared>,
    /// What the agents have used of their plans, and nothing where the person switched that off.
    pub(super) plans: &'a [Plan],
    /// None where the person switched load off.
    pub(super) figures: Option<&'a Figures>,
    /// How high the panel may be.
    pub(super) room: f64,
}

pub(super) fn layout(shown: &Shown, setting: &Setting<'_>) -> Layout {
    let writer = Writer { shown, setting };
    let mut two_lined: Vec<Part> = writer.two_lined();
    if let Some(first) = two_lined.first_mut() {
        writer.moru_stands_in(first);
    }
    let mut parts: Vec<Part> = vec![];
    let mut below = PADDING;
    for mut part in two_lined {
        if let Some(above) = parts.last() {
            below += between(above, &part);
        }
        part.frame.origin.y = below;
        below += part.frame.size.height;
        parts.push(part);
    }
    let mut unfolded = vec![];
    let mut is_first = true;
    let names_left = writer.names_left();
    for (group, label, sessions) in writer.groups() {
        if is_first {
            below += BETWEEN_KINDS;
            is_first = false;
        }
        let mut line = writer.group(group, label, sessions, names_left);
        line.frame.origin.y = below;
        below += ONE_LINE;
        let is_unfolded = line.unfolds == Some(true);
        parts.push(line);
        if is_unfolded {
            let area = writer.unfolded(group, sessions, below);
            below += area.frame.size.height + BELOW_UNFOLDED;
            unfolded.push((group, area));
        }
    }
    if let Some(cleared) = setting.cleared {
        let mut line = writer.by_itself(cleared);
        below += BETWEEN_KINDS;
        line.frame.origin.y = below;
        below += ONE_LINE;
        parts.push(line);
    }
    let mut foot = writer.foot();
    let mut above_foot = BETWEEN_KINDS;
    if let Some(plans) = writer.plans(setting.plans, below + BETWEEN_KINDS) {
        below += BETWEEN_KINDS + plans.height;
        parts.extend(plans.parts);
        above_foot = BELOW_WELL;
    }
    if let Some(figures) = setting.figures {
        below += BETWEEN_KINDS;
        let well = writer.well(figures, below);
        below += well.height;
        parts.extend(well.parts);
        unfolded.extend(well.ports.map(|area| (Group::Ports, area)));
        above_foot = BELOW_WELL;
    }
    let ends_on_a_well = parts.last().is_some_and(|part| part.shape == Shape::Sunk);
    if ends_on_a_well {
        foot.parts.retain(|part| part.name != Name::Hairline);
    }
    let below_rows = above_foot + foot.content + PADDING;
    let height = (below + below_rows).min(setting.room);
    let rows = Area {
        frame: rect(0.0, 0.0, WIDTH, height - below_rows),
        content: below,
        parts,
    };
    let foot = Area {
        frame: rect(0.0, height - PADDING - foot.content, WIDTH, foot.content),
        ..foot
    };
    Layout {
        height,
        rows,
        unfolded,
        foot,
    }
}

fn between(above: &Part, below: &Part) -> f64 {
    if below.shape == Shape::Raised || above.keeps_apart || below.keeps_apart {
        BETWEEN_RAISED
    } else {
        0.0
    }
}

struct Writer<'a> {
    shown: &'a Shown,
    setting: &'a Setting<'a>,
}

impl<'a> Writer<'a> {
    fn two_lined(&self) -> Vec<Part> {
        let waits = self.shown.waits.iter().map(|one| self.session(one));
        let has_card = |one: &Session| self.setting.cards.of(&one.agent).is_some();
        let has_card = self.shown.waits.iter().any(has_card);
        // It would push the foot down under the hand, to say what the card says better.
        let is_said =
            |one: &Statement| !(has_card && matches!(one, Statement::Calm | Statement::Reading));
        let statement = self.shown.statement.filter(is_said);
        let statement = statement.map(|one| self.statement(one));
        let others = self.shown.others.iter().map(|one| self.session(one));
        waits.chain(statement).chain(others).collect()
    }

    /// He says at a glance what the first row says in words.
    fn moru_stands_in(&self, first: &mut Part) {
        let is_all_calm = first.name == Name::Statement;
        let of_card = first.parts.iter_mut().find(|part| part.compass.is_some());
        let (part, left) = match of_card {
            Some(part) => {
                part.frame = rect(MORU_LEFT, 0.0, moru::WIDE, moru::HIGH);
                (part, 0.0)
            }
            None => (first, MORU_LEFT),
        };
        let Some((compass, _)) = part.compass.take() else {
            return;
        };
        let pose = match compass {
            Compass::NeedsYou => Pose::Calls,
            Compass::Trouble => Pose::Failed,
            Compass::Quiet if is_all_calm && !self.shown.works.is_empty() => Pose::Works,
            Compass::Quiet if is_all_calm && self.setting.cleared.is_some() => Pose::Tells,
            Compass::Quiet if is_all_calm => Pose::Dozes,
            Compass::Quiet | Compass::NothingKnown => Pose::Stands,
        };
        part.moru = Some((pose, rect(left, 0.0, moru::WIDE, moru::HIGH)));
    }

    fn session(&self, one: &Session) -> Part {
        if let Some(card) = self.setting.cards.of(&one.agent) {
            if card.has_command() {
                return self.card(one, card);
            }
            return self.row_of_task(one, card);
        }
        let lasts = self.lasts(one);
        let waited = self.waited(one.since_at);
        let is_outside_git = one.lives.is_none() && !one.is_in_background;
        let (compass, shape, said) = match one.state {
            State::Waits(wish) => (
                Compass::NeedsYou,
                Shape::Raised,
                if one.is_in_background {
                    Said::WaitsInBackground(wish)
                } else if is_outside_git {
                    Said::WaitsOutsideGit(wish, waited)
                } else {
                    Said::Waits(wish, waited)
                },
            ),
            State::WasWaiting(wish, at) => {
                let at = (self.setting.clock)(at);
                let second = self.say(Said::WasWaiting(wish, &at));
                return self.session_part(one, Compass::NothingKnown, Shape::Plain, &second, None);
            }
            State::MayWait => {
                let said = if one.is_in_background {
                    Said::MayWaitInBackground
                } else {
                    Said::MayWait
                };
                (Compass::NothingKnown, Shape::Plain, said)
            }
            State::Failed => (Compass::Trouble, Shape::Plain, Said::Failed(lasts)),
            State::WaitsNoMore | State::Works | State::Idle => {
                (Compass::Quiet, Shape::Plain, Said::WaitsNoMore)
            }
        };
        let opens = matches!(one.state, State::Waits(_) | State::Failed);
        let button = (opens && one.opens_in_work()).then_some(Said::OpenSession);
        self.session_part(one, compass, shape, &self.say(said), button)
    }

    fn session_part(
        &self,
        one: &Session,
        compass: Compass,
        shape: Shape,
        second: &str,
        button: Option<Said<'_>>,
    ) -> Part {
        let name = Name::Session {
            agent: one.agent.clone(),
            waits_no_more: one.state == State::WaitsNoMore,
        };
        let press = button.map(|button| (button, Press::Session(one.agent.clone())));
        let mut part = self.two_lines(name, compass, shape, Some(second), press);
        let right = text_right(part.button.as_ref());
        let worktree = one.worktree.as_deref();
        let names = self.names(
            (&one.project, Style::Name, Ink::First),
            (worktree, Style::Worktree),
            (TEXT_LEFT, right),
            (FIRST_LINE_TOP, NAME_LINE),
            one.task.is_some(),
        );
        part.keeps_apart = one.task.is_some() || one.state == State::WaitsNoMore;
        part.texts.splice(0..0, names);
        part.spoken = read_aloud(&[&one.project, worktree.unwrap_or_default(), second]);
        part.help = part.press.is_some().then(|| self.say(Said::OpensInWork));
        part
    }

    fn statement(&self, statement: Statement) -> Part {
        let at;
        let (compass, first, second, button) = match statement {
            Statement::Calm => (Compass::Quiet, Said::Calm, Some(Said::Scope), None),
            Statement::Lost {
                some_wait,
                last_read_at,
            } => {
                let first = if some_wait {
                    Said::UnknownBesides
                } else {
                    Said::Unknown
                };
                let second = if let Some(last_read_at) = last_read_at {
                    at = (self.setting.clock)(last_read_at);
                    Said::LastRead(&at)
                } else {
                    Said::NeverRead
                };
                let again = (Said::ReadAgain, Press::ReadAgain);
                (Compass::Trouble, first, Some(second), Some(again))
            }
            Statement::Reading => (Compass::NothingKnown, Said::Reading, None, None),
            Statement::NoFolder => (
                Compass::NothingKnown,
                Said::NoFolder,
                Some(Said::NoFolderWhy),
                Some((Said::OpenFolder, Press::Window)),
            ),
            Statement::SwitchedOff => (
                Compass::NothingKnown,
                Said::SwitchedOff,
                Some(Said::SwitchedOffWhy),
                Some((Said::OpenSettings, Press::SessionStatus)),
            ),
        };
        let second = second.map(|second| self.say(second));
        let second = second.as_deref();
        let name = Name::Statement;
        let mut part = self.two_lines(name, compass, Shape::Plain, second, button);
        let first = self.say(first);
        let right = text_right(part.button.as_ref());
        let top = if second.is_some() {
            FIRST_LINE_TOP
        } else {
            (TWO_LINES - NAME_LINE) / 2.0
        };
        let whole = self.cut(&first, Style::Name, right - TEXT_LEFT);
        part.spoken = read_aloud(&[&first, second.unwrap_or_default()]);
        let frame = rect(TEXT_LEFT, top, right - TEXT_LEFT, NAME_LINE);
        part.texts
            .insert(0, text(whole, frame, Style::Name, Ink::First));
        part
    }

    /// A row of 56 with its compass, second line and button, still without its first line.
    fn two_lines(
        &self,
        name: Name,
        compass: Compass,
        shape: Shape,
        second: Option<&str>,
        press: Option<(Said<'_>, Press)>,
    ) -> Part {
        let (button, press) = press
            .map(|(word, press)| {
                let word = self.say(word);
                let width = self.width(&word, Style::Button) + 2.0 * BESIDE_BUTTON_WORD;
                let top = (TWO_LINES - BUTTON_HEIGHT) / 2.0;
                let frame = rect(TEXT_RIGHT - width, top, width, BUTTON_HEIGHT);
                (text(word, frame, Style::Button, Ink::First), press)
            })
            .unzip();
        let right = text_right(button.as_ref());
        let top = FIRST_LINE_TOP + NAME_LINE;
        let ink = if shape == Shape::Raised {
            Ink::First
        } else {
            Ink::Second
        };
        let second = second.map(|second| {
            let words = self.cut(second, Style::Figures, right - TEXT_LEFT);
            let frame = rect(TEXT_LEFT, top, right - TEXT_LEFT, LINE);
            text(words, frame, Style::Figures, ink)
        });
        let compass_top = (TWO_LINES - COMPASS) / 2.0;
        Part {
            compass: Some((compass, rect(COMPASS_LEFT, compass_top, COMPASS, COMPASS))),
            texts: second.into_iter().collect(),
            button,
            press,
            ..Part::at(name, rect(PADDING, 0.0, ROW_WIDTH, TWO_LINES), shape)
        }
    }

    /// Each with its label.
    fn groups(&self) -> impl Iterator<Item = (Group, String, &'a [Session])> {
        let works = self.shown.works.as_slice();
        let idle = self.shown.idle.as_slice();
        let groups = [
            (Group::Works, Said::Works(works.len()), works),
            (Group::Idle, Said::Idle(idle.len()), idle),
        ];
        let groups = groups.into_iter();
        groups
            .filter(|(_, _, sessions)| !sessions.is_empty())
            .map(|(group, label, sessions)| (group, self.say(label), sessions))
    }

    /// Where the names of the groups begin: in the line of every other text, unless a label is wider.
    fn names_left(&self) -> f64 {
        let labels = self
            .groups()
            .map(|(_, label, _)| self.width(&label, Style::Figures));
        let widest = labels.fold(0.0, f64::max);
        TEXT_LEFT.max(LABEL_LEFT + widest + BESIDE_LABEL)
    }

    fn group(&self, group: Group, label: String, sessions: &[Session], left: f64) -> Part {
        let top = (ONE_LINE - LINE) / 2.0;
        let line = Part::at(
            Name::Group(group),
            rect(PADDING, 0.0, ROW_WIDTH, ONE_LINE),
            Shape::Flat,
        );
        let line = match sessions {
            [only] => self.one_alone(only, line, (left, top)),
            _ => self.several(group, sessions, line, (left, top)),
        };
        let spoken = read_aloud(&[&label, &line.spoken]);
        let frame = rect(LABEL_LEFT, top, left - BESIDE_LABEL - LABEL_LEFT, LINE);
        let label = text(label, frame, Style::Figures, Ink::Second);
        Part {
            spoken,
            texts: [label].into_iter().chain(line.texts).collect(),
            ..line
        }
    }

    /// It opens at once, so its line says what its row would.
    fn one_alone(&self, only: &Session, line: Part, (left, top): (f64, f64)) -> Part {
        let age = self.age(only, top);
        let worktree = only.worktree.as_deref();
        let mut texts = self.names(
            (&only.project, Style::Line, Ink::Second),
            (worktree, Style::Line),
            (left, age.frame.origin.x - BESIDE_LABEL),
            (top, LINE),
            false,
        );
        let spoken = read_aloud(&[&only.project, worktree.unwrap_or_default(), &age.words]);
        texts.push(age);
        let opens = only.opens_in_work();
        Part {
            spoken,
            texts,
            press: opens.then(|| Press::Session(only.agent.clone())),
            help: opens.then(|| self.say(Said::OpensInWork)),
            ..line
        }
    }

    fn several(
        &self,
        group: Group,
        sessions: &[Session],
        line: Part,
        (left, top): (f64, f64),
    ) -> Part {
        let told = named(sessions);
        let (Named::Projects(names) | Named::Worktrees { names, .. }) = &told;
        let shared = only_project(sessions).filter(|_| matches!(told, Named::Worktrees { .. }));
        let right = TEXT_RIGHT - 7.0 - BESIDE_LABEL;
        let is_unfolded = self.setting.unfolded.contains(&group);
        let mut texts = vec![];
        let mut left = left;
        if let Some(project) = shared {
            let least = if is_unfolded { 0.0 } else { WORKTREE_AT_LEAST };
            let words = self.cut(project, Style::Line, right - left - least);
            let frame = rect(left, top, self.width(&words, Style::Line), LINE);
            texts.push(text(words, frame, Style::Line, Ink::Second));
            left += frame.size.width + BESIDE_PROJECT;
        }
        // Unfolded, the names stand below.
        if !is_unfolded {
            let words = self.as_many_as_fit(&told, right - left);
            let frame = rect(left, top, right - left, LINE);
            texts.push(text(words, frame, Style::Line, Ink::Third));
        }
        let names = listed(names, self.setting.language);
        Part {
            spoken: read_aloud(&[shared.unwrap_or_default(), &names]),
            texts,
            unfolds: Some(is_unfolded),
            press: Some(Press::Fold(group)),
            ..line
        }
    }

    fn unfolded(&self, group: Group, sessions: &[Session], top: f64) -> Area {
        let has_one_project = only_project(sessions).is_some();
        let parts = sessions.iter().zip(0_u32..).map(|(one, row)| {
            let line = (UNFOLDED - LINE) / 2.0;
            let age = self.age(one, line);
            let (first, beside) = match &one.worktree {
                Some(worktree) if has_one_project => (worktree, None),
                worktree => (&one.project, worktree.as_deref()),
            };
            let right = age.frame.origin.x - BESIDE_LABEL;
            let mut texts = self.names(
                (first, Style::Line, Ink::Second),
                (beside, Style::Line),
                (TEXT_LEFT, right),
                (line, LINE),
                false,
            );
            let spoken = read_aloud(&[first, beside.unwrap_or_default(), &age.words]);
            texts.push(age);
            let opens = one.opens_in_work();
            let name = Name::Unfolded(group, one.agent.clone());
            let frame = rect(PADDING, f64::from(row) * UNFOLDED, ROW_WIDTH, UNFOLDED);
            Part {
                texts,
                press: opens.then(|| Press::Session(one.agent.clone())),
                spoken,
                help: opens.then(|| self.say(Said::OpensInWork)),
                ..Part::at(name, frame, Shape::Flat)
            }
        });
        scrolled(parts.collect(), top)
    }

    fn by_itself(&self, cleared: Cleared) -> Part {
        let top = (ONE_LINE - LINE) / 2.0;
        let ago = self.say(Said::Ago(self.since(cleared.ended_at)));
        let ago = self.at_right_end(ago, top);
        let what = self.say(Said::ClearedBuildCache);
        let size = self.say(Said::Freed(cleared.gigabytes));
        let mut texts = self.names(
            (&what, Style::Line, Ink::Second),
            (Some(&size), Style::Figures),
            (TEXT_LEFT, ago.frame.origin.x - BESIDE_LABEL),
            (top, LINE),
            false,
        );
        let spoken = read_aloud(&[&what, &size, &ago.words]);
        texts.push(ago);
        let frame = rect(PADDING, 0.0, ROW_WIDTH, ONE_LINE);
        Part {
            spoken,
            texts,
            press: Some(Press::Resources),
            help: Some(self.say(Said::OpensResources)),
            ..Part::at(Name::ByItself, frame, Shape::Flat)
        }
    }

    /// Its frame is set once the height of all is known.
    fn foot(&self) -> Area {
        let mut parts = vec![Part {
            frame: rect(FOOT_LEFT, 0.0, RIGHT - FOOT_LEFT, HAIRLINE),
            shape: Shape::Hairline,
            ..self.word(Name::Hairline, None, 0.0)
        }];
        let mut top = HAIRLINE;
        let mut height = FOOT;
        if self.shown.leaves {
            let leaves = self.word(Name::Leaves, Some((Said::Leaves, None)), top);
            let cancel = (Said::Cancel, Some(Press::Stay));
            parts.extend([leaves, self.word(Name::Cancel, Some(cancel), top)]);
            (top, height) = (top + FOOT, FOOT_BELOW_LEAVES);
        }
        let shift = (height - FOOT) / 2.0;
        for (name, word, press) in [
            (Name::Window, Said::Open, Press::Window),
            (Name::Quit, Said::Quit, Press::Quit),
        ] {
            let mut word = self.word(name, Some((word, Some(press))), top);
            word.frame.origin.y += shift;
            parts.push(word);
        }
        let content = top + height;
        Area {
            frame: rect(0.0, 0.0, WIDTH, content),
            content,
            parts,
        }
    }

    /// A word at the foot, on the left or on the right.
    fn word(&self, name: Name, word: Option<(Said<'_>, Option<Press>)>, top: f64) -> Part {
        let (word, press) =
            word.map_or_else(Default::default, |(word, press)| (self.say(word), press));
        let is_bold = name == Name::Cancel;
        let style = if is_bold { Style::Button } else { Style::Line };
        let width = self.width(&word, style);
        let is_right = matches!(name, Name::Cancel | Name::Quit);
        let left = if is_right { RIGHT - width } else { FOOT_LEFT };
        let ink = match name {
            Name::Cancel => Ink::First,
            Name::Quit => Ink::Third,
            _ => Ink::Second,
        };
        let line = rect(AROUND_WORD, (BUTTON_HEIGHT - LINE) / 2.0, width, LINE);
        let frame = rect(
            left - AROUND_WORD,
            top + (FOOT - BUTTON_HEIGHT) / 2.0,
            width + 2.0 * AROUND_WORD,
            BUTTON_HEIGHT,
        );
        Part {
            spoken: word.clone(),
            texts: vec![text(word, line, style, ink)],
            press,
            ..Part::at(name, frame, Shape::Flat)
        }
    }

    /// Two names on one line. The second is cut first, down to a width at which it still says something: in
    /// its middle, or at its end where it is a sentence.
    fn names(
        &self,
        (first, style, ink): (&str, Style, Ink),
        (beside, beside_style): (Option<&str>, Style),
        (left, right): (f64, f64),
        (top, high): (f64, f64),
        is_sentence: bool,
    ) -> Vec<Text> {
        let room = right - left;
        let (first, beside) = match beside {
            None => (self.cut(first, style, room), None),
            Some(beside) => {
                let left_over = room - BESIDE_PROJECT - self.width(first, style);
                let left_over = left_over.max(WORKTREE_AT_LEAST);
                let beside = if is_sentence {
                    self.cut_end(beside, beside_style, left_over)
                } else {
                    self.cut(beside, beside_style, left_over)
                };
                let left_over = room - BESIDE_PROJECT - self.width(&beside, beside_style);
                (self.cut(first, style, left_over), Some(beside))
            }
        };
        let width = self.width(&first, style);
        let beside = beside.map(|beside| {
            let frame = rect(
                left + width + BESIDE_PROJECT,
                top,
                self.width(&beside, beside_style),
                high,
            );
            let ink = if ink == Ink::First {
                Ink::Second
            } else {
                Ink::Third
            };
            text(beside, frame, beside_style, ink)
        });
        let first = text(first, rect(left, top, width, high), style, ink);
        [first].into_iter().chain(beside).collect()
    }

    /// Whole names only, and how many more there are. A first name alone may be cut.
    fn as_many_as_fit(&self, told: &Named<'_>, room: f64) -> String {
        let (Named::Projects(names) | Named::Worktrees { names, .. }) = told;
        let line = |count: usize, first: &str| {
            let others = names.iter().take(count).skip(1).copied();
            let some: Vec<&str> = [first].into_iter().chain(others).collect();
            let listed = listed(&some, self.setting.language);
            let left_out = names.len() - count;
            match *told {
                Named::Projects(_) if left_out == 0 => listed,
                Named::Projects(_) => self.say(Said::AndProjects(&listed, left_out)),
                Named::Worktrees { unnamed, .. } if left_out + unnamed == 0 => listed,
                Named::Worktrees { unnamed, .. } => {
                    self.say(Said::AndSessions(&listed, left_out + unnamed))
                }
            }
        };
        let Some(first) = names.first() else {
            return String::new();
        };
        (1..=names.len())
            .rev()
            .map(|count| line(count, first))
            .find(|line| self.width(line, Style::Line) <= room)
            .unwrap_or_else(|| {
                let beside = self.width(&line(1, ""), Style::Line);
                line(1, &self.cut(first, Style::Line, room - beside))
            })
    }

    /// Cut in the middle, never inside a syllable: two names mostly differ at their ends.
    fn cut(&self, words: &str, style: Style, room: f64) -> String {
        if self.width(words, style) <= room {
            return words.to_string();
        }
        let signs: Vec<&str> = words.graphemes(true).collect();
        let with = |kept: usize| {
            let (start, end) = (kept - kept / 2, kept / 2);
            let first: String = signs.iter().take(start).copied().collect();
            let last: String = signs.iter().skip(signs.len() - end).copied().collect();
            format!("{first}…{last}")
        };
        let (mut fits, mut too_long) = (0, signs.len());
        while too_long - fits > 1 {
            let middle = usize::midpoint(fits, too_long);
            if self.width(&with(middle), style) <= room {
                fits = middle;
            } else {
                too_long = middle;
            }
        }
        with(fits)
    }

    /// At the right end of a line, how long the session is as it is.
    fn age(&self, one: &Session, top: f64) -> Text {
        self.at_right_end(self.say(Said::Age(self.waited(one.since_at))), top)
    }

    fn at_right_end(&self, words: String, top: f64) -> Text {
        let width = self.width(&words, Style::Figures);
        let frame = rect(TEXT_RIGHT - width, top, width, LINE);
        text(words, frame, Style::Figures, Ink::Third)
    }

    fn waited(&self, since_at: Option<Moment>) -> Waited {
        let Some(since) = since_at else {
            return Waited::Unseen;
        };
        self.since(since).map_or(Waited::JustNow, Waited::For)
    }

    fn lasts(&self, one: &Session) -> Option<Length> {
        self.since(one.since_at?)
    }

    fn since(&self, since: Moment) -> Option<Length> {
        Length::of_ms(self.setting.now.epoch_ms() - since.epoch_ms())
    }

    fn width(&self, words: &str, style: Style) -> f64 {
        (self.setting.width)(words, style).ceil()
    }

    fn say(&self, said: Said<'_>) -> String {
        said.in_(self.setting.language)
    }
}

/// Unfolded rows in a place of their own.
fn scrolled(parts: Vec<Part>, top: f64) -> Area {
    let high = |count: usize| parts.iter().take(count).map(|one| one.frame.size.height);
    let content = high(parts.len()).sum();
    let more = parts.len() > UNFOLDED_AT_ONCE;
    // Half a row more says that there are others.
    let height = high(UNFOLDED_AT_ONCE).sum::<f64>() + if more { UNFOLDED / 2.0 } else { 0.0 };
    Area {
        frame: rect(0.0, top, WIDTH, height),
        content,
        parts,
    }
}

/// Where the text of a row must end.
fn text_right(button: Option<&Text>) -> f64 {
    button.map_or(TEXT_RIGHT, |button| button.frame.origin.x - BESIDE_BUTTON)
}

fn read_aloud(words: &[&str]) -> String {
    let said: Vec<&str> = words
        .iter()
        .copied()
        .filter(|one| !one.is_empty())
        .collect();
    said.join(", ")
}

const fn text(words: String, frame: NSRect, style: Style, ink: Ink) -> Text {
    Text {
        words,
        frame,
        style,
        ink,
    }
}

fn only_project(sessions: &[Session]) -> Option<&str> {
    let project = sessions.first()?.project.as_str();
    let is_of_it = |one: &Session| one.project == project;
    sessions.iter().all(is_of_it).then_some(project)
}
