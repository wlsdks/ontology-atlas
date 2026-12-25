//! Where a Rust module path leads: the file of this repository that holds `crate::a::b`,
//! `self::`, `super::`, the package's own crate name, or a bare first segment that is a module
//! next to the source root. A path that is none of these names another crate. `crate::` starts at
//! the source folder of the nearest package above the file, so each member of a Cargo workspace is
//! read from its own.
//!
//! Resolution is by file layout (`a.rs` or `a/mod.rs`), never by compiling: macro expansion,
//! `cfg` evaluation and symbol resolution are not inferred.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use crate::import_edges::{Findings, ImportKind, ImportUsage, UnresolvedReason};
use crate::path_facts::{PathFacts, relative_slash, resolve_below};
use crate::rust_dependencies::{RustDependencies, RustDependency, UsePath};
use crate::source_walk::IgnoredNames;

const MANIFEST_MAX_BYTES: usize = 256 * 1024;

/// Crates the compiler ships; importing one is not a dependency worth listing.
const BUILTIN_CRATE_ROOTS: [&str; 5] = ["alloc", "core", "proc_macro", "std", "test"];

/// The Cargo package a file belongs to.
#[derive(Debug, Clone, PartialEq, Eq)]
struct CargoPackage {
    folder: PathBuf,
    /// Its crate as code spells it (a `-` is `_`), so `use my_crate::x` inside it is local; `None`
    /// when its manifest does not say it in a form this reader follows.
    crate_name: Option<String>,
}

/// The package the manifest in `folder` declares; `None` without a manifest, and for one that only
/// lists the members of a workspace.
fn package_in(facts: &PathFacts<'_>, folder: &Path) -> Option<CargoPackage> {
    let path = folder.join("Cargo.toml");
    if !facts.is_own_file(&path) {
        return None;
    }
    let unnamed = CargoPackage {
        folder: folder.to_path_buf(),
        crate_name: None,
    };
    let Ok(text) = facts.files().read_text(&path) else {
        return Some(unnamed);
    };
    if text.len() > MANIFEST_MAX_BYTES {
        return Some(unnamed);
    }
    let mut table = "";
    let mut has_package = false;
    let (mut package_name, mut library_name) = (None, None);
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(name) = table_name(trimmed) {
            table = name;
            has_package |= table == "package";
            continue;
        }
        let name = match table {
            "package" => &mut package_name,
            "lib" => &mut library_name,
            _ => continue,
        };
        if name.is_none() {
            *name = string_assignment(trimmed, "name").filter(|name| {
                !name.is_empty()
                    && name.chars().all(|character| {
                        character.is_ascii_alphanumeric() || matches!(character, '_' | '-')
                    })
            });
        }
    }
    has_package.then(|| CargoPackage {
        crate_name: library_name
            .or(package_name)
            .map(|name| name.replace('-', "_")),
        ..unnamed
    })
}

fn table_name(line: &str) -> Option<&str> {
    let rest = line.strip_prefix('[')?;
    let close = rest.find(']')?;
    let after = rest[close + 1..].trim();
    (close > 0 && (after.is_empty() || after.starts_with('#'))).then(|| &rest[..close])
}

fn string_assignment<'line>(line: &'line str, key: &str) -> Option<&'line str> {
    let rest = line
        .strip_prefix(key)?
        .trim_start()
        .strip_prefix('=')?
        .trim_start();
    let rest = rest.strip_prefix('"')?;
    let close = rest.find('"')?;
    let after = rest[close + 1..].trim();
    (after.is_empty() || after.starts_with('#')).then(|| &rest[..close])
}

pub struct RustResolver<'facts, 'files> {
    facts: &'facts PathFacts<'files>,
    /// The nearest package at or above each folder asked about.
    packages: RefCell<HashMap<PathBuf, Option<Rc<CargoPackage>>>>,
}

enum UsePlacement {
    Local(PathBuf),
    External(String),
    Unresolved(UnresolvedReason),
}

impl<'facts, 'files> RustResolver<'facts, 'files> {
    pub fn new(facts: &'facts PathFacts<'files>) -> Self {
        Self {
            facts,
            packages: RefCell::default(),
        }
    }

    pub fn place(
        &self,
        findings: &mut Findings,
        ignore: &IgnoredNames,
        file: &Path,
        from: &str,
        dependencies: &RustDependencies,
    ) {
        if dependencies.limit_reached {
            findings.could_not_place(
                from,
                "<rust-statement-limit>",
                UnresolvedReason::UnsupportedStaticForm,
            );
        }
        for dependency in &dependencies.found {
            match dependency {
                RustDependency::Module {
                    name,
                    path_attribute,
                    statement,
                    conditional,
                } => {
                    if *conditional {
                        findings.could_not_place(
                            from,
                            statement,
                            UnresolvedReason::UnsupportedStaticForm,
                        );
                        continue;
                    }
                    let target = match path_attribute {
                        Some(literal) => self.literal_path(file, literal),
                        None => self.module_declaration(file, name),
                    };
                    self.edge_or_missing(findings, ignore, from, target, statement);
                }
                RustDependency::Include { literal, statement } => match literal {
                    None => findings.could_not_place(
                        from,
                        statement,
                        UnresolvedReason::UnsupportedStaticForm,
                    ),
                    Some(literal) => {
                        let target = self.literal_path(file, literal);
                        self.edge_or_missing(findings, ignore, from, target, statement);
                    }
                },
                RustDependency::Use { paths, statement } => {
                    if paths.is_empty() {
                        findings.could_not_place(
                            from,
                            statement,
                            UnresolvedReason::UnsupportedStaticForm,
                        );
                        continue;
                    }
                    let mut external_seen: Vec<String> = Vec::new();
                    for path in paths {
                        let (spec, placement) = match path {
                            UsePath::Unsupported(text) => (
                                text.clone(),
                                UsePlacement::Unresolved(UnresolvedReason::UnsupportedStaticForm),
                            ),
                            UsePath::Segments(segments) => {
                                (segments.join("::"), self.use_path(file, segments))
                            }
                        };
                        match placement {
                            UsePlacement::Local(target) => {
                                self.edge(findings, ignore, from, &target);
                            }
                            UsePlacement::External(name) => {
                                if !BUILTIN_CRATE_ROOTS.contains(&name.as_str())
                                    && !external_seen.contains(&name)
                                {
                                    findings.leads_outside(from, &name);
                                    external_seen.push(name);
                                }
                            }
                            UsePlacement::Unresolved(reason) => {
                                findings.could_not_place(from, &spec, reason);
                            }
                        }
                    }
                }
            }
        }
    }

    fn edge_or_missing(
        &self,
        findings: &mut Findings,
        ignore: &IgnoredNames,
        from: &str,
        target: Option<PathBuf>,
        statement: &str,
    ) {
        match target {
            Some(target) => self.edge(findings, ignore, from, &target),
            None => findings.could_not_place(from, statement, UnresolvedReason::RelativeNotFound),
        }
    }

    fn edge(&self, findings: &mut Findings, ignore: &IgnoredNames, from: &str, target: &Path) {
        let Some(to) = self.facts.relative(target) else {
            return;
        };
        if from == to || ignore.hides(&to) {
            return;
        }
        findings.edge(from, &to, ImportKind::Static, ImportUsage::Value);
    }

    fn use_path(&self, file: &Path, segments: &[String]) -> UsePlacement {
        let valid = |segment: &String| {
            segment == "*"
                || segment.chars().enumerate().all(|(index, character)| {
                    character == '_'
                        || character.is_ascii_alphabetic()
                        || (index > 0 && character.is_ascii_digit())
                }) && !segment.is_empty()
        };
        let Some(prefix) = segments.first() else {
            return UsePlacement::Unresolved(UnresolvedReason::UnsupportedStaticForm);
        };
        if !segments.iter().all(valid) {
            return UsePlacement::Unresolved(UnresolvedReason::UnsupportedStaticForm);
        }
        let package = self.package_of(file);
        let source_root = self.source_root(package.as_deref(), file);
        let crate_root = self.crate_root_file(&source_root, file);
        let found = |target: Option<PathBuf>| match target {
            Some(target) => UsePlacement::Local(target),
            None => UsePlacement::Unresolved(UnresolvedReason::AliasNotFound),
        };
        match prefix.as_str() {
            "crate" => found(self.module_segments(
                &source_root,
                segments.get(1..).unwrap_or_default(),
                Some(&crate_root),
            )),
            "self" => found(self.module_segments(
                &self.child_module_directory(file),
                segments.get(1..).unwrap_or_default(),
                Some(file),
            )),
            "super" => {
                let levels = segments
                    .iter()
                    .take_while(|segment| *segment == "super")
                    .count();
                let Some(parent) = self.ancestor_module_file(file, levels) else {
                    return UsePlacement::Unresolved(UnresolvedReason::AliasNotFound);
                };
                found(self.module_segments(
                    &self.child_module_directory(&parent),
                    segments.get(levels..).unwrap_or_default(),
                    Some(&parent),
                ))
            }
            _ if let Some(package) = &package
                && package.crate_name.as_ref() == Some(prefix) =>
            {
                let library = package.folder.join("src");
                found(self.module_segments(
                    &library,
                    segments.get(1..).unwrap_or_default(),
                    Some(&self.crate_root_file(&library, file)),
                ))
            }
            _ => match self.module_segments(&source_root, segments, None) {
                Some(target) => UsePlacement::Local(target),
                None => UsePlacement::External(prefix.clone()),
            },
        }
    }

    fn module_declaration(&self, file: &Path, name: &str) -> Option<PathBuf> {
        let base = self.child_module_directory(file);
        self.first_file(&[
            resolve_below(&base, &format!("{name}.rs")),
            resolve_below(&base, &format!("{name}/mod.rs")),
        ])
    }

    fn module_segments(
        &self,
        base: &Path,
        segments: &[String],
        fallback: Option<&Path>,
    ) -> Option<PathBuf> {
        let clean: Vec<&String> = segments
            .iter()
            .filter(|segment| segment.as_str() != "*" && segment.as_str() != "self")
            .collect();
        for length in (1..=clean.len()).rev() {
            let joined = clean
                .iter()
                .take(length)
                .map(|segment| segment.as_str())
                .collect::<Vec<_>>()
                .join("/");
            let path = resolve_below(base, &joined);
            if let Some(target) = self.first_file(&[
                resolve_below(base, &format!("{joined}.rs")),
                resolve_below(&path, "mod.rs"),
            ]) {
                return Some(target);
            }
        }
        match fallback {
            Some(fallback) if clean.len() <= 1 && self.facts.is_own_file(fallback) => {
                Some(fallback.to_path_buf())
            }
            _ => None,
        }
    }

    /// The folder a file's child modules live in: its own for `mod.rs` and for the file a crate
    /// starts at, else a folder named like the file.
    fn child_module_directory(&self, file: &Path) -> PathBuf {
        let parent = file.parent().unwrap_or(file);
        let is_folder_module = file.file_name().is_some_and(|name| name == "mod.rs");
        if is_folder_module || self.is_crate_root(file) {
            parent.to_path_buf()
        } else {
            file.with_extension("")
        }
    }

    /// Whether a crate starts at `file`: a library or program, or one of the files Cargo builds as
    /// a crate of its own.
    fn is_crate_root(&self, file: &Path) -> bool {
        let package = self.package_of(file);
        let home = package
            .as_ref()
            .map_or_else(|| self.facts.root(), |package| &package.folder);
        let below = relative_slash(home, file).unwrap_or_default();
        matches!(
            below.split('/').collect::<Vec<_>>().as_slice(),
            [.., "lib.rs" | "main.rs"]
                | ["build.rs"]
                | ["tests" | "examples" | "benches", _]
                | ["src", "bin", _]
        )
    }

    fn package_of(&self, file: &Path) -> Option<Rc<CargoPackage>> {
        let mut passed: Vec<&Path> = Vec::new();
        let mut found = None;
        let folders = file.ancestors().skip(1);
        for folder in folders.take_while(|folder| folder.starts_with(self.facts.root())) {
            if let Some(known) = self.packages.borrow().get(folder) {
                found.clone_from(known);
                break;
            }
            passed.push(folder);
            found = package_in(self.facts, folder).map(Rc::new);
            if found.is_some() {
                break;
            }
        }
        let mut packages = self.packages.borrow_mut();
        packages.extend(
            passed
                .into_iter()
                .map(|folder| (folder.to_path_buf(), found.clone())),
        );
        found
    }

    /// Where `crate::` starts for `file`: its package's `src`, or its own folder for a test, an
    /// example or a build script, each of which is a crate of its own.
    fn source_root(&self, package: Option<&CargoPackage>, file: &Path) -> PathBuf {
        let root = self.facts.root();
        let sources = package.map_or(root, |package| &package.folder).join("src");
        if file.starts_with(&sources) {
            sources
        } else {
            file.parent().unwrap_or(root).to_path_buf()
        }
    }

    fn crate_root_file(&self, source_root: &Path, file: &Path) -> PathBuf {
        for name in ["lib.rs", "main.rs"] {
            let candidate = source_root.join(name);
            if self.facts.kind(&candidate).is_some() {
                return candidate;
            }
        }
        file.to_path_buf()
    }

    /// The file of the module `levels` above the one `file` holds, as either layout writes it:
    /// `a.rs` beside the folder `a`, or `a/mod.rs` in it.
    fn ancestor_module_file(&self, file: &Path, levels: usize) -> Option<PathBuf> {
        let mut current = file.to_path_buf();
        for _ in 0..levels {
            if self.is_crate_root(&current) {
                return None;
            }
            let folder = current.parent()?;
            let parent_folder = if current.file_name()? == "mod.rs" {
                folder.parent()?
            } else {
                folder
            };
            current = self.first_file(&[
                with_suffix(parent_folder, ".rs"),
                parent_folder.join("mod.rs"),
                parent_folder.join("lib.rs"),
                parent_folder.join("main.rs"),
            ])?;
        }
        Some(current)
    }

    /// A literal `#[path]` or `include!` argument, taken relative to the file's folder; an
    /// absolute path or one with a NUL is not followed.
    fn literal_path(&self, file: &Path, literal: &str) -> Option<PathBuf> {
        if literal.is_empty() || literal.contains('\0') || is_absolute_literal(literal) {
            return None;
        }
        let candidate = resolve_below(file.parent().unwrap_or_else(|| self.facts.root()), literal);
        self.facts.is_own_file(&candidate).then_some(candidate)
    }

    fn first_file(&self, candidates: &[PathBuf]) -> Option<PathBuf> {
        candidates
            .iter()
            .find(|candidate| self.facts.is_own_file(candidate))
            .cloned()
    }
}

fn is_absolute_literal(literal: &str) -> bool {
    literal.starts_with('/')
        || literal.starts_with('\\')
        || Path::new(literal).is_absolute()
        || matches!(
            literal.as_bytes(),
            [drive, b':', b'/' | b'\\', ..] if drive.is_ascii_alphabetic()
        )
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut text = path.as_os_str().to_os_string();
    text.push(suffix);
    PathBuf::from(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bounded_parse::{ParseLimits, parse_bounded};
    use crate::planted_tree::PlantedTree;
    use crate::rust_dependencies::read_rust_dependencies;
    use crate::source_language::SourceLanguage;

    fn scan(files: &[(&str, &str)], from: &str, cargo: Option<&str>) -> Findings {
        let mut planted = files.to_vec();
        planted.extend(cargo.map(|manifest| ("Cargo.toml", manifest)));
        let tree = PlantedTree::new(&planted);
        let root = tree.root().to_path_buf();
        let source = tree.source();
        let facts = PathFacts::new(&source);
        let resolver = RustResolver::new(&facts);
        let text = files
            .iter()
            .find(|(name, _)| *name == from)
            .map(|(_, text)| *text)
            .expect("source");
        let parsed = parse_bounded(
            SourceLanguage::Rust,
            text,
            ParseLimits::for_imports(256 * 1024),
        )
        .expect("parses");
        let mut findings = Findings::default();
        resolver.place(
            &mut findings,
            &IgnoredNames::defaults(),
            &root.join(from),
            from,
            &read_rust_dependencies(&parsed).expect("in time"),
        );
        findings
    }

    #[test]
    fn crate_self_super_the_package_name_and_a_sibling_module_resolve_by_file_layout() {
        let files = [
            (
                "src/lib.rs",
                "mod a;\nuse crate::a::item;\nuse my_pkg::a;\nuse serde::Serialize;\nuse std::fs;\n",
            ),
            ("src/a.rs", "pub mod b;\nuse super::a;\nuse self::b::x;\n"),
            ("src/a/b.rs", ""),
        ];
        let lib = scan(&files, "src/lib.rs", Some("[package]\nname = \"my-pkg\"\n"));
        let edges: Vec<_> = lib.edges.iter().map(|edge| edge.to.as_str()).collect();
        assert_eq!(edges, ["src/a.rs", "src/a.rs", "src/a.rs"]);
        assert_eq!(
            lib.external
                .iter()
                .map(|e| e.spec.as_str())
                .collect::<Vec<_>>(),
            ["serde"]
        );
        let inner = scan(&files, "src/a.rs", None);
        let targets: Vec<_> = inner.edges.iter().map(|edge| edge.to.as_str()).collect();
        assert_eq!(
            targets,
            ["src/a/b.rs", "src/a/b.rs"],
            "`super::a` is the file itself, not an edge"
        );
    }

    #[test]
    fn a_missing_module_and_a_conditional_one_are_reported_not_guessed() {
        let files = [(
            "src/lib.rs",
            "mod gone;\n#[cfg(test)] mod tests;\nuse crate::nope::x;\n",
        )];
        let lib = scan(&files, "src/lib.rs", None);
        let reasons: Vec<_> = lib.unresolved.iter().map(|row| row.reason).collect();
        assert_eq!(
            reasons,
            [
                UnresolvedReason::RelativeNotFound,
                UnresolvedReason::UnsupportedStaticForm,
                UnresolvedReason::AliasNotFound,
            ]
        );
        assert!(lib.edges.is_empty());
    }

    #[test]
    fn each_member_of_a_workspace_is_read_from_its_own_source_folder() {
        let member = "[package]\nname = \"my-foo\"\n[lib]\nname = \"foo\"\n";
        let files = [
            ("crates/foo/Cargo.toml", member),
            ("crates/foo/src/lib.rs", ""),
            ("crates/foo/src/x.rs", ""),
            ("crates/foo/src/a.rs", "pub mod b;\n"),
            ("crates/foo/src/a/x.rs", ""),
            (
                "crates/foo/src/a/b.rs",
                "use crate::x::Thing;\nuse super::Other;\nuse foo::x::Thing;\n",
            ),
            (
                "crates/foo/tests/x.rs",
                "mod support;\nuse foo::x::Thing;\nuse support::plant;\n",
            ),
            ("crates/foo/tests/support/mod.rs", ""),
        ];
        let targets = |from: &str| -> Vec<String> {
            let found = scan(
                &files,
                from,
                Some("[workspace]\nmembers = [\"crates/*\"]\n"),
            );
            found.edges.into_iter().map(|edge| edge.to).collect()
        };
        assert_eq!(
            targets("crates/foo/src/a/b.rs"),
            [
                "crates/foo/src/x.rs",
                "crates/foo/src/a.rs",
                "crates/foo/src/x.rs"
            ]
        );
        assert_eq!(
            targets("crates/foo/tests/x.rs"),
            [
                "crates/foo/tests/support/mod.rs",
                "crates/foo/src/x.rs",
                "crates/foo/tests/support/mod.rs"
            ]
        );
    }
}
