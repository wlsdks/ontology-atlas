//! The import scan over whole repositories: hostile files cost a bounded amount and are named,
//! and a repository of every supported language comes out as edges, modules and package
//! evidence.

#![expect(
    clippy::disallowed_methods,
    reason = "these tests plant the repositories a scan reads"
)]

mod support;

use confined_files::{DiskSource, ScanRoots};
use source_scan::{ImportScan, ImportScanOptions, UnresolvedReason, scan_imports};
use support::{Scratch, write};

fn scan(root: &std::path::Path, options: &ImportScanOptions) -> ImportScan {
    let real = std::fs::canonicalize(root).expect("real path");
    let roots = ScanRoots::new(real.clone(), real.clone()).expect("roots");
    let source = DiskSource::new(
        &roots.allow(&real, "rootPath").expect("allowed"),
        8 * 1024 * 1024,
    );
    scan_imports(&source, &real.to_string_lossy(), options)
}

#[test]
fn hostile_files_cost_a_bounded_time_and_are_named_not_skipped_silently() {
    let scratch = Scratch::new("hostile");
    let root = scratch.path();
    write(root, "src/a.ts", "import { b } from './b';\n");
    write(root, "src/b.ts", "export const b = 1;\n");
    let nested = format!("{}1{}", "[".repeat(10_000), "]".repeat(10_000));
    write(
        root,
        "src/deep.ts",
        &format!("import './b';\nconst deep = {nested};\n"),
    );
    write(
        root,
        "src/line.ts",
        &format!("const x = '{}';\n", "x".repeat(5 * 1024 * 1024)),
    );
    // Every level holds an import and the next level, so each import has two thousand ancestors:
    // asking the tree for them one by one took minutes.
    let levels = 2_000;
    write(
        root,
        "src/nested.ts",
        &format!(
            "export const x = {}import('./b'){};\n",
            "[import('./b'),".repeat(levels),
            "]".repeat(levels)
        ),
    );
    let mut binary = vec![0u8, 1, 2, 0, 255];
    binary.extend_from_slice(b"import './b';");
    std::fs::write(root.join("src/binary.ts"), binary).expect("binary file");
    write(
        root,
        "src/big.rs",
        &format!("// {}\nmod b;\n", "x".repeat(300 * 1024)),
    );

    // Each file's parse and walk stop at the parse's own time limit and the file is then named
    // as not read, so a walk that stalls on these files fails the edges below, not a stopwatch.
    let found = scan(root, &ImportScanOptions::default());

    let edges: Vec<(&str, &str)> = found
        .edges
        .iter()
        .map(|e| (e.from.as_str(), e.to.as_str()))
        .collect();
    assert!(edges.contains(&("src/a.ts", "src/b.ts")));
    assert!(
        edges.contains(&("src/deep.ts", "src/b.ts")),
        "a file nested ten thousand brackets deep is still read"
    );
    assert!(
        edges.contains(&("src/nested.ts", "src/b.ts")),
        "a file with an import on each of two thousand levels is still read"
    );
    let unresolved: Vec<(&str, UnresolvedReason)> = found
        .unresolved
        .iter()
        .map(|u| (u.from.as_str(), u.reason))
        .collect();
    assert!(unresolved.contains(&("src/line.ts", UnresolvedReason::FileTooLarge)));
    assert!(unresolved.contains(&("src/big.rs", UnresolvedReason::FileTooLarge)));
    assert!(
        unresolved.contains(&("src/binary.ts", UnresolvedReason::SourceNotParsed)),
        "bytes posing as source say that nothing was read, not that nothing was found"
    );
}

#[test]
fn the_coverage_says_how_many_source_files_were_not_read_for_the_name_they_carry() {
    let scratch = Scratch::new("credential-names");
    let root = scratch.path();
    write(root, "go.mod", "module example.com/app\n");
    write(root, "main.go", "package main\n");
    write(
        root,
        "secret.go",
        "package main\nimport \"example.com/app/store\"\n",
    );
    write(root, "store/store.go", "package store\n");
    write(root, "src/a.ts", "export const a = 1;\n");
    write(root, "src/secrets.ts", "import './a';\n");
    write(root, "src/credentials.py", "import os\n");
    write(root, "src/keys/server.pem", "-----BEGIN-----\n");
    write(root, "src/notes/secrets.md", "not source\n");

    let found = scan(root, &ImportScanOptions::default());
    assert!(
        found.edges.is_empty(),
        "what a credential-named file imports is not read"
    );
    let sentences: Vec<&String> = found
        .coverage
        .limitations
        .iter()
        .filter(|line| line.contains("credential"))
        .collect();
    assert_eq!(sentences.len(), 1, "{sentences:?}");
    assert!(
        sentences[0].starts_with("3 source files named like a credential were not read"),
        "secrets.ts, credentials.py and secret.go count; a key and a note are not source: {}",
        sentences[0]
    );
}

#[test]
fn a_scan_that_stops_at_its_file_limit_counts_the_files_it_did_not_read() {
    let scratch = Scratch::new("file-limit");
    let root = scratch.path();
    write(root, "go.mod", "module example.com/app\n");
    write(root, "main.go", "package main\n");
    for name in ["a", "b", "c", "d"] {
        write(root, &format!("src/{name}.ts"), "import './shared';\n");
    }
    write(root, "src/shared.ts", "export const shared = 1;\n");
    let unread = |scan: &ImportScan| {
        let mut said = scan.coverage.limitations.iter();
        said.find(|line| line.contains("stopped at maxFiles"))
            .cloned()
    };

    let cut = scan(
        root,
        &ImportScanOptions {
            max_files: Some(2),
            ..ImportScanOptions::default()
        },
    );
    assert_eq!((cut.files_scanned, cut.edges.len()), (2, 2));
    let said = unread(&cut).expect("a cut scan says so");
    assert!(
        said.starts_with("4 more source files were not read"),
        "{said}"
    );
    let limited = cut.package_import_evidence.map(|go| go.file_scan_limited);
    assert_eq!(limited, Some(true));

    let whole = scan(root, &ImportScanOptions::default());
    assert_eq!((whole.files_scanned, whole.edges.len()), (6, 4));
    assert_eq!(unread(&whole), None);
}

/// Whether the scan of `root` is whole, and what it says of a search for packages that stopped.
fn package_search(root: &std::path::Path) -> (bool, Option<String>) {
    let coverage = scan(root, &ImportScanOptions::default()).coverage;
    let said = coverage
        .limitations
        .iter()
        .find(|line| line.contains("packages this workspace declares"));
    (coverage.is_whole(), said.cloned())
}

#[test]
fn a_search_for_packages_that_stopped_before_its_end_makes_every_count_a_lower_bound() {
    let entries = Scratch::new("packages-entries");
    let root = entries.path();
    write(root, "package.json", r#"{"workspaces":["packages/*"]}"#);
    write(root, "packages/z/package.json", r#"{"name":"z"}"#);
    write(root, "packages/z/src/a.ts", "");
    assert_eq!(package_search(root), (true, None));
    for name in 0..10_000 {
        write(root, &format!("packages/{name}.svg"), "");
    }
    let (is_whole, said) = package_search(root);
    assert!(!is_whole);
    assert!(
        said.as_deref().is_some_and(
            |line| line.contains("10000 folder entries") && line.contains("lower bound")
        ),
        "{said:?}"
    );
    write(root, "package.json", r#"{"workspaces":["packages/z"]}"#);
    assert_eq!(
        package_search(root),
        (true, None),
        "a package named in full is found without a search"
    );

    let packages = Scratch::new("packages-many");
    let root = packages.path();
    write(root, "package.json", r#"{"workspaces":["packages/*"]}"#);
    for name in 0..503 {
        write(root, &format!("packages/p{name}/package.json"), "{}");
    }
    let (is_whole, said) = package_search(root);
    assert!(!is_whole);
    assert!(
        said.as_deref()
            .is_some_and(|line| line.contains("3 packages past the first 500")),
        "{said:?}"
    );
}

#[test]
fn a_language_the_scan_does_not_read_is_counted_and_never_passes_as_supported() {
    let scratch = Scratch::new("unread-languages");
    let root = scratch.path();
    write(root, "src/a.py", "import b\n");
    write(root, "src/join.pyx", "import a\n");
    write(root, "src/sort.PYX", "import a\n");
    write(root, "src/style.css", "a {}\n");
    write(root, "src/deploy.sh", "true\n");
    let supported = |root| {
        let coverage = scan(root, &ImportScanOptions::default()).coverage;
        let named = coverage.limitations.join(" ").contains("Cython 2");
        (coverage.detected_unsupported_languages, named)
    };
    let unread = |languages: &[&str], named| {
        let languages: Vec<String> = languages.iter().map(ToString::to_string).collect();
        (languages, named)
    };
    assert_eq!(supported(root), unread(&["cython"], true));

    let go = Scratch::new("unread-go");
    write(go.path(), "src/a.ts", "");
    write(go.path(), "src/tool/main.go", "package main\n");
    assert_eq!(
        supported(go.path()),
        unread(&["go"], false),
        "no module at the root"
    );
    write(go.path(), "go.mod", "module example.com/app\n");
    assert_eq!(supported(go.path()), unread(&[], false));
    write(go.path(), "configure.ac", "");
    write(go.path(), "src/main.c", "");
    write(go.path(), "src/App.vue", "");
    assert_eq!(supported(go.path()), unread(&["c", "vue"], false));
}

#[test]
fn a_repository_of_every_language_gives_edges_modules_and_go_package_evidence() {
    let scratch = Scratch::new("languages");
    let root = scratch.path();
    write(root, "go.mod", "module example.com/app\n");
    write(
        root,
        "cmd/main.go",
        "package main\nimport \"example.com/app/store\"\n",
    );
    write(root, "store/store.go", "package store\n");
    write(
        root,
        "src/features/checkin/index.ts",
        "import { db } from '../../storage/db';\nimport './side';\nimport type { T } from '../../storage/db';\n",
    );
    write(root, "src/features/checkin/side.ts", "");
    write(root, "src/storage/db.ts", "export const db = 1;\n");
    write(
        root,
        "src/lib.rs",
        "mod util;\nuse crate::util::tool;\nuse serde::Serialize;\n",
    );
    write(root, "src/util.rs", "");
    write(root, "src/app/__init__.py", "");
    write(
        root,
        "src/app/main.py",
        "from app import helper\nimport os\n",
    );
    write(root, "src/app/helper.py", "");
    write(
        root,
        "src/java/com/acme/A.java",
        "package com.acme;\nclass A { B b; }\n",
    );
    write(
        root,
        "src/java/com/acme/B.java",
        "package com.acme;\nclass B {}\n",
    );

    let found = scan(root, &ImportScanOptions::default());
    let edge = |from: &str, to: &str| found.edges.iter().any(|e| e.from == from && e.to == to);
    assert!(edge("src/features/checkin/index.ts", "src/storage/db.ts"));
    assert!(edge(
        "src/features/checkin/index.ts",
        "src/features/checkin/side.ts"
    ));
    assert!(edge("src/lib.rs", "src/util.rs"));
    assert!(edge("src/app/main.py", "src/app/helper.py"));
    assert!(edge("src/java/com/acme/A.java", "src/java/com/acme/B.java"));
    let external: Vec<&str> = found
        .external_imports
        .iter()
        .map(|e| e.spec.as_str())
        .collect();
    assert!(external.contains(&"serde") && external.contains(&"os"));

    let module = found
        .module_edges
        .iter()
        .find(|m| m.from == "capabilities/features" || m.from.starts_with("capabilities/"))
        .expect("a module edge from the feature");
    assert_eq!(module.to, "elements/db");
    assert_eq!(
        module.stats.count, 2,
        "the value import and the type-only import"
    );
    assert_eq!(module.stats.import_usage_counts.type_only, 1);

    let go = found.package_import_evidence.as_ref().expect("a Go module");
    assert_eq!(go.package_imports.len(), 1);
    assert_eq!(go.package_imports[0].to_package, "store");
    assert_eq!(go.files_scanned, 2);
}

#[test]
fn an_import_into_a_hidden_folder_is_placed_and_one_into_a_secret_or_git_is_not() {
    let scratch = Scratch::new("hidden-targets");
    let root = scratch.path();
    write(
        root,
        "src/a.ts",
        "import data from './.generated/surface.json';\nimport './.storybook/main';\nimport env from './.env';\nimport key from './secrets';\nimport cfg from '../.git/config';\n",
    );
    write(root, "src/.generated/surface.json", "{}\n");
    write(root, "src/.storybook/main.ts", "");
    write(root, "src/.env", "KEY=1\n");
    write(root, "src/secrets.ts", "");
    write(root, ".git/config", "");

    let found = scan(root, &ImportScanOptions::default());
    let mut targets: Vec<&str> = found.edges.iter().map(|e| e.to.as_str()).collect();
    targets.sort_unstable();
    assert_eq!(
        targets,
        ["src/.generated/surface.json", "src/.storybook/main.ts"]
    );
    let mut refused: Vec<&str> = found.unresolved.iter().map(|u| u.spec.as_str()).collect();
    refused.sort_unstable();
    assert_eq!(refused, ["../.git/config", "./.env", "./secrets"]);
}

#[test]
fn windows_line_endings_and_a_byte_order_mark_give_the_edges_unix_ones_do() {
    let scratch = Scratch::new("line-endings");
    let root = scratch.path();
    write(
        root,
        "src/lib.rs",
        "\u{feff}mod util;\r\nuse crate::\r\n    helper::tool;\r\n",
    );
    write(root, "src/util.rs", "");
    write(root, "src/helper.rs", "");
    write(
        root,
        "src/a.ts",
        "\u{feff}import { b } from './b';\r\nimport './c';\r\n",
    );
    write(root, "src/b.ts", "");
    write(root, "src/c.ts", "");

    let found = scan(root, &ImportScanOptions::default());
    let mut edges: Vec<(&str, &str)> = found
        .edges
        .iter()
        .map(|e| (e.from.as_str(), e.to.as_str()))
        .collect();
    edges.sort_unstable();
    assert_eq!(
        edges,
        [
            ("src/a.ts", "src/b.ts"),
            ("src/a.ts", "src/c.ts"),
            ("src/lib.rs", "src/helper.rs"),
            ("src/lib.rs", "src/util.rs")
        ]
    );
    assert!(found.unresolved.is_empty());
}

/// A small repository whose one importing file names a file of it and a package from outside.
struct Layout {
    name: &'static str,
    files: &'static [(&'static str, &'static str)],
    leads_to: &'static str,
    outside: &'static str,
}

/// Every row is the ordinary way one tool lays a repository out. Each import leads to the file that
/// tool would read, and a package from outside stays outside.
#[test]
fn an_import_leads_where_the_usual_layout_of_its_language_says() {
    const WEB: &str = r#"{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }"#;
    const BASE_URL: &str = r#"{ "compilerOptions": { "baseUrl": "src" } }"#;
    const CATCH_ALL: &str = r#"{ "compilerOptions": { "paths": { "*": ["./types/*"] } } }"#;
    const MEMBER: &str = "[package]\nname = \"foo\"\n";
    const SETTINGS: &str = "onlyBuiltDependencies:\n  - esbuild\n";
    let layouts = [
        Layout {
            name: "an application with its own aliases",
            files: &[
                ("package.json", r#"{"workspaces":["apps/*"]}"#),
                ("apps/web/package.json", "{}"),
                ("apps/web/tsconfig.json", WEB),
                ("apps/web/src/b.ts", ""),
                ("apps/web/src/a.ts", "import '@/b.js'; import 'react';"),
            ],
            leads_to: "apps/web/src/b.ts",
            outside: "react",
        },
        Layout {
            name: "a base folder without aliases",
            files: &[
                ("tsconfig.json", BASE_URL),
                ("src/ui/b.ts", ""),
                ("src/a.ts", "import 'ui/b'; import 'react';"),
            ],
            leads_to: "src/ui/b.ts",
            outside: "react",
        },
        Layout {
            name: "an alias for everything",
            files: &[
                ("tsconfig.json", CATCH_ALL),
                ("types/old.d.ts", ""),
                ("src/a.ts", "import 'old'; import 'react';"),
            ],
            leads_to: "types/old.d.ts",
            outside: "react",
        },
        Layout {
            name: "a pnpm file with settings alone",
            files: &[
                ("pnpm-workspace.yaml", SETTINGS),
                ("server/b.ts", ""),
                ("server/a.ts", "import './b'; import 'react';"),
            ],
            leads_to: "server/b.ts",
            outside: "react",
        },
        Layout {
            name: "a service below the root",
            files: &[
                ("backend/app/__init__.py", ""),
                ("backend/app/core.py", ""),
                ("backend/app/main.py", "import app.core\nimport fastapi\n"),
            ],
            leads_to: "backend/app/core.py",
            outside: "fastapi",
        },
        Layout {
            name: "a member of a Cargo workspace",
            files: &[
                ("Cargo.toml", "[workspace]\n"),
                ("crates/foo/Cargo.toml", MEMBER),
                ("crates/foo/src/lib.rs", ""),
                ("crates/foo/src/x.rs", ""),
                ("crates/foo/src/a/b.rs", "use crate::x::Y;\nuse serde::Z;\n"),
            ],
            leads_to: "crates/foo/src/x.rs",
            outside: "serde",
        },
        Layout {
            name: "an integration test",
            files: &[
                ("Cargo.toml", MEMBER),
                ("tests/support/mod.rs", ""),
                ("tests/a.rs", "mod support;\nuse serde::Z;\n"),
            ],
            leads_to: "tests/support/mod.rs",
            outside: "serde",
        },
    ];
    let mut wrong = Vec::new();
    for layout in layouts {
        let scratch = Scratch::new("layout");
        for (name, text) in layout.files {
            write(scratch.path(), name, text);
        }
        let found = scan(scratch.path(), &ImportScanOptions::default());
        let targets: Vec<&str> = found.edges.iter().map(|edge| edge.to.as_str()).collect();
        let outside: Vec<&str> = found
            .external_imports
            .iter()
            .map(|import| import.spec.as_str())
            .collect();
        if targets != [layout.leads_to]
            || outside != [layout.outside]
            || !found.unresolved.is_empty()
        {
            wrong.push(format!(
                "{}: {targets:?} {outside:?} {:?}",
                layout.name, found.unresolved
            ));
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");
}
