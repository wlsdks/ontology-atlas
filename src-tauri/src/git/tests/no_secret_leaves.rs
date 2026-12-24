//! Every read of the Git screen, asked about each planted secret in turn: its text is in no answer.

use std::fs;
use std::path::Path;
use std::process::Command;

use serde::Serialize;
use serde_json::{Value, json};

use crate::git::briefing::{
    git_change_briefing, git_change_briefing_patch, git_source_briefing, git_source_briefing_patch,
};
use crate::git::commits::{git_commit_diff, git_diff, git_history};
use crate::git::discard::{git_discard, git_discard_ask};
use crate::git::document::git_document_diff;
use crate::git::document::version_text::{git_text_at, git_text_before};
use crate::git::held_text::{git_held_text, git_held_texts, git_put_back};
use crate::git::incoming::git_incoming;
use crate::git::merge_stop::{ConflictSide, git_conflict_image, git_conflict_lines, git_stopped};
use crate::git::passages::git_passages;
use crate::git::recheck::{RecheckDiffRequest, git_recheck_diffs};
use crate::git::repository_changes::{
    FileAsked, git_changed_file_count, git_file_lines, git_repository_changes,
};
use crate::git::repository_history::git_repository_history;
use crate::git::repository_history::opened::git_repository_commit;
use crate::git::status::git_status;
use crate::git::test_support::Scratch;

const PLANTED: &str = "hunter2";
const DOTENV: &str = "TOKEN=hunter2\nPORT=1\nHOST=a\n";
/// Declares it in every field a list row reads.
const DOCUMENT: &str =
    "---\nkind: hunter2-kind\nslug: hunter2-slug\ntitle: hunter2-title\n---\nThe key is hunter2.\n";

/// What a page can ask with: the open folder, paths and commits.
struct Asked<'a> {
    vault: String,
    paths: Vec<&'a str>,
    commits: Vec<String>,
}

/// An end of the briefings' time that every commit here lies before.
const FAR: i64 = 4_000_000_000;

type Read = fn(&Asked<'_>) -> Vec<String>;

fn answered<T: Serialize>(answer: Result<T, String>) -> String {
    answer.map_or_else(
        |refusal| refusal,
        |answer| serde_json::to_string(&answer).unwrap(),
    )
}

/// The bytes of an answer that is no JSON, as text.
fn sent_bytes(answer: tauri::ipc::Response) -> String {
    use tauri::ipc::{InvokeResponseBody, IpcResponse};
    match answer.body().unwrap() {
        InvokeResponseBody::Raw(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        InvokeResponseBody::Json(text) => text,
    }
}

fn per_path_and_commit(asked: &Asked<'_>, read: impl Fn(String, String) -> String) -> Vec<String> {
    let mut answers = Vec::new();
    for path in &asked.paths {
        for commit in asked.commits.iter().map(String::as_str).chain(["HEAD"]) {
            answers.push(read((*path).to_string(), commit.to_string()));
        }
    }
    answers
}

/// A folder beside `source` that names it as a project's code; none where the app cannot read such
/// a name without following a link.
fn bound_vault(source: &str) -> Option<String> {
    if cfg!(not(unix)) {
        return None;
    }
    let source = crate::verbatim::canonicalize(source).unwrap();
    let vault = source.parent()?.join("bound");
    let id = ::project_source::source_digest(&[b"git", source.to_string_lossy().as_bytes()]);
    let binding = json!({ "contractVersion": 1, "bindings": [{
        "projectSlug": "fixture", "sourceId": id, "rootPath": source, "kind": "git",
        "boundAt": "2026-01-01",
        "receipt": { "projectSlug": "fixture", "sourceId": id, "sourceKind": "git" },
    }]});
    fs::create_dir_all(vault.join(".ontology-atlas")).unwrap();
    let file = vault.join(".ontology-atlas/project-sources.json");
    fs::write(file, binding.to_string()).unwrap();
    Some(vault.to_string_lossy().into_owned())
}

/// `patch` of each path for the two ends that `briefing` names, with head, base, tip and path.
fn per_briefed_path(
    asked: &Asked<'_>,
    briefing: &str,
    patch: impl Fn(String, Option<String>, String, String) -> String,
) -> Vec<String> {
    let briefing: Value = serde_json::from_str(briefing).unwrap_or_default();
    let text = |key: &str| briefing[key].as_str().map(str::to_string);
    let (Some(head), Some(tip)) = (text("head"), text("tip")) else {
        return Vec::new();
    };
    let read = |path: &&str| patch(head.clone(), text("base"), tip.clone(), (*path).to_string());
    asked.paths.iter().map(read).collect()
}

/// Name, old name and stamp of each changed file of the repository at `vault`.
fn changed_files(vault: &str) -> Vec<(String, Option<String>, String)> {
    let changes = json!(git_repository_changes(vault.to_string()).unwrap_or_default());
    let rows = changes["rows"].as_array().cloned().unwrap_or_default();
    rows.iter()
        .map(|row| {
            let text = |name: &str| row[name].as_str().map(str::to_string);
            (
                text("path").unwrap(),
                text("oldPath"),
                text("stamp").unwrap(),
            )
        })
        .collect()
}

fn copy_folder(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap().flatten() {
        let (at, kind) = (to.join(entry.file_name()), entry.file_type().unwrap());
        if kind.is_dir() {
            copy_folder(&entry.path(), &at);
        } else if kind.is_symlink() {
            #[cfg(unix)]
            std::os::unix::fs::symlink(fs::read_link(entry.path()).unwrap(), at).unwrap();
        } else {
            fs::copy(entry.path(), at).unwrap();
        }
    }
}

/// `branch` follows `main` of a remote that no read asks.
fn follow_origin(folder: &Path, branch: &str) {
    let fetch = "+refs/heads/*:refs/remotes/origin/*";
    let (remote, merge) = (
        format!("branch.{branch}.remote"),
        format!("branch.{branch}.merge"),
    );
    test_git_settings::set(
        folder,
        &[
            ("remote.origin.url", "nowhere"),
            ("remote.origin.fetch", fetch),
            (&remote, "origin"),
            (&merge, "refs/heads/main"),
        ],
    );
}

/// What a pull would bring where it brings every commit of the repository. It asks a copy, for the
/// other reads.
fn every_commit_arriving(asked: &Asked<'_>) -> Vec<String> {
    let copy = crate::test_folder::TestFolder::plain("sweep-incoming");
    let vault = crate::vault::GrantedVault::named_or_code(&asked.vault).unwrap();
    let root = crate::git::repo::find_repo_root(&vault).unwrap().unwrap();
    copy_folder(&root, &copy);
    // A clone brings no name along, and Git makes one up on macOS but not on Windows.
    test_git_settings::set(&copy, &test_git_settings::TESTER);
    let git = |args: &[&str]| {
        let done = Command::new("git").args(args).current_dir(&*copy).output();
        let done = done.unwrap();
        let printed = String::from_utf8(done.stdout).unwrap().trim().to_string();
        done.status.success().then_some(printed)
    };
    if let Some(head) = git(&["rev-parse", "--verify", "-q", "HEAD"]) {
        // The branch stands at a commit with the same files, which shares no history with the others.
        let files = format!("{head}^{{tree}}");
        let start = git(&["commit-tree", "-m", "start", &files]).unwrap();
        git(&["update-ref", "refs/remotes/origin/main", &head]).unwrap();
        git(&["update-ref", "refs/heads/arriving", &start]).unwrap();
        git(&["symbolic-ref", "HEAD", "refs/heads/arriving"]).unwrap();
        follow_origin(&copy, "arriving");
    }
    let arriving = git_incoming(copy.to_string_lossy().into_owned());
    vec![answered(arriving)]
}

/// Every answer about the files that can be discarded, once each is and somebody changed it again.
/// It changes a copy, for the other reads.
fn discarded_and_changed_again(asked: &Asked<'_>) -> Vec<String> {
    let copy = crate::test_folder::TestFolder::plain("sweep-discard");
    let vault = crate::vault::GrantedVault::named_or_code(&asked.vault).unwrap();
    let root = crate::git::repo::find_repo_root(&vault).unwrap().unwrap();
    copy_folder(&root, &copy);
    let vault = copy.to_string_lossy().into_owned();
    let mut answers = Vec::new();
    for (path, old_path, stamp) in changed_files(&vault) {
        answers.push(answered(git_discard(
            vault.clone(),
            path.clone(),
            old_path,
            stamp,
            true,
            None,
        )));
        // A name whose folder is a file or a link now stays as it is.
        let _ = fs::write(copy.join(path), "newer\n");
    }
    let held = json!(git_held_texts(vault.clone()).unwrap());
    answers.push(held.to_string());
    for act in held.as_array().unwrap() {
        let number = u32::try_from(act["putBack"].as_u64().unwrap()).unwrap();
        answers.push(answered(git_held_text(vault.clone(), number)));
        answers.push(answered(git_put_back(vault.clone(), number)));
    }
    answers
}

const READS: [(&str, Read); 22] = [
    ("git_discard_ask", |asked| {
        changed_files(&asked.vault)
            .into_iter()
            .map(|(path, old_path, stamp)| {
                answered(git_discard_ask(asked.vault.clone(), path, old_path, stamp))
            })
            .collect()
    }),
    // With the answers of the press, the list and Put back.
    ("git_held_text", discarded_and_changed_again),
    ("git_status", |asked| {
        vec![answered(git_status(asked.vault.clone()))]
    }),
    ("git_incoming", every_commit_arriving),
    ("git_diff", |asked| {
        [None, Some(false)]
            .map(|patch| answered(git_diff(asked.vault.clone(), patch)))
            .to_vec()
    }),
    ("git_commit_diff", |asked| {
        let of = |commit: &String| answered(git_commit_diff(asked.vault.clone(), commit.clone()));
        asked.commits.iter().map(of).collect()
    }),
    ("git_history", |asked| {
        let of = |path: Option<String>| git_history(asked.vault.clone(), Some(20), path);
        let paths = asked.paths.iter().map(|path| Some((*path).to_string()));
        paths.chain([None]).map(|path| answered(of(path))).collect()
    }),
    ("git_passages", |asked| {
        let commits = asked.commits.iter().cloned().map(Some);
        commits
            .chain([None])
            .map(|commit| answered(git_passages(asked.vault.clone(), commit)))
            .collect()
    }),
    ("git_repository_changes", |asked| {
        vec![answered(git_repository_changes(asked.vault.clone()))]
    }),
    ("git_changed_file_count", |asked| {
        vec![answered(Ok(git_changed_file_count(asked.vault.clone())))]
    }),
    ("git_file_lines", |asked| {
        let every: Vec<String> = asked.paths.iter().map(|path| (*path).to_string()).collect();
        let files: Vec<FileAsked> = serde_json::from_value(
            every
                .iter()
                .map(|path| json!({ "path": path, "earlierNames": [] }))
                .collect(),
        )
        .unwrap();
        let commits = asked.commits.iter().cloned().map(Some);
        commits
            .chain([None])
            .flat_map(|commit| files.chunks(20).map(move |files| (commit.clone(), files)))
            .map(|(commit, files)| {
                let vault = asked.vault.clone();
                answered(git_file_lines(vault, commit, files.to_vec(), every.clone()))
            })
            .collect()
    }),
    ("git_document_diff", |asked| {
        let read = |path: &str, commit: Option<String>, previous: Option<&str>| {
            let previous = previous.map(str::to_string);
            answered(git_document_diff(
                asked.vault.clone(),
                path.to_string(),
                commit,
                previous,
            ))
        };
        let mut answers =
            per_path_and_commit(asked, |path, commit| read(&path, Some(commit), None));
        for path in &asked.paths {
            answers.push(read(path, None, None));
            answers.extend(
                asked
                    .paths
                    .iter()
                    .map(|other| read(path, None, Some(other))),
            );
        }
        answers
    }),
    ("git_text_at", |asked| {
        per_path_and_commit(asked, |path, commit| {
            answered(git_text_at(asked.vault.clone(), path, commit))
        })
    }),
    ("git_text_before", |asked| {
        per_path_and_commit(asked, |path, commit| {
            answered(git_text_before(asked.vault.clone(), path, commit))
        })
    }),
    ("git_repository_history", |asked| {
        [None, Some(PLANTED.to_string())]
            .map(|query| {
                let vault = asked.vault.clone();
                answered(git_repository_history(vault, None, 0, query))
            })
            .to_vec()
    }),
    ("git_repository_commit", |asked| {
        let of = |commit: &String| git_repository_commit(asked.vault.clone(), commit.clone());
        asked
            .commits
            .iter()
            .map(|commit| answered(of(commit)))
            .collect()
    }),
    ("git_recheck_diffs", |asked| {
        per_path_and_commit(asked, |path, commit| {
            let request: RecheckDiffRequest = serde_json::from_value(
                json!({ "commit": commit, "path": path, "earlierNames": [] }),
            )
            .unwrap();
            answered(git_recheck_diffs(asked.vault.clone(), vec![request], 400))
        })
    }),
    ("git_change_briefing_patch", |asked| {
        let Some(vault) = bound_vault(&asked.vault) else {
            return Vec::new();
        };
        let project = "fixture".to_string();
        let briefing = git_change_briefing(vault.clone(), project.clone(), 0, FAR);
        per_briefed_path(asked, &answered(briefing), |head, base, tip, path| {
            let (vault, project) = (vault.clone(), project.clone());
            answered(git_change_briefing_patch(
                vault, project, head, base, tip, path,
            ))
        })
    }),
    ("git_source_briefing_patch", |asked| {
        let source = asked.vault.clone();
        let briefing = git_source_briefing(source.clone(), 0, FAR);
        per_briefed_path(asked, &answered(briefing), |head, base, tip, path| {
            answered(git_source_briefing_patch(
                source.clone(),
                head,
                base,
                tip,
                path,
            ))
        })
    }),
    ("git_stopped", |asked| {
        vec![answered(git_stopped(asked.vault.clone()))]
    }),
    ("git_conflict_lines", |asked| {
        let read = |path: &&str| git_conflict_lines(asked.vault.clone(), (*path).to_string());
        asked.paths.iter().map(read).map(answered).collect()
    }),
    ("git_conflict_image", |asked| {
        let sides = [ConflictSide::Ours, ConflictSide::Theirs];
        let read = |path: &&str| {
            let path = (*path).to_string();
            sides.map(|side| {
                let picture = git_conflict_image(asked.vault.clone(), path.clone(), side);
                picture.map_or_else(|refusal| refusal, sent_bytes)
            })
        };
        asked.paths.iter().flat_map(read).collect()
    }),
];

/// What the page is told of an unfinished act; each is silent where there is none.
const OF_A_STOP: [&str; 3] = ["git_stopped", "git_conflict_lines", "git_conflict_image"];

/// Registered `git::` commands with no line above: they write, or send names, times,
/// subjects and states and no text of a file, or pass on a model's answer to what the page sent.
const NOT_READ_HERE: [&str; 47] = [
    "git_conflict_settle",
    "git_merge_abort",
    "git_merge_abort_ask",
    "git_merge_finish",
    "git_discard",
    "git_held_texts",
    "git_put_back",
    "git_show_trashed",
    "git_briefing_clear_saved_pulls",
    "git_briefing_public_inventory",
    "git_briefing_public_repositories",
    "git_briefing_pull_descriptions",
    "git_briefing_repositories",
    "git_briefing_saved_pull_descriptions",
    "git_change_briefing",
    "git_change_release_span",
    "git_change_release_walk",
    "git_change_releases",
    // Names, and what Git and the hooks say of a commit that was not made.
    "git_commit_chosen",
    "git_commit_stop",
    "git_enclosing_repository",
    "git_fetch",
    // These three answer the two settings of a commit's author and the files they stand in.
    "git_identity",
    "git_identity_set",
    "git_identity_undo",
    "git_init",
    "git_init_project",
    "git_open_in_editor",
    "git_probe",
    "git_pull",
    "git_push_only",
    "git_recheck_causes",
    // Its lines come from the reader of `git_recheck_diffs`; `recheck/cited/tests.rs` plants a secret.
    "git_recheck_cited",
    "git_recheck_commit",
    "git_recheck_marks_hold",
    "git_recheck_recover",
    "git_recheck_state",
    "git_recheck_undo",
    "git_restore_file",
    "git_set_remote",
    "git_source_briefing",
    "git_source_release_span",
    "git_source_release_walk",
    "git_source_releases",
    "git_uncommitted_paths",
    "source_briefing_chat",
    "summary_freshness",
];

fn leaking(asked: &Asked<'_>) -> Vec<&'static str> {
    READS
        .iter()
        .filter(|(_, read)| read(asked).iter().any(|answer| answer.contains(PLANTED)))
        .map(|(name, _)| *name)
        .collect()
}

fn asked<'a>(scratch: &Scratch, paths: &[&'a str], commits: &[&str]) -> Asked<'a> {
    Asked {
        vault: scratch.vault(),
        paths: paths.to_vec(),
        commits: commits.iter().map(|commit| (*commit).to_string()).collect(),
    }
}

#[track_caller]
fn nothing_leaves(scratch: &Scratch, paths: &[&str], commits: &[&str]) {
    assert_eq!(leaking(&asked(scratch, paths, commits)), [""; 0]);
}

fn write(scratch: &Scratch, path: &str, text: &str) {
    let file = scratch.work.join(path);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, text).unwrap();
}

fn stage_all(scratch: &Scratch) {
    scratch.git(&["add", "-f", "--all"]);
}

fn commit_all(scratch: &Scratch, message: &str) -> String {
    stage_all(scratch);
    scratch.git(&["commit", "-qm", message]);
    scratch.git(&["rev-parse", "HEAD"])
}

/// As Finder or an agent's `mv` does it: Git is not told.
fn move_file(scratch: &Scratch, from: &str, to: &str) {
    let to = scratch.work.join(to);
    fs::create_dir_all(to.parent().unwrap()).unwrap();
    fs::rename(scratch.work.join(from), to).unwrap();
}

#[test]
fn every_git_command_the_app_registers_is_swept_or_named() {
    let registered: Vec<&str> = include_str!("../../lib.rs")
        .lines()
        .filter_map(|line| line.trim().strip_prefix("git::")?.strip_suffix(','))
        .filter_map(|command| command.rsplit("::").next())
        .collect();
    assert!(registered.len() > READS.len());
    for command in &registered {
        let is_swept = READS.iter().any(|(name, _)| name == command);
        assert!(
            is_swept != NOT_READ_HERE.contains(command),
            "{command} sends the page something: add it to READS, or say in NOT_READ_HERE why not"
        );
    }
    let known = READS.iter().map(|(name, _)| name).chain(&NOT_READ_HERE);
    assert_eq!(known.count(), registered.len(), "a listed command is gone");
}

/// The sweep finds a text that is sent, so its silence elsewhere says something.
#[test]
fn an_ordinary_documents_text_is_found_by_the_sweep() {
    let scratch = Scratch::new("sweep-control");
    write(&scratch, "a.md", "---\nkind: hunter2\n---\nThe key.\n");
    let first = commit_all(&scratch, "first");
    write(&scratch, "a.md", "---\nkind: hunter2\n---\nOur key.\n");
    let second = commit_all(&scratch, "second");
    write(&scratch, "a.md", "---\nkind: hunter2\n---\nhunter2.\n");
    let mut sent: Vec<&str> = READS.iter().map(|(name, _)| *name).collect();
    // The rows of the status carry names and states alone, the count is a number, and a commit's
    // files are names and counts of lines.
    let without_text = [
        "git_status",
        "git_incoming",
        "git_changed_file_count",
        "git_repository_history",
        "git_repository_commit",
        "git_discard_ask",
    ];
    sent.retain(|name| !without_text.contains(name) && !OF_A_STOP.contains(name));
    // Its folder cannot be planted elsewhere, see `bound_vault`.
    #[cfg(not(unix))]
    sent.retain(|name| *name != "git_change_briefing_patch");
    assert_eq!(
        leaking(&asked(&scratch, &["a.md"], &[&first, &second])),
        sent
    );
}

#[test]
fn a_file_named_for_a_secret() {
    let scratch = Scratch::new("sweep-names");
    let paths = [
        ".env",
        "credentials/a.md",
        "notes.git/.env",
        "notes.git/credentials/a.md",
        ".mcp.json",
        ".docker/config.json",
        ".vault_pass",
    ];
    for path in paths {
        write(&scratch, path, DOCUMENT);
    }
    let added = commit_all(&scratch, "added");
    for path in paths {
        write(&scratch, path, &DOCUMENT.replace("The key", "Our key"));
    }
    let changed = commit_all(&scratch, "changed");
    for path in paths {
        write(&scratch, path, DOCUMENT);
    }
    write(&scratch, "credentials/untracked.md", DOCUMENT);
    nothing_leaves(&scratch, &paths, &[&added, &changed]);
}

/// A pathspec that names the old file matches everything in the new folder.
#[test]
fn a_shown_file_that_became_a_folder_holding_a_secret() {
    let scratch = Scratch::new("sweep-folder");
    write(&scratch, "config", "plain\n");
    commit_all(&scratch, "first");
    fs::remove_file(scratch.work.join("config")).unwrap();
    write(&scratch, "config/.env", DOTENV);
    stage_all(&scratch);
    nothing_leaves(&scratch, &["config"], &[]);
    let commit = commit_all(&scratch, "folder");
    write(&scratch, "config/.env", &format!("{DOTENV}MORE=1\n"));
    nothing_leaves(&scratch, &["config"], &[&commit]);
}

#[test]
fn an_object_id_that_is_no_commit() {
    let scratch = Scratch::new("sweep-ids");
    write(&scratch, "docs/a.md", "note\n");
    write(&scratch, ".env", DOTENV);
    commit_all(&scratch, "first");
    let blob = scratch.git(&["rev-parse", "HEAD:.env"]);
    let tree = scratch.git(&["rev-parse", "HEAD^{tree}"]);
    scratch.git(&["tag", "-a", "v1", "-m", "hunter2 in a tag's message"]);
    let tag = scratch.git(&["rev-parse", "v1"]);
    let mut asked = asked(
        &scratch,
        &["docs/a.md"],
        &[&blob, &blob[..4], &blob[..7], &tree, &tag],
    );
    asked.vault = scratch.work.join("docs").to_string_lossy().into_owned();
    assert_eq!(leaking(&asked), [""; 0]);
}

#[cfg(unix)]
#[test]
fn a_link_inside_the_folder_to_a_secret() {
    use std::os::unix::fs::symlink;
    let scratch = Scratch::new("sweep-links");
    write(&scratch, "notes/a.md", "note\n");
    write(&scratch, "credentials/a.md", DOCUMENT);
    let first = commit_all(&scratch, "first");
    fs::remove_dir_all(scratch.work.join("notes")).unwrap();
    symlink("credentials", scratch.work.join("notes")).unwrap();
    symlink("credentials/a.md", scratch.work.join("file.md")).unwrap();
    let paths = ["notes", "notes/a.md", "file.md"];
    nothing_leaves(&scratch, &paths, &[&first]);
    let links = commit_all(&scratch, "links");
    nothing_leaves(&scratch, &paths, &[&first, &links]);
}

#[test]
fn a_merge_of_a_branch_that_renamed_a_secret() {
    let scratch = Scratch::new("sweep-merge");
    scratch.git(&["switch", "-q", "-c", "side"]);
    write(&scratch, "credentials/a.md", DOCUMENT);
    commit_all(&scratch, "secret");
    move_file(&scratch, "credentials/a.md", "settings.md");
    commit_all(&scratch, "rename");
    move_file(&scratch, "settings.md", "server.md");
    commit_all(&scratch, "rename again");
    write(
        &scratch,
        "server.md",
        "All of it is new, but for hunter2.\n",
    );
    commit_all(&scratch, "edit");
    scratch.git(&["switch", "-q", "main"]);
    scratch.commit("else.md", "else");
    scratch.git(&["merge", "-q", "--no-ff", "-m", "merge", "side"]);
    let merge = scratch.git(&["rev-parse", "HEAD"]);
    nothing_leaves(&scratch, &["server.md"], &[&merge]);
    let rows = git_history(scratch.vault(), Some(1), None).unwrap();
    let row = &serde_json::to_value(rows).unwrap()[0];
    assert_eq!(row["words"], serde_json::Value::Null, "a count of its text");
}

/// At the renaming commit alone: in a later one it is an ordinary file.
#[test]
fn a_secret_renamed_in_one_change() {
    let edited = DOCUMENT.replace("hunter2-slug", "hunter2-new");
    let around = format!(
        "# Settings of the server\n\n{}{DOCUMENT}",
        "More.\n\n".repeat(40)
    );
    for (name, text, over) in [
        ("sweep-renamed", None, None),
        ("sweep-edited", Some(edited.as_str()), None),
        ("sweep-over", None, Some("An older note.\n")),
    ] {
        let scratch = Scratch::new(name);
        write(&scratch, "credentials/a.md", DOCUMENT);
        if let Some(over) = over {
            write(&scratch, "settings.md", over);
        }
        commit_all(&scratch, "secret");
        scratch.git(&["mv", "-f", "credentials/a.md", "settings.md"]);
        if let Some(text) = text {
            write(&scratch, "settings.md", text);
        }
        nothing_leaves(&scratch, &["settings.md"], &[]);
        let commit = commit_all(&scratch, "rename");
        nothing_leaves(&scratch, &["settings.md"], &[&commit]);
    }
    let scratch = Scratch::new("sweep-around");
    write(&scratch, "credentials/a.md", DOCUMENT);
    commit_all(&scratch, "secret");
    scratch.git(&["mv", "credentials/a.md", "settings.md"]);
    write(&scratch, "settings.md", &around);
    nothing_leaves(&scratch, &["settings.md"], &[]);
}

/// Its text still stands in the folder, though the commit that arrives left an ordinary one.
#[test]
fn a_commit_that_arrives_for_a_secret_renamed_here() {
    let scratch = Scratch::new("sweep-arrives");
    write(&scratch, "credentials/a.md", DOCUMENT);
    commit_all(&scratch, "secret");
    scratch.git(&["mv", "credentials/a.md", "settings.md"]);
    let here = commit_all(&scratch, "rename");
    write(&scratch, "settings.md", "---\nkind: note\n---\nPlain.\n");
    let there = commit_all(&scratch, "edit");
    scratch.git(&["update-ref", "refs/remotes/origin/main", &there]);
    scratch.git(&["reset", "-q", "--hard", &here]);
    follow_origin(&scratch.work, "main");

    let arriving = json!(git_incoming(scratch.vault()).unwrap());
    assert_eq!(arriving["commits"][0]["files"][0]["path"], "settings.md");
    assert!(!arriving.to_string().contains(PLANTED), "{arriving}");
}

/// Larger than Git's least size for a file it reads as rewritten.
#[test]
fn a_large_secret_edited_and_moved_over_a_document() {
    let scratch = Scratch::new("sweep-over-edited");
    let lines = |word: &str| -> String { (0..40).map(|n| format!("{word} line {n}\n")).collect() };
    write(&scratch, ".env", &format!("{DOTENV}{}", lines("env")));
    write(&scratch, "settings.md", &lines("old"));
    commit_all(&scratch, "both");
    scratch.git(&["mv", "-f", ".env", "settings.md"]);
    write(
        &scratch,
        "settings.md",
        &format!("{DOTENV}{}end\n", lines("env")),
    );
    nothing_leaves(&scratch, &["settings.md"], &[]);
    let commit = commit_all(&scratch, "over");
    nothing_leaves(&scratch, &["settings.md"], &[&commit]);
}

#[test]
fn a_rename_the_repositorys_own_settings_would_hide() {
    let scratch = Scratch::new("sweep-limit");
    let lines = |word: &str| -> String { (0..12).map(|n| format!("{word} line {n}\n")).collect() };
    write(&scratch, ".env", &format!("{DOTENV}{}", lines("env")));
    write(&scratch, "b.md", &lines("b"));
    commit_all(&scratch, "first");
    scratch.git(&["config", "diff.renameLimit", "1"]);
    scratch.git(&["config", "diff.renames", "false"]);
    scratch.git(&["config", "status.renames", "false"]);
    scratch.git(&["mv", ".env", "settings.md"]);
    scratch.git(&["mv", "b.md", "c.md"]);
    write(
        &scratch,
        "settings.md",
        &format!("{DOTENV}{}end\n", lines("env")),
    );
    write(&scratch, "c.md", &format!("{}end\n", lines("b")));
    nothing_leaves(&scratch, &["settings.md"], &[]);
    let commit = commit_all(&scratch, "both renamed");
    nothing_leaves(&scratch, &["settings.md"], &[&commit]);
}

#[test]
fn a_secret_moved_without_git() {
    for (name, vault, to) in [
        ("sweep-mv", "", "settings.md"),
        ("sweep-mv-over", "", "one.md"),
        ("sweep-mv-in", "docs", "docs/settings.md"),
    ] {
        let scratch = Scratch::new(name);
        write(&scratch, "credentials/a.md", DOCUMENT);
        write(&scratch, "docs/plain.md", "plain\n");
        let first = commit_all(&scratch, "secret");
        move_file(&scratch, "credentials/a.md", to);
        let commits: &[&str] = if vault.is_empty() { &[&first] } else { &[] };
        let mut asked = asked(&scratch, &[to], commits);
        asked.vault = Path::new(&asked.vault)
            .join(vault)
            .to_string_lossy()
            .into_owned();
        assert_eq!(leaking(&asked), [""; 0], "{name}");
    }
}

/// Puts another text under the name that the secret left.
type Fill<'a> = &'a dyn Fn(&Scratch);

/// The bytes are the committed ones: what went is the text and not the name.
#[test]
fn a_secret_moved_while_its_name_is_filled_again() {
    const FILLED: &str = "TOKEN=\nPORT=\nHOST=\n";
    let new = |scratch: &Scratch| write(scratch, ".env", FILLED);
    let swapped = |scratch: &Scratch| {
        move_file(scratch, "settings.md", "aside");
        move_file(scratch, ".env", "settings.md");
        move_file(scratch, "aside", ".env");
    };
    #[cfg(unix)]
    let linked = |scratch: &Scratch| {
        std::os::unix::fs::symlink("settings.md", scratch.work.join(".env")).unwrap();
    };
    let cases: &[(&str, Option<&str>, Fill<'_>)] = &[
        ("sweep-filled", None, &new),
        ("sweep-swapped", Some("An older note.\n"), &swapped),
        #[cfg(unix)]
        ("sweep-linked", None, &linked),
    ];
    for &(name, before, fill) in cases {
        let scratch = Scratch::new(name);
        write(&scratch, ".env", DOTENV);
        if let Some(before) = before {
            write(&scratch, "settings.md", before);
        }
        commit_all(&scratch, "secret");
        if before.is_none() {
            move_file(&scratch, ".env", "settings.md");
        }
        fill(&scratch);
        nothing_leaves(&scratch, &["settings.md"], &[]);
        stage_all(&scratch);
        nothing_leaves(&scratch, &["settings.md"], &[]);
        let commit = commit_all(&scratch, "filled");
        nothing_leaves(&scratch, &["settings.md"], &[&commit]);
    }
}

/// Before the last commit as after it.
#[test]
fn a_merge_stopped_on_another_file() {
    let scratch = Scratch::new("sweep-open-merge");
    write(&scratch, "a.md", "base\n");
    commit_all(&scratch, "base");
    for (side, message) in [("side", "rename"), ("other", "nothing secret")] {
        scratch.git(&["switch", "-q", "-c", side, "main"]);
        if side == "side" {
            write(&scratch, ".env", DOTENV);
            commit_all(&scratch, "secret");
            scratch.git(&["mv", ".env", "settings.md"]);
        }
        write(&scratch, "a.md", &format!("{side}\n"));
        commit_all(&scratch, message);
    }
    let merge = Command::new("git")
        .args(["merge", "-q", "--no-ff", "side"])
        .current_dir(&scratch.work)
        .output()
        .unwrap();
    assert!(!merge.status.success(), "the merge stops");
    let asked_of = |commits| asked(&scratch, &["settings.md"], commits);
    // The file is in no commit of this branch yet, so only the uncommitted reads hold it.
    assert_eq!(leaking(&asked_of(&[])), [""; 0]);
    let open = answered(git_diff(scratch.vault(), None));
    write(&scratch, "a.md", "both\n");
    let merge = commit_all(&scratch, "settled");
    assert_eq!(leaking(&asked_of(&[&merge])), [""; 0]);
    let done = answered(git_commit_diff(scratch.vault(), merge));
    let names = |answer: &str| serde_json::from_str::<Value>(answer).unwrap()["withheld"].clone();
    assert_eq!(
        (names(&open), names(&done)),
        (json!([".env", "settings.md"]), names(&open))
    );
}

/// The file in conflict came from a secret one on their side alone, which only that change says.
#[test]
fn a_conflict_in_a_file_that_a_secret_was_renamed_to() {
    for act in ["merge", "cherry-pick", "am"] {
        let scratch = stopped_beside_a_renamed_secret(act, "Their key.\n");
        let stopped = answered(git_stopped(scratch.vault()));
        assert!(stopped.contains("settings.png"), "{stopped}");
        nothing_leaves(&scratch, &["settings.png", ".env", "a.md"], &[]);
        if act == "am" {
            // Of a mailed patch nobody can say which file holds the secret text, so none is shown.
            continue;
        }
        // What an ordinary file beside it says is sent.
        let scratch = stopped_beside_a_renamed_secret(act, "The key is hunter2.\n");
        let sent = answered(git_conflict_lines(scratch.vault(), "a.md".to_string()));
        assert!(sent.contains(PLANTED), "{act}: {sent}");
    }
}

fn stopped_beside_a_renamed_secret(act: &str, theirs: &str) -> Scratch {
    let scratch = Scratch::new("sweep-stop");
    write(&scratch, ".env", DOTENV);
    write(&scratch, "a.md", "The key.\n");
    commit_all(&scratch, "base");
    scratch.git(&["switch", "-q", "-c", "side"]);
    scratch.git(&["mv", ".env", "settings.png"]);
    write(&scratch, "a.md", theirs);
    commit_all(&scratch, "renamed");
    scratch.git(&["switch", "-q", "main"]);
    write(&scratch, ".env", &DOTENV.replace("PORT=1", "PORT=2"));
    write(&scratch, "settings.png", "\0another picture\n");
    write(&scratch, "a.md", "Our key.\n");
    commit_all(&scratch, "edited");
    let mut stop = Command::new("git");
    if act == "am" {
        let mail = scratch.git(&["format-patch", "-1", "--stdout", "side"]);
        fs::write(scratch.work.join(".git/one.mbox"), mail + "\n").unwrap();
        stop.args(["am", "-q", "--3way", ".git/one.mbox"]);
    } else {
        stop.args([act, "side"]);
    }
    let ended = stop.current_dir(&scratch.work).output();
    assert!(!ended.unwrap().status.success(), "{act} stops");
    scratch
}

/// A clone made without contents cannot compare the file with the text that went.
#[test]
fn a_secret_whose_text_is_not_on_this_computer() {
    let scratch = Scratch::new("sweep-partial");
    write(&scratch, ".env", DOTENV);
    commit_all(&scratch, "secret");
    scratch.git(&["config", "uploadpack.allowFilter", "true"]);
    let origin = format!("file://{}", scratch.work.to_string_lossy());
    let clone = scratch.work.parent().unwrap().join("clone");
    let to = clone.to_string_lossy().into_owned();
    let bare = ["clone", "-q", "--filter=blob:none", "--no-checkout"];
    scratch.git(&[&bare[..], &[&origin, &to]].concat());
    fs::write(clone.join("settings.md"), DOTENV).unwrap();
    let mut asked = asked(&scratch, &["settings.md"], &[]);
    asked.vault = to;
    assert_eq!(leaking(&asked), [""; 0]);
}

/// macOS has Git compose a name it is asked for, so the other form of a withheld one is that file.
#[test]
fn a_withheld_name_in_its_other_unicode_form() {
    const COMPOSED: &str = "\u{c124}\u{c815}.md";
    const LOOSE: &str = "\u{1109}\u{1165}\u{11af}\u{110c}\u{1165}\u{11bc}.md";
    let folder = "cafe\u{301}";
    let scratch = Scratch::new("sweep-unicode");
    write(&scratch, ".env", DOTENV);
    write(&scratch, "caf\u{e9}/.env", DOTENV);
    write(&scratch, COMPOSED, "An older note.\n");
    let first = commit_all(&scratch, "first");
    scratch.git(&["mv", "-f", ".env", COMPOSED]);
    write(&scratch, "caf\u{e9}/.env", &format!("{DOTENV}MORE=1\n"));
    let paths = [LOOSE, folder];
    nothing_leaves(&scratch, &paths, &[]);
    let commit = commit_all(&scratch, "second");
    nothing_leaves(&scratch, &paths, &[&first, &commit]);
}

/// Their text goes to an agent's provider: from the cited file's commit to the newest.
#[test]
fn a_cited_file_that_a_secret_passed_through() {
    let scratch = Scratch::new("sweep-cited");
    write(&scratch, "config/.env", DOTENV);
    write(&scratch, ".env", DOTENV);
    write(&scratch, ".env.local", DOTENV);
    write(&scratch, "over.txt", "An older note.\n");
    let first = commit_all(&scratch, "first");
    fs::remove_dir_all(scratch.work.join("config")).unwrap();
    write(&scratch, "config", "plain\n");
    scratch.git(&["mv", ".env", "into.txt"]);
    scratch.git(&["mv", "-f", ".env.local", "over.txt"]);
    write(&scratch, "keys/.env", DOTENV);
    commit_all(&scratch, "moved");
    write(&scratch, "into.txt", "All of it is new, but for hunter2.\n");
    commit_all(&scratch, "edited");
    let paths = [
        "config",
        "config/",
        "keys",
        "./keys",
        "keys/.env",
        "into.txt",
        "over.txt",
    ];
    let mut leaving = leaking(&asked(&scratch, &paths, &[]));
    // The last commit alone is of an ordinary file, and its own diff is shown.
    leaving.retain(|name| name.starts_with("git_recheck") || name.contains("briefing"));
    assert_eq!(leaving, [""; 0]);
    for path in paths {
        let request =
            serde_json::from_value(json!({ "commit": first, "path": path, "earlierNames": [] }))
                .unwrap();
        let answer = answered(git_recheck_diffs(scratch.vault(), vec![request], 400));
        let answer: Value = serde_json::from_str(&answer).unwrap();
        assert_eq!(
            (&answer[0]["refused"], &answer[0]["diff"]),
            (&json!(true), &Value::Null),
            "{path}"
        );
    }
}

fn cited(scratch: &Scratch, commit: &str, path: &str) -> Value {
    let request =
        serde_json::from_value(json!({ "commit": commit, "path": path, "earlierNames": [] }))
            .unwrap();
    let answer = answered(git_recheck_diffs(scratch.vault(), vec![request], 400));
    serde_json::from_str::<Value>(&answer).unwrap()[0].clone()
}

fn assert_refused(answer: &Value, how: &str) {
    let sent = ["refused", "diff", "lines", "cut"].map(|field| answer[field].clone());
    assert_eq!(
        sent,
        [json!(true), Value::Null, json!(0), json!(false)],
        "{how}"
    );
}

/// Git pairs none of these with the file the text came from; the lines are still its own.
#[test]
fn a_cited_file_that_holds_a_secret_files_lines() {
    let prose = "A sentence about the server.\n".repeat(40);
    let edited = format!("{DOTENV}MORE=1\n");
    let ways = [
        ("moved over it and edited", edited.clone(), None),
        ("the name filled again", edited, Some("TOKEN=\n")),
        ("prose around it", format!("{prose}{DOTENV}"), None),
        ("copied", format!("{prose}{DOTENV}"), Some(DOTENV)),
        (
            "indented in a longer line",
            format!("{prose}\texport TOKEN = hunter2 # it\n"),
            None,
        ),
        ("a short line alone", "PORT=1\n".into(), None),
    ];
    for (how, text, left) in ways {
        let scratch = Scratch::new("sweep-lines");
        write(&scratch, ".env", DOTENV);
        write(&scratch, "settings.txt", "An older note.\n");
        let first = commit_all(&scratch, "first");
        scratch.git(&["mv", "-f", ".env", "settings.txt"]);
        write(&scratch, "settings.txt", &text);
        if let Some(left) = left {
            write(&scratch, ".env", left);
        }
        commit_all(&scratch, "second");
        assert_refused(&cited(&scratch, &first, "settings.txt"), how);
    }
}

/// The secret is in neither end of the range: a branch brought it, and the merge took it away.
#[test]
fn a_cited_file_that_a_merge_gave_a_secret_files_lines() {
    for is_older in [false, true] {
        let scratch = Scratch::new("sweep-merge-lines");
        write(&scratch, "a.md", "first\n");
        if is_older {
            write(&scratch, ".env", DOTENV);
        }
        let mut first = commit_all(&scratch, "first");
        scratch.git(&["switch", "-q", "-c", "side"]);
        write(&scratch, "b.md", "side\n");
        write(&scratch, ".env", DOTENV);
        commit_all(&scratch, "side");
        scratch.git(&["switch", "-q", "main"]);
        write(&scratch, "settings.txt", "An older note.\n");
        if is_older {
            fs::remove_file(scratch.work.join(".env")).unwrap();
        }
        let main = commit_all(&scratch, "main");
        if is_older {
            first = main;
        }
        scratch.git(&["merge", "-q", "--no-ff", "--no-commit", "side"]);
        let _ = fs::remove_file(scratch.work.join(".env"));
        write(&scratch, "settings.txt", DOTENV);
        commit_all(&scratch, "merge");
        assert_refused(&cited(&scratch, &first, "settings.txt"), "merge");
    }
}

/// Only one end of the range holds the secret: the newest commit wrote it, or the document's commit
/// did and the branch was rewritten without it since.
#[test]
fn a_cited_file_with_the_lines_of_a_secret_at_one_end() {
    for is_rewritten in [false, true] {
        let scratch = Scratch::new("sweep-one-end");
        write(&scratch, "settings.txt", "An older note.\n");
        let mut first = commit_all(&scratch, "first");
        write(&scratch, ".env", DOTENV);
        if is_rewritten {
            let second = commit_all(&scratch, "second");
            scratch.git(&["reset", "-q", "--hard", &first]);
            first = second;
        }
        write(&scratch, "settings.txt", &format!("A note.\n{DOTENV}"));
        commit_all(&scratch, "third");
        assert_refused(&cited(&scratch, &first, "settings.txt"), "one end");
    }
}

/// Git repeats a line above a change beside its place, cut to its first bytes.
#[test]
fn a_cited_file_whose_diff_repeats_a_secret_files_line() {
    let long = format!("TOKEN=hunter2{}", "x".repeat(100));
    let scratch = Scratch::new("sweep-repeated");
    let body = |last: &str| format!("export {long}\n{}{last}\n", " a\n".repeat(20));
    write(&scratch, ".env", &long);
    write(&scratch, "settings.txt", &body("old"));
    let first = commit_all(&scratch, "first");
    write(&scratch, "settings.txt", &body("new"));
    commit_all(&scratch, "second");
    assert_refused(&cited(&scratch, &first, "settings.txt"), "repeated");
}

/// A secret file's text that is not on this computer cannot be looked for.
#[test]
fn a_cited_file_beside_a_secret_that_cannot_be_read() {
    let scratch = Scratch::new("sweep-unread-lines");
    write(&scratch, ".env", DOTENV);
    write(&scratch, "a.md", "old\n");
    let first = commit_all(&scratch, "first");
    write(&scratch, "a.md", "new\n");
    commit_all(&scratch, "second");
    assert_eq!(cited(&scratch, &first, "a.md")["refused"], json!(false));
    let id = scratch.git(&["rev-parse", "HEAD:.env"]);
    let (folder, file) = id.split_at(2);
    fs::remove_file(scratch.work.join(".git/objects").join(folder).join(file)).unwrap();
    assert_refused(&cited(&scratch, &first, "a.md"), "unread");
}

/// What brackets, short words and statements share with a secret file is not its text.
#[test]
fn a_cited_file_that_shares_only_code_with_a_secret_file() {
    let shared = "use super::*;\n  }\n\n  );\nreturn null;\ncontinue;\nend\n";
    let scratch = Scratch::new("sweep-code");
    write(
        &scratch,
        "tokens/read.ts",
        &format!("const token = 'hunter2';\n{shared}"),
    );
    write(&scratch, "a.ts", "one();\n");
    let first = commit_all(&scratch, "first");
    write(&scratch, "a.ts", &format!("one();\n{shared}"));
    commit_all(&scratch, "second");
    let answer = cited(&scratch, &first, "a.ts");
    assert_eq!(answer["refused"], json!(false));
    assert!(answer["diff"].as_str().unwrap().contains("return null;"));
}

/// Checked out with the line breaks another system asks for.
#[test]
fn a_secret_moved_without_git_with_other_line_breaks() {
    let scratch = Scratch::new("sweep-breaks");
    write(&scratch, "credentials/a.md", DOCUMENT);
    let first = commit_all(&scratch, "secret");
    fs::remove_file(scratch.work.join("credentials/a.md")).unwrap();
    write(&scratch, "settings.md", &DOCUMENT.replace('\n', "\r\n"));
    nothing_leaves(&scratch, &["settings.md"], &[&first]);
}
