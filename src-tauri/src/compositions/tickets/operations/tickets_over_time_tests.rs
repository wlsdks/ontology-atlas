use std::thread::sleep;
use std::time::Instant;

use serde_json::{Value, json};
use work_tickets::NEWEST;

use super::*;
use crate::compositions::tickets::keeps_left::DAY_MS;
use crate::compositions::tickets::outside_scope::planted_tests::{Change, Merged};
use crate::compositions::tickets::reads::now_ms;
use crate::compositions::tickets::shop_tests::{Background, Shop};

fn days_ago(days: i64) -> Value {
    json!(Moment::at_epoch_ms(now_ms() - days * DAY_MS))
}

fn lines(of: &str, count: usize) -> String {
    (1..=count).map(|at| format!("{of} line {at}\n")).collect()
}

impl Shop {
    pub(in crate::compositions::tickets) fn over_time(&self, until: &Value) -> Value {
        self.told::<TicketsOverTime>(json!({ "untilAt": until, "dayStarts": [] }))
    }

    /// The answer once all is read.
    fn over_time_whole(&self, until: &Value) -> Value {
        let ends = Instant::now() + Duration::from_secs(30);
        loop {
            let told = self.over_time(until);
            if told["reading"] == 0 && told["isStillReading"] == false {
                return told;
            }
            assert!(Instant::now() < ends, "{told}");
            sleep(Duration::from_millis(20));
        }
    }

    /// The commit that leaves `file` as `text`.
    fn writes(&self, file: &str, text: &str) -> Change {
        let base = self.git("shop", &["rev-parse", "HEAD"]);
        Change(base, self.commit("shop", file, text))
    }

    fn landed(&self, number: usize, change: &Change, days: i64) {
        let merged = Merged {
            scope: &["src/"],
            change,
            days,
            uids: &[],
        };
        self.merged(number, &merged);
    }

    fn says_more(&self, number: usize, key: &str, more: &str) {
        let file = self.file_of_ticket(number);
        let text = std::fs::read_to_string(&file).unwrap();
        let text = text.replacen("landed: ", &format!("{key}landed: "), 1) + more;
        std::fs::write(file, text).unwrap();
    }

    /// Ticket 1 adds a hundred lines, ticket 2 replaces twenty of them and ticket 3 two more.
    pub(in crate::compositions::tickets) fn three_on_one_file(&self) {
        let first = lines("first", 100);
        let (_, rest) = first.split_at(first.find("first line 21\n").unwrap());
        let second = lines("second", 20) + rest;
        let third = second.replace("first line 99\nfirst line 100\n", "third\nthird too\n");
        for (number, text, days) in [(1, &first, 20), (2, &second, 10), (3, &third, 1)] {
            let change = self.writes("src/pay.ts", text);
            self.landed(number, &change, days);
        }
    }

    pub(in crate::compositions::tickets) fn adds_a_fourth(&self) {
        let change = self.writes("src/mail.ts", "one more\n");
        self.landed(4, &change, 1);
    }
}

fn numbers(told: &Value) -> Vec<String> {
    let tickets = told["tickets"].as_array().unwrap().iter();
    let number = |ticket: &Value| ticket["number"].as_str().unwrap().to_string();
    tickets.map(number).collect()
}

fn of<'a>(told: &'a Value, number: &str) -> &'a Value {
    let tickets = told["tickets"].as_array().unwrap();
    let found = tickets.iter().find(|ticket| ticket["number"] == number);
    found.unwrap_or_else(|| panic!("{number} is not in {told}"))
}

#[test]
fn what_nobody_took_comes_first_then_what_is_open_then_what_ended_by_its_end() {
    let shop = Shop::with_background();
    let change = shop.writes("src/a.ts", "a\n");
    shop.landed(1, &change, 1);
    shop.landed(2, &change, 9);
    shop.says_more(2, "closed: 2099-01-01T00:00:00Z\n", "");
    shop.landed(3, &change, 3);
    for name in ["open", "later", "gone"] {
        shop.worktree(name);
    }
    shop.begin("open", &["src/"]);
    shop.begin("later", &["src/"]);
    let gone = shop.begin("gone", &["src/"]);
    shop.remove_worktree("gone");
    let asked = shop.press(
        "ticket_write",
        json!({ "asked": "pay by card", "from": [] }),
    );
    assert_eq!(asked.unwrap()["kind"], "done");
    shop.look();

    let told = shop.over_time_whole(&Value::Null);
    let states = [
        "not-taken",
        "not-begun",
        "not-begun",
        "merged",
        "gone",
        "merged",
        "merged",
    ];
    assert_eq!(
        numbers(&told),
        ["T-7", "T-5", "T-4", "T-2", "T-6", "T-1", "T-3"]
    );
    for (ticket, state) in told["tickets"].as_array().unwrap().iter().zip(states) {
        assert_eq!(ticket["state"], state, "{ticket}");
    }
    let card = of(&told, "T-7");
    assert_eq!(
        (&card["title"], &card["agent"]),
        (&json!("pay by card"), &Value::Null)
    );
    assert_eq!(
        (&card["beganAt"], &card["endedAt"]),
        (&Value::Null, &Value::Null)
    );
    let open = of(&told, "T-5");
    assert!(
        open["beganAt"].is_string() && open["endedAt"].is_null(),
        "{open}"
    );
    assert_eq!(of(&told, "T-2")["endedAt"], "2099-01-01T00:00:00.000Z");
    assert!(
        of(&told, "T-6")["endedAt"].is_string(),
        "work that is gone goes on no more"
    );
    assert_eq!(shop.ticket(gone).closed, None);
    for number in ["T-7", "T-5"] {
        assert_eq!(of(&told, number)["lines"], json!({ "kind": "none" }));
    }
    assert_eq!(told["hasOlder"], false);
}

#[test]
fn work_git_tells_nothing_of_ended_when_it_was_last_seen() {
    let shop = Shop::with_background();
    shop.worktree("open");
    shop.begin("open", &["src/"]);
    let open = || shop.over_time(&Value::Null)["tickets"][0].clone();
    assert_eq!(open()["endedAt"], Value::Null);
    // Git finds no repository without it.
    std::fs::remove_file(shop.at("shop/.git/HEAD")).unwrap();
    let not_known = open();
    assert_eq!(not_known["state"], "not-known");
    assert_eq!(not_known["endedAt"], not_known["beganAt"]);
}

#[test]
fn an_older_page_begins_with_the_last_end_of_the_one_before() {
    let shop = Shop::with_background();
    let change = shop.writes("src/a.ts", "a\n");
    for number in 1..=305 {
        // The lowest number ended last.
        shop.landed(number, &change, i64::try_from(number).unwrap());
    }
    shop.worktree("open");
    shop.begin("open", &["src/"]);
    let newest = shop.over_time_whole(&Value::Null);
    let listed = numbers(&newest);
    assert_eq!(
        (listed.len(), newest["hasOlder"].as_bool()),
        (300, Some(true))
    );
    assert_eq!((listed[0].as_str(), listed[1].as_str()), ("T-306", "T-1"));
    let last = &of(&newest, "T-299")["endedAt"];
    let older = shop.over_time_whole(last);
    assert_eq!(
        numbers(&older),
        [
            "T-299", "T-300", "T-301", "T-302", "T-303", "T-304", "T-305"
        ]
    );
    assert_eq!(older["hasOlder"], false);
}

#[test]
fn an_older_page_counts_what_it_waits_for_and_what_it_will_not_ask_about() {
    let shop = Shop::with_background();
    let change = shop.writes("src/a.ts", "a\n");
    shop.landed(1, &change, 90);
    for number in 2..=304 {
        shop.landed(number, &change, 50);
    }
    let old = days_ago(70);
    // What the background does not do stays unread.
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    shop.over_time(&old);
    shop.does_what_is_held();
    let told = shop.over_time(&old);
    assert_eq!(numbers(&told), ["T-1"]);
    assert_eq!(
        (&told["reading"], &told["laterNotAsked"]),
        (&json!(301), &json!(3))
    );
    let newest = shop.over_time(&Value::Null);
    assert_eq!(
        (&newest["reading"], &newest["laterNotAsked"]),
        (&json!(300), &json!(0))
    );
}

#[test]
fn what_ended_is_paged_over_alone_where_open_tickets_fill_the_newest_page() {
    let shop = Shop::with_background();
    let change = shop.writes("src/a.ts", "a\n");
    for number in 1..=302 {
        shop.landed(number, &change, i64::try_from(number).unwrap());
    }
    let asked = shop.press(
        "ticket_write",
        json!({ "asked": "pay by card", "from": [] }),
    );
    assert_eq!(asked.unwrap()["kind"], "done");
    let text = std::fs::read_to_string(shop.file_of_ticket(303)).unwrap();
    for number in 304..=602 {
        let text = text.replacen("number: 303\n", &format!("number: {number}\n"), 1);
        std::fs::write(shop.file_of_ticket(number), text).unwrap();
    }
    shop.look();
    let newest = shop.over_time_whole(&Value::Null);
    let tickets = newest["tickets"].as_array().unwrap();
    assert!(
        tickets.iter().all(|one| one["state"] == "not-taken"),
        "{}",
        tickets[0]
    );
    assert_eq!((tickets.len(), &newest["hasOlder"]), (300, &json!(true)));
    let ended = shop.over_time_whole(&days_ago(0));
    let listed = numbers(&ended);
    assert_eq!((listed[0].as_str(), listed.len()), ("T-1", 300));
    assert_eq!(ended["hasOlder"], true);
    let last = &of(&ended, "T-300")["endedAt"];
    assert_eq!(
        numbers(&shop.over_time_whole(last)),
        ["T-300", "T-301", "T-302"]
    );
}

#[test]
fn two_tickets_that_came_to_main_as_one_commit_are_untold() {
    let shop = Shop::with_background();
    let base = shop.git("shop", &["rev-parse", "HEAD"]);
    shop.git("shop", &["switch", "-qc", "work"]);
    let first = shop.writes("src/a.ts", "a\n");
    let second = shop.writes("src/b.ts", "b\n");
    shop.git("shop", &["reset", "-q", "--soft", &base]);
    shop.git("shop", &["commit", "-qm", "squash"]);
    let squash = shop.git("shop", &["rev-parse", "HEAD"]);
    for (number, change) in [(1, &first), (2, &second)] {
        shop.landed(number, change, 1);
        let file = shop.file_of_ticket(number);
        let text = std::fs::read_to_string(&file).unwrap();
        let Change(_, commit) = change;
        let text = text.replace(&format!("landed: {commit}"), &format!("landed: {squash}"));
        assert!(text.contains(&squash), "{text}");
        std::fs::write(file, text).unwrap();
    }
    let told = shop.over_time_whole(&Value::Null);
    for number in ["T-1", "T-2"] {
        assert_eq!(of(&told, number)["lines"], json!({ "kind": "untold" }));
    }
}

#[test]
fn a_rewrite_is_drawn_or_slight_and_the_lines_of_each_ticket_are_told() {
    let shop = Shop::with_background();
    shop.three_on_one_file();
    let told = shop.over_time_whole(&Value::Null);
    let added = |number: &str| of(&told, number)["lines"].clone();
    let read = |added: usize| json!({ "kind": "read", "added": added });
    assert_eq!(
        [added("T-1"), added("T-2"), added("T-3")],
        [read(100), read(20), read(2)]
    );
    let pair = |later: &str, lines: usize, is_drawn: bool| json!({ "later": later, "earlier": "T-1", "lines": lines, "isDrawn": is_drawn });
    assert_eq!(
        told["rewrites"],
        json!([pair("T-2", 20, true), pair("T-3", 2, false)])
    );
    assert_eq!(told["others"], json!([]));
}

#[test]
fn an_older_page_names_the_later_tickets_that_rewrote_it() {
    let shop = Shop::with_background();
    shop.three_on_one_file();
    let alone = shop.over_time_whole(&days_ago(15));
    assert_eq!(numbers(&alone), ["T-1"]);
    let pairs = alone["rewrites"].as_array().unwrap().iter();
    let later: Vec<&Value> = pairs.map(|it| &it["later"]).collect();
    assert_eq!(
        (later, &alone["laterNotAsked"]),
        (vec![&json!("T-2"), &json!("T-3")], &json!(0))
    );
    let older = shop.over_time_whole(&days_ago(5));
    assert_eq!(numbers(&older), ["T-2", "T-1"]);
    let later: Vec<&Value> = older["rewrites"]
        .as_array()
        .unwrap()
        .iter()
        .map(|it| &it["later"])
        .collect();
    assert_eq!(later, ["T-2", "T-3"]);
    assert_eq!(
        older["others"],
        json!([{ "number": "T-3", "title": "Work 3" }])
    );
}

#[test]
fn the_page_stands_while_git_is_asked_and_each_later_question_tells_more() {
    let shop = Shop::with_background();
    shop.three_on_one_file();
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    let reading = |told: &Value| {
        assert_eq!(told["rewrites"], json!([]));
        for number in ["T-1", "T-2", "T-3"] {
            assert_eq!(of(told, number)["lines"], json!({ "kind": "reading" }));
        }
        told["reading"].clone()
    };
    // First the files of the tickets are read, then Git.
    for _ in 0..2 {
        assert_eq!(reading(&shop.over_time(&Value::Null)), 3);
        shop.does_what_is_held();
    }
    shop.plays(|played| played.background = Background::Runs);
    let told = shop.over_time(&Value::Null);
    assert_eq!(
        (&told["reading"], told["rewrites"].as_array().unwrap().len()),
        (&json!(0), 2)
    );
}

#[test]
fn a_ticket_whose_commits_git_has_no_more_is_gone_and_git_is_not_asked_again_and_again() {
    let shop = Shop::with_background();
    let change = shop.writes("src/a.ts", "a\n");
    let Change(base, _) = &change;
    shop.landed(1, &change, 1);
    shop.landed(2, &Change(base.clone(), "a".repeat(40)), 1);
    let told = shop.over_time_whole(&Value::Null);
    assert_eq!(of(&told, "T-2")["lines"], json!({ "kind": "gone" }));
    assert_eq!(
        of(&told, "T-1")["lines"],
        json!({ "kind": "read", "added": 1 })
    );
    shop.plays(|played| played.background = Background::Holds(Vec::new()));
    let gone = |told: &Value| of(told, "T-2")["lines"]["kind"] == "gone" && told["reading"] == 0;
    shop.over_time(&Value::Null);
    shop.does_what_is_held();
    assert!(gone(&shop.over_time(&Value::Null)));
    shop.plays(|played| {
        assert!(matches!(&played.background, Background::Holds(held) if held.is_empty()));
    });
}

#[test]
fn a_day_counts_the_tickets_that_ended_on_it_on_every_page() {
    let shop = Shop::with_background();
    let change = shop.writes("src/a.ts", "a\n");
    for (number, days) in [(1, 0), (2, 2), (3, 2), (4, 9), (5, 9)] {
        shop.landed(number, &change, days);
    }
    // Closed on another day than it landed.
    let closed = days_ago(0);
    shop.says_more(5, &format!("closed: {}\n", closed.as_str().unwrap()), "");
    let half = |days: i64| json!(Moment::at_epoch_ms(now_ms() - days * DAY_MS - DAY_MS / 2));
    let starts = [half(0), half(1), half(2), half(3)];
    for until in [Value::Null, days_ago(5)] {
        let asked = json!({ "untilAt": until, "dayStarts": starts });
        let told = shop.told::<TicketsOverTime>(asked);
        let days = told["days"].as_array().unwrap();
        let counted: Vec<&Value> = days.iter().map(|day| &day["tickets"]).collect();
        assert_eq!(counted, [2, 0, 2, 0]);
        assert_eq!(days[0]["startsAt"], starts[0]);
    }
}

#[test]
fn a_line_waits_for_a_person_until_it_is_settled_or_a_month_has_gone() {
    let shop = Shop::with_background();
    let change = shop.writes("src/a.ts", "a\n");
    let left = "\n## Left out\n\n- L1 (words; person): Is the name right\n- L2 (names; agent): one more\n- L3 (look): in the dark\n\n## Not checked\n\n- L4 (Windows; person): on Windows\n";
    for (number, days) in [(1, 1), (2, 3), (3, 31)] {
        shop.landed(number, &change, 40);
        let closed = days_ago(days);
        shop.says_more(
            number,
            &format!("closed: {}\n", closed.as_str().unwrap()),
            left,
        );
    }
    let line = |ticket: usize, line: &str, text: &str| json!({ "ticket": format!("T-{ticket}"), "title": format!("Work {ticket}"), "line": line, "text": text });
    let (name, windows) = ("Is the name right", "on Windows");
    let all = [
        line(1, "L1", name),
        line(1, "L4", windows),
        line(2, "L1", name),
        line(2, "L4", windows),
    ];
    let told = shop.over_time(&Value::Null);
    assert_eq!(told["forPerson"], json!({ "count": 4, "lines": all }));
    let counts = |told: &Value, number: &str| {
        let ticket = of(told, number);
        (ticket["leftForPerson"].clone(), ticket["left"].clone())
    };
    assert_eq!(counts(&told, "T-3"), (json!(2), json!(4)));
    let settles = json!({ "lines": [{ "ticket": "T-1", "line": "L1" }], "how": "not-needed" });
    assert_eq!(
        shop.press("ticket_settle", settles).unwrap()["kind"],
        "done"
    );
    let told = shop.over_time(&Value::Null);
    assert_eq!(told["forPerson"], json!({ "count": 3, "lines": all[1..] }));
    assert_eq!(counts(&told, "T-1"), (json!(1), json!(3)));
}

#[test]
fn tickets_past_the_newest_are_read_from_their_files_for_the_page_that_has_them() {
    let shop = Shop::with_background();
    shop.three_on_one_file();
    // An open one whose number is long past.
    shop.worktree("open");
    shop.begin("open", &["src/"]);
    let text = std::fs::read_to_string(shop.file_of_ticket(3)).unwrap();
    for number in 5..=NEWEST + 4 {
        let text = text.replacen("number: 3\n", &format!("number: {number}\n"), 1);
        std::fs::write(shop.file_of_ticket(number), text).unwrap();
    }
    assert_eq!(shop.over_time(&Value::Null)["isStillReading"], true);

    shop.look();
    let newest = shop.over_time_whole(&Value::Null);
    assert_eq!(of(&newest, "T-4")["endedAt"], Value::Null);
    let older = shop.over_time_whole(&days_ago(5));
    assert_eq!(numbers(&older), ["T-2", "T-1"]);
    assert_eq!(of(&older, "T-1")["title"], "Work 1");
}

#[test]
fn a_folder_nobody_opened_tells_nothing() {
    let shop = Shop::with_background();
    let asked = json!({ "untilAt": null, "dayStarts": [] });
    let told = shop.told_of::<TicketsOverTime>("not-granted", asked);
    assert_eq!(told, json!({ "kind": "unread", "why": "not-granted" }));
}
