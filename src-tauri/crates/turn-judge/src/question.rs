use sha2::{Digest, Sha256};

use crate::verdict::Because;

/// How an agent names its request, and the text of it that is judged and shown.
#[derive(Debug, Clone, Copy)]
pub struct Asked<'a> {
    /// As the agent sent it: `7` and `"7"` are two ids.
    pub id: &'a str,
    pub shown: &'a str,
}

/// What an answer of a program's permission request does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OptionKind {
    AllowOnce,
    AllowAlways,
    RejectOnce,
    RejectAlways,
    /// A kind Atlas does not know.
    Other,
}

impl OptionKind {
    const fn word(self) -> &'static str {
        match self {
            Self::AllowOnce => "allow_once",
            Self::AllowAlways => "allow_always",
            Self::RejectOnce => "reject_once",
            Self::RejectAlways => "reject_always",
            Self::Other => "other",
        }
    }
}

/// One answer a permission request offers.
#[derive(Debug, Clone, Copy)]
pub struct Offered<'a> {
    pub id: &'a str,
    pub kind: OptionKind,
}

/// The request an allow would answer.
#[derive(Debug, Clone, Copy)]
pub enum Question<'a> {
    /// A permission request of an agent's program.
    OfAProgram {
        asked: Asked<'a>,
        options: &'a [Offered<'a>],
    },
    /// A tool call of a turn Atlas runs itself, which waits for no answer line.
    OfItsOwnTurn(Asked<'a>),
    /// The page holds the request with its options, and answers it itself.
    HeldByThePage,
}

/// A hash of what was shown with a request, and of what each answer it offers does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ShownHash([u8; 32]);

impl ShownHash {
    pub fn of(shown: &str, options: &[Offered<'_>]) -> Self {
        let mut hash = Sha256::new();
        let mut add = |text: &str| {
            // Its length first, or the end of one text could be the start of the next.
            hash.update(text.len().to_le_bytes());
            hash.update(text);
        };
        add(shown);
        for option in options {
            add(option.id);
            add(option.kind.word());
        }
        Self(hash.finalize().into())
    }
}

/// The one request a [`crate::JudgedAllow`] answers, and with what.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answers {
    AProgram {
        request: String,
        option: String,
        shown: ShownHash,
    },
    ItsOwnTurn {
        request: String,
        shown: ShownHash,
    },
    /// Nothing the holder of the proof could send.
    ThePagesOwn,
}

/// How many allows for this one time a request may offer for one of them to be chosen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Choice {
    TheFirst,
    /// More than one says that they differ in something the rule does not read.
    TheOnlyOne,
}

/// The answer chosen for a request; it is copied only once the request is allowed.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Chosen<'a> {
    question: Question<'a>,
    option: &'a str,
}

impl<'a> Question<'a> {
    /// An allow that lasts is never chosen for the person.
    pub(crate) fn choose(self, choice: Choice) -> Result<Chosen<'a>, Because> {
        let Self::OfAProgram { options, .. } = self else {
            return Ok(Chosen {
                question: self,
                option: "",
            });
        };
        let mut once = options
            .iter()
            .filter(|offered| offered.kind == OptionKind::AllowOnce);
        match (once.next(), once.next(), choice) {
            (Some(first), None, _) | (Some(first), Some(_), Choice::TheFirst) => Ok(Chosen {
                question: self,
                option: first.id,
            }),
            _ => Err(Because::NoSingleAllow),
        }
    }
}

impl From<Chosen<'_>> for Answers {
    fn from(Chosen { question, option }: Chosen<'_>) -> Self {
        match question {
            Question::OfAProgram { asked, options } => Self::AProgram {
                request: asked.id.to_string(),
                option: option.to_string(),
                shown: ShownHash::of(asked.shown, options),
            },
            Question::OfItsOwnTurn(asked) => Self::ItsOwnTurn {
                request: asked.id.to_string(),
                shown: ShownHash::of(asked.shown, &[]),
            },
            Question::HeldByThePage => Self::ThePagesOwn,
        }
    }
}
