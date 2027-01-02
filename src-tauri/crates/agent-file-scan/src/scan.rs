//! One pass over a repository: its guides, rules, skills, agents and hooks, the checks its
//! `package.json`, Git hooks and workflows run, and the paths it was refused one by one.

use std::collections::{BTreeMap, HashSet};

use answer_format::utf16;
use answer_format::whitespace::trim;
use serde::Serialize;
use serde_json::Value;

use crate::declarations::{
    DeclarationOrigin, ScopeDeclaration, paths_line, rule_globs, script_path_scopes,
    workflow_path_filters,
};
use crate::hooks::{HookConfigFacts, collect_hooks};
use crate::read_scope::{ReadClass, read_class};
use crate::source::{AgentFileSource, EntryKind, FolderEntry, Refusal, SkipReason, SourceText};

const ROOT_FILES: [&str; 13] = [
    "CLAUDE.md",
    "AGENTS.md",
    "GEMINI.md",
    ".cursorrules",
    ".mcp.json",
    ".github/copilot-instructions.md",
    ".claude/settings.json",
    ".cursorignore",
    ".cursorindexingignore",
    ".codeiumignore",
    ".aiexclude",
    ".aiignore",
    ".geminiignore",
];
const SCANNED_FOLDERS: [&str; 8] = [
    ".claude/rules",
    ".claude/hooks",
    ".claude/skills",
    ".claude/agents",
    ".agents/skills",
    ".agents/agents",
    ".cursor/rules",
    ".codex",
];
/// Folders a scan never enters.
const SKIPPED_FOLDERS: [&str; 9] = [
    "node_modules",
    ".git",
    ".next",
    "dist",
    "build",
    "out",
    "target",
    "coverage",
    ".turbo",
];
/// How far below a scanned folder files are read: a skill keeps guides and scripts one or two down.
const MAX_DEPTH: usize = 4;
/// A hook config, and whether its tool asks for an approval before a hook runs.
const HOOK_CONFIGS: [(&str, bool); 2] = [
    (".claude/settings.json", false),
    (".codex/hooks.json", true),
];
const CHECK_WORDS: [&str; 3] = ["lint", "test", "typecheck"];
/// Which checks each script a hook or workflow calls runs, as the repository declares it.
const CHECK_PROGRAMS: &str = ".github/check-programs.yml";
const WORKFLOWS: &str = ".github/workflows";
const GIT_HOOKS: &str = ".githooks";
const RULES: &str = ".claude/rules/";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ScannedFile {
    pub path: String,
    pub text: String,
    /// The size on disk, which a config file's kept part is smaller than.
    pub bytes: u64,
    /// What a skill says of itself in its `SKILL.md`'s frontmatter, which a tool reads first.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub description: Option<String>,
}

/// The `description:` of a skill's entry file; `None` for any other file and for an empty one.
fn skill_description(path: &str, text: &str) -> Option<String> {
    if !path.ends_with("/SKILL.md") {
        return None;
    }
    let document = vault_document::Document::from_text(text);
    let description = document.frontmatter().get("description")?.as_text()?;
    let trimmed = answer_format::whitespace::trim(description);
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct CheckScript {
    pub name: String,
    /// Empty when `package.json` gives the name no command text.
    pub command: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct GitHook {
    pub name: String,
    /// Empty when the hook could not be read.
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct NamedText {
    pub path: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SkippedPath {
    pub path: String,
    pub reason: SkipReason,
}

/// What a scan found, in the order it read it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct AgentFileScan {
    pub files: Vec<ScannedFile>,
    pub hook_groups: Vec<HookConfigFacts>,
    pub check_scripts: Vec<CheckScript>,
    pub declarations: Vec<ScopeDeclaration>,
    pub git_hooks: Vec<GitHook>,
    pub workflows: Vec<NamedText>,
    pub check_programs: Option<NamedText>,
    /// The repository's own folders: no dot, build, ignored or excluded one.
    pub top_level_folders: Vec<String>,
    /// Paths refused one by one; nothing above counts them.
    pub skipped: Vec<SkippedPath>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum ScanStage {
    Roots,
    Nested,
    AgentDirectories,
    Hooks,
}

/// How far a stage is; `total` is there only when it is known before the stage starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ScanProgress {
    pub stage: ScanStage,
    pub done: usize,
    pub total: Option<usize>,
}

/// Asks a source, keeping each path it refuses on its own and passing on a refusal of everything.
struct Reader<'a, S> {
    source: &'a S,
    /// The repository's own names that are links, each told once for all that would lie behind it.
    linked: HashSet<String>,
    skipped: BTreeMap<String, SkipReason>,
}

impl<S: AgentFileSource> Reader<'_, S> {
    fn settle<T>(&mut self, path: &str, answer: Result<T, Refusal>) -> Result<Option<T>, Refusal> {
        match answer {
            Ok(found) => Ok(Some(found)),
            Err(refusal) if refusal.is_absence() => Ok(None),
            Err(refusal) => {
                let Some(reason) = refusal.skip_reason() else {
                    return Err(refusal.at(path));
                };
                let top = path.split('/').next().unwrap_or(path);
                let told = if self.linked.contains(top) { top } else { path };
                self.skipped.insert(told.to_string(), reason);
                Ok(None)
            }
        }
    }

    fn list(&mut self, path: &str) -> Result<Vec<FolderEntry>, Refusal> {
        let answer = self.source.list(path);
        Ok(self.settle(path, answer)?.unwrap_or_default())
    }

    fn read(&mut self, path: &str) -> Result<Option<SourceText>, Refusal> {
        let answer = self.source.read(path);
        self.settle(path, answer)
    }

    fn read_into(&mut self, path: String, files: &mut Vec<ScannedFile>) -> Result<(), Refusal> {
        if let Some(SourceText { text, bytes }) = self.read(&path)? {
            let description = skill_description(&path, &text);
            files.push(ScannedFile {
                path,
                text,
                bytes,
                description,
            });
        }
        Ok(())
    }

    fn walk(
        &mut self,
        folder: &str,
        depth: usize,
        files: &mut Vec<ScannedFile>,
    ) -> Result<(), Refusal> {
        for entry in self.list(folder)? {
            let path = format!("{folder}/{}", entry.name);
            match entry.kind {
                EntryKind::Directory => {
                    if depth < MAX_DEPTH && !SKIPPED_FOLDERS.contains(&entry.name.as_str()) {
                        self.walk(&path, depth + 1, files)?;
                    }
                }
                EntryKind::File => {
                    if is_readable(&path) {
                        self.read_into(path, files)?;
                    }
                }
                // A link may lead to a folder of agent files, whatever it is called.
                EntryKind::LeftOut(reason) => {
                    if reason == SkipReason::Link || is_readable(&path) {
                        self.skipped.insert(path, reason);
                    }
                }
            }
        }
        Ok(())
    }

    fn git_hooks(&mut self) -> Result<Vec<GitHook>, Refusal> {
        let mut hooks = Vec::new();
        for entry in self.list(GIT_HOOKS)? {
            let path = format!("{GIT_HOOKS}/{}", entry.name);
            let read = match entry.kind {
                EntryKind::Directory => continue,
                EntryKind::File => self.read(&path)?,
                EntryKind::LeftOut(reason) => {
                    self.skipped.insert(path, reason);
                    None
                }
            };
            hooks.push(GitHook {
                name: entry.name,
                text: read.map_or_default(|file| file.text),
            });
        }
        Ok(hooks)
    }

    fn workflows(&mut self) -> Result<Vec<NamedText>, Refusal> {
        let mut workflows = Vec::new();
        for entry in self.list(WORKFLOWS)? {
            let is_yaml = entry.name.ends_with(".yml") || entry.name.ends_with(".yaml");
            if entry.kind == EntryKind::Directory || !is_yaml {
                continue;
            }
            let path = format!("{WORKFLOWS}/{}", entry.name);
            if let EntryKind::LeftOut(reason) = entry.kind {
                self.skipped.insert(path, reason);
                continue;
            }
            if let Some(file) = self.read(&path)? {
                workflows.push(NamedText {
                    path,
                    text: file.text,
                });
            }
        }
        Ok(workflows)
    }

    fn text(&mut self, path: &str) -> Result<Option<String>, Refusal> {
        Ok(self.read(path)?.map(|file| file.text))
    }
}

fn is_readable(path: &str) -> bool {
    !matches!(
        read_class(path),
        ReadClass::NotAllowed | ReadClass::Denied | ReadClass::Invalid
    )
}

/// The `lint`, `test` and `typecheck` scripts, each alone or with a `:` part, by name.
fn check_scripts(package: Option<&str>) -> Vec<CheckScript> {
    let package: Value = package
        .and_then(|text| serde_json::from_str(text).ok())
        .unwrap_or_default();
    let scripts = package.get("scripts").and_then(Value::as_object);
    let mut checks: Vec<CheckScript> = scripts
        .into_iter()
        .flatten()
        .filter(|(name, _)| {
            let word = name.split_once(':').map_or(name.as_str(), |(word, _)| word);
            CHECK_WORDS.contains(&word)
        })
        .map(|(name, command)| CheckScript {
            name: name.clone(),
            command: command.as_str().unwrap_or_default().to_string(),
        })
        .collect();
    checks.sort_by(|a, b| utf16::compare(&a.name, &b.name));
    checks
}

/// The root names a `.gitignore` line names plainly; a pattern or a nested path names none.
fn ignored_root_names(gitignore: &str) -> HashSet<&str> {
    gitignore
        .split('\n')
        .map(trim)
        .filter(|line| !line.starts_with(['#', '!']) && !line.contains(['*', '?', '[', ']']))
        .map(|line| line.strip_prefix('/').unwrap_or(line))
        .map(|line| line.strip_suffix('/').unwrap_or(line))
        .filter(|name| !name.is_empty() && !name.contains('/'))
        .collect()
}

fn declarations(
    files: &[ScannedFile],
    git_hooks: &[GitHook],
    checks: &[CheckScript],
    workflows: &[NamedText],
) -> Vec<ScopeDeclaration> {
    let declared = |id, origin, declaration| ScopeDeclaration {
        id,
        origin,
        declaration,
    };
    let rules = files
        .iter()
        .filter(|file| file.path.starts_with(RULES) && file.path.ends_with(".md"))
        .map(|file| {
            let paths = paths_line(&rule_globs(&file.text));
            declared(file.path.clone(), DeclarationOrigin::Rule, paths)
        });
    let hooks = git_hooks.iter().map(|hook| {
        let id = format!("{GIT_HOOKS}/{}", hook.name);
        let scopes = script_path_scopes(&hook.text).join(" · ");
        declared(id, DeclarationOrigin::GitHook, scopes)
    });
    let scripts = checks.iter().map(|check| {
        let id = format!("package.json#{}", check.name);
        declared(id, DeclarationOrigin::Script, check.command.clone())
    });
    let workflows = workflows.iter().map(|workflow| {
        let paths = paths_line(&workflow_path_filters(&workflow.text));
        declared(workflow.path.clone(), DeclarationOrigin::Workflow, paths)
    });
    rules.chain(hooks).chain(scripts).chain(workflows).collect()
}

/// Reads a repository's agent files once. `excluded_folder` is a top-level folder that is not the
/// repository's own, such as an ontology kept inside the checkout. A path refused on its own is
/// listed and read past; an unreadable root, or a refusal that means nothing can be read, fails.
/// O(the files read, and their bytes), each read once.
pub fn scan_agent_files<S: AgentFileSource>(
    source: &S,
    excluded_folder: Option<&str>,
    mut report: impl FnMut(ScanProgress),
) -> Result<AgentFileScan, Refusal> {
    let mut report = |stage, done, total| report(ScanProgress { stage, done, total });
    let root = source.list("").map_err(|refusal| {
        if refusal.is_absence() {
            Refusal("harness-source-missing".to_string())
        } else {
            refusal.at("")
        }
    })?;
    let mut reader = Reader {
        source,
        linked: root
            .iter()
            .filter(|entry| entry.kind == EntryKind::LeftOut(SkipReason::Link))
            .map(|entry| entry.name.clone())
            .collect(),
        skipped: BTreeMap::new(),
    };

    let mut files = Vec::new();
    for (index, path) in ROOT_FILES.into_iter().enumerate() {
        reader.read_into(path.to_string(), &mut files)?;
        report(ScanStage::Roots, index + 1, Some(ROOT_FILES.len()));
    }
    report(ScanStage::Nested, 0, None);
    let mut folders: Vec<String> = Vec::new();
    for FolderEntry { name, kind } in root {
        if name.starts_with('.') || SKIPPED_FOLDERS.contains(&name.as_str()) {
            continue;
        }
        match kind {
            EntryKind::Directory => folders.push(name),
            // It may lead to a folder with a guide of its own. What is known to be a file has none.
            EntryKind::LeftOut(SkipReason::Link) => {
                reader.skipped.insert(name, SkipReason::Link);
            }
            EntryKind::File | EntryKind::LeftOut(_) => {}
        }
    }
    for folder in &folders {
        // One level only: a deeper guide, such as a template's, is data the repository ships.
        let path = format!("{folder}/AGENTS.md");
        if is_readable(&path) {
            reader.read_into(path, &mut files)?;
        }
    }
    for (index, folder) in SCANNED_FOLDERS.into_iter().enumerate() {
        reader.walk(folder, 0, &mut files)?;
        let total = Some(SCANNED_FOLDERS.len());
        report(ScanStage::AgentDirectories, index + 1, total);
    }

    let read: HashSet<&str> = files.iter().map(|file| file.path.as_str()).collect();
    let stands = |path: &str| {
        if read.contains(path) {
            Some(true)
        } else if read_class(path) == ReadClass::Invalid {
            Some(false)
        } else {
            source.exists(path)
        }
    };
    let mut hook_groups = Vec::new();
    for (index, (config, approval_gate)) in HOOK_CONFIGS.into_iter().enumerate() {
        report(ScanStage::Hooks, index, Some(HOOK_CONFIGS.len()));
        let known = files.iter().find(|file| file.path == config);
        let asked = if known.is_none() {
            reader.text(config)?
        } else {
            None
        };
        let text = known.map(|file| file.text.as_str()).or(asked.as_deref());
        if let Some(text) = text {
            hook_groups.push(collect_hooks(config, text, approval_gate, stands));
        }
    }

    let check_scripts = check_scripts(reader.text("package.json")?.as_deref());
    let git_hooks = reader.git_hooks()?;
    let workflows = reader.workflows()?;
    let check_programs = reader.text(CHECK_PROGRAMS)?.map(|text| NamedText {
        path: CHECK_PROGRAMS.to_string(),
        text,
    });
    let gitignore = reader.text(".gitignore")?.unwrap_or_default();
    let ignored = ignored_root_names(&gitignore);
    folders
        .retain(|name| Some(name.as_str()) != excluded_folder && !ignored.contains(name.as_str()));
    utf16::sort(&mut folders);
    let mut skipped: Vec<SkippedPath> = reader
        .skipped
        .into_iter()
        .map(|(path, reason)| SkippedPath { path, reason })
        .collect();
    skipped.sort_by(|a, b| utf16::compare(&a.path, &b.path));
    Ok(AgentFileScan {
        declarations: declarations(&files, &git_hooks, &check_scripts, &workflows),
        files,
        hook_groups,
        check_scripts,
        git_hooks,
        workflows,
        check_programs,
        top_level_folders: folders,
        skipped,
    })
}
