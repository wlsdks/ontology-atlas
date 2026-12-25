//! Which tools of a turn may have written since the folder was last read: what a scan needs to tell
//! the agent's changes from someone else's. Each moment is the caller's, in milliseconds since the
//! epoch, so what is told in order may be told late.

use std::collections::HashMap;

use crate::agent_window::AgentWindow;

/// A tool's start is told after the tool began.
const TOLD_LATE_BY_MS: i64 = 2_000;
/// A disk's clock may stand a few milliseconds behind the caller's.
const CLOCK_STEP_MS: i64 = 20;
/// A folder that takes longer to read is not read twice for each write.
const SLOW_SCAN_MS: i64 = 1_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolMay {
    OnlyRead,
    Write,
}

#[derive(Debug, Clone, Copy)]
struct Tool {
    since_ms: i64,
    may: ToolMay,
}

#[derive(Debug, Clone, Copy)]
struct Span {
    began_ms: i64,
    ended_ms: i64,
}

/// What the store is to be told with a scan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NextScan {
    /// A tool may have written partly into the scan before, so this one's files join that group.
    pub join_latest: bool,
    pub window: AgentWindow,
}

#[derive(Debug)]
pub struct ToolsAtWork {
    running: HashMap<String, Tool>,
    /// When the first of the tools that ended since the last scan began.
    unscanned_since_ms: Option<i64>,
    last_scan: Span,
    joins_next: bool,
}

impl ToolsAtWork {
    /// The turn's snapshot was asked for at `began_ms`. A tool told after that
    /// has no scan before it to join.
    pub fn since_snapshot(began_ms: i64) -> Self {
        Self {
            running: HashMap::new(),
            unscanned_since_ms: None,
            last_scan: Span {
                began_ms,
                ended_ms: began_ms,
            },
            joins_next: false,
        }
    }

    /// A tool that only reads is kept too: its row may turn out to be a writing one's.
    pub fn began(&mut self, tool: &str, may: ToolMay, told_at_ms: i64) {
        let known = self.running.get(tool).copied();
        let may_write = [Some(may), known.map(|known| known.may)].contains(&Some(ToolMay::Write));
        self.running.insert(
            tool.to_string(),
            Tool {
                since_ms: known.map_or(told_at_ms - TOLD_LATE_BY_MS, |known| known.since_ms),
                may: if may_write {
                    ToolMay::Write
                } else {
                    ToolMay::OnlyRead
                },
            },
        );
        if may == ToolMay::Write && told_at_ms < self.last_scan.ended_ms {
            self.joins_next = true;
        }
    }

    /// What it may have written since it began is the agent's in the next scan. One heard of only now
    /// may have begun as early as the last scan.
    pub fn ended(&mut self, tool: &str, may: ToolMay) {
        let known = self.running.remove(tool);
        if may == ToolMay::OnlyRead && known.is_none_or(|known| known.may == ToolMay::OnlyRead) {
            return;
        }
        let since = known.map_or(self.last_scan.began_ms, |known| known.since_ms);
        self.reach_back_to(since);
    }

    fn reach_back_to(&mut self, since_ms: i64) {
        let earliest = self
            .unscanned_since_ms
            .map_or(since_ms, |so_far| so_far.min(since_ms));
        self.unscanned_since_ms = Some(earliest);
    }

    /// Whether the folder is to be read before `tool` writes, so that what others saved until then stays
    /// theirs. Another tool at work may have written it as well, and nobody could tell.
    pub fn sets_others_apart_before(&self, tool: &str) -> bool {
        let read_for_ms = self.last_scan.ended_ms - self.last_scan.began_ms;
        let another = |(name, other): (&String, &Tool)| name != tool && other.may == ToolMay::Write;
        read_for_ms <= SLOW_SCAN_MS
            && self.unscanned_since_ms.is_none()
            && !self.running.iter().any(another)
    }

    /// The tool has not begun yet: it waits for this very scan.
    pub fn is_held(&mut self, tool: &str) {
        self.running.remove(tool);
    }

    /// The tool is let go now.
    pub fn let_go(&mut self, tool: &str, now_ms: i64) {
        self.running.insert(
            tool.to_string(),
            Tool {
                since_ms: now_ms - CLOCK_STEP_MS,
                may: ToolMay::Write,
            },
        );
    }

    /// What the scan that begins now is to be told. A tool still at work keeps its start for the one
    /// after.
    pub fn next_scan(&self, now_ms: i64) -> NextScan {
        let running = self.running.values();
        let writing = running.filter(|tool| tool.may == ToolMay::Write);
        let since = writing
            .map(|tool| tool.since_ms)
            .chain(self.unscanned_since_ms)
            .min();
        NextScan {
            join_latest: self.joins_next,
            window: since.map_or(
                AgentWindow::QuietUntil(now_ms - CLOCK_STEP_MS),
                AgentWindow::Since,
            ),
        }
    }

    /// The store took the scan.
    pub fn scanned(&mut self, began_ms: i64, ended_ms: i64) {
        self.unscanned_since_ms = None;
        self.joins_next = false;
        self.last_scan = Span { began_ms, ended_ms };
    }

    /// The store did not take it. What it missed is still on the disk, so the next one records it.
    pub fn not_scanned(&mut self) {
        self.joins_next = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn scan(join_latest: bool, window: AgentWindow) -> NextScan {
        NextScan {
            join_latest,
            window,
        }
    }

    #[test]
    fn a_quiet_turn_names_the_moment_until_which_nobody_was_at_work() {
        let mut tools = ToolsAtWork::since_snapshot(10_000);
        tools.began("read", ToolMay::OnlyRead, 11_000);
        tools.ended("read", ToolMay::OnlyRead);
        let quiet = scan(false, AgentWindow::QuietUntil(20_000 - CLOCK_STEP_MS));
        assert_eq!(tools.next_scan(20_000), quiet);
    }

    #[test]
    fn a_tool_counts_from_before_it_was_told_until_the_scan_after_its_end() {
        let mut tools = ToolsAtWork::since_snapshot(10_000);
        tools.began("edit", ToolMay::Write, 15_000);
        let from_its_start = scan(false, AgentWindow::Since(15_000 - TOLD_LATE_BY_MS));
        assert_eq!(tools.next_scan(16_000), from_its_start);
        tools.scanned(16_000, 16_100);
        assert_eq!(tools.next_scan(17_000), from_its_start, "still at work");
        tools.ended("edit", ToolMay::Write);
        assert_eq!(tools.next_scan(18_000), from_its_start, "it has ended");
        tools.scanned(18_000, 18_100);
        assert_eq!(
            tools.next_scan(19_000).window,
            AgentWindow::QuietUntil(19_000 - CLOCK_STEP_MS)
        );
    }

    #[test]
    fn a_tool_that_said_it_only_reads_counts_from_its_first_row() {
        let mut tools = ToolsAtWork::since_snapshot(10_000);
        tools.began("other", ToolMay::OnlyRead, 13_000);
        tools.began("other", ToolMay::Write, 18_000);
        tools.ended("other", ToolMay::OnlyRead);
        assert_eq!(
            tools.next_scan(19_000).window,
            AgentWindow::Since(13_000 - TOLD_LATE_BY_MS)
        );
    }

    #[test]
    fn a_tool_heard_of_at_its_end_and_a_scan_refused_count_from_the_last_scan_taken() {
        let mut tools = ToolsAtWork::since_snapshot(10_000);
        tools.ended("late", ToolMay::Write);
        assert_eq!(tools.next_scan(12_000).window, AgentWindow::Since(10_000));
        tools.not_scanned();
        assert_eq!(
            tools.next_scan(14_000),
            scan(true, AgentWindow::Since(10_000))
        );
    }

    #[test]
    fn a_tool_told_during_a_scan_joins_the_next_one_to_its_group() {
        let mut tools = ToolsAtWork::since_snapshot(10_000);
        tools.scanned(12_000, 12_500);
        tools.began("early", ToolMay::OnlyRead, 12_100);
        assert!(!tools.next_scan(13_000).join_latest, "it writes nothing");
        tools.began("edit", ToolMay::Write, 12_400);
        assert!(tools.next_scan(13_000).join_latest);
        tools.scanned(13_000, 13_100);
        tools.began("after", ToolMay::Write, 13_100);
        assert!(!tools.next_scan(14_000).join_latest);
    }

    #[test]
    fn others_are_set_apart_only_while_no_other_tool_may_have_written() {
        let mut tools = ToolsAtWork::since_snapshot(10_000);
        tools.began("edit", ToolMay::Write, 11_000);
        assert!(tools.sets_others_apart_before("edit"));
        tools.began("read", ToolMay::OnlyRead, 11_000);
        assert!(tools.sets_others_apart_before("edit"));
        tools.began("another", ToolMay::Write, 11_000);
        assert!(!tools.sets_others_apart_before("edit"));
        tools.ended("another", ToolMay::Write);
        assert!(
            !tools.sets_others_apart_before("edit"),
            "no scan has it yet"
        );
        tools.scanned(12_000, 12_000 + SLOW_SCAN_MS);
        assert!(tools.sets_others_apart_before("edit"));
        tools.scanned(12_000, 12_001 + SLOW_SCAN_MS);
        assert!(!tools.sets_others_apart_before("edit"), "too slow a folder");
    }

    #[test]
    fn a_held_tool_counts_from_the_moment_it_is_let_go() {
        let mut tools = ToolsAtWork::since_snapshot(10_000);
        tools.began("edit", ToolMay::Write, 11_000);
        tools.is_held("edit");
        assert_eq!(
            tools.next_scan(12_000).window,
            AgentWindow::QuietUntil(12_000 - CLOCK_STEP_MS)
        );
        tools.scanned(12_000, 12_010);
        tools.let_go("edit", 12_020);
        assert_eq!(tools.next_scan(13_000).window, AgentWindow::Since(12_000));
    }
}
