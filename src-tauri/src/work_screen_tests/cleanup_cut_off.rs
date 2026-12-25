//! A removal that an Atlas began and never ended, as Needs you tells the person of it.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use act_door::Door;
use atlas_contract::{Budget, Fetches};
use serde_json::{Value, json};

use super::scenes::{Atlas, Merged, REMOVAL};
use crate::compositions::cut_off_acts::operations::ActsCutOff;
use crate::compositions::cut_off_acts::reads::Reads;

fn arg(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn line_words(data: &Path) -> Vec<String> {
    let lines = fs::read_to_string(data.join("acts.log")).unwrap();
    lines
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .map(|line| line["became"].as_str().unwrap_or("will").to_string())
        .collect()
}

/// What Needs you is told.
fn cut_off(door: &Door, repo: &Merged) -> Value {
    let reads = Reads::through(door.clone(), |folder| Some(PathBuf::from(folder)));
    let budget = Budget::of(Duration::from_secs(5));
    let project = json!({ "openFolder": *repo.dir, "codeFolder": repo.main });
    let input = serde_json::from_value(project).unwrap();
    let Ok(told) = Fetches::<ActsCutOff>::fetch(&reads, input, &budget) else {
        panic!("the log was not read");
    };
    serde_json::to_value(told).unwrap()
}

const PLANTED: &str = "ATLAS_TEST_CLEANUP_STOPS_IN";

/// What another process of these tests does until it is killed; nothing in an ordinary run.
#[test]
fn removes_until_it_is_killed() {
    let Some(repository) = std::env::var_os(PLANTED).map(PathBuf::from) else {
        return;
    };
    let atlas = Atlas::over(&repository.join("atlas"));
    let input = json!({ "repositoryPath": repository.join("main") });
    let removal = atlas.acts.offer(REMOVAL, &input).unwrap();
    let _ = atlas.acts.pressed(&removal);
}

#[test]
fn an_atlas_that_stops_before_git_changed_anything_leaves_a_line_without_an_ending() {
    let repo = Merged::new("door-stop");
    let path = &repo.worktree;
    let stand_ins = repo.dir.join("stand-ins");
    fs::create_dir(&stand_ins).unwrap();
    let (arrived, hold) = (repo.dir.join("arrived"), repo.dir.join("hold"));
    fs::write(&hold, "").unwrap();
    let search_path = std::env::var("PATH").unwrap();
    test_git_settings::write_stand_in(
        &stand_ins.join("git"),
        &format!(
            "for argument in \"$@\"; do if [ \"$argument\" = remove ]; then\n\
             : > '{}'; i=0; while [ -e '{}' ] && [ $i -lt 1200 ]; do i=$((i+1)); sleep 0.05; done; exit 1\n\
             fi; done\n\
             PATH='{search_path}' exec git \"$@\"",
            arg(&arrived),
            arg(&hold),
        ),
    );
    let test = "work_screen_tests::cleanup_cut_off::removes_until_it_is_killed";
    let mut atlas = Command::new(std::env::current_exe().unwrap())
        .args([test, "--exact", "--nocapture"])
        .env(PLANTED, &*repo.dir)
        .env("PATH", format!("{}:{search_path}", arg(&stand_ins)))
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let late = Instant::now() + Duration::from_secs(60);
    while !arrived.exists() && Instant::now() < late {
        std::thread::sleep(Duration::from_millis(20));
    }
    let has_arrived = arrived.exists();
    atlas.kill().unwrap();
    atlas.wait().unwrap();
    fs::remove_file(&hold).unwrap();

    assert!(has_arrived, "Git was never asked to remove");
    let next = Atlas::over(&repo.data());
    let told = cut_off(&next.door, &repo);
    let [one] = told.as_array().unwrap().as_slice() else {
        panic!("one change without an ending: {told}");
    };
    assert_eq!(
        (&one["act"], &one["on"]),
        (&json!(REMOVAL), &json!("feat/one"))
    );
    assert_eq!(
        (&one["inOpenFolder"], &one["inCodeFolder"]),
        (&json!(false), &json!(true))
    );
    assert_eq!(line_words(&repo.data()), ["will"]);
    next.door.seen(one["id"].as_str().unwrap(), 0).unwrap();
    assert_eq!(cut_off(&next.door, &repo), json!([]));
    drop(next);
    assert_eq!(cut_off(&Atlas::over(&repo.data()).door, &repo), json!([]));
    assert_eq!(line_words(&repo.data()), ["will", "seen"]);
    assert!(
        path.join("feat-one.md").exists() && repo.main.join(".git/refs/heads/feat/one").exists()
    );
}
