//! One session file into its `SessionRow`, line by line. Only `assistant`, `user`, `system`
//! (`turn_duration`, `compact_boundary`) and `attachment` (`hook_*`) records count; every other
//! record type is parsed past and ignored. Lines over `MAX_LINE_BYTES` are skipped and counted.

use super::records::{Block, Content, Line, Message, Number, OTHER, plain_name, whole};
use super::waits::waits;
use super::{
    BIG_RESULT_CHARS, CONTEXT_BAR, LONG_CALL_MS, LONG_COMMAND_MS, MAX_LONG_COMMANDS, REPEAT_RUN,
    SUBAGENT_CALLS, Stop, TYPED_MESSAGES,
};
use crate::harness_improve::contract::{
    CommandKey, HookTiming, Instance, Kind, KindFigure, Reason, SessionFile, SessionRow, WAIT_RULE,
};
use answer_format::number;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::io::{self, BufRead, BufReader, Read};

/// A line longer than this is skipped unparsed and counted in `skipped_lines`.
pub const MAX_LINE_BYTES: usize = 4 * 1024 * 1024;
/// The gate is asked whether to go on after about this many bytes.
const GATE_EVERY_BYTES: u64 = 4 * 1024 * 1024;
const DAY_MS: u64 = 86_400_000;
const BUCKET_TOKENS: u64 = 25_000;
const MAX_BUCKETS: usize = 80;
const LARGEST: usize = 5;
/// The name a main session's own instance carries.
const SESSION: &str = "session";
/// Calls that only ask whether a background command has finished.
const CHECK_TOOLS: [&str; 2] = ["TaskOutput", "BashOutput"];
/// Calls that can change files, after which running a command again can see something new: the
/// edit tools, and a subagent, which may edit without this file recording it.
const CHANGE_TOOLS: [&str; 6] = [
    "Edit",
    "Write",
    "MultiEdit",
    "NotebookEdit",
    "Agent",
    "Task",
];

/// Reads `reader` to its end into numbers. `agent` is a subagent run's type, already reduced to a
/// plain name. `gate` is asked between lines every few MiB; `false` stops with `Stop::Paused`.
pub fn read_from<R: Read>(
    reader: R,
    file: &SessionFile,
    key: &CommandKey,
    salt: &[u8],
    agent: Option<String>,
    gate: &mut dyn FnMut() -> bool,
) -> Result<SessionRow, Stop> {
    let mut tally = Tally::new(key);
    let mut reader = BufReader::with_capacity(64 * 1024, reader);
    let mut line: Vec<u8> = Vec::new();
    let mut skipping = false;
    let mut skipped: u32 = 0;
    let mut since_gate: u64 = 0;
    loop {
        let available = match reader.fill_buf() {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(Stop::Failed(Reason::from_io(&error))),
        };
        if available.is_empty() {
            break;
        }
        let newline = available.iter().position(|byte| *byte == b'\n');
        let taken = newline.map_or(available.len(), |at| at + 1);
        let content = newline.unwrap_or(taken);
        if !skipping {
            if line.len() + content > MAX_LINE_BYTES {
                skipping = true;
                line = Vec::new();
            } else {
                line.extend_from_slice(available.get(..content).unwrap_or_default());
            }
        }
        reader.consume(taken);
        since_gate += taken as u64;
        if newline.is_some() {
            if skipping {
                skipped += 1;
                skipping = false;
            } else {
                tally.line(&line);
            }
            line.clear();
        }
        if since_gate >= GATE_EVERY_BYTES {
            since_gate = 0;
            if !gate() {
                return Err(Stop::Paused);
            }
        }
    }
    if skipping {
        skipped += 1;
    } else if !line.is_empty() {
        tally.line(&line);
    }
    Ok(tally.finish(file, salt, agent, skipped))
}

/// `2026-12-11T10:59:27.123Z` as Unix milliseconds.
pub(super) fn parse_ms(text: &str) -> Option<u64> {
    let seconds = rfc3339_time::Timestamp::parse(text)?.unix_seconds();
    let fraction = text
        .get(19..)
        .and_then(|rest| rest.strip_prefix('.'))
        .unwrap_or("");
    let mut millis = 0;
    let mut place = 100;
    for digit in fraction.bytes().take_while(u8::is_ascii_digit).take(3) {
        millis += u64::from(digit - b'0') * place;
        place /= 10;
    }
    u64::try_from(seconds)
        .ok()?
        .checked_mul(1000)?
        .checked_add(millis)
}

struct Turn {
    context: Option<u64>,
    output: u64,
    at_ms: Option<u64>,
    calls_before: u32,
    /// Typed messages before the turn began.
    typed_before: u32,
    /// Its tool calls, and how many of them only checked again.
    calls: u32,
    checks: u32,
}

struct Call {
    name: String,
    at_ms: Option<u64>,
    background: bool,
    repeat: bool,
    answered: bool,
}

struct BigResult {
    length: u64,
    name: String,
    at_ms: u64,
    turns_before: usize,
    seq: u64,
}

struct Compaction {
    turns_before: usize,
    seq: u64,
}

struct Tally<'k> {
    key: &'k CommandKey,
    seq: u64,
    session_id: Option<String>,
    /// The type an `agent-setting` record names, for a run with no `.meta.json`.
    agent_setting: Option<String>,
    first_ms: Option<u64>,
    turns: Vec<Turn>,
    /// Turns by a hash of their message id.
    turn_index: HashMap<[u8; 32], usize>,
    typed: u32,
    tool_calls: u32,
    /// Tool calls by a hash of their id.
    calls: HashMap<[u8; 32], Call>,
    commands: HashMap<[u8; 32], u32>,
    /// Each command hash's last run, by tool-call number.
    last_run: HashMap<[u8; 32], u32>,
    /// The tool-call number of the last call that changed a file.
    last_edit: Option<u32>,
    /// Start and end of each long command, in result order.
    long_commands: Vec<[u64; 2]>,
    bash_time_unknown: bool,
    command_unknown: bool,
    time_unknown: bool,
    repeat_runs: usize,
    repeat_ms: u64,
    repeats: Vec<Instance>,
    big: Vec<BigResult>,
    long_calls: Vec<Instance>,
    long_ms_past: u64,
    compactions: Vec<Compaction>,
    turn_ms: u64,
    hooks: BTreeMap<String, (u32, u64)>,
}

impl<'k> Tally<'k> {
    fn new(key: &'k CommandKey) -> Self {
        Self {
            key,
            seq: 0,
            session_id: None,
            agent_setting: None,
            first_ms: None,
            turns: Vec::new(),
            turn_index: HashMap::new(),
            typed: 0,
            tool_calls: 0,
            calls: HashMap::new(),
            commands: HashMap::new(),
            last_run: HashMap::new(),
            last_edit: None,
            long_commands: Vec::new(),
            bash_time_unknown: false,
            command_unknown: false,
            time_unknown: false,
            repeat_runs: 0,
            repeat_ms: 0,
            repeats: Vec::new(),
            big: Vec::new(),
            long_calls: Vec::new(),
            long_ms_past: 0,
            compactions: Vec::new(),
            turn_ms: 0,
            hooks: BTreeMap::new(),
        }
    }

    fn line(&mut self, bytes: &[u8]) {
        let Ok(record) =
            whole_characters::read_or_mend(bytes, |json| serde_json::from_slice::<Line>(json))
        else {
            return;
        };
        let Some(kind) = record.kind.as_ref().and_then(|word| word.0.as_deref()) else {
            return;
        };
        if kind == "agent-setting" && self.agent_setting.is_none() {
            self.agent_setting = record.agent_setting.as_ref().map(|name| name.0.clone());
        }
        if !matches!(kind, "assistant" | "user" | "system" | "attachment") {
            return;
        }
        self.seq += 1;
        let at_ms = record
            .timestamp
            .as_ref()
            .and_then(|word| word.0.as_deref())
            .and_then(parse_ms);
        if let Some(at) = at_ms {
            self.first_ms = Some(self.first_ms.map_or(at, |first| first.min(at)));
        }
        if self.session_id.is_none() {
            self.session_id = record.session_id.as_ref().and_then(|word| word.0.clone());
        }
        match kind {
            "assistant" => self.assistant(record.message, at_ms),
            "user" => self.user(&record, at_ms),
            "system" => self.system(&record),
            _ => self.attachment(&record),
        }
    }

    fn assistant(&mut self, message: Option<Message>, at_ms: Option<u64>) {
        let Some(message) = message else {
            return;
        };
        let context = message
            .usage
            .as_ref()
            .and_then(super::records::Usage::context);
        let output = message
            .usage
            .as_ref()
            .map_or(0, super::records::Usage::output);
        let id = message.id.and_then(|word| word.0).map(|id| id_key(&id));
        let existing = id.and_then(|id| self.turn_index.get(&id).copied());
        let index = if let Some(index) = existing.filter(|index| *index < self.turns.len()) {
            if let Some(turn) = self.turns.get_mut(index)
                && (output >= turn.output || turn.context.is_none())
            {
                turn.context = context.or(turn.context);
                turn.output = turn.output.max(output);
            }
            index
        } else {
            if let Some(id) = id {
                self.turn_index.insert(id, self.turns.len());
            }
            self.turns.push(Turn {
                context,
                output,
                at_ms,
                calls_before: self.tool_calls,
                typed_before: self.typed,
                calls: 0,
                checks: 0,
            });
            self.turns.len() - 1
        };
        let Some(Content::Blocks(blocks)) = message.content else {
            return;
        };
        for block in blocks {
            if block.kind.as_ref().is_some_and(|word| word.is("tool_use"))
                && let Some(check) = self.tool_use(block, at_ms)
                && let Some(turn) = self.turns.get_mut(index)
            {
                turn.calls += 1;
                turn.checks += u32::from(check);
            }
        }
    }

    /// Records a tool call; `Some(true)` when it only checks again: a status call, a Bash command
    /// whose hash already ran in this file with no file changed since, or one that only waits or
    /// checks status (`waits`). `None` for a call already seen.
    fn tool_use(&mut self, block: Block, at_ms: Option<u64>) -> Option<bool> {
        let id = block.id.and_then(|word| word.0).map(|id| id_key(&id))?;
        if self.calls.contains_key(&id) {
            return None;
        }
        self.tool_calls += 1;
        let number = self.tool_calls;
        let name = block.name.map_or_else(|| OTHER.to_owned(), |name| name.0);
        let input = block.input.unwrap_or_default();
        let mut repeat = false;
        let mut check = CHECK_TOOLS.contains(&name.as_str());
        if CHANGE_TOOLS.contains(&name.as_str()) {
            self.last_edit = Some(number);
        }
        if name == "Bash" {
            match input.command {
                Some(command) => {
                    let hash = self.hash(&command);
                    let runs = self.commands.entry(hash).or_insert(0);
                    *runs += 1;
                    repeat = *runs >= REPEAT_RUN;
                    let since_edit = |run: u32| self.last_edit.is_none_or(|edit| run > edit);
                    let rerun = self.last_run.get(&hash).is_some_and(|run| since_edit(*run));
                    check = rerun || waits(&command);
                    self.last_run.insert(hash, number);
                }
                None => self.command_unknown = true,
            }
        }
        if repeat {
            self.repeat_runs += 1;
        }
        self.calls.insert(
            id,
            Call {
                name,
                at_ms,
                background: input.background,
                repeat,
                answered: false,
            },
        );
        Some(check)
    }

    fn hash(&self, command: &str) -> [u8; 32] {
        command_hash(self.key, command)
    }

    fn user(&mut self, record: &Line, at_ms: Option<u64>) {
        let Some(message) = record.message.as_ref() else {
            return;
        };
        let person = !record.is_meta.as_ref().is_some_and(|flag| flag.0)
            && !record.compact_summary.as_ref().is_some_and(|flag| flag.0)
            && record
                .origin
                .as_ref()
                .and_then(|origin| origin.kind.as_deref())
                .is_none_or(|kind| kind == "human");
        match message.content.as_ref() {
            Some(Content::Text(head)) => {
                if person && head.typed() {
                    self.typed += 1;
                }
            }
            Some(Content::Blocks(blocks)) => {
                let mut results = false;
                let mut typed = false;
                for block in blocks {
                    let kind = block.kind.as_ref();
                    if kind.is_some_and(|word| word.is("tool_result")) {
                        results = true;
                        self.tool_result(block, at_ms);
                    } else if kind.is_some_and(|word| word.is("text")) {
                        typed |= block.text.is_some_and(super::records::TextHead::typed);
                    }
                }
                if person && typed && !results {
                    self.typed += 1;
                }
            }
            _ => {}
        }
    }

    fn tool_result(&mut self, block: &Block, at_ms: Option<u64>) {
        let Some(id) = block
            .tool_use_id
            .as_ref()
            .and_then(|word| word.0.as_deref())
            .map(id_key)
        else {
            return;
        };
        let length = block.content.map_or(0, |content| content.0);
        let turns_before = self.turns.len();
        let seq = self.seq;
        let Some(call) = self.calls.get_mut(&id) else {
            if length > BIG_RESULT_CHARS {
                self.big.push(BigResult {
                    length,
                    name: OTHER.to_owned(),
                    at_ms: at_ms.unwrap_or(0),
                    turns_before,
                    seq,
                });
            }
            return;
        };
        if call.answered {
            return;
        }
        call.answered = true;
        if length > BIG_RESULT_CHARS {
            self.big.push(BigResult {
                length,
                name: call.name.clone(),
                at_ms: at_ms.or(call.at_ms).unwrap_or(0),
                turns_before,
                seq,
            });
        }
        let timed = matches!(call.name.as_str(), "Bash" | "Agent");
        let bash = call.name == "Bash";
        let duration = if let (Some(start), Some(end)) = (call.at_ms, at_ms) {
            Some(end.saturating_sub(start))
        } else {
            if timed || call.repeat {
                self.time_unknown = true;
            }
            self.bash_time_unknown |= bash;
            None
        };
        let Some(ms) = duration else {
            return;
        };
        let started = call.at_ms.unwrap_or(0);
        if bash && !call.background && ms >= LONG_COMMAND_MS {
            self.long_commands
                .push([started, started.saturating_add(ms)]);
        }
        if call.repeat {
            self.repeat_ms = self.repeat_ms.saturating_add(ms);
            self.repeats.push(Instance {
                kind: Kind::RepeatCommand,
                name: call.name.clone(),
                at_ms: started,
                figure: minutes(ms),
                at_once: None,
            });
        }
        if timed && !call.background && ms > LONG_CALL_MS {
            self.long_ms_past = self.long_ms_past.saturating_add(ms - LONG_CALL_MS);
            self.long_calls.push(Instance {
                kind: Kind::LongCall,
                name: call.name.clone(),
                at_ms: started,
                figure: minutes(ms),
                at_once: None,
            });
        }
    }

    fn system(&mut self, record: &Line) {
        let Some(subtype) = record.subtype.as_ref() else {
            return;
        };
        if subtype.is("turn_duration") {
            if let Some(ms) = Number::value(record.duration_ms.as_ref()) {
                self.turn_ms = self.turn_ms.saturating_add(whole(ms));
            }
        } else if subtype.is("compact_boundary") {
            self.compactions.push(Compaction {
                turns_before: self.turns.len(),
                seq: self.seq,
            });
        }
    }

    fn attachment(&mut self, record: &Line) {
        let Some(attachment) = record.attachment.as_ref() else {
            return;
        };
        if !attachment
            .kind
            .as_ref()
            .is_some_and(|word| word.starts_with("hook_"))
        {
            return;
        }
        let Some(ms) = Number::value(attachment.duration_ms.as_ref()) else {
            return;
        };
        let name = attachment
            .hook_name
            .as_ref()
            .map_or_else(|| OTHER.to_owned(), |name| name.0.clone());
        let entry = self.hooks.entry(name).or_insert((0, 0));
        entry.0 = entry.0.saturating_add(1);
        entry.1 = entry.1.saturating_add(whole(ms));
    }

    /// Tokens the large results added and kept in context: each result's share of the context
    /// rise at the next turn, over the turns that carried it until a compaction or the end. Claude
    /// Code may drop a result earlier without a record, so a turn carries no more than it read.
    fn big_output_tokens(&self) -> f64 {
        let context = |index: usize| self.turns.get(index).and_then(|turn| turn.context);
        let mut batches: HashMap<usize, u64> = HashMap::new();
        for result in &self.big {
            let batch = batches.entry(result.turns_before).or_insert(0);
            *batch = batch.saturating_add(result.length);
        }
        // By turn, what its carried results grow or shrink by.
        let mut changes = vec![0.0; self.turns.len() + 1];
        for result in &self.big {
            let Some(next) = context(result.turns_before) else {
                continue;
            };
            let batch = batches.get(&result.turns_before).copied().unwrap_or(0);
            let rise = match result.turns_before.checked_sub(1).and_then(context) {
                Some(previous) => {
                    number::nearest(next.saturating_sub(previous)) * number::nearest(result.length)
                        / number::nearest(batch.max(1))
                }
                None => number::nearest((result.length / 4).min(next)),
            };
            let end = self
                .compactions
                .iter()
                .find(|compaction| compaction.seq > result.seq)
                .map_or(self.turns.len(), |compaction| compaction.turns_before);
            for (turn, change) in [(result.turns_before, rise), (end, -rise)] {
                if let Some(at_turn) = changes.get_mut(turn) {
                    *at_turn += change;
                }
            }
        }
        let mut carried = 0.0;
        self.turns
            .iter()
            .zip(changes)
            .filter_map(|(turn, change)| {
                carried += change;
                turn.context
                    .map(|read| f64::min(carried, number::nearest(read)))
            })
            .sum()
    }

    #[expect(
        clippy::too_many_lines,
        reason = "kept whole until the function-size follow-up splits it"
    )]
    fn finish(
        self,
        file: &SessionFile,
        salt: &[u8],
        agent: Option<String>,
        skipped: u32,
    ) -> SessionRow {
        let contexts: Vec<u64> = self.turns.iter().filter_map(|turn| turn.context).collect();
        let context_known = !self.turns.is_empty() && contexts.len() == self.turns.len();
        let max_turn = self
            .turns
            .iter()
            .filter(|turn| turn.context.is_some())
            .max_by_key(|turn| turn.context);
        let max_context = max_turn.and_then(|turn| turn.context).unwrap_or(0);
        let started_at_ms = self.first_ms.unwrap_or(file.changed_at_ms);
        // A teammate has no `.meta.json`: its `agent-setting` line names its type.
        let own_name = if file.subagent {
            agent
                .or_else(|| self.agent_setting.clone())
                .unwrap_or_else(|| OTHER.to_owned())
        } else {
            SESSION.to_owned()
        };
        let own_name_for_wait = own_name.clone();

        let mut buckets: Vec<u32> = Vec::new();
        for context in &contexts {
            let index = ((context / BUCKET_TOKENS) as usize).min(MAX_BUCKETS - 1);
            if buckets.len() <= index {
                buckets.resize(index + 1, 0);
            }
            if let Some(bucket) = buckets.get_mut(index) {
                *bucket += 1;
            }
        }

        let mut figures = Vec::new();
        let mut largest = Vec::new();
        if let Some(turn) = max_turn {
            largest.push(Instance {
                kind: Kind::LongSession,
                name: own_name.clone(),
                at_ms: turn.at_ms.unwrap_or(started_at_ms),
                figure: number::nearest(max_context),
                at_once: None,
            });
        }
        if file.subagent {
            let cost = self
                .turns
                .iter()
                .filter(|turn| {
                    self.tool_calls > SUBAGENT_CALLS && turn.calls_before >= SUBAGENT_CALLS
                })
                .filter_map(|turn| turn.context)
                .fold(0, u64::saturating_add);
            if !file.teammate {
                figures.push(KindFigure {
                    kind: Kind::WideSubagent,
                    figure: Some(f64::from(self.tool_calls)),
                    count: usize::from(self.tool_calls > SUBAGENT_CALLS),
                    cost: number::nearest(cost),
                });
            }
            // Names the run's type in every kind's evidence; a teammate's row joins no brief's unit.
            largest.push(Instance {
                kind: Kind::WideSubagent,
                name: own_name,
                at_ms: started_at_ms,
                figure: f64::from(self.tool_calls),
                at_once: None,
            });
        } else {
            let past = contexts
                .iter()
                .map(|c| c.saturating_sub(CONTEXT_BAR))
                .fold(0, u64::saturating_add);
            figures.push(KindFigure {
                kind: Kind::LongSession,
                figure: context_known
                    .then(|| number::nearest(past) / number::of_count(self.turns.len())),
                count: usize::from(max_context > CONTEXT_BAR || self.typed > TYPED_MESSAGES),
                cost: number::nearest(past),
            });
        }
        figures.push(KindFigure {
            kind: Kind::BigOutput,
            figure: Some(number::of_count(self.big.len())),
            count: self.big.len(),
            cost: self.big_output_tokens(),
        });
        figures.push(KindFigure {
            kind: Kind::RepeatCommand,
            figure: (!self.command_unknown).then_some(number::of_count(self.repeat_runs)),
            count: self.repeat_runs,
            cost: minutes(self.repeat_ms),
        });
        figures.push(KindFigure {
            kind: Kind::LongCall,
            figure: (!self.time_unknown).then_some(minutes(self.long_ms_past)),
            count: self.long_calls.len(),
            cost: minutes(self.long_ms_past),
        });
        let waiting = self.waiting_turns();
        let waiting_count = waiting.len();
        figures.push(KindFigure {
            kind: Kind::WaitTurns,
            figure: (!self.command_unknown).then_some(number::of_count(waiting_count)),
            count: waiting_count,
            cost: number::nearest(
                waiting
                    .iter()
                    .filter_map(|turn| turn.context)
                    .fold(0, u64::saturating_add),
            ),
        });
        let wait_instance = waiting.first().map(|first| Instance {
            kind: Kind::WaitTurns,
            name: own_name_for_wait,
            at_ms: first.at_ms.unwrap_or(started_at_ms),
            figure: number::of_count(waiting_count),
            at_once: None,
        });
        let long_commands_skipped = self.long_commands.len().saturating_sub(MAX_LONG_COMMANDS);
        let long_commands = (!self.bash_time_unknown).then(|| newest(self.long_commands));

        let big: Vec<Instance> = self
            .big
            .iter()
            .map(|result| Instance {
                kind: Kind::BigOutput,
                name: result.name.clone(),
                at_ms: result.at_ms,
                figure: number::nearest(result.length),
                at_once: None,
            })
            .collect();
        for group in [big, self.repeats, self.long_calls] {
            largest.extend(top(group));
        }
        largest.extend(wait_instance);

        let (id_hash, session8) = identify(file, salt, self.session_id.as_deref());
        SessionRow {
            id_hash,
            session8,
            subagent: file.subagent,
            teammate: file.teammate,
            size: file.size,
            changed_at_ms: file.changed_at_ms,
            started_at_ms,
            day_at_ms: started_at_ms / DAY_MS * DAY_MS,
            turns: self.turns.len(),
            typed_messages: self.typed,
            tool_calls: self.tool_calls,
            context_tokens: contexts.iter().copied().fold(0, u64::saturating_add),
            turn_ms: self.turn_ms,
            context_buckets: buckets,
            figures,
            largest,
            hooks: self
                .hooks
                .into_iter()
                .map(|(name, (runs, total_ms))| HookTiming {
                    name,
                    runs,
                    total_ms,
                })
                .collect(),
            skipped_lines: skipped,
            gone: false,
            long_commands,
            long_commands_skipped,
            wait_rule: WAIT_RULE,
        }
    }

    /// Turns with no typed message since the turn before whose every tool call only checked again
    /// or only waited.
    fn waiting_turns(&self) -> Vec<&Turn> {
        self.turns
            .iter()
            .zip(self.turns.iter().skip(1))
            .filter(|(before, turn)| {
                turn.typed_before == before.typed_before
                    && turn.calls > 0
                    && turn.checks == turn.calls
            })
            .map(|(_, turn)| turn)
            .collect()
    }
}

/// The newest `MAX_LONG_COMMANDS` intervals, oldest first.
fn newest(mut intervals: Vec<[u64; 2]>) -> Vec<[u64; 2]> {
    intervals.sort_unstable();
    let drop = intervals.len().saturating_sub(MAX_LONG_COMMANDS);
    intervals.drain(..drop);
    intervals
}

/// A message or tool-call id as the reader keys it: its hash, so no id is held as text.
fn id_key(id: &str) -> [u8; 32] {
    Sha256::digest(id.as_bytes()).into()
}

/// The keyed hash of a command, whitespace runs read as one space; the text is not kept.
pub(super) fn command_hash(key: &CommandKey, command: &str) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(key.0);
    for (index, word) in command.split_whitespace().enumerate() {
        if index > 0 {
            hasher.update(b" ");
        }
        hasher.update(word.as_bytes());
    }
    hasher.finalize().into()
}

fn minutes(ms: u64) -> f64 {
    number::nearest(ms) / 60_000.0
}

/// The five largest, largest first; the earlier wins a tie.
fn top(mut instances: Vec<Instance>) -> Vec<Instance> {
    instances.sort_by(|left, right| {
        right
            .figure
            .total_cmp(&left.figure)
            .then(left.at_ms.cmp(&right.at_ms))
    });
    instances.truncate(LARGEST);
    instances
}

/// The row's id hash over the salt, the full session id and a subagent's file name, and the
/// session id's first 8 characters. Without a session id in the file the name stands in.
fn identify(file: &SessionFile, salt: &[u8], session_id: Option<&str>) -> (String, String) {
    let file_name = file
        .path
        .file_name()
        .map_or_default(|name| name.to_string_lossy().into_owned());
    let stem = file_name.trim_end_matches(".jsonl").to_owned();
    let id = session_id.map_or(stem, str::to_owned);
    let mut hasher = Sha256::new();
    hasher.update(salt);
    hasher.update(id.as_bytes());
    if file.subagent {
        hasher.update(file_name.as_bytes());
    }
    let id_hash = confined_files::hex_digest(&hasher.finalize());
    let head: String = id.chars().take(8).collect();
    let session8 = if head.len() == 8 && head.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        head.to_ascii_lowercase()
    } else {
        id_hash.chars().take(8).collect()
    };
    (id_hash, session8)
}

/// A subagent's type from its `.meta.json` beside the run, reduced to a plain name.
pub(super) fn agent_type(bytes: &[u8]) -> Option<String> {
    let meta = serde_json::from_slice::<super::records::SubagentMeta>(bytes).ok()?;
    meta.agent_type
        .map(|name| name.0)
        .map(|name| plain_name(&name))
}
