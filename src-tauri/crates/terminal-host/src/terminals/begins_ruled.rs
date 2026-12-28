//! The first moments of a run whose rules Atlas names: whether its hooks are heard at all, and its first
//! message where that waits for them.

use std::sync::{Arc, Weak};
use std::thread;
use std::time::{Duration, Instant};

use agent_talk::WhyNotEntered;
use agent_talk::program::Look;

use super::Terminal;
use crate::sending::{NotTyped, OwnMessage, Sent};
use crate::talk::HookDoor;

const LOOK_GAP: Duration = Duration::from_millis(100);
/// While a question stands, as whether the folder is trusted, only the person goes on.
const LATER_LOOK_GAP: Duration = Duration::from_secs(1);
const LOOKS_OFTEN_FOR: Duration = Duration::from_secs(30);
/// How long after its first report an agent is looked for that its shell was not yet seen to put in front.
const LOOKS_FOR_THE_AGENT: Duration = Duration::from_secs(5);
/// The input line of a program that tells nothing by then stands for so long before a message goes into it.
const LINE_STANDS_FOR: Duration = Duration::from_millis(500);
/// Something may stand in the way of the message for a moment, as a notice that is drawn.
const TRIES_FOR: Duration = Duration::from_mins(1);

/// How a run begins, where more is to be done or told of it than that its message stands in the call.
pub(super) enum First {
    /// It is given no message.
    Nothing,
    TypedLater(OwnMessage),
    /// The program runs it as it begins.
    CommandOfTheCall(OwnMessage),
}

/// What of a run its beginning waits for.
#[derive(Clone, Copy, PartialEq, Eq)]
enum WaitsFor {
    AReport,
    /// Its program tells nothing before it works on a message.
    TheLine,
}

pub(super) fn watch(terminal: &Arc<Terminal>, first: Option<First>) -> std::io::Result<()> {
    let mut waits_for = WaitsFor::AReport;
    if let (Some(first), Some(hooks)) = (&first, terminal.hooks()) {
        if let First::TypedLater(message) | First::CommandOfTheCall(message) = first {
            hooks.is_sent_later(message);
        }
        if !hooks.is_heard_before_a_message() {
            waits_for = WaitsFor::TheLine;
        }
    }
    // Held weakly, so a terminal that is forgotten goes.
    let terminal = Arc::downgrade(terminal);
    let watches = move || {
        let mut is_found = false;
        let has_begun = until_begun(&terminal, waits_for, &mut is_found);
        begins(&terminal, has_begun, first);
        // The message did not wait for it.
        if has_begun && !is_found {
            looks_for_the_agent(&terminal);
        }
    };
    thread::Builder::new()
        .name("agent begins".into())
        .spawn(watches)
        .map(drop)
}

fn begins(terminal: &Weak<Terminal>, has_begun: bool, first: Option<First>) {
    let Some(terminal) = terminal.upgrade() else {
        return;
    };
    let Some(hooks) = terminal.hooks() else {
        return;
    };
    if !has_begun && !hooks.has_ended() {
        hooks.tells_nothing();
    }
    let first = match first {
        Some(First::CommandOfTheCall(first)) if !hooks.has_ended() => {
            hooks.ran_with_its_call(&first);
            None
        }
        Some(First::Nothing) if has_begun => {
            hooks.stands_at_its_line();
            None
        }
        Some(First::TypedLater(first)) => Some(first),
        _ => None,
    };
    if let Some(first) = first {
        if has_begun {
            send(&terminal, hooks, &first);
        } else if hooks.has_ended() {
            hooks.is_not_sent(&first, WhyNotEntered::Gone);
        } else {
            hooks.is_not_sent(&first, WhyNotEntered::NothingHolds);
        }
    }
}

/// No as well once it ended, or its input line stands and nothing was heard.
fn until_begun(terminal: &Weak<Terminal>, waits_for: WaitsFor, is_found: &mut bool) -> bool {
    let since = Instant::now();
    let mut line_since = None;
    let mut asked = None;
    loop {
        {
            let Some(terminal) = terminal.upgrade() else {
                return false;
            };
            let Some(hooks) = terminal.hooks() else {
                return false;
            };
            // Before the hooks are looked at: one that is heard is of an agent that runs already.
            let is_heard = hooks.is_heard();
            if !*is_found && let Some(agent) = terminal.agent_process() {
                hooks.runs_as(agent);
                *is_found = true;
            }
            if is_heard {
                return true;
            }
            if hooks.has_ended() || terminal.has_ended() {
                return false;
            }
            let drawn = terminal.hand().drawn();
            let look = drawn.look();
            let asks = drawn.first_question();
            if asks != asked {
                hooks.asks_first(asks);
                asked = asks;
            }
            if matches!(look, Look::EmptyLine | Look::Words(_)) {
                let line_since: Instant = *line_since.get_or_insert_with(Instant::now);
                if waits_for == WaitsFor::TheLine && line_since.elapsed() >= LINE_STANDS_FOR {
                    return true;
                }
                if line_since.elapsed() >= hooks.is_heard_within() {
                    return false;
                }
            } else {
                line_since = None;
            }
        }
        thread::sleep(if since.elapsed() < LOOKS_OFTEN_FOR {
            LOOK_GAP
        } else {
            LATER_LOOK_GAP
        });
    }
}

fn looks_for_the_agent(terminal: &Weak<Terminal>) {
    let until = Instant::now() + LOOKS_FOR_THE_AGENT;
    while Instant::now() < until {
        {
            let Some(terminal) = terminal.upgrade() else {
                return;
            };
            let Some(hooks) = terminal.hooks().filter(|hooks| !hooks.has_ended()) else {
                return;
            };
            if let Some(agent) = terminal.agent_process() {
                return hooks.runs_as(agent);
            }
        }
        thread::sleep(LOOK_GAP);
    }
}

fn send(terminal: &Arc<Terminal>, hooks: &HookDoor, first: &OwnMessage) {
    let until = Instant::now() + TRIES_FOR;
    loop {
        let why = match terminal.send(hooks, first) {
            Ok(Sent::TypedOnly) => WhyNotEntered::NotThere,
            Ok(_) => return,
            Err(NotTyped::Gone) => WhyNotEntered::Gone,
            Err(_) if Instant::now() < until && !hooks.has_ended() => {
                thread::sleep(LOOK_GAP);
                continue;
            }
            Err(NotTyped::Asks) => WhyNotEntered::Asks,
            Err(NotTyped::MenuStands) => WhyNotEntered::MenuStands,
            Err(NotTyped::HalfTyped | NotTyped::JustTyped) => WhyNotEntered::PersonTyped,
            Err(_) => WhyNotEntered::LineNotFound,
        };
        return hooks.is_not_sent(first, why);
    }
}
