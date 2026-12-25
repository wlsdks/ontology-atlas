//! Who has a working folder in a worktree.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use machine_facts::ProcessFacts;

use crate::work_status::operations::KeptReason;

/// A process named so is a terminal's shell, idle or not.
const SHELL_NAMES: &[&str] = &[
    "zsh", "bash", "sh", "fish", "dash", "ksh", "tcsh", "csh", "nu",
];
/// A parent chain longer than this is not followed.
const MAX_ANCESTORS: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum HolderKind {
    Agent,
    Program,
    Terminal,
}

/// A process of the person's whose working folder is `folder`.
#[derive(Debug, Clone)]
pub(super) struct Holder {
    pub(super) folder: PathBuf,
    pub(super) kind: HolderKind,
}

/// The person's processes with a working folder, Atlas and its own Git reads aside, each marked
/// agent (an agent program at or above it), terminal (a shell) or program.
pub(super) fn holders_of(facts: &[ProcessFacts], acp_pids: &[u32]) -> Vec<Holder> {
    let own = std::process::id();
    let by_pid: HashMap<u32, &ProcessFacts> = facts.iter().map(|fact| (fact.pid, fact)).collect();
    facts
        .iter()
        .filter(|fact| fact.pid != own && !(fact.parent == own && fact.name == "git"))
        .filter_map(|fact| {
            let folder = fact.folder.as_ref()?;
            let kind = if under_agent(fact, &by_pid, acp_pids) {
                HolderKind::Agent
            } else if SHELL_NAMES.contains(&fact.name.trim_start_matches('-')) {
                HolderKind::Terminal
            } else {
                HolderKind::Program
            };
            Some(Holder {
                folder: confined_files::verbatim::canonicalize(folder)
                    .unwrap_or_else(|_| folder.clone()),
                kind,
            })
        })
        .collect()
}

fn under_agent(
    start: &ProcessFacts,
    by_pid: &HashMap<u32, &ProcessFacts>,
    acp_pids: &[u32],
) -> bool {
    let mut current = start;
    for _ in 0..MAX_ANCESTORS {
        if current.tool.is_some() || acp_pids.contains(&current.pid) {
            return true;
        }
        if current.parent == 0 || current.parent == current.pid {
            return false;
        }
        match by_pid.get(&current.parent) {
            Some(parent) => current = parent,
            None => return false,
        }
    }
    false
}

/// An agent, then any other program, then a shell; a listing that failed holds everything.
pub(super) fn held_by(holders: Option<&[Holder]>, worktree: &Path) -> Option<KeptReason> {
    let Some(holders) = holders else {
        return Some(KeptReason::Program);
    };
    let inside: Vec<HolderKind> = holders
        .iter()
        .filter(|holder| holder.folder.starts_with(worktree))
        .map(|holder| holder.kind)
        .collect();
    [
        (HolderKind::Agent, KeptReason::Agent),
        (HolderKind::Program, KeptReason::Program),
        (HolderKind::Terminal, KeptReason::Terminal),
    ]
    .into_iter()
    .find(|(kind, _)| inside.contains(kind))
    .map(|(_, reason)| reason)
}
