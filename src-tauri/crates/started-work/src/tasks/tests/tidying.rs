use super::*;
use crate::tidied::{HeldChanges, Tidied};

const COMMIT: &str = "0123456789012345678901234567890123456789";

fn tidied(desk: &Desk, files: usize) -> Tidied {
    Tidied {
        at: 5,
        main: desk.at("shop"),
        head: git(&desk.at("shop"), &["rev-parse", "HEAD"]),
        name: format!("refs/atlas/tidied/x/{COMMIT}"),
        changes: (files > 0).then(|| HeldChanges {
            commit: COMMIT.into(),
            files,
        }),
        comes_back: false,
    }
}

/// A task whose agent has ended.
fn rests(desk: &Desk) -> StartedTask {
    let task = desk.started("Login: remember me");
    desk.wait_for_agent(task.id, Agent::Running);
    assert_eq!(
        desk.work.task_worktree(task.id),
        Err(Refusal::AgentRuns),
        "nothing goes from under an agent"
    );
    desk.work.end(&Turns::of_the_app(), task.id).unwrap();
    task
}

pub(super) fn clear_away(desk: &Desk, task: &StartedTask, files: usize) {
    let claimed = desk.work.claim_folder(task.id).unwrap();
    assert_eq!(
        desk.work.open_terminal(task.id, SIZE),
        Err(Refusal::Busy),
        "nothing opens there meanwhile"
    );
    let held = tidied(desk, files);
    desk.work.set_tidied(task.id, Some(held)).unwrap();
    let folder = task.folder.to_str().unwrap();
    git(&desk.at("shop"), &["worktree", "remove", "--force", folder]);
    drop(claimed);
}

fn listed(desk: &Desk, id: Uuid) -> StartedTask {
    let rows = desk.work.list().unwrap();
    rows.into_iter().find(|row| row.id == id).unwrap()
}

#[test]
fn a_work_whose_folder_was_cleared_away_stays_listed_over_a_restart_and_goes_on_in_the_same_place()
{
    let mut desk = Desk::new();
    let task = rests(&desk);
    let place = desk.work.task_worktree(task.id).unwrap();
    assert_eq!((&place.main, place.is_there), (&desk.at("shop"), true));
    clear_away(&desk, &task, 2);
    desk.restart();
    let row = listed(&desk, task.session);
    let name = format!("refs/atlas/tidied/x/{COMMIT}");
    let told = row.tidied.map(|it| (it.at, it.files, it.name));
    assert_eq!(told, Some((5, 2, name)));
    assert_eq!(
        row.place,
        Some(Place::Gone {
            branch_is_there: true
        })
    );
    assert!(!row.can_continue);
    assert_eq!(desk.work.take_off(row.id), Err(Refusal::HoldsFiles));
    assert_eq!(desk.work.set_aside(row.id), Err(Refusal::HoldsFiles));

    let of = desk.work.task_worktree(row.id).unwrap();
    assert!(!of.is_there);
    let claimed = desk.work.claim_folder(row.id).unwrap();
    let turns = Turns::of_the_app();
    let turn = turns.wait([act_door::Claim::repository(&of.main)]).unwrap();
    assert_eq!(desk.work.make_again(&turn, &of), Ok(None));
    drop(claimed);
    assert_eq!(
        listed(&desk, row.id).tidied.map(|it| it.files),
        Some(2),
        "the folder stands and its files are still held"
    );
    desk.work.set_tidied(row.id, None).unwrap();
    desk.restart();
    let row = listed(&desk, task.session);
    assert_eq!((row.tidied, row.place), (None, Some(Place::There)));
    assert_eq!(row.folder, task.folder);
    assert!(row.can_continue);
}

#[test]
fn another_atlas_sees_what_this_one_cleared_away_and_brings_no_mark_back() {
    let desk = Desk::new();
    let task = rests(&desk);
    let other = desk.another_atlas();
    assert_eq!(other.list().unwrap()[0].tidied, None);
    clear_away(&desk, &task, 1);
    let row = other.list().unwrap().remove(0);
    assert_eq!(row.tidied.map(|it| it.files), Some(1));
    other.rename(row.id, "Named elsewhere").unwrap();
    assert_eq!(listed(&desk, task.id).tidied.map(|it| it.files), Some(1));

    let folder = task.folder.to_str().unwrap();
    let branch = task.branch.as_str();
    git(&desk.at("shop"), &["worktree", "add", "-q", folder, branch]);
    desk.work.set_tidied(task.id, None).unwrap();
    assert_eq!(other.list().unwrap()[0].tidied, None);
    other.rename(row.id, "Again").unwrap();
    let third = desk.another_atlas();
    assert_eq!(third.list().unwrap()[0].tidied, None);
}

#[test]
fn a_work_without_held_files_leaves_the_list_and_the_project_s_own_folder_never_goes() {
    let desk = Desk::new();
    let task = rests(&desk);
    clear_away(&desk, &task, 0);
    assert_eq!(listed(&desk, task.id).tidied.map(|it| it.files), Some(0));
    desk.work.take_off(task.id).unwrap();
    assert_eq!(desk.work.task_worktree(task.id), Err(Refusal::Unknown));

    let task = rests(&desk);
    desk.work.held().find(task.id).unwrap().folder = desk.at("shop");
    let refused = desk.work.task_worktree(task.id);
    assert!(refused.is_err(), "{refused:?}");
}
