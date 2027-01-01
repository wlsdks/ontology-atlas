//! Where the tasks of a repository stand for a reader of their changes.

use super::*;
use crate::tasks::folders::{Standing, TaskFolders};

impl Desk {
    fn folders(&self) -> TaskFolders {
        self.work.task_folders(&self.at("shop")).unwrap()
    }

    fn stands(&self, id: Uuid) -> Standing {
        let tasks = self.folders().tasks;
        tasks.into_iter().find(|one| one.id == id).unwrap().stands
    }
}

#[test]
fn each_task_of_the_repository_tells_where_it_stands_and_where_it_began() {
    let desk = Desk::new();
    desk.repository("other");
    let task = desk.started("fix the payment");
    let elsewhere = desk.start_in(&desk.at("other"), "another repository");
    let folders = desk.folders();
    assert_eq!(folders.main_line, ["refs/heads/main"]);
    let ids: Vec<Uuid> = folders.tasks.iter().map(|one| one.id).collect();
    assert_eq!(ids, [task.id], "not {}", elsewhere.id);
    let at = Standing::At {
        folder: task.folder.clone(),
        began_at: task.commit.clone(),
    };
    assert_eq!(desk.stands(task.id), at);

    // A lock someone set keeps Git from removing the folder, which is as good as before.
    let folder = task.folder.to_str().unwrap();
    git(&desk.at("shop"), &["worktree", "lock", folder]);
    assert_eq!(desk.stands(task.id), at);
    git(&desk.at("shop"), &["worktree", "unlock", folder]);
    let unfinished = ["worktree", "lock", "--reason", "initializing", folder];
    git(&desk.at("shop"), &unfinished);
    assert_eq!(desk.stands(task.id), Standing::NotMade);
    git(&desk.at("shop"), &["worktree", "unlock", folder]);
    fs::remove_dir_all(&task.folder).unwrap();
    assert_eq!(desk.stands(task.id), Standing::Gone);
}

#[test]
fn a_task_of_an_earlier_run_is_found_from_any_checkout_and_one_taken_off_is_not() {
    let mut desk = Desk::new();
    let task = desk.started("fix the payment");
    desk.restart();
    let id = desk.work.list().unwrap()[0].id;
    let began_at = task.commit.clone();
    let folder = task.folder.clone();
    assert_eq!(desk.stands(id), Standing::At { folder, began_at });
    let from_the_worktree = desk.work.task_folders(&task.folder).unwrap();
    assert_eq!(from_the_worktree.tasks.len(), 1);

    desk.work.take_off(id).unwrap();
    assert_eq!(desk.folders().tasks, []);
}

#[test]
fn a_moved_folder_is_read_where_it_is_and_one_nobody_can_tell_of_is_not_called_gone() {
    let mut desk = Desk::new();
    let task = desk.started("fix the payment");
    let shop = desk.at("shop");
    let moved = desk.at("moved");
    let [from, to] = [&task.folder, &moved].map(|folder| folder.to_str().unwrap());
    git(&shop, &["worktree", "move", from, to]);
    let at = Standing::At {
        folder: moved.clone(),
        began_at: task.commit.clone(),
    };
    assert_eq!(desk.stands(task.id), at);

    // Started from a worktree that is not there any more.
    git(&shop, &["worktree", "move", to, from]);
    let aside = desk.at("aside");
    git(&shop, &["worktree", "add", "-q", aside.to_str().unwrap()]);
    let second = desk.start_in(&aside, "fix the basket");
    git(&shop, &["worktree", "remove", aside.to_str().unwrap()]);
    desk.restart();
    let rows = desk.work.list().unwrap();
    let second = rows.iter().find(|row| row.session == second.session);
    let second = second.unwrap();
    assert!(matches!(desk.stands(second.id), Standing::At { .. }));

    fs::remove_dir_all(&second.folder).unwrap();
    fs::create_dir(&second.folder).unwrap();
    assert_eq!(desk.stands(second.id), Standing::Unknown);
}

#[test]
fn the_branch_of_the_main_checkout_is_the_base_where_no_usual_name_and_no_remote_is() {
    let desk = Desk::new();
    let shop = desk.at("shop");
    git(&shop, &["branch", "-m", "trunk"]);
    let task = desk.started("fix the payment");
    assert_eq!(desk.folders().main_line, ["refs/heads/trunk"]);
    let from_the_worktree = desk.work.task_folders(&task.folder).unwrap();
    assert_eq!(from_the_worktree.main_line, ["refs/heads/trunk"]);

    git(&shop, &["remote", "add", "origin", "nowhere"]);
    assert!(
        desk.folders().main_line.is_empty(),
        "a remote may have another"
    );
}
