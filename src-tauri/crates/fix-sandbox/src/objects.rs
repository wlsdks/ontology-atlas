//! A sandboxed command writes Git objects only to the fix's own store (`sandbox::private_objects`);
//! the repository's shared store stays read-only to it, so no command can delete or overwrite an
//! object the person's branches need. Once a command ends, outside the sandbox, Git itself copies
//! what is new into the shared store: `pack-objects` reads the fix's store and `unpack-objects`
//! names each object again from its content, so a file planted under a wrong name cannot pass for
//! an object it is not. The fix's branch and index then resolve in the person's own Git.
//!
//! The command may still run in the background when this happens, and it wrote the store, so the
//! store is trusted for nothing: links are removed first (`end`), a store still holding one is
//! refused, and the reading half runs in the same sandbox, writing nothing, so even a link
//! swapped in after the check leads only to what the command could read itself.

use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::sandbox::{private_objects, read_only_git};
use crate::scope::Scope;

/// The first link inside `folder`, read without following any. Anything but a file, a folder or
/// a link (a pipe would stall Git), and any folder that cannot be read, is an error: the walk
/// must see everything Git outside the sandbox could pass through.
pub(crate) fn first_link(folder: &Path) -> Result<Option<PathBuf>, String> {
    let failed = |err: std::io::Error| format!("{}: {err}", folder.display());
    for entry in std::fs::read_dir(folder).map_err(failed)? {
        let entry = entry.map_err(failed)?;
        let kind = entry.file_type().map_err(failed)?;
        if kind.is_symlink() {
            return Ok(Some(entry.path()));
        }
        if kind.is_dir() {
            if let Some(link) = first_link(&entry.path())? {
                return Ok(Some(link));
            }
        } else if !kind.is_file() {
            return Err(format!("{}: not a file or folder", entry.path().display()));
        }
    }
    Ok(None)
}

/// `git` with only what these commands need: the repository's `.git`, the search path and home.
fn git(scope: &Scope, args: &[&str]) -> Command {
    let mut command = Command::new("git");
    command
        .env_clear()
        .args(args)
        .env("GIT_DIR", &scope.places.common_folder);
    if !scope.path.is_empty() {
        command.env("PATH", &scope.path);
    }
    if let Some(home) = &scope.hidden.home {
        command.env("HOME", home);
    }
    command.env("GIT_TERMINAL_PROMPT", "0");
    command
}

fn output(mut command: Command, input: &[u8]) -> Result<Vec<u8>, String> {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|err| format!("objects-failed:{err}"))?;
    // Written on its own thread: a pack larger than the pipe would otherwise wait on both ends.
    let writer = child.stdin.take().map(|mut stdin| {
        let input = input.to_vec();
        std::thread::spawn(move || stdin.write_all(&input))
    });
    let done = child
        .wait_with_output()
        .map_err(|err| format!("objects-failed:{err}"))?;
    if let Some(writer) = writer {
        let _ = writer.join();
    }
    if !done.status.success() {
        let said = String::from_utf8_lossy(&done.stderr);
        return Err(format!(
            "objects-failed:{}",
            said.lines().next().unwrap_or("git").trim()
        ));
    }
    Ok(done.stdout)
}

/// Copies every object in the fix's own store into the repository's shared store. Objects the
/// shared store already holds are skipped by `unpack-objects`.
pub fn keep_new_objects(scope: &Scope) -> Result<(), String> {
    let private = private_objects(&scope.places);
    match std::fs::symlink_metadata(&private) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Ok(meta) if meta.is_dir() => {}
        _ => return Err("objects-refused:the fix's object store is not a folder".to_string()),
    }
    if std::fs::symlink_metadata(private.join("info")).is_ok() {
        return Err("objects-refused:the fix's object store names other stores".to_string());
    }
    if let Some(link) = first_link(&private)? {
        let inside = link.strip_prefix(&private).unwrap_or(&link).display();
        return Err(format!(
            "objects-refused:a link in the fix's object store ({inside})"
        ));
    }
    let list = read_only_git(
        scope,
        &[
            "cat-file",
            "--batch-all-objects",
            "--batch-check=%(objectname)",
        ],
    );
    let ids = output(list, &[])?;
    if ids.is_empty() {
        return Ok(());
    }
    let shared = scope.places.common_folder.join("objects");
    let mut pack = read_only_git(scope, &["pack-objects", "--stdout", "-q"]);
    pack.env("GIT_ALTERNATE_OBJECT_DIRECTORIES", &shared);
    let packed = output(pack, &ids)?;
    output(git(scope, &["unpack-objects", "-q"]), &packed)?;
    Ok(())
}
