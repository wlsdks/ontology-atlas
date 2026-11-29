//! The `compilerOptions.paths` aliases each TypeScript or JavaScript file is resolved with, read as
//! the compiler reads them: the root `tsconfig.json` and its `extends` chain, and for a
//! solution-style root (`references` and no `paths` of its own) the referenced project whose
//! `files` or `include` cover the file.
//!
//! A child's `compilerOptions` win over its parent's key by key; `baseUrl`, `paths`, `files`,
//! `include` and `exclude` stay relative to the config that declares them, and `${configDir}`
//! names the folder of the config the chain started from. The reading is bounded: an `extends`
//! chain or a `references` nesting stops at [`MAX_CONFIG_DEPTH`], a scan looks at no more than
//! [`MAX_CONFIG_STEPS`] configs, a cycle ends where it closes, and nothing outside the root is
//! looked at. A census answers for configs named `tsconfig*.json` or `jsconfig*.json` only, and
//! for no `node_modules` package.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::rc::Rc;

use answer_format::collation::compare_text;
use confined_files::{is_credential_name, is_hidden_name};

use crate::config_json::Json;
use crate::path_facts::{relative_slash, resolve_below, PathFacts};
use crate::path_pattern::PathPattern;
use crate::script_resolution::is_absolute_specifier;

/// The longest `extends` chain, and the deepest `references` nesting, that is followed.
pub const MAX_CONFIG_DEPTH: usize = 8;
/// The most configs one scan looks for or reads, `package.json` files of an `extends` package
/// included.
pub const MAX_CONFIG_STEPS: usize = 256;

const CONFIG_DIR: &str = "${configDir}";
/// What TypeScript leaves out when a config names no `exclude`.
const DEFAULT_EXCLUDE: [&str; 3] = ["node_modules", "bower_components", "jspm_packages"];

/// Whether a file name is a TypeScript or JavaScript config: `tsconfig*.json` or
/// `jsconfig*.json`. A census carries the text of these, and of no other config name, so a scan
/// from a census reads only these.
pub fn is_script_config_name(name: &str) -> bool {
    (name.starts_with("tsconfig") || name.starts_with("jsconfig")) && name.ends_with(".json")
}

/// One `compilerOptions.paths` entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PathAlias {
    pattern: String,
    prefix: String,
    suffix: String,
    wildcard: bool,
    /// Each target with the folder it is relative to.
    targets: Vec<(PathBuf, String)>,
}

impl PathAlias {
    fn new(pattern: &str, targets: Vec<(PathBuf, String)>) -> Self {
        let star = pattern.find('*');
        Self {
            pattern: pattern.to_string(),
            prefix: star.map_or(pattern, |index| &pattern[..index]).to_string(),
            suffix: star.map_or("", |index| &pattern[index + 1..]).to_string(),
            wildcard: star.is_some(),
            targets,
        }
    }

    /// The paths `spec` maps to, in the order the targets are written, or `None` when the alias
    /// does not apply.
    pub fn candidates(&self, spec: &str) -> Option<Vec<PathBuf>> {
        let value = self.match_value(spec)?;
        Some(
            self.targets
                .iter()
                .map(|(base, target)| {
                    let mapped = match target.find('*') {
                        Some(star) => format!("{}{value}{}", &target[..star], &target[star + 1..]),
                        None => target.clone(),
                    };
                    resolve_below(base, &mapped)
                })
                .collect(),
        )
    }

    /// What the `*` stands for in `spec`, or `None` when the alias does not apply. An alias
    /// without a star applies to its own pattern only.
    fn match_value(&self, spec: &str) -> Option<String> {
        if !self.wildcard {
            return (spec == self.pattern).then(String::new);
        }
        let middle = spec
            .strip_prefix(self.prefix.as_str())?
            .strip_suffix(self.suffix.as_str())?;
        Some(middle.to_string())
    }
}

/// The alias sets of a repository and which one each file is resolved with.
#[derive(Debug, Default)]
pub struct TsconfigAliases {
    /// Each set longest prefix first. Set 0 is the root config's own, possibly empty.
    sets: Vec<Vec<PathAlias>>,
    /// The projects a solution-style root references, in the order it lists them.
    projects: Vec<Project>,
    /// The set of a file no referenced project covers.
    uncovered: usize,
}

#[derive(Debug)]
struct Project {
    scope: Scope,
    set: usize,
}

impl TsconfigAliases {
    /// The set `file` (a `/`-separated path below the root) is resolved with: the first
    /// referenced project that covers it, in the order the root lists them, as the language
    /// server picks one.
    pub fn set_for(&self, file: &str) -> usize {
        self.projects
            .iter()
            .find(|project| project.scope.covers(file))
            .map_or(self.uncovered, |project| project.set)
    }

    /// The aliases of set `set`, longest prefix first.
    pub fn aliases(&self, set: usize) -> &[PathAlias] {
        self.sets.get(set).map_or(&[], Vec::as_slice)
    }
}

/// The aliases of the repository at the root `facts` reads; none when it has no readable
/// `tsconfig.json`.
pub fn read_tsconfig_aliases(facts: &PathFacts<'_>) -> TsconfigAliases {
    let mut reader = ConfigReader::new(facts);
    let root_config = facts.root().join("tsconfig.json");
    let Some(root) = reader.resolve(&root_config, &mut Vec::new()) else {
        return TsconfigAliases::default();
    };
    let own = root.aliases();
    if !own.is_empty() || root.references.is_empty() {
        return TsconfigAliases {
            sets: vec![own],
            ..TsconfigAliases::default()
        };
    }
    let mut seen = HashSet::from([root_config]);
    let mut referenced = Vec::new();
    reader.collect_projects(&root, 1, &mut seen, &mut referenced);
    let mut aliases = TsconfigAliases {
        sets: vec![own],
        ..TsconfigAliases::default()
    };
    for (scope, set) in referenced {
        aliases.sets.push(set);
        aliases.projects.push(Project {
            scope,
            set: aliases.sets.len() - 1,
        });
    }
    // A file no project covers is one the compiler would check in an inferred project with no
    // `paths` at all. It is still most likely written against the repository's aliases (a
    // script beside the app, a config at the root), so it takes the first referenced project
    // that has some, and only without one the root's own.
    aliases.uncovered = aliases
        .projects
        .iter()
        .map(|project| project.set)
        .find(|set| !aliases.aliases(*set).is_empty())
        .unwrap_or(0);
    aliases
}

/// A text of a config and the folder of the config that wrote it.
#[derive(Debug, Clone)]
struct Declared<T> {
    value: T,
    folder: PathBuf,
}

/// The options this module reads, each from the nearest config of the chain that declares it.
#[derive(Debug, Clone, Default)]
struct Options {
    base_url: Option<Declared<String>>,
    paths: Option<Declared<Rc<Json>>>,
    files: Option<Declared<Vec<String>>>,
    include: Option<Declared<Vec<String>>>,
    exclude: Option<Declared<Vec<String>>>,
}

impl Options {
    fn declared_in(config: &Json, folder: &Path) -> Self {
        let options = config.get("compilerOptions");
        let option = |key: &str| options.and_then(|options| options.get(key));
        let texts = |key: &str| {
            config
                .get(key)
                .and_then(Json::as_list)
                .map(|items| Declared {
                    value: items
                        .iter()
                        .filter_map(|item| item.as_text().map(str::to_string))
                        .collect(),
                    folder: folder.to_path_buf(),
                })
        };
        Self {
            base_url: option("baseUrl")
                .and_then(Json::as_text)
                .filter(|text| text.trim() == *text)
                .map(|text| Declared {
                    value: text.to_string(),
                    folder: folder.to_path_buf(),
                }),
            paths: option("paths")
                .filter(|paths| paths.as_object().is_some())
                .map(|paths| Declared {
                    value: Rc::new(paths.clone()),
                    folder: folder.to_path_buf(),
                }),
            files: texts("files"),
            include: texts("include"),
            exclude: texts("exclude"),
        }
    }

    /// These options over `parent`'s: each key this config declares wins.
    fn over(self, parent: Self) -> Self {
        Self {
            base_url: self.base_url.or(parent.base_url),
            paths: self.paths.or(parent.paths),
            files: self.files.or(parent.files),
            include: self.include.or(parent.include),
            exclude: self.exclude.or(parent.exclude),
        }
    }
}

/// A config with its `extends` chain applied.
#[derive(Debug)]
struct Config {
    folder: PathBuf,
    options: Options,
    /// The configs its own `references` name; references are never inherited.
    references: Vec<PathBuf>,
}

impl Config {
    /// The aliases its `paths` declare, longest prefix first. A target is relative to `baseUrl`
    /// when one is set, else to the config that declares `paths`.
    fn aliases(&self) -> Vec<PathAlias> {
        let Some(paths) = &self.options.paths else {
            return Vec::new();
        };
        let Some(entries) = paths.value.as_object() else {
            return Vec::new();
        };
        let base = self.options.base_url.as_ref().map_or_else(
            || paths.folder.clone(),
            |base_url| self.place(&base_url.value, &base_url.folder),
        );
        let mut aliases: Vec<PathAlias> = entries
            .iter()
            .filter_map(|(pattern, targets)| {
                let targets = targets
                    .as_list()?
                    .iter()
                    .filter_map(Json::as_text)
                    .map(|target| match target.strip_prefix(CONFIG_DIR) {
                        Some(rest) => (self.folder.clone(), format!(".{rest}")),
                        None => (base.clone(), target.to_string()),
                    })
                    .collect();
                Some(PathAlias::new(pattern, targets))
            })
            .collect();
        aliases.sort_by(|left, right| {
            right
                .prefix
                .len()
                .cmp(&left.prefix.len())
                .then_with(|| compare_text(&left.pattern, &right.pattern))
        });
        aliases
    }

    /// `text`, written in the config in `folder`, as an absolute path.
    fn place(&self, text: &str, folder: &Path) -> PathBuf {
        match text.strip_prefix(CONFIG_DIR) {
            Some(rest) => resolve_below(&self.folder, &format!(".{rest}")),
            None => resolve_below(folder, text),
        }
    }

    /// The files it covers, as root-relative patterns. Without `files` and `include` it covers
    /// everything below its folder, as the compiler's default `**/*` does.
    fn scope(&self, root: &Path) -> Scope {
        let options = &self.options;
        let relative = |text: &str, folder: &Path| relative_slash(root, &self.place(text, folder));
        let files = options.files.as_ref().map_or_else(Vec::new, |files| {
            files
                .value
                .iter()
                .filter_map(|file| relative(file, &files.folder))
                .collect()
        });
        let include = match (&options.include, &options.files) {
            (Some(include), _) => include
                .value
                .iter()
                .filter_map(|pattern| {
                    let below = relative(pattern, &include.folder)?;
                    PathPattern::new(&implicit_glob(pattern, &below))
                })
                .collect(),
            (None, Some(_)) => Vec::new(),
            (None, None) => relative(".", &self.folder)
                .and_then(|below| PathPattern::new(&implicit_glob(".", &below)))
                .into_iter()
                .collect(),
        };
        let exclude = match &options.exclude {
            Some(exclude) => exclude
                .value
                .iter()
                .filter_map(|pattern| relative(pattern, &exclude.folder))
                .filter_map(|below| PathPattern::new(&below))
                .collect(),
            None => DEFAULT_EXCLUDE
                .iter()
                .filter_map(|name| relative(name, &self.folder))
                .filter_map(|below| PathPattern::new(&below))
                .collect(),
        };
        Scope {
            files,
            include,
            exclude,
        }
    }
}

/// An `include` entry whose last part has no `.`, `*` or `?` names a folder, and covers
/// everything below it.
fn implicit_glob(written: &str, below: &str) -> String {
    let last = written
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or("");
    if last.contains(['.', '*', '?']) && !matches!(last, "." | "..") {
        below.to_string()
    } else if below == "." {
        "**/*".to_string()
    } else {
        format!("{below}/**/*")
    }
}

/// The files a project covers: `files`, or `include` less `exclude`.
#[derive(Debug)]
struct Scope {
    files: Vec<String>,
    include: Vec<PathPattern>,
    exclude: Vec<PathPattern>,
}

impl Scope {
    fn covers(&self, file: &str) -> bool {
        if self.files.iter().any(|listed| listed == file) {
            return true;
        }
        self.include.iter().any(|pattern| pattern.matches(file))
            && !self.exclude.iter().any(|pattern| {
                pattern.matches(file) || folders_above(file).any(|folder| pattern.matches(folder))
            })
    }
}

/// `a/b/c.ts` gives `a`, then `a/b`.
fn folders_above(file: &str) -> impl Iterator<Item = &str> {
    file.match_indices('/')
        .map(move |(index, _)| &file[..index])
}

/// Reads configs below the root, each at most once, within the step budget.
struct ConfigReader<'facts, 'files> {
    facts: &'facts PathFacts<'files>,
    steps: usize,
    read: HashMap<PathBuf, Option<Rc<Json>>>,
}

impl<'facts, 'files> ConfigReader<'facts, 'files> {
    fn new(facts: &'facts PathFacts<'files>) -> Self {
        Self {
            facts,
            steps: 0,
            read: HashMap::new(),
        }
    }

    fn census(&self) -> bool {
        self.facts.files().answers_from_census()
    }

    /// Whether `path` may be looked at: below the root, and from a census only a config named as
    /// [`is_script_config_name`] says, in a folder the census shows (a read the census cannot
    /// answer fails the whole run).
    fn may_look_at(&self, path: &Path) -> bool {
        let Some(below) = self.facts.relative(path) else {
            return false;
        };
        !self.census()
            || (path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(is_script_config_name)
                && below
                    .split('/')
                    .all(|part| !is_hidden_name(part) && !is_credential_name(part)))
    }

    /// Spends one step; `false` once the budget is spent.
    fn step(&mut self) -> bool {
        if self.steps >= MAX_CONFIG_STEPS {
            return false;
        }
        self.steps += 1;
        true
    }

    fn is_file(&mut self, path: &Path) -> bool {
        self.may_look_at(path) && self.step() && self.facts.is_file(path)
    }

    fn is_directory(&mut self, path: &Path) -> bool {
        self.may_look_at(path) && self.step() && self.facts.is_directory(path)
    }

    /// The JSON object of the config file at `path`.
    fn json(&mut self, path: &Path) -> Option<Rc<Json>> {
        if let Some(known) = self.read.get(path) {
            return known.clone();
        }
        let json = (self.is_file(path))
            .then(|| self.facts.files().read_text(path).ok())
            .flatten()
            .and_then(|text| Json::parse_with_comments(&text))
            .filter(|json| json.as_object().is_some())
            .map(Rc::new);
        self.read.insert(path.to_path_buf(), json.clone());
        json
    }

    /// The config at `path` with its `extends` chain applied. `chain` holds the configs that
    /// extend it, so a config that extends itself again ends the chain there.
    fn resolve(&mut self, path: &Path, chain: &mut Vec<PathBuf>) -> Option<Config> {
        if chain.len() >= MAX_CONFIG_DEPTH || chain.iter().any(|seen| seen == path) {
            return None;
        }
        let json = self.json(path)?;
        let folder = path.parent()?.to_path_buf();
        chain.push(path.to_path_buf());
        let mut inherited = Options::default();
        for written in extends_entries(&json) {
            let Some(parent_path) = self.extends_target(written, &folder) else {
                continue;
            };
            if let Some(parent) = self.resolve(&parent_path, chain) {
                // A later entry of an `extends` list wins over an earlier one.
                inherited = parent.options.over(inherited);
            }
        }
        chain.pop();
        let references = json
            .get("references")
            .and_then(Json::as_list)
            .unwrap_or(&[])
            .iter()
            .filter_map(|reference| reference.get("path").and_then(Json::as_text))
            .map(|written| {
                let named = resolve_below(&folder, written);
                if written.ends_with(".json") {
                    named
                } else {
                    named.join("tsconfig.json")
                }
            })
            .collect();
        Some(Config {
            options: Options::declared_in(&json, &folder).over(inherited),
            folder,
            references,
        })
    }

    /// The file an `extends` entry of the config in `folder` names: a path (the name as written,
    /// then with `.json`), or a package found in a `node_modules` folder at or above `folder`.
    fn extends_target(&mut self, written: &str, folder: &Path) -> Option<PathBuf> {
        if written.is_empty() {
            return None;
        }
        if written.starts_with("./") || written.starts_with("../") || is_absolute_specifier(written)
        {
            let named = resolve_below(folder, written);
            return self.file_or_json(&named);
        }
        // A census carries no `node_modules` text, so a package is looked for on the disk only.
        if self.census() {
            return None;
        }
        let root = self.facts.root().to_path_buf();
        for above in folder
            .ancestors()
            .take_while(|above| above.starts_with(&root))
        {
            let package = resolve_below(above, &format!("node_modules/{written}"));
            if let Some(found) = self.file_or_json(&package) {
                return Some(found);
            }
            if !self.is_directory(&package) {
                continue;
            }
            // The package's own pointer, then its `tsconfig.json`. An `exports` map is not read:
            // a shared config package names its file in the specifier or in `tsconfig`.
            let pointer = self
                .json(&package.join("package.json"))
                .and_then(|manifest| manifest.get("tsconfig")?.as_text().map(str::to_string));
            if let Some(found) = pointer
                .and_then(|pointer| self.file_or_json(&resolve_below(&package, &pointer)))
                .or_else(|| self.file_or_json(&package.join("tsconfig.json")))
            {
                return Some(found);
            }
        }
        None
    }

    fn file_or_json(&mut self, named: &Path) -> Option<PathBuf> {
        if self.is_file(named) {
            return Some(named.to_path_buf());
        }
        let text = named.to_string_lossy();
        if text.ends_with(".json") {
            return None;
        }
        let with_json = PathBuf::from(format!("{text}.json"));
        self.is_file(&with_json).then_some(with_json)
    }

    /// The projects `config` references, depth first: a referenced config with references and
    /// no aliases of its own is itself a solution, and its references are read in its place.
    fn collect_projects(
        &mut self,
        config: &Config,
        depth: usize,
        seen: &mut HashSet<PathBuf>,
        found: &mut Vec<(Scope, Vec<PathAlias>)>,
    ) {
        if depth > MAX_CONFIG_DEPTH {
            return;
        }
        for reference in &config.references {
            if !seen.insert(reference.clone()) {
                continue;
            }
            let Some(project) = self.resolve(reference, &mut Vec::new()) else {
                continue;
            };
            let aliases = project.aliases();
            if aliases.is_empty() && !project.references.is_empty() {
                self.collect_projects(&project, depth + 1, seen, found);
            } else {
                found.push((project.scope(self.facts.root()), aliases));
            }
        }
    }
}

/// `extends` as a string or a list of strings, in the order written.
fn extends_entries(config: &Json) -> Vec<&str> {
    match config.get("extends") {
        Some(Json::Text(text)) => vec![text.as_str()],
        Some(Json::List(items)) => items.iter().filter_map(Json::as_text).collect(),
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::planted_tree::PlantedTree;

    fn read(tree: &PlantedTree) -> (TsconfigAliases, PathBuf) {
        let source = tree.source();
        let facts = PathFacts::new(&source);
        (read_tsconfig_aliases(&facts), tree.root().to_path_buf())
    }

    /// The first path `spec` maps to for `file`, below the root.
    fn mapped(aliases: &TsconfigAliases, root: &Path, file: &str, spec: &str) -> Option<String> {
        let set = aliases.set_for(file);
        aliases
            .aliases(set)
            .iter()
            .find_map(|alias| alias.candidates(spec))
            .and_then(|candidates| candidates.into_iter().next())
            .and_then(|path| relative_slash(root, &path))
    }

    #[test]
    fn a_solution_root_resolves_each_file_with_the_referenced_project_that_covers_it() {
        let tree = PlantedTree::new(&[
            (
                "tsconfig.json",
                r#"{ "files": [], "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tools" }] }"#,
            ),
            (
                "tsconfig.app.json",
                r#"{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } }, "include": ["src"], "exclude": ["src/**/*.test.ts"] }"#,
            ),
            (
                "tools/tsconfig.json",
                r#"{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["lib/*"] } } }"#,
            ),
        ]);
        let (aliases, root) = read(&tree);
        assert_eq!(
            mapped(&aliases, &root, "src/a.ts", "@/b").as_deref(),
            Some("src/b")
        );
        assert_eq!(
            mapped(&aliases, &root, "tools/x.ts", "@/b").as_deref(),
            Some("tools/lib/b")
        );
        // Excluded from the app and covered by no other project: the first project with paths.
        assert_eq!(
            mapped(&aliases, &root, "src/a.test.ts", "@/b").as_deref(),
            Some("src/b")
        );
    }

    #[test]
    fn an_extends_chain_of_two_merges_child_over_parent_relative_to_each_declaring_config() {
        let tree = PlantedTree::new(&[
            ("tsconfig.json", r#"{ "extends": "./configs/app" }"#),
            (
                "configs/app.json",
                r#"{ "extends": "./base.json", "compilerOptions": { "baseUrl": "../web" } }"#,
            ),
            (
                "configs/base.json",
                r#"{ "compilerOptions": { "baseUrl": ".", "paths": { "~/*": ["src/*"], "${configDir}-root": ["${configDir}/main"] } } }"#,
            ),
        ]);
        let (aliases, root) = read(&tree);
        // `paths` from the base, `baseUrl` from the child, relative to the child's folder.
        assert_eq!(
            mapped(&aliases, &root, "web/a.ts", "~/b").as_deref(),
            Some("web/src/b")
        );
        // `${configDir}` is the folder of the config the chain started from.
        assert_eq!(
            mapped(&aliases, &root, "web/a.ts", "${configDir}-root").as_deref(),
            Some("main")
        );
    }

    #[test]
    fn an_extends_cycle_ends_where_it_closes_and_keeps_what_was_read() {
        let tree = PlantedTree::new(&[
            ("tsconfig.json", r#"{ "extends": "./a.json" }"#),
            (
                "a.json",
                r#"{ "extends": "./b.json", "compilerOptions": { "paths": { "@/*": ["src/*"] } } }"#,
            ),
            (
                "b.json",
                r#"{ "extends": ["./a.json", "./tsconfig.json"] }"#,
            ),
        ]);
        let (aliases, root) = read(&tree);
        assert_eq!(
            mapped(&aliases, &root, "src/a.ts", "@/x").as_deref(),
            Some("src/x")
        );
    }

    #[test]
    fn an_extends_chain_longer_than_the_depth_cap_stops_at_the_cap() {
        let mut files: Vec<(String, String)> = (0..20)
            .map(|index| {
                (
                    format!("c{index}.json"),
                    format!(r#"{{ "extends": "./c{}.json" }}"#, index + 1),
                )
            })
            .collect();
        files.push((
            "c20.json".into(),
            r#"{ "compilerOptions": { "paths": { "@/*": ["deep/*"] } } }"#.into(),
        ));
        files.push((
            "tsconfig.json".into(),
            r#"{ "extends": "./c0.json" }"#.into(),
        ));
        let planted: Vec<(&str, &str)> = files
            .iter()
            .map(|(name, text)| (name.as_str(), text.as_str()))
            .collect();
        let (aliases, _) = read(&PlantedTree::new(&planted));
        assert!(aliases.aliases(aliases.set_for("a.ts")).is_empty());
    }

    #[test]
    fn an_extends_that_leaves_the_root_is_not_followed() {
        let tree = PlantedTree::new(&[
            (
                "repo/tsconfig.json",
                r#"{ "extends": "../outside/base.json" }"#,
            ),
            (
                "outside/base.json",
                r#"{ "compilerOptions": { "paths": { "@/*": ["src/*"] } } }"#,
            ),
        ]);
        let repo = tree.root().join("repo");
        let roots = confined_files::ScanRoots::new(repo.clone(), repo.clone()).expect("roots");
        let source = confined_files::DiskSource::new(
            &roots.allow(&repo, "rootPath").expect("allowed"),
            1 << 20,
        );
        let facts = PathFacts::new(&source);
        let aliases = read_tsconfig_aliases(&facts);
        assert!(aliases.aliases(aliases.set_for("src/a.ts")).is_empty());
    }

    #[test]
    fn a_package_specifier_extends_is_found_in_node_modules_above_the_config() {
        let tree = PlantedTree::new(&[
            (
                "tsconfig.json",
                r#"{ "references": [{ "path": "app" }, { "path": "tools" }] }"#,
            ),
            (
                "app/tsconfig.json",
                r#"{ "extends": "@acme/tsconfig/web" }"#,
            ),
            (
                "node_modules/@acme/tsconfig/web.json",
                r#"{ "compilerOptions": { "paths": { "~/*": ["${configDir}/src/*"] } } }"#,
            ),
            ("tools/tsconfig.json", r#"{ "extends": "shared-config" }"#),
            (
                "node_modules/shared-config/package.json",
                r#"{ "tsconfig": "./strict.json" }"#,
            ),
            (
                "node_modules/shared-config/strict.json",
                r#"{ "compilerOptions": { "paths": { "~/*": ["./lib/*"] } } }"#,
            ),
        ]);
        let (aliases, root) = read(&tree);
        // A subpath with `.json` added, and `${configDir}` naming the extending config's folder.
        assert_eq!(
            mapped(&aliases, &root, "app/main.ts", "~/x").as_deref(),
            Some("app/src/x")
        );
        // A bare package through its `tsconfig` pointer; `paths` stay relative to the package
        // config that declares them.
        assert_eq!(
            mapped(&aliases, &root, "tools/run.ts", "~/y").as_deref(),
            Some("node_modules/shared-config/lib/y")
        );
    }

    #[test]
    fn a_wildcard_alias_does_not_match_a_specifier_shorter_than_its_prefix_and_suffix() {
        let alias = PathAlias::new("a*a", Vec::new());
        assert_eq!(alias.match_value("a"), None);
        assert_eq!(alias.match_value("aba").as_deref(), Some("b"));
    }
}
