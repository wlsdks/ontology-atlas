//! The calls of a program as it tells of them before they run, in the words of the judge.

use std::borrow::Cow;
use std::fmt::Debug;

use serde_json::{Map, Value};
use turn_judge::{AgentAsks, CallDoes, ServerFrom};

use crate::claude_calls;

/// The words of a file, which are printed nowhere.
#[derive(Clone, PartialEq, Eq)]
#[cfg_attr(test, derive(Debug))]
pub enum TextOf {
    NoFile,
    Text(String),
    NotKnown,
}

/// What stood in a file as a call wrote over it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Over {
    /// The words it was given, or it would have failed.
    WhatItRead,
    /// Anything, and it says nothing of it.
    WhateverStood,
    /// The same as [`Self::WhatItRead`], and it can be read in this file now, which it was moved to.
    WentTo(String),
}

#[derive(Clone, PartialEq, Eq)]
#[cfg_attr(test, derive(Debug))]
pub struct FileLeft {
    /// As the call names it.
    pub file: String,
    pub leaves: TextOf,
    pub over: Over,
}

pub enum FilesOfACall {
    /// It is not given any to write, as far as its tool is known.
    None,
    /// It writes files, and which ones cannot be read in it.
    NotTold,
    These(Vec<FileLeft>),
}

pub trait ReadsCalls: Debug + Send + Sync {
    /// `server` as it stands in the names of its tools.
    fn in_a_tool<'a>(&self, server: &'a str) -> Cow<'a, str>;

    fn does(&self, tool: &str, input: &Map<String, Value>, mode: Option<&str>) -> CallDoes;

    /// Those a call is given to write, with `now` for what stands in one.
    fn files(
        &self,
        tool: &str,
        input: &Map<String, Value>,
        now: &dyn Fn(&str) -> TextOf,
    ) -> FilesOfACall;

    /// `place` is its own word for where the server of a tool was set up.
    fn server_from(&self, place: Option<&str>) -> ServerFrom;

    fn asks(&self, mode: Option<&str>) -> AgentAsks;

    /// Whether the program holds such a call to a limit by itself, and asks the person where that says so.
    fn holds_by_itself(&self, does: CallDoes) -> bool;

    /// Who is asked, without a word of ours, before a call of Atlas's own server that is not to go unasked.
    fn asks_before_ours(&self, does: CallDoes, mode: Option<&str>) -> AgentAsks;
}

/// By its hooks (<https://code.claude.com/docs/en/hooks>).
#[derive(Debug, Clone, Copy)]
pub struct CallsOfClaudeCode;

impl ReadsCalls for CallsOfClaudeCode {
    fn in_a_tool<'a>(&self, server: &'a str) -> Cow<'a, str> {
        server.into()
    }

    fn does(&self, tool: &str, input: &Map<String, Value>, mode: Option<&str>) -> CallDoes {
        claude_calls::does(tool, input, mode)
    }

    fn files(
        &self,
        tool: &str,
        input: &Map<String, Value>,
        now: &dyn Fn(&str) -> TextOf,
    ) -> FilesOfACall {
        let Some(file) = claude_calls::written_file(tool, input) else {
            return FilesOfACall::None;
        };
        let now = match now(file) {
            TextOf::Text(text) => Some(text),
            TextOf::NoFile | TextOf::NotKnown => None,
        };
        let text = claude_calls::text_after(tool, input, now.as_deref());
        FilesOfACall::These(vec![FileLeft {
            file: file.to_owned(),
            leaves: text.map_or(TextOf::NotKnown, TextOf::Text),
            over: Over::WhatItRead,
        }])
    }

    fn server_from(&self, place: Option<&str>) -> ServerFrom {
        claude_calls::server_from(place)
    }

    fn asks(&self, mode: Option<&str>) -> AgentAsks {
        claude_calls::asks(mode)
    }

    fn holds_by_itself(&self, _: CallDoes) -> bool {
        false
    }

    /// A hook of ours has it ask.
    fn asks_before_ours(&self, _: CallDoes, _: Option<&str>) -> AgentAsks {
        AgentAsks::Nobody
    }
}
