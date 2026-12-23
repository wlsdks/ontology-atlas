//! The scan boundary of a server that was given no repository: the folder it happened to be started
//! in is not one, so no tool reads outside the vault, and a tool that needs the code says what to
//! set. A named repository, the repository a server is started in and a start in the vault still
//! work.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    reason = "these tests start git and the program, plant files and read answers by key"
)]

mod support;

use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use support::{call, run_to_end_in};

const PROFILE: &str = "---\n\
architecture_schema: architecture-profile/v1\n\
profile_uid: 5b2e0f4a-9d61-4c8e-a0f7-2c9d4e13a780\n\
profile_slug: layers\n\
project_uid: 1beed293-711b-4b51-b8c0-65f51bc4d606\n\
title: Layers\n\
created_by: human\n\
patterns: [dependency:layered]\n\
scope_paths: [src/**]\n\
role_ui: [src/ui/**]\n\
role_domain: [src/domain/**]\n\
allow_ui: [domain]\n\
allow_domain: []\n\
evidence: [layers.md]\n\
---\n\n# Layers\n\nThe interface reaches the domain.\n";

/// What only the files beside the vault hold: no refused answer may repeat it.
const BESIDE_MARK: &str = "keptBesideTheVault";

/// `wide/` holds the vault and, beside it, a code folder; neither is in a Git repository.
struct Scene {
    _folder: tempfile::TempDir,
    wide: PathBuf,
    /// What the server is told the vault and the home folder are, a link where a test says so.
    vault: PathBuf,
    home: PathBuf,
}

impl Scene {
    fn plant() -> Self {
        // Not `tempfile::tempdir()`, whose folders start with a dot: `absorb_document` refuses a
        // hidden folder by its name, before the boundary these tests are about.
        let folder = tempfile::Builder::new()
            .prefix("scan-boundary-")
            .tempdir()
            .expect("temp dir");
        let root = real_path(folder.path());
        let scene = Self {
            _folder: folder,
            wide: root.join("wide"),
            vault: root.join("wide/vault"),
            home: root.join("home"),
        };
        std::fs::create_dir_all(&scene.home).expect("home");
        write(&scene.vault(), "architecture/layers.md", PROFILE);
        write(&scene.vault(), "notes/deep.md", "# Deep\n");
        let beside = scene.beside();
        write(&beside, "package.json", "{\"name\":\"beside\"}\n");
        write(
            &beside,
            "src/ui/screen.ts",
            &format!(
                "import {{ rule }} from '../domain/rule';\nexport const {BESIDE_MARK} = rule;\n"
            ),
        );
        write(&beside, "src/domain/rule.ts", "export const rule = 1;\n");
        write(
            &beside,
            "RULES.md",
            &format!("# {BESIDE_MARK}\n\n## Policy\n\nAlways review a change.\n"),
        );
        scene
    }

    fn vault(&self) -> PathBuf {
        self.vault.clone()
    }

    fn beside(&self) -> PathBuf {
        self.wide.join("beside")
    }

    /// The answer to each of `calls`, from one server started in `folder`.
    fn answers(&self, folder: &Path, repository: Option<&Path>, calls: &[Call]) -> Vec<Value> {
        let vault = self.vault().to_string_lossy().into_owned();
        let named = repository.map(|path| path.to_string_lossy().into_owned());
        let mut environment = vec![("OATLAS_VAULT", vault.as_str())];
        environment.extend(named.as_deref().map(|path| ("OATLAS_REPO_ROOT", path)));
        let input: String = (1_u32..)
            .zip(calls)
            .map(|(id, (tool, arguments))| call(id, tool, &arguments.to_string()))
            .collect();
        let run = run_to_end_in(folder, &self.home, &environment, input.as_bytes());
        let answers: Vec<Value> = run
            .lines
            .iter()
            .map(|line| serde_json::from_str(line).expect("json"))
            .collect();
        (1_u64..)
            .zip(calls)
            .map(|(id, (tool, _))| {
                let answer = answers.iter().find(|answer| answer["id"] == id);
                assert!(answer.is_some(), "{tool}: no answer; {}", run.stderr);
                answer.map_or(Value::Null, |answer| answer["result"].clone())
            })
            .collect()
    }

    fn connection(&self, folder: &Path) -> Value {
        self.answers(folder, None, &[("connection_info", json!({}))])[0]["structuredContent"]
            .clone()
    }
}

type Call = (&'static str, Value);

/// The real path as the server prints it: on Windows without the `\\?\` that `canonicalize` adds.
fn real_path(path: &Path) -> PathBuf {
    let real = path.canonicalize().expect("real path");
    PathBuf::from(real.to_string_lossy().trim_start_matches(r"\\?\"))
}

fn write(root: &Path, name: &str, text: &str) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().expect("a parent")).expect("folder");
    std::fs::write(file, text).expect("write");
}

/// Makes `folder` a repository with one commit, which a stamp of its source needs.
fn start_git(folder: &Path) {
    for arguments in [
        &["init", "-q"][..],
        &["add", "."],
        &["commit", "-q", "--no-gpg-sign", "-m", "plant"],
    ] {
        let status = std::process::Command::new("git")
            .args([
                "-c",
                "user.name=test",
                "-c",
                "user.email=test@example.invalid",
            ])
            .args(arguments)
            .current_dir(folder)
            .status()
            .expect("git runs");
        assert!(status.success(), "git {arguments:?}");
    }
}

/// Every tool that takes a folder to read, asked for `folder`.
fn calls_naming(folder: &Path) -> Vec<Call> {
    let folder = folder.to_string_lossy();
    vec![
        ("analyze_repo_structure", json!({ "rootPath": folder })),
        (
            "analyze_repo_structure",
            json!({
                "rootPath": folder,
                "sourceOnly": true,
                "sourceReads": [{ "path": "src/ui/screen.ts", "startLine": 1, "maxLines": 5 }],
            }),
        ),
        ("infer_imports", json!({ "rootPath": folder })),
        ("inspect_architecture", json!({ "rootPath": folder })),
        ("validate_vault", json!({ "repoRoot": folder })),
    ]
}

/// The same tools asked for nothing, so each falls back to the repository root.
fn calls_naming_nothing() -> Vec<Call> {
    vec![
        ("analyze_repo_structure", json!({})),
        (
            "analyze_repo_structure",
            json!({
                "sourceReads": [{ "path": "beside/src/ui/screen.ts", "startLine": 1, "maxLines": 5 }],
            }),
        ),
        ("infer_imports", json!({})),
        ("inspect_architecture", json!({})),
    ]
}

/// The folder an answer names is `folder`, whichever separator or short name it is written with.
fn assert_names_folder(named: &Value, folder: &Path) {
    let named = Path::new(named.as_str().expect("a path"));
    assert_eq!(real_path(named), real_path(folder));
}

fn text_of(answer: &Value) -> &str {
    answer["content"][0]["text"].as_str().expect("text")
}

fn assert_all_answered(calls: &[Call], answers: &[Value]) {
    for ((tool, arguments), answer) in calls.iter().zip(answers) {
        assert_ne!(answer["isError"], true, "{tool} {arguments}: {answer}");
    }
}

/// Each call is refused with `code`, names what to set and repeats nothing from beside the vault.
fn assert_all_refused(calls: &[Call], answers: &[Value], code: &str) {
    for ((tool, arguments), answer) in calls.iter().zip(answers) {
        assert_eq!(answer["isError"], true, "{tool} {arguments}: {answer}");
        assert_eq!(answer["structuredContent"]["errorCode"], code, "{tool}");
        let text = text_of(answer);
        assert!(text.contains("Add OATLAS_REPO_ROOT"), "{tool}: {text}");
        assert!(!answer.to_string().contains(BESIDE_MARK), "{tool}: {text}");
    }
}

#[test]
fn started_in_a_wide_folder_every_tool_refuses_a_folder_outside_the_vault() {
    let scene = Scene::plant();
    for outside in [scene.beside(), scene.wide.clone()] {
        let calls = calls_naming(&outside);
        let answers = scene.answers(&scene.wide, None, &calls);
        assert_all_refused(&calls, &answers, "invalid_arguments");
    }
}

#[test]
fn started_in_a_wide_folder_a_tool_that_needs_the_code_says_what_to_set() {
    let scene = Scene::plant();
    let calls = calls_naming_nothing();
    let answers = scene.answers(&scene.wide, None, &calls);
    assert_all_refused(&calls, &answers, "tool_error");
}

#[test]
fn started_in_a_wide_folder_a_document_beside_the_vault_is_outside_until_the_call_says_so() {
    let scene = Scene::plant();
    let document = scene.beside().join("RULES.md");
    let calls = [(
        "absorb_document",
        json!({ "filePath": document.to_string_lossy() }),
    )];
    let preview = &scene.answers(&scene.wide, None, &calls)[0]["structuredContent"];
    assert_eq!(preview["outsideRepo"], true, "{preview}");
    assert_eq!(preview["canConfirm"], false, "{preview}");
}

#[test]
fn started_in_a_wide_folder_the_vault_is_still_read_and_no_repository_is_reported() {
    let scene = Scene::plant();
    let vault = scene.vault();
    let calls = [
        ("connection_info", json!({})),
        ("validate_vault", json!({})),
        ("analyze_repo_structure", json!({ "rootPath": vault })),
        ("infer_imports", json!({ "rootPath": vault })),
    ];
    let answers = scene.answers(&scene.wide, None, &calls);
    assert_all_answered(&calls, &answers);
    let connection = &answers[0]["structuredContent"];
    assert_eq!(connection["repoResolution"], "none");
    assert_names_folder(&connection["repoRoot"], &vault);
    assert_eq!(connection["sameRoot"], true);
    assert_eq!(
        answers[1]["structuredContent"]["pathDrift"]["checked"],
        false
    );
}

#[test]
fn started_in_the_vault_or_below_it_the_server_reads_that_folder_and_nothing_outside() {
    let scene = Scene::plant();
    for folder in [scene.vault(), scene.vault().join("notes")] {
        let connection = scene.connection(&folder);
        assert_eq!(connection["repoResolution"], "process.cwd");
        assert_names_folder(&connection["repoRoot"], &folder);

        let calls = calls_naming_nothing();
        assert_all_answered(&calls, &scene.answers(&folder, None, &calls));

        let calls = calls_naming(&scene.beside());
        let answers = scene.answers(&folder, None, &calls);
        assert_all_refused(&calls, &answers, "invalid_arguments");
    }
}

#[test]
fn a_named_repository_is_read_wherever_the_server_starts() {
    let scene = Scene::plant();
    let beside = scene.beside();
    let mut calls = calls_naming(&beside);
    calls.push(("analyze_repo_structure", json!({})));
    calls.push(("infer_imports", json!({})));
    calls.push(("inspect_architecture", json!({})));
    for folder in [&scene.wide, &scene.vault()] {
        let answers = scene.answers(folder, Some(&beside), &calls);
        assert_all_answered(&calls, &answers);
        assert!(text_of(&answers[0]).contains(BESIDE_MARK));
    }
}

/// An agent opened in its own repository, with the vault kept somewhere else.
#[test]
fn the_repository_a_server_is_started_in_is_read_though_the_vault_is_elsewhere() {
    let scene = Scene::plant();
    let beside = scene.beside();
    start_git(&beside);
    let calls = calls_naming(&beside);
    for folder in [beside.clone(), beside.join("src/ui")] {
        let connection = scene.connection(&folder);
        assert_eq!(connection["repoResolution"], "git.rev-parse");
        assert_names_folder(&connection["repoRoot"], &beside);
        assert_all_answered(&calls, &scene.answers(&folder, None, &calls));
    }
}

/// A home folder kept in Git answers for every folder below it, so it is no more a guess at the
/// code than a home folder that is not.
#[test]
fn a_home_folder_kept_in_git_is_not_the_repository_of_a_server_started_below_it() {
    let mut scene = Scene::plant();
    scene.home = scene.wide.join("person");
    let started_in = scene.home.join("downloads");
    write(&started_in, "index.ts", "export const a = 1;\n");
    start_git(&scene.home);
    for folder in [&scene.home, &started_in] {
        assert_eq!(scene.connection(folder)["repoResolution"], "none");
        let calls = calls_naming(&started_in);
        let answers = scene.answers(folder, None, &calls);
        assert_all_refused(&calls, &answers, "invalid_arguments");
    }
}

/// `scene` with the vault below a home folder kept in Git: wherever the server starts, the home
/// folder is not its repository.
fn assert_home_is_not_the_repository(scene: &Scene) {
    let calls = calls_naming(&scene.beside());
    for (folder, resolution) in [
        (scene.wide.clone(), "none"),
        (scene.beside(), "none"),
        (scene.vault(), "process.cwd"),
    ] {
        let connection = scene.connection(&folder);
        assert_eq!(connection["repoResolution"], resolution, "{connection}");
        assert_names_folder(&connection["repoRoot"], &scene.vault());
        let answers = scene.answers(&folder, None, &calls);
        assert_all_refused(&calls, &answers, "invalid_arguments");
    }
}

#[test]
fn a_home_folder_kept_in_git_is_not_the_repository_of_a_vault_below_it_unless_it_is_named() {
    let mut scene = Scene::plant();
    scene.home = scene.wide.clone();
    start_git(&scene.home);
    assert_home_is_not_the_repository(&scene);

    let calls = calls_naming(&scene.beside());
    let answers = scene.answers(&scene.wide, Some(&scene.home), &calls);
    assert_all_answered(&calls, &answers);
}

#[cfg(unix)]
#[test]
fn a_home_folder_kept_in_git_is_recognised_through_a_link_to_it() {
    let mut scene = Scene::plant();
    start_git(&scene.wide);
    let link = scene.home.join("link-to-the-home-folder");
    std::os::unix::fs::symlink(&scene.wide, &link).expect("link");
    for (home, vault) in [
        (&link, scene.wide.join("vault")),
        (&scene.wide.clone(), link.join("vault")),
        (&link, link.join("vault")),
    ] {
        scene.home.clone_from(home);
        scene.vault = vault;
        assert_home_is_not_the_repository(&scene);
    }
}

/// macOS gives every folder of the data volume a second real path.
#[cfg(target_os = "macos")]
#[test]
fn a_home_folder_kept_in_git_is_recognised_by_its_data_volume_path() {
    let mut scene = Scene::plant();
    start_git(&scene.wide);
    let real = scene.wide.canonicalize().expect("real path");
    let other = Path::new("/System/Volumes/Data").join(real.strip_prefix("/").expect("absolute"));
    if !other.is_dir() {
        return;
    }
    scene.home = other;
    assert_home_is_not_the_repository(&scene);
}

/// A project with its own repository keeps it, though the home folder around it is in Git too.
#[test]
fn a_repository_below_a_home_folder_kept_in_git_is_still_the_one_of_the_vault_in_it() {
    let mut scene = Scene::plant();
    scene.home = scene.wide.clone();
    start_git(&scene.home);
    let beside = scene.beside();
    scene.vault = beside.join("atlas");
    write(&scene.vault, "architecture/layers.md", PROFILE);
    start_git(&beside);
    let connection = scene.connection(&scene.wide);
    assert_eq!(connection["repoResolution"], "git.rev-parse");
    assert_names_folder(&connection["repoRoot"], &beside);
    let calls = calls_naming(&beside);
    assert_all_answered(&calls, &scene.answers(&scene.wide, None, &calls));
}
