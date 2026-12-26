//! SPIKE. The runner over the person's own Claude Code in a terminal: its hooks in, keys and answers
//! out. The one file that knows how that program reports; it would stand in `terminal-host`, beside
//! `request.rs`. (<https://code.claude.com/docs/en/hooks>, 2.1.358)

use serde::Deserialize;
use serde_json::Value;

use super::said::*;
use crate::conversation::{CallOutput, CallPatch, CallState, File};
use agent_protocol::{Json, ToolKind};

pub const CAN: Can = Can {
    second_message: SecondMessage::Waits,
    unanswered_stop: UnansweredStop::LeavesIt,
    answers: Answers::HereOrThere,
    words: WordsCome::ByLine,
    mode: Mode::OnlyTold,
    comes_back: ComesBack::FromItsFile,
};

/// The number of the connection a hook came by: the door gives each one its own.
pub type HookNo = u64;

#[derive(Debug, Clone)]
pub enum FromTerminal {
    Hook(HookNo, Value),
    /// A key or a click there: who asks now is answered there, and nothing tells how.
    TouchedThere,
    Ended(GoneBy),
}

/// The keys of one terminal. A line is entered only by who saw it stand in the input.
pub trait Terminal {
    fn paste(&mut self, text: &str);
    /// `None` where a menu, a question or other words stand there.
    fn seen_in_input(&mut self, text: &str) -> Option<PastedLine>;
    fn enter(&mut self, line: PastedLine);
    fn escape(&mut self);
    /// Whether the hook still waited.
    fn answer(&mut self, hook: HookNo, answer: &Answer) -> bool;
}

/// Its words stand alone in the input line. No `Clone`; Enter takes it.
#[derive(Debug)]
pub struct PastedLine(());

impl PastedLine {
    /// What [`Terminal::seen_in_input`] is made with: the input line as the screen draws it.
    pub fn seen(input_line: Option<&str>, pasted: &str) -> Option<Self> {
        let last = pasted.lines().last()?.trim();
        (input_line?.trim() == last).then_some(Self(()))
    }
}

#[derive(Deserialize)]
#[serde(tag = "hook_event_name")]
enum Hook {
    SessionStart,
    UserPromptSubmit {
        prompt: String,
    },
    MessageDisplay {
        turn_id: String,
        message_id: String,
        index: u32,
        r#final: bool,
        delta: String,
    },
    PreToolUse(Tool),
    PostToolUse(Tool),
    PostToolUseFailure(Tool),
    PermissionRequest {
        tool_name: String,
        tool_input: Value,
        agent_id: Option<String>,
    },
    Notification {
        notification_type: Option<String>,
    },
    Stop {
        last_assistant_message: Option<String>,
        background_tasks: Option<Vec<Value>>,
    },
    StopFailure,
    Interrupt,
    SessionEnd,
}

#[derive(Deserialize)]
struct Tool {
    tool_use_id: String,
    tool_name: String,
    tool_input: Value,
    tool_response: Option<Value>,
    agent_id: Option<String>,
}

#[derive(Debug, Default)]
struct OwnTurn {
    number: u32,
    theirs: Option<String>,
    is_open: bool,
}

#[derive(Debug)]
struct Handed {
    of: ItemKey,
    text: String,
}

#[derive(Debug, Default)]
pub struct TerminalRunner {
    /// The two last: a line of the one before comes late.
    turn: OwnTurn,
    before: OwnTurn,
    handed: Vec<Handed>,
    /// Taken to be said back, as it was answered.
    assumed: Option<Handed>,
    /// Said back while it worked, and whether tools ended since: then Claude has them.
    next: Vec<(ItemKey, String)>,
    has_tool_ended: bool,
    asks: Vec<HookNo>,
}

impl OwnTurn {
    fn key(&self) -> ItemKey {
        ItemKey::new(format!("turn-{}", self.number))
    }
}

impl TerminalRunner {
    pub fn told(&mut self, order: Order, terminal: &mut impl Terminal, say: &mut Vec<Said>) {
        match order {
            Order::Send { of, text } => {
                terminal.paste(&text);
                if let Some(line) = terminal.seen_in_input(&text) {
                    self.handed.push(Handed { of, text });
                    terminal.enter(line);
                } else {
                    say.push(Said::Person {
                        of,
                        text,
                        to: Delivery::NotTaken,
                    });
                    say.push(Said::AsksElsewhere);
                }
            }
            Order::Answer {
                right,
                answer,
                noted: _,
            } => {
                let hook = self
                    .asks
                    .iter()
                    .position(|hook| ask_key(*hook) == *right.ask());
                let hook = hook.map(|at| self.asks.remove(at));
                if !hook.is_some_and(|hook| terminal.answer(hook, &answer)) {
                    say.push(Said::AsksElsewhere);
                }
            }
            Order::Stop => terminal.escape(),
            Order::EndProgram => {}
        }
    }

    pub fn hear(&mut self, heard: FromTerminal, say: &mut Vec<Said>) {
        match heard {
            FromTerminal::Hook(no, report) => match serde_json::from_value(report) {
                Ok(hook) => self.hook(no, hook, say),
                // A new form: something happened, and nobody here can tell what.
                Err(_) => say.push(Said::Missed),
            },
            FromTerminal::TouchedThere => {
                for hook in std::mem::take(&mut self.asks) {
                    let ask = ask_key(hook);
                    say.push(Said::AskOver {
                        ask,
                        how: AskEnd::AnsweredThere,
                    });
                    say.push(Said::AsksElsewhere);
                }
            }
            FromTerminal::Ended(by) => say.push(Said::Gone { by }),
        }
    }

    fn hook(&mut self, no: HookNo, hook: Hook, say: &mut Vec<Said>) {
        match hook {
            Hook::SessionStart => say.push(Said::Open),
            Hook::UserPromptSubmit { prompt } => self.said_back(no, prompt, say),
            Hook::MessageDisplay {
                turn_id,
                message_id,
                index,
                r#final,
                delta,
            } => {
                let turn = self.turn_named(turn_id, say);
                say.push(Said::Words {
                    of: ItemKey::new(message_id),
                    turn: Some(turn),
                    voice: Voice::Agent,
                    part: Part::Nth {
                        at: index,
                        is_last: r#final,
                    },
                    text: delta,
                });
            }
            Hook::PreToolUse(tool) => self.tool(tool, CallState::InProgress, say),
            Hook::PostToolUse(tool) => self.tool(tool, CallState::Completed, say),
            Hook::PostToolUseFailure(tool) => self.tool(tool, CallState::Failed, say),
            Hook::PermissionRequest {
                agent_id: Some(_), ..
            } => say.push(Said::AsksElsewhere),
            Hook::PermissionRequest {
                tool_name,
                tool_input,
                ..
            } => {
                self.works(say);
                self.asks.push(no);
                let what = match tool_name.as_str() {
                    "AskUserQuestion" => Wanted::Choice {
                        questions: Json::written(&tool_input),
                    },
                    "ExitPlanMode" => Wanted::Plan {
                        plan: tool_input["plan"].as_str().unwrap_or_default().to_string(),
                    },
                    _ => Wanted::Leave {
                        tool: tool_name,
                        input: Json::written(&tool_input),
                    },
                };
                say.push(Said::Asks(Ask {
                    right: RightToAnswer::of(ask_key(no)),
                    what,
                }));
            }
            Hook::Notification { notification_type } => {
                let asks = ["permission_prompt", "agent_needs_input"];
                if notification_type.is_some_and(|kind| asks.contains(&kind.as_str())) {
                    say.push(Said::AsksElsewhere);
                }
            }
            Hook::Stop {
                last_assistant_message,
                background_tasks,
            } => {
                let last = last_assistant_message.map_or(LastWords::AllSaid, LastWords::Read);
                // The list is there and empty when nothing is in flight.
                let is_quiet = background_tasks.is_some_and(|tasks| tasks.is_empty());
                self.rests(
                    Ended::Whole,
                    last,
                    if is_quiet {
                        RunsOn::Nothing
                    } else {
                        RunsOn::MayBe
                    },
                    say,
                );
            }
            Hook::StopFailure => self.rests(Ended::Failed, LastWords::AllSaid, RunsOn::MayBe, say),
            Hook::Interrupt => self.rests(Ended::Stopped, LastWords::AllSaid, RunsOn::Nothing, say),
            Hook::SessionEnd => say.push(Said::Gone { by: GoneBy::Itself }),
        }
    }

    fn said_back(&mut self, no: HookNo, prompt: String, say: &mut Vec<Said>) {
        if self
            .assumed
            .take_if(|assumed| assumed.text.trim() == prompt.trim())
            .is_some()
        {
            return;
        }
        let ours = self
            .handed
            .iter()
            .position(|handed| handed.text.trim() == prompt.trim());
        let of = ours.map_or_else(
            || ItemKey::new(format!("prompt-{no}")),
            |at| self.handed.remove(at).of,
        );
        if self.turn.is_open {
            self.has_tool_ended = false;
            self.next.push((of.clone(), prompt.clone()));
            say.push(Said::Person {
                of,
                text: prompt,
                to: Delivery::Next,
            });
        } else {
            say.push(Said::Person {
                of,
                text: prompt,
                to: Delivery::Taken,
            });
            self.begins(say);
        }
    }

    fn begins(&mut self, say: &mut Vec<Said>) {
        let number = self.turn.number + 1;
        self.before = std::mem::replace(
            &mut self.turn,
            OwnTurn {
                number,
                theirs: None,
                is_open: true,
            },
        );
        self.taken(say);
        say.push(Said::Works(Some(self.turn.key())));
    }

    /// It went on by itself, or a message was not heard: nobody here can tell which.
    fn begins_unasked(&mut self, say: &mut Vec<Said>) {
        if !self.handed.is_empty() {
            // Its own words back were lost, and it answers them.
            let Handed { of, text } = self.handed.remove(0);
            say.push(Said::Person {
                of: of.clone(),
                text: text.clone(),
                to: Delivery::Taken,
            });
            self.assumed = Some(Handed { of, text });
        } else if self.next.is_empty() {
            say.push(Said::Missed);
        }
        self.begins(say);
    }

    fn taken(&mut self, say: &mut Vec<Said>) {
        for (of, text) in std::mem::take(&mut self.next) {
            say.push(Said::Person {
                of,
                text,
                to: Delivery::Taken,
            });
        }
    }

    fn works(&mut self, say: &mut Vec<Said>) {
        if !self.turn.is_open {
            return self.begins_unasked(say);
        }
        if self.has_tool_ended {
            self.taken(say);
        }
        say.push(Said::Works(Some(self.turn.key())));
    }

    /// Our turn for one of theirs, whose name comes with its first line and never with its start or end.
    fn turn_named(&mut self, theirs: String, say: &mut Vec<Said>) -> ItemKey {
        let is = |turn: &OwnTurn| turn.theirs.as_ref() == Some(&theirs);
        if is(&self.before) {
            return self.before.key();
        }
        if !is(&self.turn) {
            for turn in [&mut self.before, &mut self.turn] {
                if turn.number > 0 && turn.theirs.is_none() {
                    turn.theirs = Some(theirs);
                    return turn.key();
                }
            }
            // The end of the one before was not told.
            self.begins_unasked(say);
            self.turn.theirs = Some(theirs);
        }
        if self.turn.is_open {
            self.works(say);
        }
        self.turn.key()
    }

    fn rests(&mut self, how: Ended, last: LastWords, runs_on: RunsOn, say: &mut Vec<Said>) {
        if !self.turn.is_open {
            return;
        }
        self.turn.is_open = false;
        self.asks.clear();
        say.push(Said::Rests {
            turn: Some(self.turn.key()),
            how,
            last,
            runs_on,
        });
        // What still waits goes out at once, without a word of it.
        if !self.next.is_empty() && !self.has_tool_ended {
            self.begins(say);
        } else {
            self.taken(say);
        }
    }

    fn tool(&mut self, tool: Tool, state: CallState, say: &mut Vec<Said>) {
        if tool.agent_id.is_some() {
            return;
        }
        self.works(say);
        self.has_tool_ended |= state.is_over();
        let path = tool.tool_input["file_path"]
            .as_str()
            .map(ToString::to_string);
        say.push(Said::Call {
            of: ItemKey::new(tool.tool_use_id),
            now: Box::new(CallPatch {
                title: Some(tool.tool_name.clone()),
                kind: Some(kind_of(&tool.tool_name)),
                state: Some(state),
                input: Json::written(&tool.tool_input),
                files: path.map(|path| vec![File { path, line: None }]),
                output: (tool.tool_response.as_ref().and_then(Json::written))
                    .map(|output| CallOutput::Whole { output }),
            }),
        });
    }
}

fn ask_key(hook: HookNo) -> ItemKey {
    ItemKey::new(format!("ask-{hook}"))
}

fn kind_of(tool: &str) -> ToolKind {
    match tool {
        "Bash" => ToolKind::Execute,
        "Edit" | "Write" | "NotebookEdit" => ToolKind::Edit,
        "Read" => ToolKind::Read,
        "Grep" | "Glob" => ToolKind::Search,
        "WebFetch" => ToolKind::Fetch,
        _ => ToolKind::Other,
    }
}
