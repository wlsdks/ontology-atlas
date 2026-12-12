//! Take turns on heavy commands: for each long command of a session file, the time during which
//! at least one long command of another session file of this repository also ran. Calls in one
//! file never overlap each other; a subagent run and its parent are two files. Only the start and
//! end times every row keeps are compared, so a file the check did not read again still counts.

use crate::harness_improve::contract::{Instance, Kind, KindFigure, SessionRow};
use std::collections::HashMap;

/// The name an overlapped command's instance carries.
const COMMAND: &str = "Bash";
const LARGEST: usize = 5;

/// One long command as the sweep follows it.
struct Command {
    file: usize,
    start: u64,
    overlap_ms: u64,
    at_once: u32,
}

/// Sweeps every row's long commands in time order: each stretch between two starts or ends is
/// credited to every command running then whose file is not the only one running.
fn sweep(rows: &[&SessionRow]) -> Vec<Command> {
    let mut commands = Vec::new();
    // (time, 0 for an end and 1 for a start so touching commands do not overlap, command)
    let mut events: Vec<(u64, u8, usize)> = Vec::new();
    for (file, row) in rows.iter().enumerate() {
        for [start, end] in row.long_commands.iter().flatten() {
            if end <= start {
                continue;
            }
            let id = commands.len();
            commands.push(Command {
                file,
                start: *start,
                overlap_ms: 0,
                at_once: 0,
            });
            events.push((*start, 1, id));
            events.push((*end, 0, id));
        }
    }
    events.sort_unstable();
    let mut running: Vec<usize> = Vec::new();
    let mut per_file: HashMap<usize, u32> = HashMap::new();
    let mut last = 0_u64;
    for (time, start, id) in events {
        if time > last {
            let span = time - last;
            let total = running.len() as u32;
            for running_id in &running {
                let Some(file) = commands.get(*running_id).map(|command| command.file) else {
                    continue;
                };
                let own = per_file.get(&file).copied().unwrap_or(0);
                if let Some(command) = commands.get_mut(*running_id) {
                    if total > own {
                        command.overlap_ms = command.overlap_ms.saturating_add(span);
                    }
                }
            }
        }
        last = time;
        let Some(file) = commands.get(id).map(|command| command.file) else {
            continue;
        };
        if start == 1 {
            running.push(id);
            *per_file.entry(file).or_insert(0) += 1;
            let total = running.len() as u32;
            for running_id in &running {
                if let Some(command) = commands.get_mut(*running_id) {
                    command.at_once = command.at_once.max(total);
                }
            }
        } else {
            running.retain(|other| *other != id);
            if let Some(count) = per_file.get_mut(&file) {
                *count = count.saturating_sub(1);
            }
        }
    }
    commands
}

/// Sets every row's overlap figure and its five most overlapped commands, replacing any earlier
/// ones. A row whose long commands are unknown gets an unknown figure, which raises nothing.
pub fn apply(rows: &mut [SessionRow]) {
    let commands = {
        let borrowed: Vec<&SessionRow> = rows.iter().collect();
        sweep(&borrowed)
    };
    let mut by_file: HashMap<usize, Vec<&Command>> = HashMap::new();
    for command in &commands {
        by_file.entry(command.file).or_default().push(command);
    }
    for (file, row) in rows.iter_mut().enumerate() {
        row.figures.retain(|figure| figure.kind != Kind::Overlap);
        row.largest
            .retain(|instance| instance.kind != Kind::Overlap);
        let own = by_file.remove(&file).unwrap_or_default();
        let overlapped: Vec<&Command> = own
            .into_iter()
            .filter(|command| command.overlap_ms > 0)
            .collect();
        let total_ms = overlapped
            .iter()
            .map(|command| command.overlap_ms)
            .fold(0, u64::saturating_add);
        let minutes = total_ms as f64 / 60_000.0;
        let known = row.long_commands.is_some();
        row.figures.push(KindFigure {
            kind: Kind::Overlap,
            figure: known.then_some(minutes),
            count: overlapped.len() as u32,
            cost: minutes,
        });
        let mut instances: Vec<Instance> = overlapped
            .iter()
            .map(|command| Instance {
                kind: Kind::Overlap,
                name: COMMAND.to_owned(),
                at_ms: command.start,
                figure: command.overlap_ms as f64 / 60_000.0,
                at_once: Some(command.at_once),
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
}

/// The most long commands of `rows` running at one instant.
pub fn peak(rows: &[&SessionRow]) -> u32 {
    sweep(rows)
        .iter()
        .map(|command| command.at_once)
        .max()
        .unwrap_or(0)
}
