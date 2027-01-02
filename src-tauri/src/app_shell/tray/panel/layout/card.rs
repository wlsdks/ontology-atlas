//! The card of a started task that asks: its task and folder, each command whole, and the answers under it.
//! Every part stands at its place from the card's own top left corner.

use objc2_foundation::{NSPoint, NSRect};

use super::super::asked::command::{Room, Row, cut_into_lines};
use super::super::asked::{Ask, Card, Command, Mood, Stands};
use super::super::words::Said;
use super::super::words::asked::{Asked, Kind, Status};
use super::{
    BESIDE_BUTTON_WORD, BUTTON_HEIGHT, COMPASS, COMPASS_LEFT, Compass, FIRST_LINE_TOP, HAIRLINE,
    Ink, LINE, NAME_LINE, Name, PADDING, Part, Piece, Press, ROW_WIDTH, Shape, Style, TEXT_LEFT,
    TEXT_RIGHT, TWO_LINES, Text, Writer, read_aloud, rect, text,
};
use crate::app_shell::asks_of_tasks::Answer;
use crate::app_shell::outside_window::sessions::{Session, Wish};

const LEFT: f64 = 10.0;
const WIDE: f64 = TEXT_RIGHT - LEFT;
const IN_BOX: f64 = 10.0;
const BOX_PADDING: f64 = 8.0;
const COMMAND_LINE: f64 = 18.0;
const ABOVE_NOTE: f64 = 6.0;
const ABOVE_UNUSUAL: f64 = 8.0;
const AROUND_BUTTONS: f64 = 10.0;
const BETWEEN_BUTTONS: f64 = 8.0;
const BESIDE_STATUS: f64 = 10.0;
const BETWEEN_ASKS: f64 = 12.0;
/// How far a ring goes around its button.
pub(in super::super) const RING_AROUND: f64 = 3.0;
const BESIDE_MARK: f64 = 3.0;

/// One card as it comes to stand, from the top.
struct Stack<'a> {
    writer: &'a Writer<'a>,
    session: &'a Session,
    parts: Vec<Part>,
    below: f64,
    /// Too late here, and the lists say that its terminal asks on.
    asks_on: bool,
}

impl<'a> Writer<'a> {
    pub(super) fn card(&'a self, session: &'a Session, card: &Card) -> Part {
        let mut stack = Stack {
            writer: self,
            session,
            parts: vec![],
            below: TWO_LINES,
            asks_on: matches!(card.mood(), Mood::Waits { .. })
                && !card.asks.iter().any(Ask::is_open),
        };
        let spoken = stack.head(card.mood());
        let has_others = card.asks.iter().any(|ask| ask.command().is_none());
        let commands = card
            .asks
            .iter()
            .filter_map(|ask| Some((ask, ask.command()?)));
        let commands: Vec<_> = commands.collect();
        let count = commands.len();
        for (at, (ask, command)) in commands.into_iter().enumerate() {
            if at > 0 {
                stack.divider(at);
            }
            let is_last = at + 1 == count && !has_others;
            stack.command(at, ask, command);
            let top = stack.below + AROUND_BUTTONS;
            stack.answers(at, (count > 1).then_some(count), ask, (top, is_last));
            if is_last {
                stack.open(top);
            }
            stack.below = top + BUTTON_HEIGHT + AROUND_BUTTONS;
        }
        if has_others {
            stack.divider(count);
            stack.others(&card.others().collect::<Vec<_>>());
        }
        let name = Name::Card(session.agent.clone());
        let mut whole = Part::at(
            name,
            rect(PADDING, 0.0, ROW_WIDTH, stack.below),
            Shape::Card,
        );
        for part in &mut stack.parts {
            if matches!(part.name, Name::Of(_, Piece::Ground { .. })) {
                part.frame = rect(0.0, 0.0, ROW_WIDTH, stack.below);
            }
        }
        whole.parts = stack.parts;
        whole.returns = Some(Press::Session(session.agent.clone()));
        whole.spoken = spoken;
        whole.keeps_apart = true;
        whole
    }

    fn asked(&self, asked: Asked<'_>) -> String {
        asked.in_(self.setting.language)
    }

    /// Words at one end of which a name stands that may be cut.
    fn around(&self, name: &str, room: f64, says: impl Fn(&str) -> String) -> (String, String) {
        let left_over = room - self.width(&says(""), Style::Figures);
        let cut = self.cut(name, Style::Figures, left_over.max(0.0));
        (says(&cut), says(name))
    }

    /// A task's row that shows no command.
    pub(super) fn row_of_task(&self, one: &Session, card: &Card) -> Part {
        let (compass, shape, said, opens) = match card.mood() {
            Mood::Waits { since_at } => {
                let waited = self.waited(since_at);
                let said = match card.others().next() {
                    Some(kind) => self.asked(Asked::Waits(kind, waited)),
                    None => self.say(Said::Waits(Wish::Leave, waited)),
                };
                (Compass::NeedsYou, Shape::Raised, said, true)
            }
            Mood::Quiet => {
                let said = self.say(Said::WaitsNoMore);
                (Compass::Quiet, Shape::Plain, said, false)
            }
            Mood::NotKnown | Mood::InDoubt => {
                let said = self.asked(Asked::Stands(Status::Gone));
                (Compass::NothingKnown, Shape::Plain, said, true)
            }
        };
        let button = opens.then_some(Said::OpenSession);
        self.session_part(one, compass, shape, &said, button)
    }
}

impl Stack<'_> {
    fn piece(&self, piece: Piece, frame: NSRect, shape: Shape) -> Part {
        let name = Name::Of(self.session.agent.clone(), piece);
        Part::at(name, frame, shape)
    }

    /// What it says read aloud.
    fn head(&mut self, mood: Mood) -> String {
        let (writer, session) = (self.writer, self.session);
        let (compass, is_raised, is_settled) = match mood {
            Mood::Waits { .. } => (Compass::NeedsYou, true, false),
            Mood::Quiet => (Compass::Quiet, false, true),
            Mood::NotKnown | Mood::InDoubt => (Compass::NothingKnown, true, true),
        };
        let bare = rect(0.0, 0.0, 0.0, 0.0);
        let ground = Shape::Ground { is_raised };
        let ground = self.piece(Piece::Ground { is_raised }, bare, ground);
        self.parts.push(ground);
        let top = (TWO_LINES - COMPASS) / 2.0;
        let place = rect(COMPASS_LEFT, top, COMPASS, COMPASS);
        self.parts.push(Part {
            compass: Some((compass, rect(0.0, 0.0, COMPASS, COMPASS))),
            ..self.piece(Piece::Compass(compass), place, Shape::Bare)
        });

        let room = TEXT_RIGHT - TEXT_LEFT;
        let names = writer.names(
            (&session.project, Style::Name, Ink::First),
            (session.worktree.as_deref(), Style::Worktree),
            (0.0, room),
            (0.0, NAME_LINE),
            true,
        );
        let line = rect(TEXT_LEFT, FIRST_LINE_TOP, room, NAME_LINE);
        self.parts.push(Part {
            texts: names,
            ..self.piece(Piece::Names, line, Shape::Bare)
        });

        let folder = session
            .task
            .as_ref()
            .map_or("", |task| task.folder.as_str());
        let (words, whole) = writer.around(folder, room, |folder| {
            writer.asked(match mood {
                Mood::Waits { since_at } => Asked::InFolder(folder, writer.waited(since_at)),
                _ => Asked::Folder(folder),
            })
        });
        let ink = if is_settled { Ink::Second } else { Ink::First };
        let line = rect(TEXT_LEFT, FIRST_LINE_TOP + NAME_LINE, room, LINE);
        let words = text(words, rect(0.0, 0.0, room, LINE), Style::Figures, ink);
        self.parts.push(Part {
            texts: vec![words],
            ..self.piece(Piece::Folder { is_settled }, line, Shape::Bare)
        });
        let task = session.worktree.as_deref().unwrap_or_default();
        read_aloud(&[&session.project, task, &whole])
    }

    fn divider(&mut self, at: usize) {
        let line = rect(LEFT, self.below + 2.0, WIDE, HAIRLINE);
        self.parts
            .push(self.piece(Piece::Divider(at), line, Shape::Hairline));
        self.below += 2.0 + HAIRLINE + BETWEEN_ASKS;
    }

    fn command(&mut self, at: usize, ask: &Ask, command: &Command) {
        let writer = self.writer;
        let top = self.below;
        let rows = high(command.rows.len(), COMMAND_LINE);
        let note = command.note.as_ref().map(|(_, lines)| lines.as_slice());
        let note = note.unwrap_or_default();
        let note_high = if note.is_empty() {
            0.0
        } else {
            ABOVE_NOTE + high(note.len(), LINE)
        };
        let whole = 2.0 * BOX_PADDING + rows + note_high;
        let ground = rect(LEFT, top, WIDE, whole);
        self.parts
            .push(self.piece(Piece::Box(at), ground, Shape::Box));

        let is_settled = match ask.stands {
            Stands::Settled(Status::TooLate | Status::Gone) => !self.asks_on,
            Stands::Settled(_) => true,
            Stands::Waits { .. } | Stands::Sending { .. } => false,
        };
        let ink = if is_settled { Ink::Second } else { Ink::First };
        let place = rect(LEFT + IN_BOX, top + BOX_PADDING, WIDE - IN_BOX, rows);
        let spoken = writer.asked(Asked::ReadCommand(&command.whole));
        let (texts, marks) = writer.rows(&command.rows, ink);
        self.parts.push(Part {
            texts,
            marks,
            spoken,
            ..self.piece(Piece::Command { at, is_settled }, place, Shape::Bare)
        });

        if let Some((words, lines)) = &command.note {
            let width = WIDE - IN_BOX;
            let top = top + BOX_PADDING + rows + ABOVE_NOTE;
            let place = rect(LEFT + IN_BOX, top, width, high(lines.len(), LINE));
            let spoken = writer.asked(Asked::ReadNote(words));
            let line = |(line, words): (usize, &String)| {
                let place = rect(0.0, high(line, LINE), width, LINE);
                text(words.clone(), place, Style::Line, Ink::Second)
            };
            let texts = lines.iter().enumerate().map(line).collect();
            self.parts.push(Part {
                texts,
                spoken,
                ..self.piece(Piece::Note(at), place, Shape::Bare)
            });
        }
        self.below += whole;
        self.unusual(at, command);
    }

    /// What a reader of the command alone would not know.
    fn unusual(&mut self, at: usize, command: &Command) {
        let writer = self.writer;
        let runs = match (command.outside_sandbox, command.in_background) {
            (true, true) => Some(Asked::OutsideSandboxInBackground),
            (true, false) => Some(Asked::OutsideSandbox),
            (false, true) => Some(Asked::InBackground),
            (false, false) => None,
        };
        let mut texts = vec![];
        let mut marks = vec![];
        let mut below = 0.0;
        let mut spoken = vec![];
        let mut line = |asked: Asked<'_>, below: &mut f64| {
            let words = writer.asked(asked);
            let place = rect(0.0, *below, WIDE, LINE);
            texts.push(text(words.clone(), place, style_of(asked), Ink::First));
            *below += LINE;
            words
        };
        let mut folder = vec![];
        if let Some(rows) = &command.outside {
            let says = line(Asked::OutsideFolder, &mut below);
            let (paths, broken) = writer.rows(rows, Ink::First);
            let path: String = rows.iter().map(|row| row.words.as_str()).collect();
            spoken.push(format!("{says} {path}"));
            for mut path in paths {
                path.frame.origin.y += below;
                folder.push(path);
            }
            for mut mark in broken {
                mark.y += below;
                marks.push(mark);
            }
            below += high(rows.len(), COMMAND_LINE);
        }
        if let Some(runs) = runs {
            spoken.push(line(runs, &mut below));
        }
        if below <= 0.0 {
            return;
        }
        texts.extend(folder);
        let place = rect(LEFT, self.below + ABOVE_UNUSUAL, WIDE, below);
        self.parts.push(Part {
            texts,
            marks,
            spoken: spoken.join(", "),
            ..self.piece(Piece::Unusual(at), place, Shape::Bare)
        });
        self.below += ABOVE_UNUSUAL + below;
    }

    /// Both answers, or what became of one, and on the card's last line the way to Work.
    fn answers(&mut self, at: usize, count: Option<usize>, ask: &Ask, (top, is_last): (f64, bool)) {
        let writer = self.writer;
        let right = if is_last {
            self.before_open()
        } else {
            TEXT_RIGHT
        };
        let (held, status) = match ask.stands {
            Stands::Waits { after } => (None, after),
            Stands::Sending {
                answer, is_told, ..
            } => (Some(answer), is_told.then_some(Status::Sending)),
            Stands::Settled(status) => {
                self.status(status, (LEFT, right), top, at);
                return;
            }
        };
        let mut left = LEFT;
        for (piece, word, answer) in [
            (Piece::Allow(at), Asked::AllowOnce, Answer::AllowOnce),
            (Piece::Deny(at), Asked::Deny, Answer::Deny),
        ] {
            let word = writer.asked(word);
            let task = self.session.worktree.as_deref();
            let spoken = writer.asked(Asked::ReadButton {
                button: &word,
                task: task.unwrap_or(&self.session.project),
                at: count.map(|count| (at + 1, count)),
            });
            let button = self.button(piece, word, left, top);
            left += button.frame.size.width - 2.0 * RING_AROUND + BETWEEN_BUTTONS;
            self.parts.push(Part {
                spoken,
                is_held: held == Some(answer),
                press: held.is_none().then(|| Press::Answer {
                    ask: ask.id.clone(),
                    answer,
                }),
                ..button
            });
        }
        if let Some(status) = status {
            let left = left - BETWEEN_BUTTONS + BESIDE_STATUS;
            self.status(status, (left, right), top, at);
        }
    }

    fn status(&mut self, status: Status, (left, right): (f64, f64), top: f64, at: usize) {
        let writer = self.writer;
        let said = writer.asked(Asked::Stands(status));
        let place = rect(left, top, right - left, BUTTON_HEIGHT);
        let line = rect(0.0, 0.0, right - left, BUTTON_HEIGHT);
        let words = writer.cut(&said, Style::Figures, right - left);
        self.parts.push(Part {
            texts: vec![text(words, line, Style::Figures, Ink::First)],
            spoken: said,
            ..self.piece(Piece::Status(at, status), place, Shape::Bare)
        });
    }

    fn others(&mut self, kinds: &[Kind]) {
        let writer = self.writer;
        let top = self.below;
        let right = self.before_open();
        let said = writer.asked(match kinds {
            [] => Asked::Stands(Status::Gone),
            [one] => Asked::Also(*one),
            more => Asked::More(more.len()),
        });
        let place = rect(LEFT, top, right - LEFT, BUTTON_HEIGHT);
        let line = rect(0.0, 0.0, right - LEFT, BUTTON_HEIGHT);
        let words = writer.cut(&said, Style::Figures, right - LEFT);
        self.parts.push(Part {
            texts: vec![text(words, line, Style::Figures, Ink::First)],
            spoken: said,
            ..self.piece(Piece::Others, place, Shape::Bare)
        });
        self.open(top);
        self.below = top + BUTTON_HEIGHT + AROUND_BUTTONS;
    }

    /// Where words beside the way to Work end.
    fn before_open(&self) -> f64 {
        let word = self.writer.say(Said::OpenSession);
        let width = self.writer.width(&word, Style::Button) + 2.0 * BESIDE_BUTTON_WORD;
        TEXT_RIGHT - width - BESIDE_STATUS
    }

    fn open(&mut self, top: f64) {
        let writer = self.writer;
        let word = writer.say(Said::OpenSession);
        let task = self.session.worktree.as_deref();
        let spoken = writer.asked(Asked::ReadButton {
            button: &word,
            task: task.unwrap_or(&self.session.project),
            at: None,
        });
        let left = self.before_open() + BESIDE_STATUS;
        self.parts.push(Part {
            press: Some(Press::Session(self.session.agent.clone())),
            spoken,
            help: Some(writer.say(Said::OpensInWork)),
            ..self.button(Piece::Open, word, left, top)
        });
    }

    fn button(&self, piece: Piece, word: String, left: f64, top: f64) -> Part {
        let width = self.writer.width(&word, Style::Button) + 2.0 * BESIDE_BUTTON_WORD;
        let place = rect(
            left - RING_AROUND,
            top - RING_AROUND,
            width + 2.0 * RING_AROUND,
            BUTTON_HEIGHT + 2.0 * RING_AROUND,
        );
        let button = rect(RING_AROUND, RING_AROUND, width, BUTTON_HEIGHT);
        let button = text(word, button, Style::Button, Ink::First);
        Part {
            button: Some(button),
            ..self.piece(piece, place, Shape::Bare)
        }
    }
}

/// What lets a command reach further than the task's own folder stands out.
const fn style_of(unusual: Asked<'_>) -> Style {
    match unusual {
        Asked::InBackground => Style::Line,
        _ => Style::Button,
    }
}

impl Writer<'_> {
    /// The rows of a command or a folder, from the top left corner of the first.
    fn rows(&self, rows: &[Row], ink: Ink) -> (Vec<Text>, Vec<NSPoint>) {
        let mut texts = vec![];
        let mut marks = vec![];
        let digits = rows.iter().filter_map(|row| row.number).max();
        let digits = digits.map_or(0, |last| last.to_string().len());
        for (at, row) in rows.iter().enumerate() {
            let top = high(at, COMMAND_LINE);
            if let Some(number) = row.number {
                let number = format!("{number:>digits$}");
                let place = rect(0.0, top, ROW_WIDTH, COMMAND_LINE);
                texts.push(text(number, place, Style::Command, Ink::Third));
            }
            let width = (self.setting.width)(&row.words, Style::Command);
            let place = rect(row.left, top, width, COMMAND_LINE);
            if row.is_broken {
                let middle = top + COMMAND_LINE / 2.0;
                marks.push(NSPoint::new(row.left + width + BESIDE_MARK, middle));
            }
            texts.push(text(row.words.clone(), place, Style::Command, ink));
        }
        (texts, marks)
    }

    /// Cut at its end, as words that say something are.
    pub(super) fn cut_end(&self, words: &str, style: Style, room: f64) -> String {
        let room = Room {
            width: room,
            most_rows: 1,
            measure: &|words| self.width(words, style),
        };
        cut_into_lines(words, 1, &room).concat()
    }
}

#[expect(clippy::cast_precision_loss, reason = "at most twelve rows")]
fn high(rows: usize, one: f64) -> f64 {
    rows as f64 * one
}

#[cfg(test)]
#[path = "card_tests.rs"]
mod tests;
