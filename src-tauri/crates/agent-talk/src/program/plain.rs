use super::{AgentProgram, AsksWho, OnAccount, SignIn, SignInSaid, Tells};

/// A program that Atlas starts as the person has it, and hands nothing but their message. What it does stands in
/// its terminal; beside that it may say by itself how it stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlainAgent {
    /// Its name in what Atlas keeps and what the page asks for.
    pub id: &'static str,
    /// As a person knows it.
    pub name: &'static str,
    pub command: &'static str,
    /// Options of every start, none with a letter that a shell reads.
    pub options: &'static [&'static str],
    pub first_message: MessageOption,
    pub conversation: Conversations,
    pub tells: TellsItself,
    /// Its maker's own command that puts it on this system, to be shown whole and run on a press alone.
    pub install: &'static str,
    /// Where the maker says so.
    pub install_page: &'static str,
}

/// How the program is handed a message that it works on at once, in a terminal it goes on in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MessageOption {
    /// The argument behind this one.
    Behind(&'static str),
    /// The rest of this argument, so a message that begins as an option does stays one.
    Joined(&'static str),
}

/// How a later start finds what was said before.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Conversations {
    /// The program takes the name from Atlas: `prefix` and the id of the session. It goes on with the one of that name, and begins
    /// it where there is none.
    NamedByAtlas {
        option: &'static str,
        prefix: &'static str,
    },
    /// It names them itself, and goes on with the last one of the folder.
    LastOfTheFolder { option: &'static str },
}

/// Whether the program says by itself how it stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TellsItself {
    /// As it works, asks and ends.
    Whole,
    /// Something of it is known to be missing or to stay too long, so the person looks themselves.
    InPart,
}

impl PlainAgent {
    /// What stands between its command and a message. None of it needs a quote in a shell.
    pub fn arguments(&self, session: &str, goes_on: bool) -> Vec<String> {
        let options = self.options.iter().map(|&option| option.to_owned());
        let conversation = match self.conversation {
            Conversations::NamedByAtlas { option, prefix } => {
                vec![option.to_owned(), format!("{prefix}{session}")]
            }
            Conversations::LastOfTheFolder { option } if goes_on => vec![option.to_owned()],
            Conversations::LastOfTheFolder { .. } => Vec::new(),
        };
        options.chain(conversation).collect()
    }
}

impl AgentProgram for PlainAgent {
    fn name(&self) -> &'static str {
        self.name
    }

    fn command(&self) -> &'static str {
        self.command
    }

    fn account_variable(&self) -> Option<&'static str> {
        None
    }

    /// Only whether it is there: who is signed in it says in its terminal.
    fn asks_who(&self, _: OnAccount, _: Tells<'_>) -> AsksWho {
        AsksWho {
            finds: format!("command -v {}", self.command),
            asks: ":".to_owned(),
        }
    }

    fn who_it_named(&self, _: &SignInSaid<'_>) -> SignIn {
        SignIn::NotAsked
    }
}
