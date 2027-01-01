use crate::agent_sessions::for_tickets::{AgentSeen, AgentStands};
use atlas_contract::Moment;
use confined_files::is_same_folder;
use serde_json::{Value, json};
use task_changes::TaskId;
use turn_engine::TalkStanding;
use work_tickets::{AskedIs, NEWEST, NewTicket, Plan, TicketNumber, WrittenBy};

use super::*;
use crate::compositions::tickets::operations::{TicketOpen, TicketsStamp};
use crate::compositions::tickets::shop_tests::{Shop, held_map};

const DAY_MS: i64 = 24 * 60 * 60 * 1000;

fn listed(shop: &Shop) -> Value {
    shop.told::<TicketsList>(json!({ "map": null }))
}

fn row(list: &Value, number: TicketNumber) -> Value {
    let number = json!(number.to_string());
    let mut rows = list["rows"].as_array().unwrap().iter();
    let found = rows.find(|row| row["row"]["number"] == number);
    found.map_or(Value::Null, |row| row["row"].clone())
}

fn state(shop: &Shop, number: TicketNumber) -> Value {
    row(&listed(shop), number)["state"].take()
}

fn asked_by_a_person(shop: &Shop, asked: &str) -> TicketNumber {
    let new = NewTicket {
        written_by: WrittenBy::Person,
        asked: asked.into(),
        asked_is: AskedIs::TheirWords,
        title: None,
        plan: Plan::default(),
        taker: None,
    };
    shop.store().begin(&new).unwrap().ticket().number
}

fn used_a_tool(shop: &Shop, folder: &str, stands: AgentStands, worked_at: Option<Moment>) {
    let one = AgentSeen {
        worktree: shop.at(folder),
        stands,
        worked_at,
    };
    shop.plays(|played| played.sessions = Some(vec![one]));
}

fn sits(shop: &Shop, folder: &str, stands: AgentStands) {
    used_a_tool(shop, folder, stands, None);
}

#[test]
fn a_ticket_goes_from_written_to_merged_by_what_git_and_the_agents_say() {
    let shop = Shop::new();
    let written = asked_by_a_person(&shop, "pay by card");
    assert_eq!(state(&shop, written), "not-taken");
    let unbegun = row(&listed(&shop), written);
    assert_eq!(unbegun["beganAt"], json!(null));
    assert!(unbegun["writtenAt"].is_string());

    shop.worktree("pay");
    let number = shop.begin("pay", &["src/pay/"]);
    shop.look();
    assert_eq!(state(&shop, number), "not-begun");
    sits(&shop, "pay", AgentStands::Works);
    shop.look();
    assert_eq!(state(&shop, number), "working");

    let task = TaskId("one".into());
    let folder = shop.at("pay");
    let asked_at = Moment::at_epoch_ms(1_700_000_000_000);
    shop.plays(|played| {
        played.tasks = vec![(task.clone(), folder)];
        played.talks = vec![TalkNow::of(task, TalkStanding::Asks, asked_at)];
    });
    let commit = shop.commit("pay", "src/pay/card.ts", "card\n");
    shop.look();
    let waits = row(&listed(&shop), number);
    assert_eq!(
        (&waits["state"], &waits["waitingSinceAt"], &waits["task"]),
        (
            &json!("waits-for-you"),
            &json!("2023-11-14T22:13:20.000Z"),
            &json!("one")
        )
    );

    shop.plays(|played| {
        played.talks.clear();
        played.sessions = Some(Vec::new());
    });
    shop.look();
    assert_eq!(state(&shop, number), "at-rest");
    let ticket = shop.ticket(number);
    let start = shop.git("shop", &["rev-parse", "main"]);
    assert_eq!((ticket.base, ticket.commit), (Some(start), Some(commit)));

    shop.commit("shop", "docs/a.md", "main went on\n");
    shop.git("shop", &["merge", "-q", "--no-ff", "-m", "merge", "pay"]);
    let merge = shop.git("shop", &["rev-parse", "HEAD"]);
    assert_eq!(state(&shop, number), "merged");
    // Its program may stand open for days after that.
    sits(&shop, "pay", AgentStands::Works);
    shop.look();
    let landed = row(&listed(&shop), number);
    assert_eq!(landed["state"], "merged");
    assert!(landed["landedAt"].is_string(), "{landed}");
    assert_eq!(shop.ticket(number).landed.unwrap().commit, merge);
}

#[test]
fn the_time_of_a_row_is_the_last_work_of_its_agent_and_never_a_press_of_the_person() {
    const OLD: &str = "2026-01-02T03:04:00";
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/"]);
    shop.write("pay", "src/a.ts", "a\n");
    shop.git("pay", &["add", "-A"]);
    let long_ago = |text: String| {
        let lines = text.lines().map(|line| match line.split_once(": ") {
            Some((key @ ("written" | "began" | "closed"), _)) => format!("{key}: {OLD}Z"),
            _ => line.to_string(),
        });
        lines.collect::<Vec<_>>().join("\n") + "\n"
    };
    let last_work = || {
        let at = row(&listed(&shop), number)["lastWordAt"].take();
        Moment::parse(at.as_str().unwrap()).unwrap().epoch_ms()
    };
    shop.edit(number, long_ago);
    let began = Moment::parse(&format!("{OLD}Z")).unwrap().epoch_ms();
    assert_eq!(last_work(), began);

    let committed_at = began + DAY_MS;
    let commit = std::process::Command::new("git")
        .args(["commit", "-qm", "a"])
        .env(
            "GIT_COMMITTER_DATE",
            format!("@{} +0000", committed_at / 1000),
        )
        .current_dir(shop.at("pay"))
        .status();
    assert!(commit.unwrap().success());
    let commit = shop.git("pay", &["rev-parse", "HEAD"]);
    let facts = work_tickets::GitFacts {
        commit: Some(commit),
        ..Default::default()
    };
    let seen = work_tickets::Addition::Git(facts);
    shop.store().add(number, &[seen]).unwrap();
    assert_eq!(last_work(), committed_at);

    let used_at = committed_at + DAY_MS;
    let used = Moment::at_epoch_ms(used_at);
    used_a_tool(&shop, "pay", AgentStands::Rests, used);
    shop.look();
    assert_eq!(last_work(), used_at);
    shop.plays(|played| played.sessions = Some(Vec::new()));
    shop.look();
    assert_eq!(last_work(), used_at, "its program ended");

    shop.close(number, &[("not seen", "dark mode")]);
    shop.edit(number, long_ago);
    assert_eq!(
        last_work(),
        committed_at,
        "what came after the report is another's"
    );
    let line = json!({ "ticket": number.to_string(), "line": "L1" });
    for how in ["not-needed", "undo"] {
        let press = json!({ "lines": [line], "how": how });
        assert_eq!(shop.press("ticket_settle", press).unwrap()["kind"], "done");
        assert_eq!(last_work(), committed_at, "{how}");
    }
    let press = json!({ "asked": "see it in the dark", "from": [line] });
    assert_eq!(shop.press("ticket_write", press).unwrap()["kind"], "done");
    assert_eq!(last_work(), committed_at, "a ticket was made of its line");
    for how in ["remove", "put-back"] {
        let press = json!({ "number": number.to_string(), "how": how });
        assert_eq!(shop.press("ticket_remove", press).unwrap()["kind"], "done");
    }
    assert_eq!(last_work(), committed_at, "it was removed and put back");
}

#[test]
fn a_closed_ticket_that_main_does_not_have_is_told_from_one_at_rest() {
    let shop = Shop::new();
    let numbers = ["pay", "tax"].map(|name| {
        shop.worktree(name);
        let number = shop.begin(name, &["src/"]);
        shop.commit(name, "src/a.ts", name);
        number
    });
    shop.close(numbers[0], &[("not seen", "dark mode")]);
    shop.look();
    let [closed, at_rest] = numbers.map(|number| row(&listed(&shop), number));
    assert_eq!(
        (&closed["state"], &at_rest["state"]),
        (&json!("at-rest"), &json!("at-rest"))
    );
    let report = &closed["report"];
    assert_eq!(
        (&report["kind"], &report["left"]),
        (&json!("closed"), &json!(1))
    );
    assert!(report["closedAt"].is_string(), "{report}");
    assert_eq!(at_rest["report"], json!({ "kind": "not-given" }));
    for (number, row) in numbers.iter().zip([closed, at_rest]) {
        let asked = json!({ "number": number.to_string(), "map": null });
        let opened = shop.told::<TicketOpen>(asked);
        assert_eq!(opened["ticket"]["row"]["report"], row["report"]);
    }
}

/// Git cannot compare two histories that do not meet, as an old Git cannot try the merges.
#[test]
fn a_closed_ticket_is_not_said_to_wait_for_its_merge_where_git_cannot_tell() {
    let shop = Shop::new();
    let numbers = ["pay", "tax"].map(|name| {
        shop.worktree(name);
        let number = shop.begin(name, &["src/"]);
        shop.commit(name, "src/a.ts", name);
        number
    });
    shop.close(numbers[0], &[]);
    shop.look();
    let states = || numbers.map(|number| state(&shop, number));
    assert_eq!(states(), ["at-rest", "at-rest"]);

    shop.git("shop", &["checkout", "-q", "--orphan", "anew"]);
    shop.commit("shop", "src/b.ts", "anew");
    shop.git("shop", &["branch", "-M", "main"]);
    shop.look();
    assert_eq!(states(), ["not-known", "at-rest"]);
    shop.look();
    assert_eq!(states(), ["not-known", "at-rest"], "nor at the next look");
}

#[test]
fn a_squash_is_seen_as_it_lands_and_still_known_once_main_and_the_branch_went_on() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/pay/"]);
    shop.commit("pay", "src/pay/card.ts", "card\n");
    shop.commit("pay", "src/pay/bank.ts", "bank\n");
    shop.look();
    shop.git("shop", &["merge", "-q", "--squash", "pay"]);
    shop.git("shop", &["commit", "-qm", "pay (#1)"]);
    let squash = shop.git("shop", &["rev-parse", "HEAD"]);
    shop.look();
    assert_eq!(state(&shop, number), "merged");
    assert_eq!(shop.ticket(number).landed.unwrap().commit, squash);

    shop.commit("shop", "src/pay/card.ts", "another card\n");
    shop.remove_worktree("pay");
    shop.look();
    assert_eq!(state(&shop, number), "merged");
}

#[test]
fn work_whose_branch_is_gone_or_is_used_again_is_gone_and_keeps_its_own_commit() {
    let shop = Shop::new();
    shop.worktree("pay");
    let deleted = shop.begin("pay", &["src/pay/"]);
    let commit = shop.commit("pay", "src/pay/card.ts", "card\n");
    shop.look();
    shop.remove_worktree("pay");
    shop.look();
    assert_eq!(state(&shop, deleted), "gone");
    assert_eq!(shop.ticket(deleted).commit, Some(commit));

    shop.worktree("tax");
    let first = shop.begin("tax", &["src/tax/"]);
    let of_the_first = shop.commit("tax", "src/tax/a.ts", "a\n");
    shop.look();
    shop.close(first, &[]);
    let second = shop.begin("tax", &["src/tax/"]);
    assert_ne!(first, second);
    let of_the_second = shop.commit("tax", "src/tax/b.ts", "b\n");
    sits(&shop, "tax", AgentStands::Works);
    shop.look();
    assert_eq!(state(&shop, first), "gone");
    assert_eq!(state(&shop, second), "working");
    assert_eq!(shop.ticket(first).commit, Some(of_the_first));
    assert_eq!(shop.ticket(second).commit, Some(of_the_second));
}

#[test]
fn a_ticket_begun_on_main_follows_the_branch_its_agent_makes_after_it() {
    let shop = Shop::new();
    let number = shop.begin("shop", &["src/"]);
    shop.look();
    shop.git("shop", &["switch", "-qc", "pay"]);
    let commit = shop.commit("shop", "src/a.ts", "a\n");
    for _ in 0..2 {
        shop.look();
    }
    let row = row(&listed(&shop), number);
    assert_eq!(
        (&row["branch"], &row["outside"]),
        (&json!("pay"), &json!(0))
    );
    assert_eq!(shop.ticket(number).commit, Some(commit));
}

#[test]
fn a_worktree_without_a_branch_is_followed_by_its_folder() {
    let shop = Shop::new();
    let folder = shop.at("free");
    let folder = folder.to_str().unwrap();
    shop.git("shop", &["worktree", "add", "-q", "--detach", folder]);
    let number = shop.begin("free", &["src/"]);
    shop.commit("free", "src/a.ts", "a\n");
    sits(&shop, "free", AgentStands::Works);
    shop.look();
    let row = row(&listed(&shop), number);
    assert_eq!(
        (&row["state"], &row["branch"], &row["outside"]),
        (&json!("working"), &json!(null), &json!(0))
    );
    shop.git("shop", &["worktree", "remove", "--force", folder]);
    assert_eq!(state(&shop, number), "gone");
}

#[test]
fn nothing_is_known_of_an_agent_where_the_computer_does_not_tell() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/"]);
    shop.plays(|played| played.sessions = None);
    shop.look();
    let row = row(&listed(&shop), number);
    assert_eq!(
        (&row["state"], &row["agentNow"]),
        (&json!("not-begun"), &json!("not-known"))
    );
}

#[test]
fn a_fetch_writes_nothing_and_the_look_writes_what_git_said() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/"]);
    shop.commit("pay", "lib/a.ts", "a\n");
    let before = shop.text(number);
    let list = listed(&shop);
    assert_eq!(row(&list, number)["outside"], json!(null));
    assert_eq!(shop.text(number), before);
    shop.look();
    assert!(shop.text(number).contains("commit"), "it was written down");
    assert_eq!(row(&listed(&shop), number)["outside"], 1);
    let after = shop.text(number);
    shop.look();
    assert_eq!(shop.text(number), after, "nothing new, so nothing written");
}

#[test]
fn files_outside_are_counted_by_paths_and_by_the_concepts_of_the_map() {
    let shop = Shop::new();
    for name in ["pay", "tax", "lost"] {
        shop.worktree(name);
        shop.commit(name, "src/pay/card.ts", name);
        shop.commit(name, "lib/util.ts", name);
    }
    // The commits of before the ticket are none of its own.
    let pay = shop.begin("pay", &["src/tax/", "capabilities/pay"]);
    let tax = shop.begin("tax", &["domains/money"]);
    let lost = shop.begin("lost", &["capabilities/gone"]);
    for name in ["pay", "tax", "lost"] {
        shop.commit(name, "src/pay/bank.ts", name);
        shop.commit(name, "src/tax/rate.ts", name);
        shop.commit(name, "docs/a.md", name);
    }
    shop.look();
    let outside =
        |list: &Value| [pay, tax, lost].map(|number| row(list, number)["outside"].clone());
    let with_map = shop.told::<TicketsList>(json!({ "map": held_map() }));
    assert_eq!(with_map["map"], "read");
    assert_eq!(outside(&with_map), [json!(1), json!(1), json!(null)]);
    let without = listed(&shop);
    assert_eq!(without["map"], "not-asked");
    assert_eq!(outside(&without), [json!(null), json!(null), json!(null)]);
    let moved_on = json!({ "openId": 1, "revision": 4, "look": 0 });
    let moved_on = shop.told::<TicketsList>(json!({ "map": moved_on }));
    assert_eq!(moved_on["map"], "unread");
}

#[test]
fn open_tickets_name_each_other_by_a_place_both_have_also_through_the_map() {
    let shop = Shop::new();
    let begin = |name: &str, scope: &str| {
        shop.worktree(name);
        shop.begin(name, &[scope])
    };
    let folder = begin("one", "src/pay/");
    let file = begin("two", "src/pay/card.ts");
    let concept = begin("three", "capabilities/pay");
    let apart = begin("four", "docs/");
    // What it did change is told as outside, and is no place it may change.
    shop.commit("four", "src/pay/card.ts", "four\n");
    shop.look();
    let numbers = [folder, file, concept, apart];
    let shares = |map: Value| {
        let list = shop.told::<TicketsList>(json!({ "map": map }));
        numbers.map(|number| row(&list, number)["sharesWith"].clone())
    };
    let none = json!([]);
    let without_a_map = [json!(["T-2"]), json!(["T-1"]), none.clone(), none.clone()];
    assert_eq!(shares(json!(null)), without_a_map);
    let with_one = [
        json!(["T-3", "T-2"]),
        json!(["T-3", "T-1"]),
        json!(["T-2", "T-1"]),
        none.clone(),
    ];
    assert_eq!(shares(held_map()), with_one);
    let opened = json!({ "number": "T-3", "map": held_map() });
    let opened = shop.told::<TicketOpen>(opened);
    assert_eq!(opened["ticket"]["row"]["sharesWith"], json!(["T-2", "T-1"]));

    shop.commit("two", "src/pay/card.ts", "two\n");
    shop.git("shop", &["merge", "-q", "two"]);
    shop.look();
    let one_merged = [json!(["T-3"]), none.clone(), json!(["T-1"]), none];
    assert_eq!(shares(held_map()), one_merged);
}

#[test]
fn a_damaged_and_a_newer_file_are_rows_and_stay_as_they_are() {
    let shop = Shop::new();
    let [damaged, newer] = ["one", "two"].map(|asked| asked_by_a_person(&shop, asked));
    shop.edit(damaged, |_| "no ticket\n".into());
    shop.edit(newer, |text| text.replace("ticket/v1", "ticket/v2"));
    let texts = || [damaged, newer].map(|number| shop.text(number));
    let before = texts();
    shop.look();
    assert_eq!(
        listed(&shop)["rows"],
        json!([
            { "kind": "newer", "number": newer.to_string() },
            { "kind": "damaged", "number": damaged.to_string() },
        ])
    );
    assert_eq!(texts(), before);
}

#[test]
fn a_folder_without_git_and_one_nobody_opened_have_no_tickets_and_gain_none() {
    let shop = Shop::new();
    for (folder, why) in [("plain", "no-repository"), ("not-granted", "not-granted")] {
        std::fs::create_dir(shop.at(folder)).unwrap();
        let told = shop.told_of::<TicketsList>(folder, json!({ "map": null }));
        assert_eq!(told, json!({ "kind": "unread", "why": why }));
        let stamp = shop.told_of::<TicketsStamp>(folder, json!({}));
        assert_eq!(stamp, json!({ "stamp": null }));
    }
    let made = std::fs::read_dir(shop.at("plain")).unwrap().count();
    assert_eq!(made, 0);
}

#[test]
fn a_ticket_that_ended_long_ago_is_counted_and_no_row() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/"]);
    shop.commit("pay", "src/a.ts", "a\n");
    shop.git("shop", &["merge", "-q", "--no-ff", "-m", "merge", "pay"]);
    shop.look();
    assert_eq!(listed(&shop)["older"], 0);
    shop.edit(number, |text| {
        let lines = text.lines().map(|line| {
            let is_time = line.starts_with("landed_at:");
            if is_time {
                "landed_at: 2026-01-01T00:00:00Z"
            } else {
                line
            }
        });
        lines.collect::<Vec<_>>().join("\n") + "\n"
    });
    let list = listed(&shop);
    assert_eq!((&list["rows"], &list["older"]), (&json!([]), &json!(1)));
}

#[test]
fn what_three_tickets_left_under_one_label_keeps_being_left_until_it_is_settled() {
    let shop = Shop::new();
    let labels = ["Dark mode", "dark  mode", "DARK MODE", "names", "names"];
    let numbers: Vec<TicketNumber> = labels
        .iter()
        .enumerate()
        .map(|(at, label)| {
            let name = format!("work{at}");
            shop.worktree(&name);
            let number = shop.begin(&name, &["src/"]);
            shop.close(number, &[(&format!("not seen {at}"), label)]);
            number
        })
        .collect();
    let keeps = listed(&shop)["keeps"].take();
    let groups = keeps["groups"].as_array().unwrap();
    assert_eq!(groups.len(), 1, "two are no habit: {groups:?}");
    assert_eq!(groups[0]["tickets"], 3);
    let lines = groups[0]["lines"].as_array().unwrap();
    let texts: Vec<&str> = lines
        .iter()
        .filter_map(|line| line["text"].as_str())
        .collect();
    assert_eq!(texts, ["not seen 2", "not seen 1", "not seen 0"]);

    let line = json!({ "ticket": numbers[0].to_string(), "line": "L1" });
    let settled = shop.press(
        "ticket_settle",
        json!({ "lines": [line], "how": "not-needed" }),
    );
    assert_eq!(settled.unwrap()["kind"], "done");
    assert_eq!(listed(&shop)["keeps"]["groups"], json!([]));
}

#[test]
fn what_tickets_past_the_newest_left_is_counted_too_until_it_is_settled() {
    let shop = Shop::new();
    let numbers: Vec<TicketNumber> = (0..3)
        .map(|at| {
            let name = format!("work{at}");
            shop.worktree(&name);
            let number = shop.begin(&name, &["src/"]);
            shop.close(number, &[(&format!("not seen {at}"), "dark mode")]);
            number
        })
        .collect();
    let commit = shop.git("shop", &["rev-parse", "HEAD"]);
    let lands = format!("landed: {commit}\nlanded_at: 2026-01-01T00:00:00Z\n---\n#");
    for number in &numbers {
        shop.edit(*number, |text| text.replacen("---\n#", &lands, 1));
    }
    let after = shop.text(numbers[0]).replace("(dark mode)", "(names)");
    let closed = after.lines().find(|line| line.starts_with("closed: "));
    let after = after.replace(closed.unwrap(), "closed: 2026-01-01T00:00:00Z");
    for number in 4..=NEWEST + 3 {
        let text = after.replacen("number: 1\n", &format!("number: {number}\n"), 1);
        std::fs::write(shop.file_of_ticket(number), text).unwrap();
    }
    let tickets_of_groups = || {
        let keeps = listed(&shop)["keeps"].take();
        let groups = keeps["groups"].as_array().unwrap().iter();
        groups
            .map(|group| group["tickets"].clone())
            .collect::<Vec<_>>()
    };
    shop.look();
    assert_eq!(tickets_of_groups(), [3]);
    let opened = shop.told::<TicketOpen>(json!({ "number": "T-1" }));
    assert_eq!(opened["ticket"]["left"][0]["alsoLeftBy"], 2, "{opened}");

    let settles = |how: &str| {
        let line = json!({ "ticket": "T-1", "line": "L1" });
        let pressed = shop.press("ticket_settle", json!({ "lines": [line], "how": how }));
        assert_eq!(pressed.unwrap()["kind"], "done");
    };
    settles("not-needed");
    assert_eq!(tickets_of_groups(), [0; 0]);
    settles("undo");
    assert_eq!(tickets_of_groups(), [3], "its Undo brings it back");
}

#[test]
fn what_an_older_ticket_leaves_after_its_landing_was_seen_is_counted() {
    let shop = Shop::new();
    let numbers = ["work0", "work1", "work2"].map(|name| {
        shop.worktree(name);
        let number = shop.begin(name, &["src/"]);
        shop.close(number, &[("not seen", "dark mode")]);
        number
    });
    let first = numbers[0];
    let whole = shop.text(first);
    let closed = whole.lines().find(|line| line.starts_with("closed: "));
    let closed = closed.unwrap().to_owned();
    let commit = shop.git("shop", &["rev-parse", "HEAD"]);
    let lands = format!(
        "landed: {commit}\nlanded_at: {}\n---\n#",
        closed.trim_start_matches("closed: ")
    );
    let landed = whole.replacen("---\n#", &lands, 1);
    let still_open = landed.replacen(&format!("{closed}\n"), "", 1);
    shop.edit(first, |_| still_open.clone());
    let bare = landed.replace("(dark mode)", "(names)");
    let bare = bare.replacen(&closed, "closed: 2026-01-01T00:00:00Z", 1);
    for number in 4..=NEWEST + 3 {
        let text = bare.replacen("number: 1\n", &format!("number: {number}\n"), 1);
        std::fs::write(shop.file_of_ticket(number), text).unwrap();
    }
    let groups = || listed(&shop)["keeps"]["groups"].as_array().unwrap().len();
    shop.look();
    assert_eq!(groups(), 0);
    shop.edit(first, |_| landed.clone());
    assert_eq!(groups(), 1);
}

#[test]
fn the_strip_says_nothing_of_what_was_left_a_month_ago() {
    let shop = Shop::new();
    let mut tickets = Vec::new();
    for at in 0..3 {
        let name = format!("work{at}");
        shop.worktree(&name);
        let number = shop.begin(&name, &["src/"]);
        shop.close(number, &[("not seen", "dark mode")]);
        tickets.push(shop.ticket(number));
    }
    let tickets: Vec<&Ticket> = tickets.iter().collect();
    let closed = tickets[0].closed.unwrap().epoch_ms();
    let groups = |now_ms| keeps_being_left(&tickets, now_ms).groups.len();
    assert_eq!(
        [groups(closed + DAY_MS), groups(closed + 31 * DAY_MS)],
        [1, 0]
    );
}

#[test]
fn a_branch_with_commits_and_no_ticket_is_told_with_its_task() {
    let shop = Shop::new();
    for name in ["pay", "tax", "empty", "merged"] {
        shop.worktree(name);
    }
    shop.begin("tax", &["src/"]);
    for name in ["pay", "tax", "merged"] {
        shop.commit(name, "src/a.ts", name);
    }
    shop.git("shop", &["merge", "-q", "merged"]);
    let folder = shop.at("pay");
    shop.plays(|played| played.tasks = vec![(TaskId("one".into()), folder)]);
    shop.look();
    let without = listed(&shop)["withoutTicket"].take();
    let without = without.as_array().unwrap();
    assert_eq!(without.len(), 1, "{without:?}");
    let one = &without[0];
    assert_eq!(
        (&one["branch"], &one["task"]),
        (&json!("pay"), &json!("one"))
    );
    let folder = one["folder"].as_str().unwrap();
    assert!(is_same_folder(folder.as_ref(), &shop.at("pay")));
}

#[test]
fn the_stamp_stays_while_nothing_moves_and_is_another_after_each_change() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/"]);
    shop.look();
    let stamp = || shop.told::<TicketsStamp>(json!({}))["stamp"].take();
    let mut last = stamp();
    assert_eq!(listed(&shop)["stamp"], last, "the list tells the same one");
    assert_eq!(stamp(), last);
    let mut has_moved = |what: &str| {
        let now = stamp();
        assert_ne!(now, last, "{what}");
        last = now;
    };
    shop.commit("pay", "src/a.ts", "a\n");
    has_moved("a commit in a worktree");
    shop.look();
    has_moved("what the look wrote");
    shop.edit(number, |text| text + "\n");
    has_moved("an edit by hand");
    sits(&shop, "pay", AgentStands::Works);
    shop.look();
    has_moved("an agent that works");
    shop.git("shop", &["pack-refs", "--all"]);
    shop.git("shop", &["branch", "other"]);
    has_moved("a new branch");
    asked_by_a_person(&shop, "one more");
    has_moved("a new ticket");
}
