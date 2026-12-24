//! The record's lines as analyses: what the map draws and what the server numbers the next analysis
//! from, so the two never disagree about which analysis a line belongs to.

use std::collections::HashMap;

use answer_format::iso_time::to_iso_string;
use answer_format::whitespace::trim;

use crate::line::{ReadLine, is_newer_line, parse_line};
use crate::{MapAnalysis, MapAnalysisConcepts, MapAnalysisRecordState, MappedShare};

/// The analyses a record holds, how many of its non-empty lines did not parse, and how many a newer
/// Atlas wrote.
#[derive(Debug, Clone, PartialEq)]
pub struct RecordRead {
    pub analyses: Vec<MapAnalysis>,
    pub broken: usize,
    pub newer: usize,
}

/// The last line of each session of one analysis, sessions in the order they first appear.
struct SessionLines {
    id: String,
    lines: Vec<ReadLine>,
    slot_of_session: HashMap<String, usize>,
}

impl SessionLines {
    fn keep(&mut self, line: ReadLine) {
        if let Some(&slot) = self.slot_of_session.get(&line.session) {
            if let Some(kept) = self.lines.get_mut(slot) {
                *kept = line;
            }
        } else {
            self.slot_of_session
                .insert(line.session.clone(), self.lines.len());
            self.lines.push(line);
        }
    }

    /// The analysis numbered `number`: the latest line gives its share, commit, agent and origin;
    /// its start is the earliest of its sessions' and its concepts their sum.
    fn into_analysis(self, number: u64) -> Option<MapAnalysis> {
        let sessions = self.lines.len() as u64;
        let started_at_ms = self.lines.iter().map(|line| line.started_at_ms).min()?;
        let concepts = self
            .lines
            .iter()
            .fold(MapAnalysisConcepts::default(), |sum, line| {
                MapAnalysisConcepts {
                    added: sum.added.saturating_add(line.concepts.added),
                    changed: sum.changed.saturating_add(line.concepts.changed),
                    removed: sum.removed.saturating_add(line.concepts.removed),
                }
            });
        // The latest line wins; of two at one time, the one that came later in the file.
        let latest = self
            .lines
            .into_iter()
            .reduce(|last, line| if line.at_ms >= last.at_ms { line } else { last })?;
        Some(MapAnalysis {
            id: self.id,
            number,
            origin: latest.origin,
            started_at: to_iso_string(started_at_ms),
            at: to_iso_string(latest.at_ms),
            agent: latest.agent,
            source_commit: latest.source_commit,
            source_dirty: latest.source_dirty,
            share: latest.abilities.and_then(MappedShare::of),
            abilities: latest.abilities,
            areas: latest.areas,
            concepts,
            sessions,
        })
    }
}

/// The analyses `text` holds, in the order their first line appears, numbered on from the first
/// line's `number`. A line dated before 2020 or more than a day past `now_ms` does not parse.
/// O(lines).
pub fn read_analyses(text: &str, now_ms: i64) -> RecordRead {
    let mut groups: Vec<SessionLines> = Vec::new();
    let mut group_of_analysis: HashMap<String, usize> = HashMap::new();
    let mut first_number: Option<u64> = None;
    let (mut broken, mut newer) = (0, 0);
    for raw in text.split('\n') {
        if trim(raw).is_empty() {
            continue;
        }
        let Some(line) = parse_line(raw, now_ms) else {
            if is_newer_line(raw) {
                newer += 1;
            } else {
                broken += 1;
            }
            continue;
        };
        first_number.get_or_insert(line.number);
        let group = *group_of_analysis
            .entry(line.analysis.clone())
            .or_insert_with(|| {
                groups.push(SessionLines {
                    id: line.analysis.clone(),
                    lines: Vec::new(),
                    slot_of_session: HashMap::new(),
                });
                groups.len() - 1
            });
        if let Some(sessions) = groups.get_mut(group) {
            sessions.keep(line);
        }
    }
    let first_number = first_number.unwrap_or(1);
    let analyses = groups
        .into_iter()
        .zip(0_u64..)
        .filter_map(|(sessions, index)| sessions.into_analysis(first_number + index))
        .collect();
    RecordRead {
        analyses,
        broken,
        newer,
    }
}

impl MapAnalysisRecordState {
    /// The state of a record whose text is `text`, `None` when there is no file; a file in which no
    /// line parses, a newer Atlas's aside, is unreadable. `now_ms` is the clock the lines are read at.
    pub fn from_text(text: Option<&str>, now_ms: i64) -> Self {
        let Some(text) = text else {
            return Self::Absent;
        };
        let read = read_analyses(text, now_ms);
        if read.analyses.is_empty() && read.newer == 0 {
            Self::Unreadable
        } else {
            Self::Read {
                analyses: read.analyses,
                newer_lines: read.newer as u64,
                read_at_ms: now_ms,
            }
        }
    }
}
