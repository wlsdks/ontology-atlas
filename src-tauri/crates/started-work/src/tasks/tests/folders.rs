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
    desk.open_again();
    let id = desk.work.list().unwrap()[0].id;
    let began_at = task.commit.clone();
    let folder = task.folder.clone();
    assert_eq!(desk.stands(id), Standing::At { folder, began_at });
    let from_the_worktree = desk.work.task_folders(&task.folder).unwrap();
    assert_eq!(from_the_worktree.tasks.len(), 1);

    desk.work.take_off(id).unwrap();
    assert_eq!(desk.folders().tasks, []);
}
