//! What a run is started for, and what it is handed.

use std::borrow::Cow;
use std::ffi::OsString;
use std::io;
use std::path::Path;

use serde_json::{Map, Value};

use super::ON_THE_ACCOUNT;
use crate::TurnLimit;

const LONGEST_MODEL_NAME: usize = 128;
const LONGEST_EFFORT: usize = 16;

/// In the line of a ruled run, the folder with what it is handed.
pub const RULED_FOLDER: &str = "atlas_run";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Settings {
    /// Under the rules of the run stand the person's own and those of the folder.
    ThePersons,
    /// No other file is read: neither can let something go that the rules hold.
    TheRulesAlone,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tools {
    TheUsual,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Attaches {
    /// Each file that an `@path` in the message names, before any call is judged.
    WhatIsNamed,
    Nothing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Nothing is named: a new conversation takes the one of the person's settings, and one that goes on the
    /// one it was in.
    ThePersons,
    Asks,
    AcceptsEdits,
    Plans,
    Auto,
    DeniesWhatWouldAsk,
    BypassesPermissions,
}

/// The name of a model, of letters that no shell reads otherwise.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelName(String);

impl ModelName {
    pub fn read(name: &str) -> Option<Self> {
        let is_plain = |letter: u8| letter.is_ascii_alphanumeric() || b"-_.:/@[]".contains(&letter);
        let begins_well = name.bytes().next()?.is_ascii_alphanumeric();
        (begins_well && name.len() <= LONGEST_MODEL_NAME && name.bytes().all(is_plain))
            .then(|| Self(name.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// How long a model thinks before it answers, by the program's own word for it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Effort(String);

impl Effort {
    pub fn read(word: &str) -> Option<Self> {
        let is_word = !word.is_empty() && word.len() <= LONGEST_EFFORT;
        (is_word && word.bytes().all(|letter| letter.is_ascii_lowercase()))
            .then(|| Self(word.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// What of a ruled run stands in its call.
pub struct RuledWords<'a> {
    /// What [`TalkProgram::begins`](super::TalkProgram::begins) or `goes_on` said.
    pub starts: &'a str,
    pub mode: Mode,
    pub model: Option<&'a ModelName>,
    pub effort: Option<&'a Effort>,
    pub settings: Settings,
    pub tools: Tools,
    /// What it is held to beside its rules.
    pub limit: TurnLimit,
    pub attaches: Attaches,
    /// The name of Atlas's own server in the run.
    pub atlas_server: Option<&'a str>,
    pub files: FilesOfRun,
}

/// How a program is called for a run: in the line of a shell, or by itself where there is none that would read
/// one line alike.
pub struct RuledCall {
    /// Each is set to `1`.
    pub variables: &'static [&'static str],
    pub command: &'static str,
    /// What [`TalkProgram::begins`](super::TalkProgram::begins) or `goes_on` said.
    pub starts: String,
    pub words: Vec<Word>,
}

/// One argument.
pub struct Word {
    /// Stands before the text with nothing between, as `--settings=`.
    pub before: &'static str,
    pub text: TextOfWord,
}

pub enum TextOfWord {
    /// Of letters that no shell reads otherwise.
    Plain(Cow<'static, str>),
    /// Without a single quote in it.
    Quoted(String),
    /// Of what no shell changes between double quotes.
    InDoubleQuotes(&'static str),
    /// The path of a file of the run.
    FileOfTheRun(&'static str),
    /// What stands in one.
    WhatStandsIn(&'static str),
}

impl Word {
    pub const fn plain(text: &'static str) -> Self {
        Self::of("", TextOfWord::Plain(Cow::Borrowed(text)))
    }

    pub const fn of(before: &'static str, text: TextOfWord) -> Self {
        Self { before, text }
    }

    fn in_a_line(&self) -> String {
        let text = match &self.text {
            TextOfWord::Plain(text) => text.clone().into_owned(),
            TextOfWord::Quoted(text) => format!("'{text}'"),
            TextOfWord::InDoubleQuotes(text) => format!("\"{text}\""),
            TextOfWord::FileOfTheRun(file) => format!("\"${RULED_FOLDER}/{file}\""),
            TextOfWord::WhatStandsIn(file) => {
                format!("\"$(/bin/cat \"${RULED_FOLDER}/{file}\")\"")
            }
        };
        format!(" {}{text}", self.before)
    }

    /// The argument itself, for a run whose files are in `folder` and read by `reads`.
    pub fn argument(
        &self,
        folder: &Path,
        reads: &dyn Fn(&Path) -> io::Result<String>,
    ) -> io::Result<OsString> {
        let mut argument = OsString::from(self.before);
        match &self.text {
            TextOfWord::Plain(text) => argument.push(&**text),
            TextOfWord::Quoted(text) => argument.push(text),
            TextOfWord::InDoubleQuotes(text) => argument.push(text),
            TextOfWord::FileOfTheRun(file) => argument.push(folder.join(file)),
            TextOfWord::WhatStandsIn(file) => {
                argument.push(reads(&folder.join(file))?);
            }
        }
        Ok(argument)
    }
}

impl RuledCall {
    /// Past every alias and function of the person's, and on the account of the list where the variable for its
    /// folder is `named`.
    pub fn in_a_line(&self, named: Option<&str>) -> String {
        let account = named.map(|name| format!(r#" {name}="${ON_THE_ACCOUNT}""#));
        let variables = self.variables.iter().map(|name| format!(" {name}=1"));
        let words = self.words.iter().map(Word::in_a_line);
        format!(
            "'/usr/bin/env'{}{} '{}'{}{}",
            account.unwrap_or_default(),
            variables.collect::<String>(),
            self.command,
            self.starts,
            words.collect::<String>()
        )
    }

    pub fn arguments(
        &self,
        folder: &Path,
        reads: &dyn Fn(&Path) -> io::Result<String>,
    ) -> io::Result<Vec<OsString>> {
        let starts = self.starts.split_whitespace().map(|word| Ok(word.into()));
        let words = self.words.iter().map(|word| word.argument(folder, reads));
        starts.chain(words).collect()
    }
}

/// The names of the files in [`RULED_FOLDER`].
#[derive(Debug, Clone, Copy)]
pub struct FilesOfRun {
    pub settings: &'static str,
    pub servers: &'static str,
    /// `None` where the run brings none.
    pub instructions: Option<&'static str>,
}

/// What a hook is there for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HookWay {
    /// Its report is told on, and the program goes on.
    Says,
    /// It prints the person's answer, however late that comes.
    Asks,
    /// It holds a call until it was judged, for a few seconds at most.
    Judges,
}

/// What holds a program to a limit of the person's.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HoldsBy {
    /// The hooks of a run, from any moment on.
    ItsHooks,
    /// The words it is called with: a sandbox of its own, which stays as it is until it is called anew.
    ItsCall,
}

/// Whether each call waits until Atlas judged it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IsJudged {
    Yes,
    /// It waits, and goes whatever Atlas says or whether it answers at all.
    WaitsAlone,
    No,
}

/// What reports, and what it is given.
pub struct HookLine {
    pub by: ReportsBy,
    /// The folder of the run.
    pub folder: String,
    pub way: &'static str,
    /// What it prints to hold a call back where Atlas does not answer.
    pub refusal: String,
}

/// Each is given the three of a [`HookLine`] behind its own. One that judges may be given one more: the words
/// of a report that say its agent asks nobody by itself. The report comes on its input.
#[derive(Debug, Clone)]
pub enum ReportsBy {
    /// It is given `-fc`, the script and a name for it.
    AShell {
        shell: &'static str,
        script: &'static str,
    },
    /// A program that Atlas brings, for a computer without that shell.
    OfAtlas {
        program: String,
        /// Goes before the three.
        option: &'static str,
        /// The one for a text that no run may change: the folder is in a variable then, and the two after the
        /// way stand in letters that every shell passes on.
        option_of_the_run: &'static str,
        in_plain_letters: fn(&str) -> String,
    },
}

/// In the environment of a program that is started without a shell, for the text of a hook: the program of
/// [`ReportsBy::OfAtlas`] with quotes around it.
pub const HOOK_PROGRAM: &str = "ATLAS_HOOK_PROGRAM";

pub struct ToHandOver<'a> {
    /// What the run is held to, as the program's own settings say it.
    pub rules: Map<String, Value>,
    /// By [`TalkProgram::hooks`](super::TalkProgram::hooks).
    pub hooks: Option<&'a Map<String, Value>>,
    pub status_line: Option<StatusLineOf<'a>>,
    /// `None` where the run brings none of its own.
    pub servers: Option<&'a Map<String, Value>>,
}

/// A program that draws a line of the person's under its own has it write how much of the plan is used into
/// `figures`, as one line of words: `figures` and then used and reset time of five hours and of a week, `-` for
/// one that is not told; `none` where an answer came without them; `waiting` before the first answer.
pub struct StatusLineOf<'a> {
    pub figures: &'a Path,
    /// The folder of the account it opens on. `None` for the one below `home`.
    pub account: Option<&'a Path>,
    pub home: &'a Path,
    /// The command of the person's own line.
    pub own: Option<&'a str>,
}

pub struct Handed {
    /// The file its call names, in the form the program reads.
    pub settings: Vec<u8>,
    /// What [`FilesOfRun::servers`] beside it holds.
    pub servers: Option<Vec<u8>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_call_says_the_same_in_a_line_and_by_itself() {
        let folder = std::env::temp_dir().join("a run");
        let call = RuledCall {
            variables: &["ONE"],
            command: "agent",
            starts: " --resume a".into(),
            words: vec![
                Word::plain("--strict"),
                Word::of("--set=", TextOfWord::Quoted("a=\"b c\"".into())),
                Word::of("", TextOfWord::InDoubleQuotes("")),
                Word::of("--file=", TextOfWord::FileOfTheRun("one.json")),
                Word::of("--say=", TextOfWord::WhatStandsIn("two")),
            ],
        };
        assert_eq!(
            call.in_a_line(None),
            r#"'/usr/bin/env' ONE=1 'agent' --resume a --strict --set='a="b c"' "" --file="$atlas_run/one.json" --say="$(/bin/cat "$atlas_run/two")""#
        );
        let mut file = OsString::from("--file=");
        file.push(folder.join("one.json"));
        let arguments: [OsString; 7] = [
            "--resume".into(),
            "a".into(),
            "--strict".into(),
            "--set=a=\"b c\"".into(),
            "".into(),
            file,
            "--say=two \"lines\"\n".into(),
        ];
        let reads = |file: &Path| {
            assert_eq!(file, folder.join("two"));
            Ok("two \"lines\"\n".to_owned())
        };
        assert_eq!(call.arguments(&folder, &reads).unwrap(), arguments);
    }

    #[test]
    fn a_model_is_named_by_nothing_a_shell_would_read_otherwise() {
        for name in [
            "opus",
            "claude-opus-5-6",
            "opus[1m]",
            "us.anthropic.claude-1:0",
        ] {
            assert!(ModelName::read(name).is_some(), "{name}");
        }
        for name in ["", "-p", "a b", "a'b", "a\"b", "$(id)", "a;b", "a\nb", "한"] {
            assert!(ModelName::read(name).is_none(), "{name}");
        }
    }
}
