//! The words in which a message to the agent of a terminal is given and answered.

use std::borrow::Cow;
use std::collections::VecDeque;

use agent_talk::{TurnLimit, WrittenBy};
use confined_files::composed_name;
use uuid::Uuid;

/// In characters.
pub const LONGEST_MESSAGE: usize = 20_000;

/// Its text holds no control character but the end of a line and a tab, so nothing in it ends the paste
/// it is typed in or presses a key.
#[derive(Clone)]
pub struct OwnMessage {
    pub(crate) id: Uuid,
    pub(crate) text: String,
    pub(crate) limit: TurnLimit,
    pub(crate) by: Option<WrittenBy>,
    pub(crate) entered_by: EnteredBy,
}

/// Who presses Return behind a message that stands in the input line.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum EnteredBy {
    #[default]
    Atlas,
    /// Atlas types the words and leaves them there. They are the person's own from their Return on, so
    /// they are held to no limit but the conversation's.
    ThePerson,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoMessage {
    Empty,
    TooLong,
}

impl OwnMessage {
    /// `id` is the sender's: a message of the same id is typed once.
    pub fn new(id: Uuid, text: &str) -> Result<Self, NoMessage> {
        let lines = text.replace("\r\n", "\n").replace('\r', "\n");
        let kept: String = lines.chars().filter(|one| is_carried(*one)).collect();
        let text = kept.trim_end().trim_start_matches(is_drawn_as_nothing);
        if text.is_empty() {
            return Err(NoMessage::Empty);
        }
        if text.chars().nth(LONGEST_MESSAGE).is_some() {
            return Err(NoMessage::TooLong);
        }
        let text = text.to_owned();
        let limit = TurnLimit::default();
        Ok(Self {
            id,
            text,
            limit,
            by: None,
            entered_by: EnteredBy::default(),
        })
    }

    /// The same, and whoever judges the calls of its turn is told of the turn and of who wrote it. `None` keeps
    /// the turn from them.
    #[must_use]
    pub fn written_by(self, by: Option<WrittenBy>) -> Self {
        Self { by, ..self }
    }

    /// The same, and all the agent does for it is held to `limit`.
    #[must_use]
    pub fn held_to(self, limit: TurnLimit) -> Self {
        Self { limit, ..self }
    }

    #[must_use]
    pub fn entered_by(self, entered_by: EnteredBy) -> Self {
        Self { entered_by, ..self }
    }

    /// Whether it begins with a sign that can have the program or a shell take it for a command.
    #[must_use]
    pub fn begins_as_a_command(&self) -> bool {
        self.text.starts_with(['/', '!'])
    }

    /// Whether the agent runs it itself: it hands it to no model, and may tell nothing of it.
    pub(crate) fn is_a_command(&self) -> bool {
        is_for_the_program(&self.text)
    }

    /// The agent asks nothing before it runs one, so the person enters it where they see it stand.
    pub(crate) fn is_for_the_shell(&self) -> bool {
        self.text.starts_with('!')
    }

    pub(crate) fn typed(&self) -> String {
        self.as_drawn().replace('\n', "\r")
    }

    /// As the input line holds it. A file or a skill is looked for by a last word that begins with its sign, and
    /// Return would take the one that is offered: a space ends that word.
    pub(crate) fn as_drawn(&self) -> Cow<'_, str> {
        let last = self.text.split_whitespace().last();
        if last.is_some_and(|word| word.starts_with(['@', '$']))
            || ends_in_a_quoted_name(&self.text)
        {
            Cow::Owned(format!("{} ", self.text))
        } else {
            Cow::Borrowed(&self.text)
        }
    }
}

/// Whether the last thing in `text` is a file whose name has a space, as `@"my notes.md"`.
fn ends_in_a_quoted_name(text: &str) -> bool {
    let named = text
        .strip_suffix('"')
        .and_then(|text| text.rsplit_once("@\""));
    named.is_some_and(|(before, name)| {
        !name.contains('"') && before.chars().next_back().is_none_or(char::is_whitespace)
    })
}

/// An agent may take the unseen ones out as well, and then may want a second Return.
const fn is_carried(one: char) -> bool {
    matches!(one, '\n' | '\t') || !(one.is_control() || is_unseen(one))
}

const fn is_unseen(one: char) -> bool {
    matches!(
        one,
        '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}'
            | '\u{2060}'..='\u{2069}' | '\u{feff}' | '\u{e0000}'..='\u{e007f}'
    )
}

/// In front of a message it would hide what the message begins with.
fn is_drawn_as_nothing(one: char) -> bool {
    one.is_whitespace()
        || is_unseen(one)
        || joins(one)
        || matches!(
            one,
            '\u{34f}' | '\u{115f}' | '\u{1160}' | '\u{17b4}' | '\u{17b5}' | '\u{180b}'
                ..='\u{180f}' | '\u{2800}' | '\u{3164}' | '\u{ffa0}'
        )
}

const fn joins(one: char) -> bool {
    matches!(one, '\u{200c}' | '\u{200d}' | '\u{fe00}'..='\u{fe0f}')
}

/// Whether `text` is a command of the program's, as it would be where the person types it. A second slash makes it
/// the path of a file, but for a skill that is named by its folder, as `/apps/web:deploy`.
fn is_for_the_program(text: &str) -> bool {
    let Some(name) = text
        .strip_prefix('/')
        .and_then(|rest| rest.split_whitespace().next())
    else {
        return text.starts_with('/');
    };
    let is_of_a_folder = name.rsplit_once(':').is_some_and(|(folder, skill)| {
        !folder.contains('.') && skill.starts_with(char::is_alphabetic)
    });
    !name.contains('/') || is_of_a_folder
}

/// Whether the program said the command `sent` back as `said`. It completes the name of one that was cut short.
pub(crate) fn is_the_command(said: &str, sent: &str) -> bool {
    let name = |text: &str| text.split_whitespace().next().map(str::to_owned);
    is_for_the_program(sent)
        && name(said)
            .zip(name(sent))
            .is_some_and(|(said, sent)| said.starts_with(&sent))
}

/// `text` as it reads however its lines are broken and its letters composed, so that what is drawn can be held
/// against it.
pub(crate) fn squeezed(text: &str) -> String {
    let composed = composed_name(text);
    let kept = composed.chars();
    kept.filter(|one| !one.is_whitespace() && !is_unseen(*one) && !joins(*one))
        .collect()
}

/// What became of a message that was given to a terminal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sent {
    /// The agent says it back in a moment.
    Entered,
    /// A command. What came of it stands in the terminal, and the agent need not say it back.
    CommandEntered,
    /// A line for the shell, or words the person is to enter: it stands in the input line, and they enter it there.
    TypedOnly,
    /// It was given before.
    Known,
    /// Nothing was typed: its limit holds only where the program is started anew with it, as one that is held by
    /// its own sandbox. The conversation can go on so at once.
    NeedsNewStart,
    /// It may stand in the input line.
    NotEntered(agent_talk::WhyNotEntered),
}

/// From when on the agent of a terminal is held to a limit of the whole conversation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HeldFrom {
    Now,
    /// It can be held to so much only as it is started, and goes on under less until it is ended.
    ItsNextStart,
}

/// Why nothing was typed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotTyped {
    /// No agent of this terminal was ever heard.
    NotHeard,
    /// The agent ended or was paused, or its terminal ended.
    Gone,
    /// A question of the agent waits for its answer.
    Asks,
    MenuStands,
    /// Nothing on the terminal looks like the input line Atlas knows.
    LineNotFound,
    /// Words stand in the input line.
    HalfTyped,
    /// The person typed in the terminal a moment ago, and what it did is not drawn yet.
    JustTyped,
    /// Another message is being typed, or a stop waits for its end.
    Busy,
    /// To stop: no turn runs.
    NotWorking,
    /// Its limit needs a new start of the program, and a turn runs that this would cut off.
    OtherLimitInTurn,
}

/// The ids of the newest messages.
#[derive(Default)]
pub(crate) struct Given(VecDeque<Uuid>);

impl Given {
    const REMEMBERED: usize = 64;

    pub(crate) fn holds(&self, id: Uuid) -> bool {
        self.0.contains(&id)
    }

    pub(crate) fn add(&mut self, id: Uuid) {
        if self.0.len() == Self::REMEMBERED {
            self.0.pop_front();
        }
        self.0.push_back(id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(given: &str) -> Result<String, NoMessage> {
        OwnMessage::new(Uuid::nil(), given).map(|message| message.text)
    }

    #[test]
    fn a_path_at_its_head_makes_no_command() {
        for command in [
            "/model",
            "/compact now",
            "/mcp__atlas__read",
            "/plugin:run a/b",
            "/apps/web:deploy",
            "/",
        ] {
            assert!(is_for_the_program(command), "{command}");
        }
        for words in [
            "/Users/me/a.ts explain this",
            "/src/a.ts:12 is wrong",
            "/Users/me/a.ts:go",
            "model /",
        ] {
            assert!(!is_for_the_program(words), "{words}");
        }
    }

    #[test]
    fn nothing_in_a_message_can_end_its_paste_or_press_a_key() {
        let planted = "a\x1b[201~\r/quit\r\u{9b}201~\x03\x04\u{7f}\u{85}b\tc\u{202e}\u{e0041}";
        assert_eq!(text(planted).unwrap(), "a[201~\n/quit\n201~b\tc");
        assert_eq!(text(" \x1b\r\n\u{200b} "), Err(NoMessage::Empty));
        assert_eq!(
            text(&"가".repeat(LONGEST_MESSAGE)).unwrap().chars().count(),
            LONGEST_MESSAGE
        );
        assert_eq!(
            text(&"가".repeat(LONGEST_MESSAGE + 1)),
            Err(NoMessage::TooLong)
        );
    }

    #[test]
    fn what_is_not_drawn_is_taken_off_the_front_and_kept_within() {
        assert_eq!(text("\u{ad}\u{fe0f}\u{2800}see").unwrap(), "see");
        assert_eq!(text("a\u{200d}b").unwrap(), "a\u{200d}b");
        assert_eq!(text("\u{3164}\u{180e} "), Err(NoMessage::Empty));
    }

    #[test]
    fn a_last_word_that_names_a_file_is_ended_by_a_space() {
        let typed = |text| OwnMessage::new(Uuid::nil(), text).unwrap().typed();
        assert_eq!(typed("see @src/app"), "see @src/app ");
        assert_eq!(typed("one\n@a"), "one\r@a ");
        assert_eq!(typed("@a is it"), "@a is it");
        assert_eq!(typed("me@x"), "me@x");
        assert_eq!(typed("see @\"my notes.md\""), "see @\"my notes.md\" ");
        assert_eq!(typed("he said \"see it\""), "he said \"see it\"");
        assert_eq!(typed("@\"a b\" is \"it\""), "@\"a b\" is \"it\"");
    }

    #[test]
    fn words_read_the_same_in_either_form_of_their_letters() {
        assert_eq!(
            squeezed("@\u{1112}\u{1161}\u{11ab}.md"),
            squeezed("@\u{d55c}.md")
        );
    }

    #[test]
    fn a_command_is_known_by_its_first_letter_after_what_is_not_drawn() {
        let runs = |text: &str| {
            let message = OwnMessage::new(Uuid::nil(), text).unwrap();
            (message.is_a_command(), message.is_for_the_shell())
        };
        for hidden in [
            "",
            " \u{200b}",
            "\x1b",
            "\u{ad}",
            "\u{61c}\u{180e}",
            "\u{3164} \u{200d}",
        ] {
            assert_eq!(runs(&format!("{hidden}/model")), (true, false));
            assert_eq!(runs(&format!("{hidden}!rm x")), (false, true));
        }
        assert_eq!(runs("see /model"), (false, false));
    }

    #[test]
    fn a_command_is_said_back_by_its_whole_name() {
        assert!(is_the_command("/review now", "/rev"));
        assert!(!is_the_command("/init", "/model"));
        assert!(!is_the_command("model", "/model"));
        assert!(!is_the_command("words that go on", "words"));
    }
}
