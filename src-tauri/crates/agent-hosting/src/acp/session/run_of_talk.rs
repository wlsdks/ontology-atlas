//! What a run of Claude Code that a panel opens may do, by where it was opened.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::Ordering;

use agent_programs::claude_run::{
    asks_before_it_acts, has_no_tool, refuses_to_read_below, runs_in_its_sandbox,
};
use granted_vault::asked_paths::shell_lookup::{PlainCommands, is_read_only_lookup};
use serde_json::{Map, Value};
use tauri::{AppHandle, Runtime};
use workarounds::fix_worktree::WORKTREE_GONE;

use super::fix_scope::{found, git_folders};
use super::hosted_agents::PlaceOfTalk;
use super::placement::connected_code_folder;

/// Whether Claude Code was seen to read no settings file but the one it is given where `--setting-sources` is
/// empty. Nobody saw it, and a rule of the repository's could take a command out of the sandbox. So until
/// a person tried it by hand, a fix asks before each command.
const READS_NO_OTHER_SETTINGS_WAS_SEEN: bool = false;

/// The rules of a run, for its settings file.
pub enum RulesOfRun {
    BesideTheirOwn(Map<String, Value>),
    /// They hold only where no settings file of the person's or the folder's is read.
    Alone(Map<String, Value>),
}

/// The place of a fix, with the Git folders its commands may write nothing in.
pub struct PlaceOfFix {
    pub place: PlaceOfTalk,
    closed: Vec<PathBuf>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoPlaceOfFix {
    Gone,
    /// The fix does not have the folder, or the person took back what it was made from.
    NotItsFolder,
}

impl PlaceOfFix {
    pub fn find<R: Runtime>(
        app: &AppHandle<R>,
        fix_id: &str,
        folder: &str,
    ) -> Result<Self, NoPlaceOfFix> {
        let found = found(app, fix_id.to_owned(), folder);
        let (fix, folders, common) = found.map_err(|why| {
            if why == WORKTREE_GONE {
                NoPlaceOfFix::Gone
            } else {
                NoPlaceOfFix::NotItsFolder
            }
        })?;
        Ok(Self {
            closed: git_folders(&folders, &common),
            place: PlaceOfTalk {
                folder: fix.folder.clone(),
                fix: Some(fix),
            },
        })
    }

    /// One that stands, as a test needs it.
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn standing(fix_id: &str, folder: &Path) -> Self {
        let fix = super::fix_scope::FixSession {
            fix_id: fix_id.to_owned(),
            fixes_root: folder.to_path_buf(),
            ended: Arc::default(),
            folder: folder.to_path_buf(),
            agent: None,
        };
        Self {
            closed: Vec::new(),
            place: PlaceOfTalk {
                folder: folder.to_path_buf(),
                fix: Some(fix),
            },
        }
    }

    pub fn rules(&self) -> RulesOfRun {
        rules_of_a_fix(READS_NO_OTHER_SETTINGS_WAS_SEEN, &self.closed)
    }
}

fn rules_of_a_fix(reads_no_other: bool, closed: &[PathBuf]) -> RulesOfRun {
    if reads_no_other && cfg!(target_os = "macos") {
        RulesOfRun::Alone(runs_in_its_sandbox(closed))
    } else {
        RulesOfRun::BesideTheirOwn(asks_before_it_acts())
    }
}

/// Of a run that asks before it acts.
pub fn asking() -> RulesOfRun {
    RulesOfRun::BesideTheirOwn(asks_before_it_acts())
}

pub fn without_tools() -> RulesOfRun {
    RulesOfRun::BesideTheirOwn(has_no_tool())
}

/// The rules, by which the run does not read its own folder either: tokens of its servers stand there. `None`
/// for a folder whose name no rule can hold.
pub fn closed_to(rules: &Map<String, Value>, own: &[PathBuf]) -> Option<Map<String, Value>> {
    let mut rules = rules.clone();
    let refused = rules.get_mut("permissions")?.get_mut("deny")?;
    let refused = refused.as_array_mut()?;
    for folder in own {
        refused.push(refuses_to_read_below(folder)?.into());
    }
    Some(rules)
}

impl PlaceOfTalk {
    /// Whether the command, run in `base`, only looks around where the conversation may read.
    pub fn lets_look_around(
        self: &Arc<Self>,
    ) -> impl Fn(&str, &Path) -> bool + Send + Sync + 'static {
        let place = Arc::clone(self);
        move |command, base| {
            let roots = place.roots();
            let roots: Vec<&Path> = roots.iter().map(PathBuf::as_path).collect();
            let passes = PlainCommands::ThatClaudeCodeRunsUnasked;
            is_read_only_lookup(&roots, base, command, passes)
        }
    }

    fn roots(&self) -> Vec<PathBuf> {
        match &self.fix {
            Some(fix) if fix.ended.load(Ordering::Relaxed) => Vec::new(),
            Some(fix) => vec![fix.folder.clone()],
            None => {
                let code = connected_code_folder(&self.folder);
                code.into_iter().chain([self.folder.clone()]).collect()
            }
        }
    }

    /// Lets nothing through any more where it is one of the fix, even if a new one gets its name. Says
    /// whether it is.
    pub fn ends_with_fix(&self, fix_id: &str) -> bool {
        let of_it = self.fix.as_ref().filter(|fix| fix.fix_id == fix_id);
        if let Some(fix) = of_it {
            fix.ended.store(true, Ordering::Relaxed);
        }
        of_it.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fix_asks_before_each_command_until_its_sandbox_was_seen_to_hold_alone() {
        let closed = [PathBuf::from("/repo/.git")];
        let RulesOfRun::BesideTheirOwn(rules) = rules_of_a_fix(false, &closed) else {
            panic!("it was not seen");
        };
        assert!(rules.get("sandbox").is_none());
        assert_eq!(rules, asks_before_it_acts());
        if cfg!(target_os = "macos") {
            let RulesOfRun::Alone(rules) = rules_of_a_fix(true, &closed) else {
                panic!("another settings file may loosen it");
            };
            assert_eq!(rules["sandbox"]["filesystem"]["denyWrite"][0], "/repo/.git");
        }
    }

    #[test]
    fn a_run_is_refused_its_own_folder_beside_every_secret() {
        let own = [PathBuf::from("/tmp/a"), PathBuf::from("/private/tmp/a")];
        let rules = closed_to(&asks_before_it_acts(), &own).unwrap();
        let refused = rules["permissions"]["deny"].as_array().unwrap();
        for rule in [
            "Read(//tmp/a/**)",
            "Read(//private/tmp/a/**)",
            "Read(//**/.env)",
        ] {
            assert!(refused.iter().any(|one| one == rule), "{rule}");
        }
        assert_eq!(
            rules["permissions"]["ask"],
            asks_before_it_acts()["permissions"]["ask"]
        );
    }

    #[test]
    fn a_fix_that_is_gone_looks_around_nowhere() {
        let folder = std::env::temp_dir().canonicalize().unwrap();
        let place = Arc::new(PlaceOfFix::standing("f1", &folder).place);
        let looks = place.lets_look_around();
        assert!(looks("ls", &folder) && !looks("rm a", &folder));
        assert!(!place.ends_with_fix("f2"));
        assert!(looks("ls", &folder));
        assert!(place.ends_with_fix("f1"));
        assert!(!looks("ls", &folder));
    }
}
