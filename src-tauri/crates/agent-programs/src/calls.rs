//! The calls of a program as it tells of them before they run, in the words of the judge.

use std::borrow::Cow;
use std::fmt::Debug;

use serde_json::{Map, Value};
use turn_judge::{AgentAsks, CallDoes, ServerFrom};

use crate::claude_calls;

pub trait ReadsCalls: Debug + Send + Sync {
    /// `server` as it stands in the names of its tools.
    fn in_a_tool<'a>(&self, server: &'a str) -> Cow<'a, str>;

    fn does(&self, tool: &str, input: &Map<String, Value>, mode: Option<&str>) -> CallDoes;

    /// `place` is its own word for where the server of a tool was set up.
    fn server_from(&self, place: Option<&str>) -> ServerFrom;

    fn asks(&self, mode: Option<&str>) -> AgentAsks;

    /// Whether the program holds such a call to a limit by itself, and asks the person where that says so.
    fn holds_by_itself(&self, does: CallDoes) -> bool;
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

    fn server_from(&self, place: Option<&str>) -> ServerFrom {
        claude_calls::server_from(place)
    }

    fn asks(&self, mode: Option<&str>) -> AgentAsks {
        claude_calls::asks(mode)
    }

    fn holds_by_itself(&self, _: CallDoes) -> bool {
        false
    }
}
