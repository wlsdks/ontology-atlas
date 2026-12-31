//! A ticket written, and its concept renamed, by the tools of the server the app brings; then what the app
//! says of it.

use std::io::{BufRead as _, BufReader, Write as _};
use std::process::{Child, ChildStdout, Command, Stdio};

use serde_json::{Value, json};
use work_tickets::{NEWEST, TicketNumber};

use super::operations::{TicketOpen, TicketsList, TicketsSearch};
use super::shop_tests::{Shop, held_map, rows_in};

const CARD: &str = "01890f3e-7b5d-4c0a-8f14-123456789abc";
const COINS: &str = "11890f3e-7b5d-4c0a-8f14-123456789abc";
/// The name the played map knows the code of.
const PAY: &str = "capabilities/pay";
const OLD: &str = "capabilities/card";
const PAY_BEFORE: &str = "capabilities/coins";

struct Server {
    program: Child,
    answers: BufReader<ChildStdout>,
}

impl Server {
    /// Works in the worktree `folder` of the shop, on the map in it.
    fn of(shop: &Shop, folder: &str) -> Self {
        let folder = shop.at(folder);
        let its_test = "compositions::tickets::follows_a_rename_tests::serves_the_tools";
        let mut program = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", its_test, "--ignored", "--nocapture"])
            .env("OATLAS_VAULT", folder.join("map"))
            .current_dir(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let answers = BufReader::new(program.stdout.take().unwrap());
        let mut server = Self { program, answers };
        let hello = json!({
            "protocolVersion": "2025-06-18", "capabilities": {},
            "clientInfo": { "name": "claude-code", "version": "2" },
        });
        server.asks("initialize", &hello);
        server.says(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
        server
    }

    fn says(&mut self, message: &Value) {
        writeln!(self.program.stdin.as_mut().unwrap(), "{message}").unwrap();
    }

    fn asks(&mut self, method: &str, params: &Value) -> Value {
        self.says(&json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }));
        loop {
            let mut line = String::new();
            assert!(self.answers.read_line(&mut line).unwrap() > 0, "it left");
            // The test that serves says a word of its own first.
            if let Ok(mut told) = serde_json::from_str::<Value>(&line)
                && told["id"] == 1
            {
                return told["result"].take();
            }
        }
    }

    fn gets(&mut self, tool: &str, arguments: &Value) -> Value {
        let mut told = self.asks(
            "tools/call",
            &json!({ "name": tool, "arguments": arguments }),
        );
        assert_ne!(told["isError"], true, "{told}");
        told["structuredContent"].take()
    }

    fn renames(&mut self, old: &str, new: &str) {
        let asked = json!({ "oldSlug": old, "newSlug": new, "confirm": true });
        self.gets("rename_concept", &asked);
    }

    fn starts(&mut self, concept: &str) {
        let asked = json!({
            "asked": "pay by card", "may_change": [concept], "must_not_change": [concept],
            "done_when": ["it is paid"],
        });
        self.gets("start_ticket", &asked);
    }

    /// The first place the ticket may change, as an agent is told it.
    fn place(&mut self) -> Value {
        self.gets("start_ticket", &json!({ "take": "T-1" }))["may_change"][0].take()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        drop(self.program.stdin.take());
        let _ended = self.program.wait();
    }
}

#[test]
#[ignore = "the program of the server, which the other tests start"]
fn serves_the_tools() {
    std::process::exit(mcp_server::server::run_stdio());
}

/// A shop whose map has [`OLD`] and `capabilities/coins`, each with `uids` or without.
fn shop(has_uids: bool) -> Shop {
    let shop = Shop::new();
    shop.worktree("work");
    for (name, uid) in [("card", CARD), ("coins", COINS)] {
        let uid = if has_uids {
            format!("uid: {uid}\n")
        } else {
            String::new()
        };
        let note = format!("---\n{uid}kind: capability\ntitle: {name}\n---\n");
        shop.write("work", &format!("map/capabilities/{name}.md"), &note);
    }
    let vault = shop.at("work").join("map");
    shop.plays(|played| {
        played.names = Some(Box::new(move || Some(rows_in(&vault)?.concept_names())));
    });
    shop
}

fn listed(shop: &Shop) -> Value {
    let mut list = shop.told::<TicketsList>(json!({ "map": held_map() }));
    list["rows"][0]["row"].take()
}

fn concept(slug: &str) -> Value {
    json!({ "kind": "concept", "concept": slug })
}

#[test]
fn the_app_and_an_agent_name_a_renamed_concept_as_the_map_does() {
    let shop = shop(true);
    let mut server = Server::of(&shop, "work");
    server.starts(OLD);
    shop.commit("work", "src/pay/card.ts", "card\n");
    shop.look();
    assert_eq!(listed(&shop)["outside"], Value::Null, "no code is known");
    server.renames(OLD, PAY);
    let row = listed(&shop);
    assert_eq!(row["places"], json!([concept(PAY)]));
    assert_eq!(row["outside"], 2, "the two notes of the map");
    assert_eq!(server.place(), PAY);

    let opened = shop.told::<TicketOpen>(json!({ "number": "T-1", "map": held_map() }));
    let opened = &opened["ticket"];
    assert_eq!(opened["mayChange"], json!([concept(PAY)]));
    assert_eq!(opened["mustNot"][0]["place"], concept(PAY));
    assert_eq!(opened["mustNot"][0]["changed"], 1);
    let markdown = opened["markdown"].as_str().unwrap();
    assert!(
        markdown.contains(&format!("may_change:\n  - {OLD}\n")),
        "{markdown}"
    );

    for (words, map, places) in [
        (PAY, held_map(), json!([concept(PAY)])),
        (OLD, held_map(), json!([concept(PAY)])),
        (OLD, Value::Null, json!([concept(OLD)])),
    ] {
        let asked = json!({ "text": words, "skip": 0, "map": map });
        let found = shop.told::<TicketsSearch>(asked);
        assert_eq!(found["rows"][0]["row"]["places"], places, "{words}");
    }
    assert_eq!(numbers_about(&shop, PAY), ["T-1"]);
    assert_eq!(numbers_about(&shop, OLD), [""; 0]);
}

/// The tickets that are about the concept `slug` as the map has it now.
fn numbers_about(shop: &Shop, slug: &str) -> Vec<String> {
    let part = json!({ "kind": "concept", "slug": slug, "map": held_map() });
    let told = shop.told::<TicketsSearch>(json!({ "text": "", "skip": 0, "part": part }));
    let rows = told["rows"].as_array().unwrap().iter();
    let numbers = rows.map(|read| read["row"]["number"].as_str().unwrap().to_string());
    numbers.collect()
}

#[test]
fn a_merge_leads_a_ticket_to_the_concept_that_took_the_other_in() {
    let shop = shop(true);
    let mut server = Server::of(&shop, "work");
    server.starts(OLD);
    let into = "capabilities/coins";
    let mut asked = json!({ "fromSlug": OLD, "intoSlug": into });
    let seen = server.gets("merge_concepts", &asked);
    asked["confirm"] = json!(true);
    asked["expected_revision"] = seen["fromRevision"].clone();
    server.gets("merge_concepts", &asked);
    assert_eq!(listed(&shop)["places"], json!([concept(into)]));
    assert_eq!(numbers_about(&shop, into), ["T-1"]);
    assert_eq!(server.place(), into);
}

#[test]
fn another_concept_under_the_old_name_is_not_the_one_the_ticket_meant() {
    let shop = shop(true);
    let mut server = Server::of(&shop, "work");
    server.starts(OLD);
    server.renames(OLD, PAY);
    server.renames("capabilities/coins", OLD);
    assert_eq!(listed(&shop)["places"], json!([concept(PAY)]));
    assert_eq!(numbers_about(&shop, OLD), [""; 0]);
    assert_eq!(numbers_about(&shop, PAY), ["T-1"]);
    assert_eq!(server.place(), PAY);
}

#[test]
fn a_concept_that_is_gone_is_told_by_its_name_and_measures_nothing() {
    let shop = shop(true);
    let mut server = Server::of(&shop, "work");
    server.starts(PAY_BEFORE);
    let gone = shop.at("work").join(format!("map/{PAY_BEFORE}.md"));
    std::fs::remove_file(gone).unwrap();
    server.renames(OLD, PAY_BEFORE);
    shop.commit("work", "src/pay/card.ts", "card\n");
    shop.look();
    let lost = json!({ "kind": "lost-concept", "concept": PAY_BEFORE });
    let row = listed(&shop);
    assert_eq!(row["places"], json!([lost]));
    assert_eq!(row["outside"], Value::Null, "it cannot be told");
    let opened = shop.told::<TicketOpen>(json!({ "number": "T-1", "map": held_map() }));
    assert_eq!(opened["ticket"]["mustNot"][0]["place"], lost);
    assert_eq!(opened["ticket"]["mustNot"][0]["changed"], Value::Null);
    assert_eq!(server.place(), PAY_BEFORE);
}

#[test]
fn where_the_map_is_not_certain_a_ticket_keeps_the_name_it_was_written_with() {
    let shop = shop(true);
    let mut server = Server::of(&shop, "work");
    server.starts(OLD);
    server.renames(OLD, PAY);
    let note = shop.at("work").join("map/capabilities/pay.md");
    let copy = note.with_file_name("pay-2.md");
    let text = std::fs::read_to_string(&note).unwrap();
    let mut is_named = |slug: &str, why: &str| {
        assert_eq!(listed(&shop)["places"], json!([concept(slug)]), "{why}");
        assert_eq!(server.place(), slug, "{why}");
    };
    std::fs::write(&copy, &text).unwrap();
    is_named(OLD, "a copied note has the same uid");
    std::fs::remove_file(&copy).unwrap();
    std::fs::write(&note, text.replace(CARD, "card-1")).unwrap();
    is_named(OLD, "the uid is malformed");
    let other = "21890f3e-7b5d-4c0a-8f14-123456789abc";
    std::fs::write(&note, text.replace(CARD, other)).unwrap();
    is_named(OLD, "the map has the uid no more");
    std::fs::write(&note, &text).unwrap();
    is_named(PAY, "the uid is one note's");
}

#[test]
fn a_ticket_without_a_uid_keeps_the_name_it_was_written_with() {
    let shop = shop(false);
    let mut server = Server::of(&shop, "work");
    server.starts(OLD);
    server.renames(OLD, PAY);
    assert_eq!(listed(&shop)["places"], json!([concept(OLD)]));
    assert_eq!(server.place(), OLD);
}

#[test]
fn a_ticket_widened_to_the_concept_that_took_a_name_is_about_both() {
    let shop = shop(true);
    let mut server = Server::of(&shop, "work");
    server.starts(OLD);
    server.renames(OLD, PAY);
    server.renames(PAY_BEFORE, OLD);
    assert_eq!(numbers_about(&shop, OLD), [""; 0], "it meant the other");
    let widen = json!({ "ticket": "T-1", "widen": { "may_change": [OLD], "why": "coins too" } });
    server.gets("update_ticket", &widen);
    assert_eq!(numbers_about(&shop, PAY), ["T-1"], "by its plan");
    assert_eq!(numbers_about(&shop, OLD), ["T-1"], "by its widening");
    let coins = "capabilities/coins-again";
    server.renames(OLD, coins);
    assert_eq!(numbers_about(&shop, coins), ["T-1"]);
    assert_eq!(numbers_about(&shop, OLD), [""; 0]);
}

#[test]
fn a_ticket_of_a_concept_that_is_gone_is_nobodys() {
    let shop = shop(true);
    let mut server = Server::of(&shop, "work");
    server.starts(PAY_BEFORE);
    assert_eq!(numbers_about(&shop, PAY_BEFORE), ["T-1"]);
    let gone = shop.at("work").join(format!("map/{PAY_BEFORE}.md"));
    std::fs::remove_file(gone).unwrap();
    server.renames(OLD, PAY_BEFORE);
    assert_eq!(numbers_about(&shop, PAY_BEFORE), [""; 0]);
}

/// Past the thousand newest a ticket is not held, and what is kept of it is asked with the map of each time.
#[test]
fn what_is_kept_of_an_old_ticket_is_right_after_the_map_changed() {
    let shop = shop(true);
    let mut server = Server::of(&shop, "work");
    server.starts(OLD);
    let old = TicketNumber::new(1).unwrap();
    let lands = "landed: 0123456789012345678901234567890123456789\nlanded_at: 2026-01-01T00:00:00Z";
    shop.edit(old, |text| {
        text.replacen("---\n#", &format!("{lands}\n---\n#"), 1)
    });
    let text = shop.text(old).replace(OLD, "docs/a.md");
    for number in 2..=NEWEST + 1 {
        let file = shop.store().folder().join(format!("T-{number}.md"));
        let text = text.replace("number: 1\n", &format!("number: {number}\n"));
        std::fs::write(file, text).unwrap();
    }
    assert_eq!(numbers_about(&shop, OLD), ["T-1"]);
    server.renames(OLD, PAY);
    server.renames(PAY_BEFORE, OLD);
    assert_eq!(numbers_about(&shop, PAY), ["T-1"]);
    assert_eq!(numbers_about(&shop, OLD), [""; 0]);
    std::fs::remove_file(shop.at("work").join("map/capabilities/pay.md")).unwrap();
    assert_eq!(
        numbers_about(&shop, OLD),
        [""; 0],
        "it is lost, not the other"
    );
}
