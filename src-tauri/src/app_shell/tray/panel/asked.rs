//! The requests of started tasks as the panel shows them for as long as it stands open. Each is read once,
//! as its card comes; from then on a card keeps its words and its height, and only how it stands changes.
//! Nothing of it outlives the panel.

pub(super) mod command;

use std::collections::BTreeSet;
use std::time::{Duration, Instant};

use agent_talk::Wanted;
use atlas_contract::Moment;

use self::command::{MOST_ROWS, Room, Row, cut_into_lines, rows_of};
use super::layout::Style;
use super::words::asked::{Kind, Status};
use crate::app_shell::asks_of_tasks::{Answer, Became, Words};
use crate::app_shell::outside_window::sessions::{OfTask, Session, Shown, State};
use crate::app_shell::outside_window::spelled_out::{has_right_to_left, on_one_line, spelled_out};

pub(super) const COMMAND_WIDTH: f64 = 326.0;
const OUTSIDE_WIDTH: f64 = 343.0;
const OUTSIDE_ROWS: usize = 3;
const NOTE_WIDTH: f64 = 336.0;
const NOTE_LINES: usize = 2;
/// An answer that takes no longer says at once what became of it.
const SENDS_UNSEEN: Duration = Duration::from_millis(200);
/// What is said for less cannot be read.
const SENDING_IS_SEEN: Duration = Duration::from_millis(400);
/// The lists are read again within this after an answer.
const LISTS_FOLLOW: Duration = Duration::from_secs(1);

/// What of an earlier opening still holds for a request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum Earlier {
    UnderWay {
        answer: Answer,
        since: Instant,
    },
    /// Nobody can tell whether the answer arrived.
    InDoubt,
}

/// What the cards are made with.
pub(super) struct Sees<'a> {
    /// `None` for a request that waits no more.
    pub(super) words: &'a dyn Fn(&str) -> Option<Words>,
    pub(super) earlier: &'a dyn Fn(&str) -> Option<Earlier>,
    pub(super) width: &'a dyn Fn(&str, Style) -> f64,
    pub(super) now: Instant,
}

/// Not `Debug`, so that no word of it comes into a log.
pub(super) struct Command {
    pub(super) rows: Vec<Row>,
    /// Read aloud.
    pub(super) whole: String,
    /// The agent's own words, for the ear whole and for the eye in lines.
    pub(super) note: Option<(String, Vec<String>)>,
    /// A folder outside the task's, where the agent stands.
    pub(super) outside: Option<Vec<Row>>,
    pub(super) outside_sandbox: bool,
    pub(super) in_background: bool,
}

pub(super) enum Drawn {
    Command(Command),
    /// Only its kind is told.
    Other(Kind),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Stands {
    /// `after`: what a press that did not arrive says.
    Waits {
        after: Option<Status>,
    },
    Sending {
        answer: Answer,
        since: Instant,
        is_told: bool,
        became: Option<Status>,
    },
    Settled(Status),
}

pub(super) struct Ask {
    pub(super) id: String,
    asked_at: Option<Moment>,
    pub(super) drawn: Drawn,
    pub(super) stands: Stands,
    /// Atlas holds it still.
    is_held: bool,
    settled_at: Option<Instant>,
}

/// What the lists say of the session a card stands for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Listed {
    Waits,
    WaitsNot,
    Unknown,
}

pub(super) struct Card {
    session: Session,
    /// The first asked first.
    pub(super) asks: Vec<Ask>,
    listed: Listed,
}

/// How a card looks as a whole.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Mood {
    Waits {
        since_at: Option<Moment>,
    },
    /// Settled, and the session is known not to wait.
    Quiet,
    /// Settled, and it is not known whether the terminal still asks.
    NotKnown,
    /// Nobody can tell whether the answer arrived.
    InDoubt,
}

#[derive(Default)]
pub(super) struct Cards {
    cards: Vec<Card>,
    news: Vec<(String, Status)>,
}

impl Ask {
    pub(super) const fn is_open(&self) -> bool {
        !matches!(self.stands, Stands::Settled(_))
    }

    /// Where it is a command, the whole of it is drawn.
    pub(super) const fn command(&self) -> Option<&Command> {
        match &self.drawn {
            Drawn::Command(command) => Some(command),
            Drawn::Other(_) => None,
        }
    }

    fn settles(&mut self, status: Status, now: Instant) {
        self.stands = Stands::Settled(status);
        self.settled_at = Some(now);
    }

    /// Whether it stands otherwise than before.
    fn time_passes(&mut self, now: Instant) -> Option<Status> {
        let Stands::Sending {
            since,
            ref mut is_told,
            became,
            ..
        } = self.stands
        else {
            return None;
        };
        let lasted = now.saturating_duration_since(since);
        if let Some(status) = became
            && (!*is_told || lasted >= SENDS_UNSEEN + SENDING_IS_SEEN)
        {
            match status {
                Status::NotSent | Status::NotNoted => {
                    self.stands = Stands::Waits {
                        after: Some(status),
                    };
                }
                _ => self.settles(status, now),
            }
            return Some(status);
        }
        if !*is_told && lasted >= SENDS_UNSEEN {
            *is_told = true;
            return Some(Status::Sending);
        }
        None
    }

    /// Atlas holds it no more, or still.
    fn is_held(&mut self, is_held: bool, now: Instant) -> Option<Status> {
        self.is_held = is_held;
        let Stands::Waits { after } = self.stands else {
            return None;
        };
        if is_held {
            return None;
        }
        let status = if after.is_some() {
            Status::TooLate
        } else {
            Status::Gone
        };
        self.settles(status, now);
        Some(status)
    }
}

impl Card {
    fn new(session: Session, asks: Vec<Ask>) -> Self {
        Self {
            session,
            asks,
            listed: Listed::Unknown,
        }
    }

    pub(super) fn has_command(&self) -> bool {
        self.asks.iter().any(|ask| ask.command().is_some())
    }

    /// Those with no command to show that wait still, the first asked first.
    pub(super) fn others(&self) -> impl Iterator<Item = Kind> {
        let open = self.asks.iter().filter(|ask| ask.is_open());
        open.filter_map(|ask| match ask.drawn {
            Drawn::Other(kind) => Some(kind),
            Drawn::Command(_) => None,
        })
    }

    pub(super) fn mood(&self) -> Mood {
        if let Some(first) = self.asks.iter().find(|ask| ask.is_open()) {
            return Mood::Waits {
                since_at: first.asked_at,
            };
        }
        let last_waits = || Mood::Waits {
            since_at: self.session.since_at,
        };
        let is = |status: Status| {
            let mut asks = self.asks.iter();
            asks.any(|ask| ask.stands == Stands::Settled(status))
        };
        if is(Status::CannotTell) {
            let is_held = |ask: &Ask| ask.is_held;
            if self.asks.iter().any(is_held) {
                last_waits()
            } else {
                Mood::InDoubt
            }
        } else if is(Status::TooLate) || is(Status::Gone) {
            match self.listed {
                Listed::Waits => last_waits(),
                Listed::WaitsNot => Mood::Quiet,
                Listed::Unknown => Mood::NotKnown,
            }
        } else {
            Mood::Quiet
        }
    }

    /// Whether what the lists say of its session is this card already. After an answer that went, a wait
    /// that a newer list names is another one.
    fn stands_for_listed(&self, now: Instant) -> bool {
        let went = |ask: &Ask| {
            matches!(
                ask.stands,
                Stands::Settled(Status::Allowed | Status::Denied)
            ) && ask
                .settled_at
                .is_none_or(|at| now.saturating_duration_since(at) >= LISTS_FOLLOW)
        };
        !self.asks.iter().all(went)
    }

    fn task(&self) -> Option<&OfTask> {
        self.session.task.as_ref()
    }

    pub(super) fn name(&self) -> &str {
        let name = self.session.worktree.as_deref();
        name.unwrap_or(&self.session.project)
    }
}

impl Cards {
    pub(super) fn of(&self, agent: &str) -> Option<&Card> {
        self.cards.iter().find(|card| card.session.agent == agent)
    }

    /// As the panel opens: each task that asks has one card.
    pub(super) fn opens(shown: &mut Shown, sees: &Sees<'_>) -> Self {
        let mut cards = vec![];
        shown.waits.retain(|one| {
            let Some(task) = &one.task else {
                return true;
            };
            let asks = task.asks.iter();
            let asks: Vec<Ask> = asks.filter_map(|ask| read(one, ask, sees)).collect();
            let some = !asks.is_empty();
            if some {
                cards.push(Card::new(one.clone(), asks));
            }
            some
        });
        Self {
            cards,
            news: vec![],
        }
    }

    /// `shown` as it is known now, after `before`. A request that is new has a card of its own.
    pub(super) fn follow(&mut self, shown: &mut Shown, before: &Shown, sees: &Sees<'_>) {
        let (tasks, waits): (Vec<_>, Vec<_>) = std::mem::take(&mut shown.waits)
            .into_iter()
            .partition(|one| one.task.is_some());
        shown.waits = waits;
        let requested: BTreeSet<&str> = tasks
            .iter()
            .filter_map(|one| one.task.as_ref())
            .flat_map(|task| task.asks.iter().map(|(id, _)| id.as_str()))
            .collect();
        for card in &mut self.cards {
            let name = card.name().to_owned();
            for ask in &mut card.asks {
                if let Some(status) = ask.is_held(requested.contains(ask.id.as_str()), sees.now)
                    && matches!(ask.drawn, Drawn::Command(_))
                {
                    self.news.push((name.clone(), status));
                }
            }
        }
        for session in tasks {
            let Some(task) = &session.task else {
                continue;
            };
            let is_known = |id: &str| {
                let mut asks = self.cards.iter().flat_map(|card| &card.asks);
                asks.any(|ask| ask.id == id)
            };
            let new = task.asks.iter().filter(|(id, _)| !is_known(id));
            let new: Vec<_> = new.cloned().collect();
            if new.is_empty() {
                continue;
            }
            // A row that says already that this session waits becomes no card under the hand.
            let row = shown.sessions.get(&task.terminal).and_then(|agent| {
                let waits =
                    |one: &&Session| one.agent == *agent && matches!(one.state, State::Waits(_));
                before.waits.iter().find(waits)
            });
            if let Some(row) = row {
                shown.waits.push(row.clone());
                continue;
            }
            for (id, asked_at) in new {
                let mut own = session.clone();
                own.agent = format!("{} {id}", session.agent);
                own.since_at = asked_at;
                if let Some(ask) = read(&own, &(id, asked_at), sees) {
                    self.cards.push(Card::new(own, vec![ask]));
                }
            }
        }
        self.are_listed(shown, sees.now);
        let cards = self.cards.iter().map(|card| card.session.clone());
        shown.waits.extend(cards);
    }

    /// Takes from the lists what they say of each card's session, and the row of one that is a card.
    fn are_listed(&mut self, shown: &mut Shown, now: Instant) {
        for card in &mut self.cards {
            card.listed = Listed::Unknown;
            let terminal = card.task().map(|task| task.terminal.clone());
            let Some(agent) = terminal.and_then(|one| shown.sessions.get(&one)) else {
                continue;
            };
            let is_it = |one: &Session| one.agent == *agent;
            let rests = shown.works.iter().chain(&shown.idle);
            let failed = shown
                .others
                .iter()
                .filter(|one| matches!(one.state, State::Failed));
            card.listed = if shown.waits.iter().any(is_it) {
                Listed::Waits
            } else if rests.chain(failed).any(is_it) {
                Listed::WaitsNot
            } else {
                Listed::Unknown
            };
            if card.stands_for_listed(now) {
                let agent = agent.clone();
                shown.waits.retain(|one| one.agent != agent);
            }
        }
    }

    /// The person answers. `false` where that request takes no answer here, a second one above all.
    pub(super) fn sends(&mut self, id: &str, answer: Answer, now: Instant) -> bool {
        let mut asks = self.cards.iter_mut().flat_map(|card| &mut card.asks);
        let Some(ask) = asks.find(|ask| ask.id == id) else {
            return false;
        };
        let takes = ask.command().is_some() && matches!(ask.stands, Stands::Waits { .. });
        if takes {
            ask.stands = Stands::Sending {
                answer,
                since: now,
                is_told: false,
                became: None,
            };
        }
        takes
    }

    /// The first word on what became of an answer holds.
    pub(super) fn became(&mut self, id: &str, now_is: Became, now: Instant) {
        let mut asks = self.cards.iter_mut().flat_map(|card| &mut card.asks);
        let ask = asks.find(|ask| ask.id == id);
        if let Some(ask) = ask
            && let Stands::Sending { answer, became, .. } = &mut ask.stands
        {
            became.get_or_insert(match (now_is, *answer) {
                (Became::Sent, Answer::AllowOnce) => Status::Allowed,
                (Became::Sent, Answer::Deny) => Status::Denied,
                (Became::TooLate, _) => Status::TooLate,
                (Became::NotNoted, _) => Status::NotNoted,
                (Became::NotSent, _) => Status::NotSent,
                (Became::CannotTell, _) => Status::CannotTell,
            });
        }
        self.time_passes(now);
    }

    /// Whether anything stands otherwise.
    pub(super) fn time_passes(&mut self, now: Instant) -> bool {
        let mut changed = false;
        for card in &mut self.cards {
            let name = card.name().to_owned();
            for ask in &mut card.asks {
                let Some(status) = ask.time_passes(now) else {
                    continue;
                };
                changed = true;
                if status != Status::Sending {
                    self.news.push((name.clone(), status));
                }
            }
        }
        changed
    }

    pub(super) fn is_under_way(&self) -> bool {
        let mut asks = self.cards.iter().flat_map(|card| &card.asks);
        asks.any(|ask| matches!(ask.stands, Stands::Sending { .. }))
    }

    /// What became of a request, by the name of its task, each told once.
    pub(super) fn news(&mut self) -> Vec<(String, Status)> {
        std::mem::take(&mut self.news)
    }
}

/// `None` for one that waits no more.
fn read(session: &Session, ask: &(String, Option<Moment>), sees: &Sees<'_>) -> Option<Ask> {
    let (id, asked_at) = ask;
    let words = (sees.words)(id)?;
    let earlier = (sees.earlier)(id);
    let drawn = if earlier == Some(Earlier::InDoubt) {
        Drawn::Other(kind_of(&words.what))
    } else {
        drawn(session, &words, sees.width)
    };
    let stands = match earlier {
        Some(Earlier::UnderWay { answer, since }) => Stands::Sending {
            answer,
            since,
            is_told: false,
            became: None,
        },
        _ => Stands::Waits { after: None },
    };
    Some(Ask {
        id: id.clone(),
        asked_at: *asked_at,
        drawn,
        stands,
        is_held: true,
        settled_at: None,
    })
}

const fn kind_of(what: &Wanted) -> Kind {
    match what {
        Wanted::Command { .. } => Kind::Command,
        Wanted::Edit { .. } => Kind::Edit,
        Wanted::Write { .. } => Kind::Write,
        Wanted::Tool { .. } => Kind::Tool,
        Wanted::Plan { .. } => Kind::Plan,
        Wanted::Choice { .. } => Kind::Choice,
    }
}

/// The whole command as it is drawn, or only its kind where a part would be missing or read wrongly.
fn drawn(session: &Session, words: &Words, width: &dyn Fn(&str, Style) -> f64) -> Drawn {
    let other = Drawn::Other(kind_of(&words.what));
    let Some(plain) = words.what.plain_command() else {
        return other;
    };
    let folder = session.task.as_ref().map(|task| task.folder.as_str());
    let turns = [
        Some(plain.command),
        plain.note,
        words.elsewhere.as_deref(),
        Some(session.project.as_str()),
        session.worktree.as_deref(),
        folder,
    ];
    let turns = turns.into_iter().flatten().any(has_right_to_left);
    if turns || plain.command.trim().is_empty() {
        return other;
    }
    let of_command = |words: &str| width(words, Style::Command);
    let room = |width: f64, most_rows: usize| Room {
        width,
        most_rows,
        measure: &of_command,
    };
    let command = spelled_out(plain.command);
    let Some(rows) = rows_of(&command, &room(COMMAND_WIDTH, MOST_ROWS)) else {
        return Drawn::Other(Kind::LongCommand);
    };
    let outside = match &words.elsewhere {
        None => None,
        Some(folder) => {
            let rows = rows_of(&spelled_out(folder), &room(OUTSIDE_WIDTH, OUTSIDE_ROWS));
            let Some(rows) = rows else {
                return other;
            };
            Some(rows)
        }
    };
    let note = plain.note.map(on_one_line);
    let note = note.filter(|note| !note.trim().is_empty()).map(|note| {
        let note = note.replace(['“', '”'], "'");
        let of_note = |words: &str| width(words, Style::Line);
        let room = Room {
            width: NOTE_WIDTH,
            most_rows: NOTE_LINES,
            measure: &of_note,
        };
        let mut lines = cut_into_lines(&format!("“{}”", note.trim()), NOTE_LINES, &room);
        if let Some(last) = lines.last_mut()
            && last.ends_with('…')
        {
            last.push('”');
        }
        (note, lines)
    });
    Drawn::Command(Command {
        rows,
        whole: command,
        note,
        outside,
        outside_sandbox: plain.outside_sandbox,
        in_background: plain.in_background,
    })
}

#[cfg(test)]
#[path = "asked/tests.rs"]
pub(super) mod tests;
