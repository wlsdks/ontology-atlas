//! Take turns on heavy commands: for each long command of a session file, the time during which
//! at least one long command of another session file of this repository also ran. Calls in one
//! file never overlap each other; a subagent run and its parent are two files. Only the start and
//! end times every row keeps are compared, so a file the check did not read again still counts.
//!
//! One sweep over every ledger row, gone ones included, gives each row's figure, each command's
//! "at once" and the proposal's peak, so the card's numbers always agree. A session's figure is
//! clock time: while its parallel subagents overlap at once, the stretch counts once, shared
//! among its files by their own overlap, so it stays within the turn time shares divide by. A resumed or forked
//! session copies its lines with their times into a new file; a command identical to the
//! millisecond in two rows is that one command, counted once, in the row that started first.

use super::WEEK_MS;
use crate::harness_improve::contract::{Instance, Kind, KindFigure, SessionRow};
use answer_format::number;
use std::collections::{HashMap, HashSet};

/// The name an overlapped command's instance carries.
const COMMAND: &str = "Bash";
const LARGEST: usize = 5;

/// One long command as the sweep follows it.
struct Command {
    file: usize,
    start: u64,
    overlap_ms: u64,
    /// The most long commands running at one instant of this one inside the window.
    at_once: usize,
}

/// Events at one time sort ends first, so touching commands do not overlap; then starts; then
/// the window's own start, which reads what is running once that time's starts are in.
const END: u8 = 0;
const START: u8 = 1;
const WINDOW: u8 = 2;

/// Every row's commands, a copy across rows dropped in favour of the row that started first.
fn commands(rows: &[&SessionRow]) -> Vec<(usize, u64, u64)> {
    let mut order: Vec<usize> = (0..rows.len()).collect();
    order.sort_by(|left, right| {
        let key = |index: &usize| {
            rows.get(*index)
                .map(|row| (row.started_at_ms, row.id_hash.as_str()))
        };
        key(left).cmp(&key(right))
    });
    let mut owner: HashMap<(u64, u64), usize> = HashMap::new();
    let mut out = Vec::new();
    for file in order {
        let Some(row) = rows.get(file) else {
            continue;
        };
        for [start, end] in row.long_commands.iter().flatten() {
            if end <= start {
                continue;
            }
            let first = *owner.entry((*start, *end)).or_insert(file);
            if first == file {
                out.push((file, *start, *end));
            }
        }
    }
    out
}

/// What one sweep returns: every command, and each session's overlapped clock time by `session8`.
struct Swept {
    commands: Vec<Command>,
    session_ms: HashMap<String, u64>,
}

/// Sweeps the commands in time order: each stretch between two events is credited to every
/// command running then whose file is not the only one running, and once to each session with
/// such a command; every instant from `from` to `to` raises the "at once" of the commands running
/// then. O(events × running).
fn sweep(rows: &[&SessionRow], from: u64, to: u64) -> Swept {
    let mut session_ms: HashMap<String, u64> = HashMap::new();
    let mut commands_out = Vec::new();
    let mut events: Vec<(u64, u8, usize)> = vec![(from, WINDOW, usize::MAX)];
    for (file, start, end) in commands(rows) {
        let id = commands_out.len();
        commands_out.push(Command {
            file,
            start,
            overlap_ms: 0,
            at_once: 0,
        });
        events.push((start, START, id));
        events.push((end, END, id));
    }
    events.sort_unstable();
    let mut running: Vec<usize> = Vec::new();
    let mut per_file: HashMap<usize, usize> = HashMap::new();
    let mut last = 0_u64;
    for (time, kind, id) in events {
        if time > last {
            let span = time - last;
            let total = running.len();
            let mut sessions: HashSet<&str> = HashSet::new();
            for running_id in &running {
                let Some(file) = commands_out.get(*running_id).map(|command| command.file) else {
                    continue;
                };
                let own = per_file.get(&file).copied().unwrap_or(0);
                if let Some(command) = commands_out.get_mut(*running_id)
                    && total > own
                {
                    command.overlap_ms = command.overlap_ms.saturating_add(span);
                    if let Some(row) = rows.get(file) {
                        sessions.insert(row.session8.as_str());
                    }
                }
            }
            for session in sessions {
                let ms = session_ms.entry(session.to_owned()).or_insert(0);
                *ms = ms.saturating_add(span);
            }
        }
        last = time;
        if kind == END {
            running.retain(|other| *other != id);
            let file = commands_out.get(id).map(|command| command.file);
            if let Some(count) = file.and_then(|file| per_file.get_mut(&file)) {
                *count = count.saturating_sub(1);
            }
            continue;
        }
        if kind == START {
            let Some(file) = commands_out.get(id).map(|command| command.file) else {
                continue;
            };
            running.push(id);
            *per_file.entry(file).or_insert(0) += 1;
        }
        if (from..=to).contains(&time) {
            let total = running.len();
            for running_id in &running {
                if let Some(command) = commands_out.get_mut(*running_id) {
                    command.at_once = command.at_once.max(total);
                }
            }
        }
    }
    Swept {
        commands: commands_out,
        session_ms,
    }
}

/// Sets every row's overlap figure and its five most overlapped commands, replacing any earlier
/// ones, and returns the peak: the most long commands running at one instant in the 7 days
/// before `now_ms`. A row whose long commands are unknown gets an unknown figure, which raises
/// nothing.
pub fn apply(rows: &mut [SessionRow], now_ms: u64) -> usize {
    let Swept {
        commands,
        session_ms,
    } = {
        let borrowed: Vec<&SessionRow> = rows.iter().collect();
        sweep(&borrowed, now_ms.saturating_sub(WEEK_MS), now_ms)
    };
    let peak = commands
        .iter()
        .map(|command| command.at_once)
        .max()
        .unwrap_or(0);
    let mut by_file: HashMap<usize, Vec<&Command>> = HashMap::new();
    for command in &commands {
        by_file.entry(command.file).or_default().push(command);
    }
    let file_ms = |file: usize| -> u64 {
        by_file.get(&file).map_or(0, |own| {
            own.iter()
                .map(|command| command.overlap_ms)
                .fold(0, u64::saturating_add)
        })
    };
    let mut session_sum_ms: HashMap<&str, u64> = HashMap::new();
    for (file, row) in rows.iter().enumerate() {
        let sum = session_sum_ms.entry(row.session8.as_str()).or_insert(0);
        *sum = sum.saturating_add(file_ms(file));
    }
    let clock_share: Vec<f64> = rows
        .iter()
        .enumerate()
        .map(|(file, row)| {
            let files = session_sum_ms
                .get(row.session8.as_str())
                .copied()
                .unwrap_or(0);
            let clock = session_ms.get(&row.session8).copied().unwrap_or(0);
            if files == 0 {
                0.0
            } else {
                number::nearest(clock) * number::nearest(file_ms(file)) / number::nearest(files)
            }
        })
        .collect();
    for (file, row) in rows.iter_mut().enumerate() {
        row.figures.retain(|figure| figure.kind != Kind::Overlap);
        row.largest
            .retain(|instance| instance.kind != Kind::Overlap);
        let own = by_file.remove(&file).unwrap_or_default();
        let overlapped: Vec<&Command> = own
            .into_iter()
            .filter(|command| command.overlap_ms > 0)
            .collect();
        let minutes = clock_share.get(file).copied().unwrap_or(0.0) / 60_000.0;
        let known = row.long_commands.is_some();
        row.figures.push(KindFigure {
            kind: Kind::Overlap,
            figure: known.then_some(minutes),
            count: overlapped.len(),
            cost: minutes,
        });
        let mut instances: Vec<Instance> = overlapped
            .iter()
            .map(|command| Instance {
                kind: Kind::Overlap,
                name: COMMAND.to_owned(),
                at_ms: command.start,
                figure: number::nearest(command.overlap_ms) / 60_000.0,
                at_once: (command.at_once > 0).then_some(command.at_once),
            })
            .collect();
        instances.sort_by(|left, right| {
            right
                .figure
                .total_cmp(&left.figure)
                .then(left.at_ms.cmp(&right.at_ms))
        });
        instances.truncate(LARGEST);
        row.largest.extend(instances);
    }
    peak
}
