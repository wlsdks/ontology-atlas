//! Deferrals: a call that runs a callback later (`setTimeout`, `requestAnimationFrame`,
//! `queueMicrotask`, `requestIdleCallback`, or a call of a shared timing helper's export),
//! classified by what its callback does.
//!
//! A deferral is legitimate when its delay is bound to a name (the wait is the point, not a
//! guess), when it coalesces (`if (frame === 0) frame = requestAnimationFrame(measure)`), when
//! it is a loop that reschedules itself without counting tries (an animation or a poll), or when
//! it sits in the shared timing helpers themselves. A callback this file does not write is not
//! guessed at.
//!
//! A small local function whose body is the deferral is a helper: it counts at each place the
//! file names it, and a callback it takes as a parameter is read where it is called with one.

mod scope;
mod shape;

use tree_sitter::Node;

use self::scope::{Scope, contains};
use self::shape::{
    Sets, Touch, counts_tries, double_frame, inside_updater, only_sets, reach, touches,
};
use super::rules::{TimerTest, timer_rules};
use super::tree::{
    arguments, body, callee_is_bare, callee_name, descendants, enclosing_function, end_line,
    function_name, is_function_literal, parameter_names, statements, unwrap_expression,
};
use crate::ShapeId;

/// The calls that run a callback later.
const DEFERRING_CALLS: [&str; 4] = [
    "setTimeout",
    "requestAnimationFrame",
    "queueMicrotask",
    "requestIdleCallback",
];

/// A file that spells none of these has no deferral: the calls, and the folders an imported timing
/// helper comes from.
pub(super) const NAMES_OF_A_DEFERRAL: [&str; 6] = {
    let [timeout, frame, microtask, idle] = DEFERRING_CALLS;
    let [scheduling, rendering] = scope::TIMING_SEGMENTS;
    [timeout, frame, microtask, idle, scheduling, rendering]
};

/// The raw call that waits for a frame.
const FRAME_CALL: &str = "requestAnimationFrame";

/// The raw calls whose second argument is a delay in milliseconds.
const DELAYED_CALLS: [&str; 1] = ["setTimeout"];

/// Where the shared timing helpers live: their bodies do not count.
const TIMING_FOLDERS: [&str; 2] = ["shared/lib/scheduling/", "shared/lib/render-timing/"];

/// The shared helpers that run their callback every frame: a loop or a tween, never a deferral.
const LOOP_HELPERS: [&str; 2] = ["createFrameLoop", "frameTween"];

/// Why a deferral does not count.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Legitimate {
    /// The call is inside a shared timing helper's own body.
    TimingHelperBody,
    /// The delay is a name or an expression of one: the wait is the point.
    NamedDelay,
    /// The call is skipped while one is pending: a coalesced measure, not a wait.
    Coalesced,
    /// The callback reschedules itself and counts nothing: an animation or a poll.
    Loop,
    /// A shared helper that runs its callback every frame.
    LoopHelper,
    /// The callback is not written in this file (a parameter, a property, an import), so what it
    /// does is not guessed.
    UnknownCallback,
    /// The callback does nothing a timer row names.
    NoShape,
}

/// What became of one deferring call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    /// A workaround, counted on each of `at` (1-based lines): the call itself, or each place the
    /// file names the local helper it sits in.
    Counted {
        shape: ShapeId,
        at: Vec<u32>,
    },
    Legitimate(Legitimate),
}

/// One deferring call and its verdict.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Deferral {
    /// The 1-based line of the call's name.
    pub line: u32,
    /// The name called: `setTimeout`, a helper's export.
    pub callee: String,
    pub verdict: Verdict,
}

/// Whether the repository-relative path is one of the shared timing helpers.
pub(crate) fn in_timing_folder(path: &str) -> bool {
    TIMING_FOLDERS.iter().any(|folder| path.contains(folder))
}

/// Every deferring call in the file, with its verdict, in line order.
pub fn deferrals(path: &str, root: Node, source: &str) -> Vec<Deferral> {
    let scope = Scope::read(root, source);
    let reader = Reader {
        scope: &scope,
        rules: timer_rules(),
        path,
    };
    let mut out: Vec<Deferral> = descendants(root)
        .into_iter()
        .filter(|node| reader.defers(*node))
        .map(|call| Deferral {
            line: call_line(call),
            callee: callee_name(call, source).unwrap_or("").to_string(),
            verdict: reader.judge(call),
        })
        .collect();
    out.sort_by_key(|deferral| deferral.line);
    out
}

/// The line of the call's name: `requestAnimationFrame(` where a call spans lines.
fn call_line(call: Node) -> u32 {
    call.child_by_field_name("function").map_or(1, end_line)
}

/// The function a callback argument runs.
#[derive(Clone, Copy)]
enum Callback<'t> {
    /// Written in this file.
    Function(Node<'t>),
    /// The `index`th parameter of the local helper the deferral sits in.
    Parameter(usize),
    /// A parameter of a function around the call: what it runs is the caller's.
    Passed,
    /// A name this file does not write as a function: an import, a property, a value.
    Unknown,
}

/// A written delay.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Delay {
    Absent,
    /// Whole milliseconds.
    Literal(u64),
    Named,
}

/// A written delay as a timer counts it: its fraction dropped, 0 below zero, and the longest delay
/// for one past every clock.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "dropping the fraction and holding the ends is what the name says"
)]
fn whole_delay(ms: f64) -> u64 {
    ms as u64
}

struct Reader<'r, 't, 's> {
    scope: &'r Scope<'t, 's>,
    rules: &'static [(&'static str, &'static TimerTest)],
    path: &'r str,
}

impl<'t> Reader<'_, 't, '_> {
    fn name(&self, call: Node) -> &str {
        callee_name(call, self.scope.source).unwrap_or("")
    }

    /// Whether the node is a call that runs a callback later.
    fn defers(&self, call: Node) -> bool {
        if call.kind() != "call_expression" {
            return false;
        }
        let name = self.name(call);
        DEFERRING_CALLS.contains(&name)
            || (callee_is_bare(call) && self.scope.is_timing_import(name))
    }

    /// Whether the node is a call that waits for a frame: the raw call, or a timing helper's.
    fn waits_frame(&self, call: Node) -> bool {
        call.kind() == "call_expression"
            && (self.name(call) == FRAME_CALL
                || (callee_is_bare(call) && self.scope.is_timing_import(self.name(call))))
    }

    fn delay(&self, call: Node) -> Delay {
        let name = self.name(call);
        let helper = !DEFERRING_CALLS.contains(&name);
        if !helper && !DELAYED_CALLS.contains(&name) {
            return Delay::Absent;
        }
        let Some(delay) = arguments(call).get(1).copied() else {
            return Delay::Absent;
        };
        let delay = unwrap_expression(delay);
        match delay.kind() {
            "number" => self
                .scope
                .text(delay)
                .replace('_', "")
                .parse::<f64>()
                .map_or(Delay::Named, |ms| Delay::Literal(whole_delay(ms))),
            // An options object (`{ signal }`) is no delay.
            "object" => Delay::Absent,
            _ => Delay::Named,
        }
    }

    fn judge(&self, call: Node<'t>) -> Verdict {
        if in_timing_folder(self.path) {
            return Verdict::Legitimate(Legitimate::TimingHelperBody);
        }
        if LOOP_HELPERS.contains(&self.name(call)) {
            return Verdict::Legitimate(Legitimate::LoopHelper);
        }
        let delay = self.delay(call);
        if delay == Delay::Named {
            return Verdict::Legitimate(Legitimate::NamedDelay);
        }
        if self.coalesces(call) {
            return Verdict::Legitimate(Legitimate::Coalesced);
        }
        let Some(argument) = arguments(call).first().copied() else {
            return Verdict::Legitimate(Legitimate::UnknownCallback);
        };
        let helper = self.local_helper(call);
        let callback = self.resolve(argument, helper.as_ref().map(|(function, _)| *function));
        let written = match callback {
            Callback::Function(function) => Some(function),
            _ => None,
        };
        let looped = self.loop_function(call, argument, written);
        let mut shape = self.context_shape(call, looped);
        if shape.is_none() && looped.is_some() {
            return Verdict::Legitimate(Legitimate::Loop);
        }
        if shape.is_none() {
            shape = self.content_shape(call, delay, callback, true);
        }
        if let Some((_, uses)) = helper
            && !uses.is_empty()
        {
            return self.at_uses(call, &uses, callback, shape.as_ref());
        }
        match (shape, callback) {
            (Some(shape), _) => Verdict::Counted {
                shape,
                at: vec![call_line(call)],
            },
            (None, Callback::Function(_)) => Verdict::Legitimate(Legitimate::NoShape),
            (None, _) => Verdict::Legitimate(Legitimate::UnknownCallback),
        }
    }

    /// A helper named in this file counts where it is named; a parameter callback is read there.
    fn at_uses(
        &self,
        call: Node<'t>,
        uses: &[Node<'t>],
        callback: Callback<'t>,
        shape: Option<&ShapeId>,
    ) -> Verdict {
        let mut at = Vec::new();
        let mut first = None;
        for used in uses {
            let used_shape = self.context_shape(*used, None).or_else(|| match callback {
                Callback::Parameter(index) => caller_argument(*used, index)
                    .map(|argument| self.resolve(argument, None))
                    .and_then(|callback| match callback {
                        // Read for what it does; a hop is the helper's own business.
                        Callback::Function(_) => {
                            self.content_shape(call, Delay::Absent, callback, false)
                        }
                        _ => None,
                    }),
                _ => shape.cloned(),
            });
            if let Some(used_shape) = used_shape {
                at.push(end_line(*used));
                first.get_or_insert(used_shape);
            }
        }
        match first {
            Some(shape) => {
                at.sort_unstable();
                at.dedup();
                Verdict::Counted { shape, at }
            }
            None => match callback {
                Callback::Function(_) | Callback::Parameter(_) => {
                    Verdict::Legitimate(Legitimate::NoShape)
                }
                Callback::Passed | Callback::Unknown => {
                    Verdict::Legitimate(Legitimate::UnknownCallback)
                }
            },
        }
    }

    /// The shape the deferral's place gives: inside an updater, or a loop counting its tries.
    fn context_shape(&self, call: Node, looped: Option<Node>) -> Option<ShapeId> {
        self.rules
            .iter()
            .filter(|(_, test)| test.reads_context())
            .find_map(|(id, test)| {
                let hit = match test {
                    TimerTest::InsideUpdater { setter_prefix } => {
                        inside_updater(call, self.scope, setter_prefix)
                    }
                    TimerTest::SelfReschedulesWithCounter => {
                        looped.is_some_and(|function| counts_tries(function, self.scope))
                    }
                    _ => false,
                };
                hit.then(|| (*id).to_owned())
            })
    }

    /// The shape the callback gives, by the content rows in `shapes.json` order. Without `hops`
    /// a zero-delay call counts only for what its callback does: a helper's callback read where
    /// the helper is called.
    fn content_shape(
        &self,
        call: Node,
        delay: Delay,
        callback: Callback,
        hops: bool,
    ) -> Option<ShapeId> {
        let function = match callback {
            Callback::Function(function) => Some(function),
            _ => None,
        };
        let reached = function.map_or_default(|function| reach(function, self.scope));
        let defers = |node: Node| self.defers(node);
        let frame = |node: Node| self.waits_frame(node);
        let setter_prefix = self.setter_prefix();
        self.rules
            .iter()
            .filter(|(_, test)| !test.reads_context())
            .find_map(|(id, test)| {
                let hit = match test {
                    TimerTest::Touches {
                        calls,
                        call_words,
                        reads,
                        writes,
                        double_frame: doubles,
                    } => {
                        (*doubles && double_frame(call, function, &frame))
                            || touches(
                                &reached,
                                self.scope,
                                &Touch {
                                    calls,
                                    call_words,
                                    reads,
                                    writes,
                                    setter_prefix: &setter_prefix,
                                },
                            )
                    }
                    TimerTest::OnlySets {
                        setter_prefix,
                        max_delay_ms,
                        transparent_calls,
                        zero_delay_hops,
                    } => {
                        let ms = match delay {
                            Delay::Literal(ms) => ms,
                            Delay::Absent | Delay::Named => 0,
                        };
                        let hop = hops
                            && ms == 0
                            && zero_delay_hops.iter().any(|hop| hop == self.name(call))
                            && matches!(callback, Callback::Function(_) | Callback::Unknown);
                        hop || (ms <= *max_delay_ms
                            && function.is_some_and(|function| {
                                only_sets(
                                    function,
                                    self.scope,
                                    &Sets {
                                        setter_prefix,
                                        transparent_calls,
                                    },
                                    &defers,
                                )
                            }))
                    }
                    TimerTest::InsideUpdater { .. } | TimerTest::SelfReschedulesWithCounter => {
                        false
                    }
                };
                hit.then(|| (*id).to_owned())
            })
    }

    /// The prefix the rows name setters by, for telling a setter's name from a focus call's.
    fn setter_prefix(&self) -> String {
        self.rules
            .iter()
            .find_map(|(_, test)| match test {
                TimerTest::OnlySets { setter_prefix, .. }
                | TimerTest::InsideUpdater { setter_prefix } => Some(setter_prefix.clone()),
                _ => None,
            })
            .unwrap_or_default()
    }

    fn resolve(&self, argument: Node<'t>, helper: Option<Node<'t>>) -> Callback<'t> {
        let argument = unwrap_expression(argument);
        let parameters = helper.map_or_default(|helper| parameter_names(helper, self.scope.source));
        let parameter = |name: &str| parameters.iter().position(|parameter| *parameter == name);
        // A written function that only runs the helper's parameter defers the parameter.
        let runs_parameter = |function: Node| {
            descendants(function).into_iter().find_map(|node| {
                (node.kind() == "call_expression" && callee_is_bare(node))
                    .then(|| parameter(self.name(node)))
                    .flatten()
            })
        };
        if is_function_literal(argument) {
            if helper.is_some()
                && let Some(body) = body(argument)
                && let [only] = statements(body).as_slice()
                && let Some(index) = runs_parameter(*only)
            {
                return Callback::Parameter(index);
            }
            return Callback::Function(argument);
        }
        if argument.kind() != "identifier" {
            return Callback::Unknown;
        }
        let name = self.scope.text(argument);
        if let Some(index) = parameter(name) {
            return Callback::Parameter(index);
        }
        if let Some(function) = self.scope.function(name, argument) {
            if helper.is_some()
                && let Some(index) = body(function).and_then(runs_parameter)
            {
                return Callback::Parameter(index);
            }
            return Callback::Function(function);
        }
        if self.scope.is_parameter(name, argument) {
            Callback::Passed
        } else {
            Callback::Unknown
        }
    }

    /// The local helper the deferral sits in, with the places the file names it: a named
    /// function, not a component or hook, whose whole body is the deferral, or that defers a
    /// callback it takes as a parameter. A handler that also defers something (`onClick` that
    /// closes a panel, then focuses a frame later) is no helper: its deferral counts once, where
    /// it is written, however many places name the handler.
    fn local_helper(&self, call: Node<'t>) -> Option<(Node<'t>, Vec<Node<'t>>)> {
        let function = enclosing_function(call)?;
        let name = function_name(function, self.scope.source)?;
        if name.starts_with(|c: char| c.is_uppercase()) || name.starts_with("use") {
            return None;
        }
        let statements = statements(body(function)?);
        let whole_body = matches!(statements.as_slice(), [only] if contains(*only, call));
        let argument = arguments(call).first().copied()?;
        let passes_parameter = matches!(
            self.resolve(argument, Some(function)),
            Callback::Parameter(_)
        );
        (whole_body || passes_parameter).then(|| (function, self.scope.uses(function)))
    }

    /// The loop a self-rescheduling deferral belongs to: the named function around the call that
    /// the call hands itself, or the callback that hands itself on.
    fn loop_function(
        &self,
        call: Node<'t>,
        argument: Node<'t>,
        callback: Option<Node<'t>>,
    ) -> Option<Node<'t>> {
        let argument = unwrap_expression(argument);
        if argument.kind() != "identifier" {
            return None;
        }
        let name = self.scope.text(argument);
        let mut node = call;
        while let Some(function) = enclosing_function(node) {
            if function_name(function, self.scope.source) == Some(name) {
                return Some(function);
            }
            node = function;
        }
        let callback = callback?;
        let hands_on = descendants(body(callback)?).into_iter().any(|node| {
            self.defers(node)
                && arguments(node).first().is_some_and(|first| {
                    first.kind() == "identifier" && self.scope.text(*first) == name
                })
        });
        hands_on.then_some(callback)
    }

    /// Whether the call is skipped while one is pending: its handle is assigned to a name that an
    /// `if` before it tests, either around the assignment or to return early.
    fn coalesces(&self, call: Node) -> bool {
        let Some(assignment) = call.parent().filter(|parent| {
            parent.kind() == "assignment_expression"
                && parent.child_by_field_name("right") == Some(call)
        }) else {
            return false;
        };
        let Some(handle) = assignment
            .child_by_field_name("left")
            .map(|left| self.scope.text(left))
        else {
            return false;
        };
        let Some(function) = enclosing_function(call) else {
            return false;
        };
        descendants(function).into_iter().any(|node| {
            node.kind() == "if_statement"
                && node.start_byte() < call.start_byte()
                && node
                    .child_by_field_name("condition")
                    .is_some_and(|condition| mentions(self.scope.text(condition), handle))
                && node
                    .child_by_field_name("consequence")
                    .is_some_and(|consequence| {
                        contains(consequence, call)
                            || statements(consequence)
                                .iter()
                                .all(|statement| statement.kind() == "return_statement")
                    })
        })
    }
}

/// Whether `text` names `handle` as a whole word (`frame` in `frame === 0`, not in `frames`).
fn mentions(text: &str, handle: &str) -> bool {
    text.match_indices(handle).any(|(at, _)| {
        let before = text.get(..at).and_then(|before| before.chars().last());
        let after = text
            .get(at + handle.len()..)
            .and_then(|after| after.chars().next());
        let word = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '$');
        !word(before) && !word(after)
    })
}

/// The `index`th argument where a helper is called by name; none where it is passed on.
fn caller_argument(used: Node<'_>, index: usize) -> Option<Node<'_>> {
    let call = used.parent().filter(|parent| {
        parent.kind() == "call_expression" && parent.child_by_field_name("function") == Some(used)
    })?;
    arguments(call).get(index).copied()
}
