//! The packages a repository declares as one workspace (`pnpm-workspace.yaml`, the `workspaces`
//! of `package.json`), as evidence of where source lives and which names are local packages.
//! Package names and manifests decide which roots and aliases are safe to read, never what
//! anything means.

use std::path::Path;

use confined_files::{EntryKind, SourceFiles};

use crate::config_json::Json;
use crate::path_facts::{PathFacts, resolve_below};
use crate::source_walk::{Flow, IgnoredNames, WalkLimits, walk_sorted};

const DISCOVERY_MAX_ENTRIES: usize = 10_000;
const PACKAGE_LIMIT: usize = 500;
const MANIFEST_MAX_BYTES: usize = 256 * 1024;
const PATTERN_LIMIT: usize = 64;
const PATTERN_MAX_SEGMENTS: usize = 24;
const PATTERN_MAX_GLOBSTARS: usize = 2;
const PATTERN_MAX_WILDCARDS: usize = 16;
/// No repository nests packages this deep; the cap keeps the walk short.
const DISCOVERY_DEEPEST_FOLDER: usize = 63;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspacePackage {
    /// Below the repository root, `/`-separated; `.` for the root itself.
    pub path: String,
    pub name: Option<String>,
    /// The name an ontology element for this package would carry.
    pub slug: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WorkspaceDiscovery {
    /// Whether the repository declares a workspace at all, even one that matches no package.
    pub has_declaration: bool,
    pub packages: Vec<WorkspacePackage>,
    /// Why a declared package may be missing from `packages`, a clause each; empty when all were
    /// looked for.
    pub gaps: Vec<String>,
}

/// A declared pattern, such as `packages/*`: `**` for any number of folders, `*` inside one name.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Pattern {
    /// One per folder name; none for the repository itself.
    segments: Vec<String>,
    exclude: bool,
}

/// How much of a pattern the folders entered so far have used: a bit for each segment the next
/// folder may match, and one past the last when the whole pattern is used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Progress(u32);

const _: () = assert!(PATTERN_MAX_SEGMENTS < u32::BITS as usize);

impl Pattern {
    fn is_literal(&self) -> bool {
        !self.segments.iter().any(|segment| segment.contains('*'))
    }

    fn start(&self) -> Progress {
        self.past_empty_globstars(1)
    }

    fn enter(&self, progress: Progress, folder: &str) -> Progress {
        let mut next = 0;
        for (index, segment) in self.segments.iter().enumerate() {
            if progress.0 & (1 << index) == 0 {
                continue;
            }
            if segment == "**" {
                next |= 1 << index;
            } else if segment_matches(segment, folder) {
                next |= 1 << (index + 1);
            }
        }
        self.past_empty_globstars(next)
    }

    /// `**` also stands for no folder at all.
    fn past_empty_globstars(&self, mut reached: u32) -> Progress {
        for (index, segment) in self.segments.iter().enumerate() {
            if segment == "**" && reached & (1 << index) != 0 {
                reached |= 1 << (index + 1);
            }
        }
        Progress(reached)
    }

    fn is_matched_at(&self, progress: Progress) -> bool {
        progress.0 & (1 << self.segments.len()) != 0
    }

    /// Whether a folder further down can still match.
    fn goes_on_at(&self, progress: Progress) -> bool {
        progress.0 & !(1 << self.segments.len()) != 0
    }

    /// Whether `path`, `/`-separated with `.` for the repository itself, matches.
    fn matches(&self, path: &str) -> bool {
        let folders = path.split('/').filter(|folder| *folder != ".");
        let progress = folders.fold(self.start(), |progress, folder| {
            self.enter(progress, folder)
        });
        self.is_matched_at(progress)
    }
}

/// A package the repository declares as part of its workspace, below the root.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeclaredMember {
    /// Below the repository root, `/`-separated.
    pub path: String,
    pub name: Option<String>,
}

/// The packages `files` declares as one workspace besides the root itself, for a reader that
/// only needs where each lies and what it is called. `ignore` names folders skipped on top of
/// the defaults.
pub fn declared_workspace_members(
    files: &dyn SourceFiles,
    ignore: &[String],
) -> Vec<DeclaredMember> {
    let facts = PathFacts::new(files);
    discover_workspace_packages(&facts, &IgnoredNames::with_defaults(ignore))
        .packages
        .into_iter()
        .filter(|package| package.path != ".")
        .map(|package| DeclaredMember {
            path: package.path,
            name: package.name,
        })
        .collect()
}

pub fn discover_workspace_packages(
    facts: &PathFacts<'_>,
    ignore: &IgnoredNames,
) -> WorkspaceDiscovery {
    let (has_declaration, patterns, mut gaps) = read_declarations(facts);
    if patterns.is_empty() {
        return WorkspaceDiscovery {
            has_declaration,
            packages: Vec::new(),
            gaps,
        };
    }
    let (included, excluded): (Vec<&Pattern>, Vec<&Pattern>) =
        patterns.iter().partition(|pattern| !pattern.exclude);
    let (mut packages, is_cut) = package_directories(facts, ignore, &included);
    // A package declared by its whole path is looked up below, search or not.
    if is_cut && !included.iter().all(|pattern| pattern.is_literal()) {
        gaps.push(format!(
            "it looks through {DISCOVERY_MAX_ENTRIES} folder entries and there are more"
        ));
    }
    for pattern in &included {
        if let Some(literal) = declared_literal_package(facts, ignore, pattern)
            && !packages.iter().any(|package| package.path == literal.path)
        {
            packages.push(literal);
        }
    }
    packages.retain(|package| {
        !excluded
            .iter()
            .any(|pattern| pattern.matches(&package.path))
    });
    packages.sort_by(|left, right| answer_format::collation::compare_text(&left.path, &right.path));
    if packages.len() > PACKAGE_LIMIT {
        gaps.push(format!(
            "{} packages past the first {PACKAGE_LIMIT} are left out",
            packages.len() - PACKAGE_LIMIT
        ));
    }
    packages.truncate(PACKAGE_LIMIT);
    WorkspaceDiscovery {
        has_declaration: true,
        packages: assign_slugs(packages),
        gaps,
    }
}

#[derive(Debug, Clone)]
struct Candidate {
    path: String,
    name: Option<String>,
}

/// `(declared at all, the normalized patterns, the gaps in reading them)`.
fn read_declarations(facts: &PathFacts<'_>) -> (bool, Vec<Pattern>, Vec<String>) {
    let mut raw: Vec<String> = Vec::new();
    let mut gaps: Vec<String> = Vec::new();
    let mut has_declaration = false;
    let pnpm = facts.root().join("pnpm-workspace.yaml");
    if facts.kind(&pnpm).is_some()
        && let Some(patterns) = read_pnpm_patterns(facts.files(), &pnpm, &mut gaps)
    {
        has_declaration = true;
        raw.extend(patterns);
    }
    let package = facts.root().join("package.json");
    if facts.kind(&package).is_some()
        && let Some(patterns) = read_node_patterns(facts.files(), &package, &mut gaps)
    {
        has_declaration = true;
        raw.extend(patterns);
    }
    if raw.len() > PATTERN_LIMIT {
        // Past the budget a later exclusion could be dropped and a prefix could re-admit a
        // package it removes, so discovery fails closed.
        gaps.push(format!("it declares more than {PATTERN_LIMIT} patterns"));
        return (has_declaration, Vec::new(), gaps);
    }
    let mut patterns = Vec::new();
    for text in raw {
        match normalize_pattern(&text) {
            Ok(pattern) => patterns.push(pattern),
            Err(PatternRefusal::TooWide) => {
                gaps.push(format!("the pattern {} is too wide", quoted(&text)));
            }
            Err(PatternRefusal::OutsideRepository) => {}
        }
    }
    (has_declaration, patterns, gaps)
}

/// The `packages` of a `pnpm-workspace.yaml`, `None` when it has none: a repository may keep the
/// file for its settings alone.
fn read_pnpm_patterns(
    files: &dyn SourceFiles,
    path: &Path,
    gaps: &mut Vec<String>,
) -> Option<Vec<String>> {
    let Ok(text) = files.read_text(path) else {
        gaps.push("pnpm-workspace.yaml could not be read".to_string());
        return Some(Vec::new());
    };
    if text.len() > MANIFEST_MAX_BYTES {
        gaps.push(format!(
            "pnpm-workspace.yaml is over {MANIFEST_MAX_BYTES} bytes"
        ));
        return Some(Vec::new());
    }
    let mut lines = text.lines();
    let on_key_line = lines.find_map(packages_value)?;
    let mut patterns = Vec::new();
    if on_key_line.is_empty() {
        let items = lines
            .take_while(|line| !starts_a_key(line))
            .filter_map(|line| line.trim_start().strip_prefix('-'));
        patterns.extend(items.map(|item| unquote(strip_comment(item.trim())).to_string()));
    } else if let Some(first) = on_key_line.strip_prefix('[') {
        for line in std::iter::once(first).chain(lines.map(strip_comment)) {
            let (items, closes) = match line.split_once(']') {
                Some((items, _)) => (items, true),
                None => (line, false),
            };
            patterns.extend(items.split(',').map(|item| unquote(item).to_string()));
            if closes {
                break;
            }
        }
    } else {
        gaps.push("the packages of pnpm-workspace.yaml are not a list".to_string());
    }
    patterns.retain(|pattern| !pattern.is_empty());
    Some(patterns)
}

/// What follows `packages:` on a line that starts that top-level key.
fn packages_value(line: &str) -> Option<&str> {
    let (key, value) = strip_comment(line).split_once(':')?;
    let is_top_level = !key.starts_with(char::is_whitespace);
    (is_top_level && unquote(key) == "packages").then(|| value.trim())
}

/// Whether a line starts a top-level YAML key.
fn starts_a_key(line: &str) -> bool {
    !line.starts_with(|first: char| first.is_whitespace() || matches!(first, '-' | '#'))
        && strip_comment(line).contains(':')
}

/// The text before the first `#`.
fn strip_comment(text: &str) -> &str {
    text.split('#').next().unwrap_or(text)
}

fn unquote(value: &str) -> &str {
    let trimmed = value.trim();
    for quote in ['\'', '"'] {
        if trimmed.len() >= 2 && trimmed.starts_with(quote) && trimmed.ends_with(quote) {
            return &trimmed[1..trimmed.len() - 1];
        }
    }
    trimmed
}

/// The `workspaces` of a `package.json`, `None` when it has none or the file is not an object.
fn read_node_patterns(
    files: &dyn SourceFiles,
    path: &Path,
    gaps: &mut Vec<String>,
) -> Option<Vec<String>> {
    let text = files.read_text(path).ok()?;
    if text.len() > MANIFEST_MAX_BYTES {
        gaps.push(format!("package.json is over {MANIFEST_MAX_BYTES} bytes"));
        return None;
    }
    let manifest = Json::parse(&text)?;
    let workspaces = manifest.get("workspaces")?;
    let list = match workspaces {
        Json::List(items) => Some(items.as_slice()),
        other => other.get("packages").and_then(Json::as_list),
    };
    let strings: Option<Vec<String>> = list.and_then(|items| {
        items
            .iter()
            .map(|item| item.as_text().map(str::to_string))
            .collect()
    });
    if strings.is_none() {
        gaps.push("the workspaces of package.json are not a list of texts".to_string());
    }
    Some(strings.unwrap_or_default())
}

/// Why a declared pattern is not followed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PatternRefusal {
    /// It may not name a place in the repository, so it leaves no package of it out.
    OutsideRepository,
    TooWide,
}

fn quoted(text: &str) -> String {
    serde_json::to_string(text).unwrap_or_default()
}

fn normalize_pattern(value: &str) -> Result<Pattern, PatternRefusal> {
    let raw = value.trim();
    let exclude = raw.starts_with('!');
    let body = raw.strip_prefix('!').unwrap_or(raw).replace('\\', "/");
    let drive = body.len() >= 3
        && body.as_bytes().get(1) == Some(&b':')
        && body.as_bytes().get(2) == Some(&b'/')
        && body.as_bytes().first().is_some_and(u8::is_ascii_alphabetic);
    if body.is_empty() || body.starts_with('/') || drive {
        return Err(PatternRefusal::OutsideRepository);
    }
    let segments: Vec<&str> = body.split('/').collect();
    if segments
        .iter()
        .any(|segment| *segment == ".." || segment.contains('\0'))
    {
        return Err(PatternRefusal::OutsideRepository);
    }
    let kept: Vec<&str> = segments
        .into_iter()
        .filter(|segment| !segment.is_empty() && *segment != ".")
        .collect();
    let globstars = kept.iter().filter(|segment| **segment == "**").count();
    let wildcards: usize = kept
        .iter()
        .map(|segment| {
            segment
                .chars()
                .filter(|character| *character == '*')
                .count()
        })
        .sum();
    if kept.len() > PATTERN_MAX_SEGMENTS
        || globstars > PATTERN_MAX_GLOBSTARS
        || wildcards > PATTERN_MAX_WILDCARDS
    {
        return Err(PatternRefusal::TooWide);
    }
    Ok(Pattern {
        segments: kept.into_iter().map(str::to_string).collect(),
        exclude,
    })
}

/// The folders matching one of `patterns` that hold a `package.json`, and whether the search stopped
/// before its end. Only folders a pattern can still lead through are listed, so a large folder no
/// pattern names costs nothing.
fn package_directories(
    facts: &PathFacts<'_>,
    ignore: &IgnoredNames,
    patterns: &[&Pattern],
) -> (Vec<Candidate>, bool) {
    let mut candidates = Vec::new();
    let mut note_package = |directory: &Path| {
        let manifest = directory.join("package.json");
        if facts.is_file(&manifest) {
            candidates.push(Candidate {
                path: facts.relative(directory).unwrap_or_default(),
                name: read_package_name(facts, &manifest),
            });
        }
    };
    let at_root: Vec<Progress> = patterns.iter().map(|pattern| pattern.start()).collect();
    let is_match = |reached: &[Progress]| {
        let mut both = patterns.iter().zip(reached);
        both.any(|(pattern, progress)| pattern.is_matched_at(*progress))
    };
    if is_match(&at_root) {
        note_package(facts.root());
    }
    // What each pattern has reached at the folder being listed, below what it had at each folder
    // above it.
    let mut reached_above = vec![at_root];
    let report = walk_sorted(
        facts.files(),
        facts.root(),
        WalkLimits {
            deepest_folder: DISCOVERY_DEEPEST_FOLDER,
            max_entries: DISCOVERY_MAX_ENTRIES,
        },
        &|entry| {
            entry.kind == EntryKind::Directory
                && !ignore.has(entry.name)
                && !entry.name.starts_with('.')
        },
        &mut |entry| {
            reached_above.truncate(entry.depth + 1);
            let above = reached_above.last().map_or(&[][..], Vec::as_slice);
            let reached: Vec<Progress> = patterns
                .iter()
                .zip(above)
                .map(|(pattern, progress)| pattern.enter(*progress, entry.name))
                .collect();
            if is_match(&reached) {
                note_package(entry.path);
            }
            let mut both = patterns.iter().zip(&reached);
            let goes_on = both.any(|(pattern, progress)| pattern.goes_on_at(*progress));
            reached_above.push(reached);
            if goes_on {
                Flow::Continue
            } else {
                Flow::PassOver
            }
        },
    );
    (candidates, report.is_cut)
}

fn declared_literal_package(
    facts: &PathFacts<'_>,
    ignore: &IgnoredNames,
    pattern: &Pattern,
) -> Option<Candidate> {
    if !pattern.is_literal() || pattern.segments.iter().any(|segment| ignore.has(segment)) {
        return None;
    }
    let path = if pattern.segments.is_empty() {
        ".".to_string()
    } else {
        pattern.segments.join("/")
    };
    let package_root = resolve_below(facts.root(), &path);
    if !facts.is_own_directory(&package_root) && package_root != facts.root() {
        return None;
    }
    let manifest = package_root.join("package.json");
    facts.kind(&manifest)?;
    Some(Candidate {
        path,
        name: read_package_name(facts, &manifest),
    })
}

fn read_package_name(facts: &PathFacts<'_>, manifest: &Path) -> Option<String> {
    let text = facts.files().read_text(manifest).ok()?;
    let json = Json::parse(&text)?;
    let name = json.get("name")?.as_text()?;
    (name.trim() == name).then(|| name.to_string())
}

fn assign_slugs(packages: Vec<Candidate>) -> Vec<WorkspacePackage> {
    let bases: Vec<String> = packages.iter().map(base_slug).collect();
    packages
        .into_iter()
        .enumerate()
        .map(|(index, package)| {
            let base = bases.get(index).cloned().unwrap_or_default();
            let shared = bases.iter().filter(|other| **other == base).count() > 1;
            WorkspacePackage {
                slug: if shared {
                    path_slug(&package.path)
                } else {
                    base
                },
                path: package.path,
                name: package.name,
            }
        })
        .collect()
}

fn base_slug(package: &Candidate) -> String {
    let from_name = package.name.as_deref().map_or("", without_scope);
    let source = if from_name.is_empty() {
        package.path.rsplit('/').next().unwrap_or("")
    } else {
        from_name
    };
    let slug = path_slug(source);
    if slug.is_empty() {
        "workspace-package".to_string()
    } else {
        slug
    }
}

/// `@scope/name` as `name`.
fn without_scope(name: &str) -> &str {
    match name.strip_prefix('@').and_then(|rest| rest.split_once('/')) {
        Some((_, rest)) => rest,
        None => name,
    }
}

/// Runs of anything but ASCII letters and digits become one `-`; the ends are trimmed.
fn path_slug(value: &str) -> String {
    let mut slug = String::new();
    let mut pending_dash = false;
    for character in value.replace('\\', "/").chars() {
        if character.is_ascii_alphanumeric() {
            if pending_dash && !slug.is_empty() {
                slug.push('-');
            }
            pending_dash = false;
            slug.push(character.to_ascii_lowercase());
        } else {
            pending_dash = true;
        }
    }
    slug
}

/// One name against one pattern segment, `*` standing for any run of characters.
fn segment_matches(pattern: &str, value: &str) -> bool {
    if !pattern.contains('*') {
        return pattern == value;
    }
    let mut cursor = 0usize;
    let mut saw_fragment = false;
    let mut final_end = 0usize;
    for fragment in pattern.split('*') {
        if fragment.is_empty() {
            continue;
        }
        let Some(found) = value.get(cursor..).and_then(|rest| rest.find(fragment)) else {
            return false;
        };
        let found = cursor + found;
        if !saw_fragment && !pattern.starts_with('*') && found != 0 {
            return false;
        }
        saw_fragment = true;
        cursor = found + fragment.len();
        final_end = cursor;
    }
    pattern.ends_with('*')
        || if saw_fragment {
            final_end == value.len()
        } else {
            value.is_empty()
        }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::planted_tree::PlantedTree;

    fn matches(pattern: &str, candidate: &str) -> bool {
        normalize_pattern(pattern).is_ok_and(|pattern| pattern.matches(candidate))
    }

    #[test]
    fn a_pattern_stands_for_names_and_for_any_depth() {
        assert!(matches("packages/*", "packages/ui"));
        assert!(!matches("packages/*", "packages/ui/src"));
        assert!(matches("packages/**", "packages/ui/src"));
        assert!(matches("apps/web-*", "apps/web-admin"));
        assert!(!matches("apps/web-*", "apps/api"));
        assert!(matches(".", "."));
        assert!(matches("**/pkg", "pkg"));
    }

    #[test]
    fn a_pattern_that_escapes_or_is_too_wide_is_not_read() {
        for outside in ["../x", "/abs", "C:/abs"] {
            let refused = Err(PatternRefusal::OutsideRepository);
            assert_eq!(normalize_pattern(outside), refused);
        }
        let too_wide = Err(PatternRefusal::TooWide);
        assert_eq!(normalize_pattern("a/**/b/**/c/**/d"), too_wide);
        assert_eq!(
            normalize_pattern("!./apps\\legacy/"),
            Ok(Pattern {
                segments: vec!["apps".to_string(), "legacy".to_string()],
                exclude: true,
            })
        );
    }

    #[test]
    fn a_slug_is_the_unscoped_name_unless_two_packages_share_it() {
        let slugs = assign_slugs(vec![
            Candidate {
                path: "packages/ui".into(),
                name: Some("@acme/ui".into()),
            },
            Candidate {
                path: "apps/ui".into(),
                name: None,
            },
            Candidate {
                path: "tools/cli".into(),
                name: Some("@acme/Cli Tool".into()),
            },
        ]);
        let named: Vec<_> = slugs.iter().map(|package| package.slug.as_str()).collect();
        assert_eq!(named, ["packages-ui", "apps-ui", "cli-tool"]);
    }

    fn discover(planted: &[(&str, &str)]) -> WorkspaceDiscovery {
        let tree = PlantedTree::new(planted);
        let source = tree.source();
        discover_workspace_packages(&PathFacts::new(&source), &IgnoredNames::defaults())
    }

    fn paths(discovery: &WorkspaceDiscovery) -> Vec<&str> {
        let packages = discovery.packages.iter();
        packages.map(|package| package.path.as_str()).collect()
    }

    #[test]
    fn a_folder_no_pattern_names_never_hides_the_packages_after_it() {
        let names: Vec<String> = (0..=DISCOVERY_MAX_ENTRIES)
            .map(|number| format!("apps/a/{number}.txt"))
            .collect();
        let mut planted: Vec<(&str, &str)> = names.iter().map(|name| (name.as_str(), "")).collect();
        planted.push(("pnpm-workspace.yaml", "packages:\n  - packages/*\n"));
        planted.push(("packages/z/package.json", "{}"));
        let found = discover(&planted);
        assert_eq!(paths(&found), ["packages/z"]);
        assert!(found.gaps.is_empty(), "{:?}", found.gaps);
    }

    #[test]
    fn a_pnpm_file_declares_packages_only_when_it_lists_them_in_either_form() {
        let packages = [("a/one/package.json", "{}"), ("a/two/package.json", "{}")];
        let with = |text| discover(&[&packages[..], &[("pnpm-workspace.yaml", text)]].concat());
        let settings = with("onlyBuiltDependencies:\n  - esbuild\n");
        assert!(!settings.has_declaration, "{settings:?}");
        for text in [
            "packages: [\"a/*\", '!a/two']\n",
            "packages: [ # ours\n  a/*,\n  '!a/two', # old\n]\ncatalog:\n  x: 1\n",
            "\"packages\":\n- a/*\n# old\n- '!a/two'\ncatalog:\n- a/two\n",
        ] {
            assert_eq!(paths(&with(text)), ["a/one"], "{text}");
        }
        assert_eq!(with("packages: a/*\n").gaps.len(), 1);
    }
}
