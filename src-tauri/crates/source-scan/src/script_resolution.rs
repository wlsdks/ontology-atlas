//! Where a TypeScript or JavaScript specifier leads: a file of the repository, a package that
//! lives outside it, or nowhere.
//!
//! Relative specifiers are tried against the extensions TypeScript tries (and a `.js` specifier
//! finds the `.ts` source beside it, as NodeNext writes them); the repository's declared workspace
//! packages, the `paths` and the `baseUrl` of the config that covers the importing file
//! ([`crate::tsconfig_aliases`]) and the `@/` convention come next; anything else is a package. Each distinct specifier is
//! resolved once per scan and alias set.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use crate::config_json::Json;
use crate::import_edges::{Findings, UnresolvedReason};
use crate::path_facts::{PathFacts, resolve_below};
use crate::script_imports::ScriptImport;
use crate::source_walk::IgnoredNames;
use crate::tsconfig_aliases::TsconfigAliases;
use crate::workspace_packages::WorkspacePackage;

/// A declaration file comes last: the code beside it says more.
const RESOLVE_EXTENSIONS: [&str; 9] = [
    ".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", ".cjs", ".cts", ".d.ts",
];

/// The place a specifier leads.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Placement {
    /// A file of the repository.
    File(PathBuf),
    /// Not this kind of specifier.
    NotMine,
    /// Named a local place that holds nothing, or one the root will not show.
    Missing,
    /// A package that is not in the repository.
    Package,
}

pub struct ScriptResolver<'facts, 'files> {
    facts: &'facts PathFacts<'files>,
    aliases: TsconfigAliases<'facts, 'files>,
    workspace: Vec<WorkspacePackage>,
    relative: RefCell<HashMap<(PathBuf, String), Option<PathBuf>>>,
    /// The alias set of each importing file.
    alias_sets: RefCell<HashMap<String, usize>>,
    /// What a specifier leads to under each alias set.
    named: RefCell<HashMap<(usize, String), Placement>>,
    /// The `package.json` of each package asked about.
    manifests: RefCell<HashMap<PathBuf, Option<Rc<Json>>>>,
}

impl<'facts, 'files> ScriptResolver<'facts, 'files> {
    pub fn new(facts: &'facts PathFacts<'files>, workspace: Vec<WorkspacePackage>) -> Self {
        Self {
            facts,
            aliases: TsconfigAliases::new(facts),
            workspace,
            relative: RefCell::default(),
            alias_sets: RefCell::default(),
            named: RefCell::default(),
            manifests: RefCell::default(),
        }
    }

    /// Records what `import` of `file` leads to in `findings`. An edge into a folder the scan
    /// ignores is dropped without a word.
    pub fn place(
        &self,
        findings: &mut Findings,
        ignore: &IgnoredNames,
        file: &Path,
        from: &str,
        import: &ScriptImport,
    ) {
        let spec = import.specifier.as_str();
        if spec.is_empty() {
            findings.could_not_place(from, spec, UnresolvedReason::Empty);
            return;
        }
        if spec.starts_with('.') || is_absolute_specifier(spec) {
            let directory = file.parent().unwrap_or_else(|| self.facts.root());
            match self.relative_target(spec, directory) {
                Some(target) => self.edge(findings, ignore, from, &target, import),
                None => findings.could_not_place(from, spec, UnresolvedReason::RelativeNotFound),
            }
            return;
        }
        let placement = self.named_placement(self.alias_set_of(from), spec);
        match placement {
            Placement::File(target) => self.edge(findings, ignore, from, &target, import),
            Placement::Missing => {
                findings.could_not_place(from, spec, UnresolvedReason::AliasNotFound);
            }
            Placement::Package | Placement::NotMine => findings.leads_outside(from, spec),
        }
    }

    fn edge(
        &self,
        findings: &mut Findings,
        ignore: &IgnoredNames,
        from: &str,
        target: &Path,
        import: &ScriptImport,
    ) {
        let Some(to) = self.facts.relative(target) else {
            return;
        };
        if ignore.hides(&to) {
            return;
        }
        findings.edge(from, &to, import.kind, import.usage);
    }

    fn relative_target(&self, spec: &str, directory: &Path) -> Option<PathBuf> {
        let key = (directory.to_path_buf(), spec.to_string());
        if let Some(known) = self.relative.borrow().get(&key) {
            return known.clone();
        }
        let found = resolve_candidate(self.facts, &resolve_below(directory, spec));
        self.relative.borrow_mut().insert(key, found.clone());
        found
    }

    fn alias_set_of(&self, from: &str) -> usize {
        if let Some(known) = self.alias_sets.borrow().get(from) {
            return *known;
        }
        let set = self.aliases.set_for(from);
        self.alias_sets.borrow_mut().insert(from.to_string(), set);
        set
    }

    fn named_placement(&self, set: usize, spec: &str) -> Placement {
        let key = (set, spec.to_string());
        if let Some(known) = self.named.borrow().get(&key) {
            return known.clone();
        }
        let placement = match self.workspace_placement(spec) {
            Placement::NotMine => self.alias_placement(set, spec),
            decided => decided,
        };
        self.named.borrow_mut().insert(key, placement.clone());
        placement
    }

    /// The workspace package that owns `spec`: the longest name that is the spec or a folder of
    /// it. Its entry points are the manifest's, then the usual source folders.
    fn workspace_placement(&self, spec: &str) -> Placement {
        let owner = self
            .workspace
            .iter()
            .filter_map(|package| {
                let name = package.name.as_deref().filter(|name| !name.is_empty())?;
                (spec == name
                    || spec
                        .strip_prefix(name)
                        .is_some_and(|rest| rest.starts_with('/')))
                .then_some((package, name))
            })
            .min_by(|left, right| {
                right.1.len().cmp(&left.1.len()).then_with(|| {
                    answer_format::collation::compare_text(&left.0.path, &right.0.path)
                })
            });
        let Some((package, name)) = owner else {
            return Placement::NotMine;
        };
        let root = self.facts.root();
        let package_root = if package.path == "." {
            root.to_path_buf()
        } else {
            resolve_below(root, &package.path)
        };
        if self.facts.kind(&package_root).is_none() {
            return Placement::Missing;
        }
        let subpath = spec[name.len()..].trim_start_matches('/');
        let candidates = if subpath.is_empty() {
            self.entry_candidates(&package_root, "")
        } else {
            let mut found = self.entry_candidates(&package_root, subpath);
            for folder in ["", "src", "source", "lib"] {
                found.push(resolve_below(&package_root, &join_name(folder, subpath)));
            }
            found
        };
        let mut denied = false;
        for candidate in candidates {
            let Some(resolved) = resolve_candidate(self.facts, &candidate) else {
                continue;
            };
            if resolved.starts_with(&package_root) {
                return Placement::File(resolved);
            }
            denied = true;
        }
        if denied {
            Placement::Missing
        } else {
            Placement::Package
        }
    }

    fn manifest_of(&self, package_root: &Path) -> Option<Rc<Json>> {
        let mut manifests = self.manifests.borrow_mut();
        if let Some(known) = manifests.get(package_root) {
            return known.clone();
        }
        let text = self
            .facts
            .files()
            .read_text(&package_root.join("package.json"));
        let manifest = text.ok().and_then(|text| Json::parse(&text)).map(Rc::new);
        manifests.insert(package_root.to_path_buf(), manifest.clone());
        manifest
    }

    fn entry_candidates(&self, package_root: &Path, subpath: &str) -> Vec<PathBuf> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Some(manifest) = self.manifest_of(package_root) {
            if subpath.is_empty() {
                for field in ["source", "module", "main", "types"] {
                    if let Some(entry) = manifest.get(field).and_then(Json::as_text) {
                        candidates.push(resolve_below(package_root, entry));
                    }
                }
            }
            for entry in export_entries(manifest.get("exports"), subpath) {
                candidates.push(resolve_below(package_root, &entry));
            }
        }
        if subpath.is_empty() {
            for folder in ["src", "source", "lib", ""] {
                candidates.push(resolve_below(package_root, &join_name(folder, "index")));
            }
        }
        let mut seen = std::collections::HashSet::new();
        candidates.retain(|candidate| seen.insert(candidate.clone()));
        candidates
    }

    /// The `paths` of alias set `set` (the first alias that matches decides), its `baseUrl`, then
    /// the `@/` convention. A specifier that only an alias for everything matched may still be a
    /// package.
    fn alias_placement(&self, set: usize, spec: &str) -> Placement {
        let set = self.aliases.set(set);
        let alias = set.alias_for(spec);
        let mapped = alias
            .iter()
            .flat_map(|(_, candidates)| candidates.iter().cloned());
        if let Some(found) = mapped
            .chain(set.below_base_url(spec))
            .find_map(|base| resolve_candidate(self.facts, &base))
        {
            return Placement::File(found);
        }
        if alias.is_some_and(|(alias, _)| !alias.is_catch_all()) {
            return Placement::Missing;
        }
        let Some(sub_path) = spec.strip_prefix("@/") else {
            return Placement::NotMine;
        };
        for folder in ["src", "lib", "app"] {
            let base = resolve_below(self.facts.root(), &join_name(folder, sub_path));
            if let Some(resolved) = resolve_candidate(self.facts, &base) {
                return Placement::File(resolved);
            }
        }
        Placement::Missing
    }
}

fn join_name(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.to_string()
    } else {
        format!("{folder}/{name}")
    }
}

/// `/x`, `\x` and `C:\x`: a path of its own, on every platform, as the specifier was written.
pub(crate) fn is_absolute_specifier(spec: &str) -> bool {
    spec.starts_with('/')
        || spec.starts_with('\\')
        || Path::new(spec).is_absolute()
        || (spec.len() >= 3
            && spec.as_bytes().get(1) == Some(&b':')
            && matches!(spec.as_bytes().get(2), Some(b'/' | b'\\'))
            && spec.as_bytes().first().is_some_and(u8::is_ascii_alphabetic))
}

/// The file `base` names: itself, with an extension, or the index of the folder it names. A `.js`
/// name also finds the `.ts` source beside it, since NodeNext writes the runtime name in the
/// source.
fn resolve_candidate(facts: &PathFacts<'_>, base: &Path) -> Option<PathBuf> {
    if facts.is_file(base) {
        return Some(base.to_path_buf());
    }
    let source_base = strip_runtime_extension(base);
    for extension in RESOLVE_EXTENSIONS {
        let candidate = with_suffix(&source_base, extension);
        if facts.is_file(&candidate) {
            return Some(candidate);
        }
    }
    index_of_folder(facts, base)
}

fn index_of_folder(facts: &PathFacts<'_>, folder: &Path) -> Option<PathBuf> {
    if !facts.is_directory(folder) {
        return None;
    }
    RESOLVE_EXTENSIONS
        .iter()
        .map(|extension| folder.join(format!("index{extension}")))
        .find(|candidate| facts.is_file(candidate))
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut text = path.as_os_str().to_os_string();
    text.push(suffix);
    PathBuf::from(text)
}

fn strip_runtime_extension(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    let lowered = text.to_lowercase();
    for extension in [".mjs", ".cjs", ".jsx", ".js"] {
        if lowered.ends_with(extension) {
            return PathBuf::from(&text[..text.len() - extension.len()]);
        }
    }
    path.to_path_buf()
}

/// The strings an `exports` field names for `subpath` (`.` when empty), in the order written.
fn export_entries(exports: Option<&Json>, subpath: &str) -> Vec<String> {
    let mut entries = Vec::new();
    match exports {
        Some(Json::Text(text)) if subpath.is_empty() => entries.push(text.clone()),
        Some(Json::Object(members)) => {
            let target = if subpath.is_empty() {
                members.get(".").or(exports)
            } else {
                members.get(&format!("./{subpath}"))
            };
            if let Some(target) = target {
                collect_export_strings(target, &mut entries);
            }
        }
        _ => {}
    }
    entries
}

/// Every string below `value`, nested conditions included, found without recursion.
fn collect_export_strings(value: &Json, entries: &mut Vec<String>) {
    let mut pending = vec![value];
    while let Some(next) = pending.pop() {
        match next {
            Json::Text(text) => entries.push(text.clone()),
            Json::Object(members) => pending.extend(members.values().rev()),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import_edges::{ImportKind, ImportUsage};
    use crate::planted_tree::PlantedTree;
    use crate::source_walk::IgnoredNames;

    fn repo(files: &[(&str, &str)]) -> PlantedTree {
        PlantedTree::new(files)
    }

    fn resolve(repo: &PlantedTree, from: &str, spec: &str) -> Findings {
        let source = repo.source();
        let facts = PathFacts::new(&source);
        let resolver = ScriptResolver::new(&facts, Vec::new());
        let mut findings = Findings::default();
        let import = ScriptImport {
            specifier: spec.to_string(),
            kind: ImportKind::Static,
            usage: ImportUsage::Value,
        };
        resolver.place(
            &mut findings,
            &IgnoredNames::defaults(),
            &repo.root().join(from),
            from,
            &import,
        );
        findings
    }

    fn target(findings: &Findings) -> Option<&str> {
        findings.edges.first().map(|edge| edge.to.as_str())
    }

    #[test]
    fn a_relative_specifier_finds_a_file_an_index_or_the_source_beside_a_js_name() {
        let repo = repo(&[
            ("src/a.ts", ""),
            ("src/b.ts", ""),
            ("src/util/index.tsx", ""),
            ("src/c.ts", ""),
        ]);
        assert_eq!(target(&resolve(&repo, "src/a.ts", "./b")), Some("src/b.ts"));
        assert_eq!(
            target(&resolve(&repo, "src/a.ts", "./util")),
            Some("src/util/index.tsx")
        );
        assert_eq!(
            target(&resolve(&repo, "src/a.ts", "./c.js")),
            Some("src/c.ts")
        );
        let missing = resolve(&repo, "src/a.ts", "./nope");
        assert_eq!(
            missing.unresolved[0].reason,
            UnresolvedReason::RelativeNotFound
        );
    }

    #[test]
    fn a_specifier_that_climbs_out_of_the_repository_is_not_found_not_an_edge() {
        let repo = repo(&[("src/a.ts", "")]);
        let climbing = resolve(&repo, "src/a.ts", "../../../../../../etc/hosts");
        assert!(climbing.edges.is_empty());
        assert_eq!(
            climbing.unresolved[0].reason,
            UnresolvedReason::RelativeNotFound
        );
    }

    #[test]
    fn tsconfig_paths_with_comments_and_trailing_commas_and_the_at_slash_convention_resolve() {
        let repo = repo(&[
            (
                "tsconfig.json",
                "{ // paths\n \"compilerOptions\": { \"paths\": { \"~/*\": [\"lib/*\",], }, }, }",
            ),
            ("lib/x.ts", ""),
            ("src/y.ts", ""),
            ("src/a.ts", ""),
        ]);
        assert_eq!(target(&resolve(&repo, "src/a.ts", "~/x")), Some("lib/x.ts"));
        assert_eq!(target(&resolve(&repo, "src/a.ts", "@/y")), Some("src/y.ts"));
        let unknown = resolve(&repo, "src/a.ts", "@/nope");
        assert_eq!(
            unknown.unresolved[0].reason,
            UnresolvedReason::AliasNotFound
        );
        let package = resolve(&repo, "src/a.ts", "left-pad");
        assert_eq!(package.external[0].spec, "left-pad");
    }

    #[test]
    fn a_solution_root_places_an_alias_import_through_the_project_that_covers_the_file() {
        let repo = repo(&[
            (
                "tsconfig.json",
                r#"{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }"#,
            ),
            (
                "tsconfig.app.json",
                r#"{ "extends": "./tsconfig.base.json", "include": ["src"] }"#,
            ),
            (
                "tsconfig.base.json",
                r#"{ "compilerOptions": { "paths": { "@/shared/*": ["./src/shared/*"], "@/app-providers/*": ["./src/app/*"] } } }"#,
            ),
            ("src/app/providers.tsx", ""),
            ("src/shared/ui.ts", ""),
            ("src/views/home.tsx", ""),
        ]);
        assert_eq!(
            target(&resolve(
                &repo,
                "src/views/home.tsx",
                "@/app-providers/providers"
            )),
            Some("src/app/providers.tsx")
        );
        assert_eq!(
            target(&resolve(&repo, "src/views/home.tsx", "@/shared/ui")),
            Some("src/shared/ui.ts")
        );
    }

    #[test]
    fn a_config_that_maps_everything_or_sets_a_base_url_leaves_packages_outside() {
        let repo = repo(&[
            (
                "tsconfig.json",
                r#"{ "compilerOptions": { "baseUrl": "src", "paths": { "*": ["../types/*"], "@/*": ["*"] } } }"#,
            ),
            ("types/legacy.d.ts", ""),
            ("src/components/button.tsx", ""),
            ("src/a.ts", ""),
        ]);
        for (spec, file) in [
            ("legacy", "types/legacy.d.ts"),
            ("components/button", "src/components/button.tsx"),
            ("@/components/button.js", "src/components/button.tsx"),
        ] {
            assert_eq!(
                target(&resolve(&repo, "src/a.ts", spec)),
                Some(file),
                "{spec}"
            );
        }
        assert_eq!(
            resolve(&repo, "src/a.ts", "react").external[0].spec,
            "react"
        );
        assert_eq!(
            resolve(&repo, "src/a.ts", "@/gone").unresolved[0].reason,
            UnresolvedReason::AliasNotFound
        );
    }
}
