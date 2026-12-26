use atlas_contract::{Millis, wire};

use crate::Leave;

/// What a field or an option takes beside its texts, as thousands of empty ones are not nothing.
const HELD_FOR_ONE: usize = 64;

/// What an agent does, or asks to do, with all it was given: what no part here names stands among the
/// fields.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub enum Wanted {
    Command {
        command: String,
        /// The agent's own words for it.
        description: Option<String>,
        in_background: bool,
        limit_ms: Option<Millis>,
        others: Vec<Field>,
    },
    Edit {
        /// From the conversation's folder where it is in there, else the whole path.
        file: String,
        before: String,
        after: String,
        everywhere: bool,
        others: Vec<Field>,
    },
    /// The whole file becomes `text`.
    Write {
        /// As that of an edit.
        file: String,
        text: String,
        others: Vec<Field>,
    },
    Tool {
        name: String,
        fields: Vec<Field>,
    },
    /// Markdown.
    Plan {
        plan: String,
    },
    Choice {
        questions: Vec<AskedQuestion>,
    },
}

/// What the agent itself offers beside a question: allowed so, it does not ask the same again.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub enum Offer {
    /// What each of these rules names goes without a question, as the agent writes them.
    Rules { rules: Vec<String>, lasts: Lasts },
    /// It goes on in this mode, as it names it.
    Mode { mode: String, lasts: Lasts },
    /// It works in these folders too.
    Folders { folders: Vec<String>, lasts: Lasts },
}

/// Where the agent keeps what it was allowed.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lasts {
    ThisSession,
    /// In the person's own settings for the folder.
    ForThePersonHere,
    /// In the settings that go with the folder to everybody.
    ForEverybodyHere,
    /// In the person's settings for every folder.
    ForThePersonEverywhere,
}

impl Offer {
    /// How long its texts are.
    pub fn bytes(&self) -> usize {
        match self {
            Self::Rules { rules: texts, .. } | Self::Folders { folders: texts, .. } => {
                texts.iter().map(|one| HELD_FOR_ONE + one.len()).sum()
            }
            Self::Mode { mode, .. } => mode.len(),
        }
    }
}

/// Why the program that was to be the agent never ran.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhyNotBegun {
    NoProgram,
    /// `claude` is a script or a function of the person's, which may not hand Atlas's settings on. The
    /// terminal of Work runs it as it is.
    Wrapped,
    /// It ended before it said a word.
    EndedAtOnce,
    /// It was to go on with an earlier conversation, and ended before it said a word.
    DidNotGoOn,
}

/// What a tool was given under one name.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct Field {
    pub name: String,
    /// A text as it is, all else as JSON.
    pub value: String,
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct AskedQuestion {
    /// No two of one request are the same: an answer is given by it.
    pub text: String,
    pub takes_several: bool,
    pub options: Vec<AskedOption>,
}

#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
pub struct AskedOption {
    pub label: String,
    pub description: String,
}

impl Wanted {
    /// Its kind, which says nothing of what is asked.
    pub const fn word(&self) -> &'static str {
        match self {
            Self::Command { .. } => "command",
            Self::Edit { .. } => "edit",
            Self::Write { .. } => "write",
            Self::Tool { .. } => "tool",
            Self::Plan { .. } => "plan",
            Self::Choice { .. } => "choice",
        }
    }

    /// Whether `leave` answers all that is asked, and nothing else, where `offers` were made beside it.
    pub fn fits(&self, leave: &Leave, offers: usize) -> bool {
        match (self, leave) {
            (Self::Choice { questions }, Leave::Choice { picked }) => {
                let mut each = questions.iter().zip(picked);
                questions.len() == picked.len()
                    && each.all(|(question, picked)| question.takes(picked))
            }
            (Self::Choice { .. } | Self::Plan { .. }, Leave::AsOffered { .. })
            | (Self::Choice { .. }, Leave::Once)
            | (_, Leave::Choice { .. }) => false,
            (_, Leave::AsOffered { offer }) => usize::from(*offer) < offers,
            (_, Leave::Once) => true,
        }
    }
}

/// A command with nothing beside it that a short account of it would leave out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlainCommand<'a> {
    pub command: &'a str,
    /// The agent's own words for it.
    pub note: Option<&'a str>,
    pub in_background: bool,
    pub outside_sandbox: bool,
}

/// As Claude Code names it.
const SANDBOX_OFF: &str = "dangerouslyDisableSandbox";

impl Wanted {
    /// `None` for another kind, and for a command given something under a name that is not known here.
    pub fn plain_command(&self) -> Option<PlainCommand<'_>> {
        let Self::Command {
            command,
            description,
            in_background,
            others,
            limit_ms: _,
        } = self
        else {
            return None;
        };
        let outside_sandbox = match others.as_slice() {
            [] => false,
            [Field { name, value }] if name == SANDBOX_OFF => match value.as_str() {
                "true" => true,
                "false" => false,
                _ => return None,
            },
            _ => return None,
        };
        Some(PlainCommand {
            command,
            note: description.as_deref(),
            in_background: *in_background,
            outside_sandbox,
        })
    }

    /// About as many as it is held in.
    pub fn bytes(&self) -> usize {
        let of = |fields: &[Field]| -> usize {
            let fields = fields.iter();
            fields
                .map(|one| HELD_FOR_ONE + one.name.len() + one.value.len())
                .sum()
        };
        match self {
            Self::Command {
                command,
                description,
                others,
                ..
            } => command.len() + description.as_ref().map_or(0, String::len) + of(others),
            Self::Edit {
                file,
                before,
                after,
                others,
                ..
            } => file.len() + before.len() + after.len() + of(others),
            Self::Write { file, text, others } => file.len() + text.len() + of(others),
            Self::Tool { name, fields } => name.len() + of(fields),
            Self::Plan { plan } => plan.len(),
            Self::Choice { questions } => questions.iter().map(AskedQuestion::bytes).sum(),
        }
    }
}

impl AskedQuestion {
    pub(crate) fn bytes(&self) -> usize {
        let options = self.options.iter();
        let options = options.map(|one| HELD_FOR_ONE + one.label.len() + one.description.len());
        HELD_FOR_ONE + self.text.len() + options.sum::<usize>()
    }

    fn takes(&self, picked: &[String]) -> bool {
        let is_as_many = picked.len() == 1 || (self.takes_several && !picked.is_empty());
        is_as_many && picked.iter().all(|one| !one.trim().is_empty())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn question(takes_several: bool) -> AskedQuestion {
        AskedQuestion {
            text: "Which?".into(),
            takes_several,
            options: Vec::new(),
        }
    }

    fn choice(picked: &[&[&str]]) -> Leave {
        let of = |one: &&[&str]| one.iter().map(ToString::to_string).collect();
        Leave::Choice {
            picked: picked.iter().map(of).collect(),
        }
    }

    #[test]
    fn a_leave_fits_only_what_it_answers_whole() {
        let asked = Wanted::Choice {
            questions: vec![question(false), question(true)],
        };
        assert!(asked.fits(&choice(&[&["내 답"], &["S", "L"]]), 0));
        let not_fitting: [&[&[&str]]; 5] = [
            &[&["Red"]],
            &[&["Red", "Blue"], &["S"]],
            &[&["Red"], &[]],
            &[&[" "], &["S"]],
            &[&["Red"], &["S"], &["S"]],
        ];
        for picked in not_fitting {
            assert!(!asked.fits(&choice(picked), 0), "{picked:?}");
        }
        assert!(!asked.fits(&Leave::Once, 1));
        let plan = Wanted::Plan { plan: "1.".into() };
        assert!(plan.fits(&Leave::Once, 0));
        assert!(!plan.fits(&choice(&[&["Red"]]), 0));
    }

    #[test]
    fn a_command_is_plain_only_where_all_it_was_given_is_known() {
        let given = |others: &[(&str, &str)]| Wanted::Command {
            command: "ls".into(),
            description: Some("lists".into()),
            in_background: false,
            limit_ms: None,
            others: others
                .iter()
                .map(|(name, value)| Field {
                    name: (*name).into(),
                    value: (*value).into(),
                })
                .collect(),
        };
        let is_outside = |others: &[(&str, &str)]| {
            let wanted = given(others);
            wanted.plain_command().map(|plain| plain.outside_sandbox)
        };
        assert_eq!(is_outside(&[]), Some(false));
        assert_eq!(is_outside(&[(SANDBOX_OFF, "false")]), Some(false));
        assert_eq!(is_outside(&[(SANDBOX_OFF, "true")]), Some(true));
        assert_eq!(is_outside(&[(SANDBOX_OFF, "maybe")]), None);
        assert_eq!(is_outside(&[("runAs", "root")]), None);
        assert_eq!(
            is_outside(&[(SANDBOX_OFF, "true"), ("runAs", "root")]),
            None
        );
        let write = Wanted::Write {
            file: "a".into(),
            text: String::new(),
            others: Vec::new(),
        };
        assert_eq!(write.plain_command(), None);
    }

    #[test]
    fn only_what_was_offered_beside_a_question_is_taken_with_its_leave() {
        let write = Wanted::Write {
            file: "a.md".into(),
            text: String::new(),
            others: Vec::new(),
        };
        let second = Leave::AsOffered { offer: 1 };
        assert!(write.fits(&second, 2) && !write.fits(&second, 1));
        let plan = Wanted::Plan { plan: "1.".into() };
        assert!(!plan.fits(&second, 2), "a plan has a mode of its own");
    }
}
