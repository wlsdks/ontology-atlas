//! What a scan says of the entries its source does not open, as Windows leaves links and cloud files out.
use std::collections::BTreeMap;

use agent_file_scan::{
    AgentFileSource, EntryKind, FileTree, FolderEntry, HookStatus, Refusal, SkipReason, SourceText,
    scan_agent_files,
};

/// A tree of files with entries beside them that are never opened.
struct Partly {
    tree: FileTree,
    left_out: BTreeMap<&'static str, SkipReason>,
}

impl Partly {
    fn new(files: &[(&str, &str)], left_out: &[(&'static str, SkipReason)]) -> Self {
        let files = files
            .iter()
            .map(|(path, text)| ((*path).to_string(), (*text).to_string()))
            .collect();
        Self {
            tree: FileTree {
                files,
                refused: BTreeMap::new(),
            },
            left_out: left_out.iter().copied().collect(),
        }
    }

    fn reason(&self, path: &str) -> Option<SkipReason> {
        let on_the_way = |link: &str| {
            path.strip_prefix(link)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        };
        self.left_out
            .iter()
            .find(|(link, _)| on_the_way(link))
            .map(|(_, reason)| *reason)
    }

    fn open(&self, path: &str) -> Result<(), Refusal> {
        self.reason(path).map_or(Ok(()), |reason| {
            Err(Refusal(
                match reason {
                    SkipReason::Link => "harness-path-link",
                    _ => "harness-path-in-the-cloud",
                }
                .to_string(),
            ))
        })
    }
}

impl AgentFileSource for Partly {
    fn list(&self, path: &str) -> Result<Vec<FolderEntry>, Refusal> {
        self.open(path)?;
        let mut entries = self.tree.list(path)?;
        let beside = self.left_out.iter().filter_map(|(link, reason)| {
            let (folder, name) = link.rsplit_once('/').unwrap_or(("", link));
            (folder == path).then(|| FolderEntry {
                name: name.to_string(),
                kind: EntryKind::LeftOut(*reason),
            })
        });
        entries.extend(beside);
        Ok(entries)
    }

    fn read(&self, path: &str) -> Result<SourceText, Refusal> {
        self.open(path)?;
        self.tree.read(path)
    }

    fn exists(&self, path: &str) -> Option<bool> {
        if self.reason(path).is_some() {
            None
        } else {
            self.tree.exists(path)
        }
    }
}

const SETTINGS: &str = r#"{"hooks":{"PreToolUse":[{"hooks":[
    {"command":"bash .claude/hooks/linked.sh"},
    {"command":"bash .claude/hooks/gone.sh"},
    {"command":"bash .claude\\hooks\\spelled.sh"}]}]}}"#;

/// Every place a guide could have behind it would otherwise be told as a file, there or not.
#[test]
fn a_linked_folder_of_the_repository_is_named_once() {
    let source = Partly::new(
        &[("AGENTS.md", "# Guide")],
        &[(".claude", SkipReason::Link)],
    );
    let scan = scan_agent_files(&source, None, |_| {}).unwrap();
    let skipped: Vec<_> = scan.skipped.iter().map(|skip| &skip.path).collect();
    assert_eq!(skipped, [".claude"]);
}

#[test]
fn every_agent_file_left_out_is_named_and_no_other_file_is() {
    use SkipReason::{InTheCloud, Link};
    let source = Partly::new(
        &[
            ("AGENTS.md", "# Guide"),
            (".claude/settings.json", SETTINGS),
            (".claude/rules/a.md", "a"),
            (".claude/notes/a.md", "a"),
            (".claude/hooks/plain.sh", "true"),
            (".githooks/pre-commit", "pnpm lint"),
            (".github/workflows/ci.yml", "on: push"),
            ("src/index.ts", ""),
        ],
        &[
            ("CLAUDE.md", Link),
            ("packages", Link),
            ("node_modules", Link),
            ("photo.png", InTheCloud),
            (".claude/rules/b.md", InTheCloud),
            (".claude/notes/.env", InTheCloud),
            (".claude/skills", Link),
            (".claude/hooks/linked.sh", Link),
            (".githooks/pre-push", Link),
            (".github/workflows/release.yml", InTheCloud),
            (".github/workflows/notes.txt", InTheCloud),
        ],
    );
    let scan = scan_agent_files(&source, None, |_| {}).unwrap();

    let skipped: Vec<_> = scan
        .skipped
        .iter()
        .map(|skip| (skip.path.as_str(), skip.reason))
        .collect();
    assert_eq!(
        skipped,
        [
            (".claude/hooks/linked.sh", Link),
            (".claude/rules/b.md", InTheCloud),
            (".claude/skills", Link),
            (".githooks/pre-push", Link),
            (".github/workflows/release.yml", InTheCloud),
            ("CLAUDE.md", Link),
            ("packages", Link),
        ]
    );
    let hooks: Vec<_> = scan
        .git_hooks
        .iter()
        .map(|hook| (hook.name.as_str(), hook.text.as_str()))
        .collect();
    assert_eq!(hooks, [("pre-commit", "pnpm lint"), ("pre-push", "")]);
    assert_eq!(scan.top_level_folders, ["src"]);

    let statuses: Vec<_> = scan.hook_groups[0]
        .hooks
        .iter()
        .map(|hook| (hook.script.path.as_deref(), hook.status))
        .collect();
    assert_eq!(
        statuses,
        [
            (Some(".claude/hooks/gone.sh"), HookStatus::Missing),
            (Some(".claude/hooks/linked.sh"), HookStatus::Unresolved),
            (None, HookStatus::Unresolved),
        ]
    );
}
