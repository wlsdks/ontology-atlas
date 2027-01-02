use atlas_contract::Moment;
use serde_json::{Value, json};

use super::planted_tests::{Merged, PAY};
use crate::compositions::tickets::reads::now_ms;
use crate::compositions::tickets::shop_tests::{Shop, held_map};

const MAP: &str = "shop/docs/map";
const PAYS: &str = "capabilities/pay";
/// What is done to a shop, by its name.
type Done<'a> = (&'a str, &'a dyn Fn(&Shop));

const HOUR: i64 = 60 * 60 * 1000;

/// A shop with a map in its repository, on which `code` is what paying cites.
fn shop_that_pays_in(code: &str) -> Shop {
    let shop = Shop::with_background();
    maps(&shop, &[(PAYS, &format!("path: {code}"))]);
    shop
}

fn maps(shop: &Shop, notes: &[(&str, &str)]) {
    shop.maps_in(MAP, notes);
    commits(shop);
}

/// The answer over a map that was read again, as the app does once a note changed.
fn outside_again(shop: &Shop) -> Value {
    let mut map = held_map();
    map["look"] = json!(7);
    shop.outside_on(&map)
}

fn commits(shop: &Shop) {
    shop.git("shop", &["add", "-A"]);
    shop.git("shop", &["commit", "-qm", "work", "--allow-empty"]);
}

fn moves(shop: &Shop, from: &str, to: &str) {
    let to_folder = shop.at("shop").join(to);
    std::fs::create_dir_all(to_folder.parent().unwrap()).unwrap();
    shop.git("shop", &["mv", from, to]);
}

/// Ten tickets for `scope` that changed `files`, and sixty for another place, all begun `began_in` from now.
fn ten_for(shop: &Shop, scope: &str, files: &[&str], began_in: i64) {
    let (change, elsewhere) = (shop.change(files), shop.change(&["other/names.ts"]));
    let began = Moment::at_epoch_ms(now_ms() + began_in);
    let began = serde_json::to_value(began).unwrap();
    for number in 1..=70 {
        let (scope, change) = match number {
            1..=10 => (scope, &change),
            _ => ("other/", &elsewhere),
        };
        let merged = Merged {
            scope: &[scope],
            change,
            days: 1,
            uids: &[],
        };
        shop.merged(number, &merged);
        let file = shop.file_of_ticket(number);
        let text = std::fs::read_to_string(&file).unwrap();
        let began = format!("began: {}", began.as_str().unwrap());
        std::fs::write(&file, text.replace("began: 2025-12-29T14:57:44Z", &began)).unwrap();
    }
}

/// The ten say the uid of `concept`.
fn names_uid(shop: &Shop, concept: &str) {
    for number in 1..=10 {
        let file = shop.file_of_ticket(number);
        let text = std::fs::read_to_string(&file).unwrap();
        let uids = format!("concept_uids:\n  - {concept} {PAY}\n---\n# ");
        std::fs::write(&file, text.replace("---\n# ", &uids)).unwrap();
    }
}

/// Where the lines from what the ten were meant for lead.
fn led_to(told: &Value) -> Vec<String> {
    let lines = ["lines", "weaker"].map(|which| told["standing"][which].as_array());
    let lines = lines.into_iter().flatten().flatten();
    let place = |to: &Value| {
        to["folder"]
            .as_str()
            .or_else(|| to["concept"].as_str())
            .map(str::to_string)
    };
    let mut to: Vec<String> = lines.filter_map(|line| place(&line["to"])).collect();
    to.sort();
    to
}

const WENT_ALONG: [&str; 2] = ["src/pay/till.ts", "lib/coins.ts"];

#[test]
fn a_module_that_moved_since_still_holds_what_was_changed_where_it_was() {
    let left_behind =
        |shop: &Shop| shop.write("shop", "src/pay/till.ts", "export * from 'web/pay'");
    let cases: [Done<'_>; 5] = [
        ("alone", &|shop| maps(shop, &[(PAYS, "path: web/pay")])),
        ("beside another", &|shop| {
            shop.write("shop", "web/main.ts", "");
            left_behind(shop);
            maps(shop, &[(PAYS, "path: web/pay")]);
        }),
        ("not committed", &|shop| {
            left_behind(shop);
            shop.git("shop", &["add", "src"]);
            shop.maps_in(MAP, &[(PAYS, "path: web/pay")]);
        }),
        ("in two steps", &|shop| {
            left_behind(shop);
            maps(shop, &[(PAYS, "path: app/pay")]);
            maps(shop, &[(PAYS, "path: web/pay")]);
        }),
        ("with a merge", &|shop| {
            left_behind(shop);
            commits(shop);
            shop.git("shop", &["checkout", "-qb", "moves"]);
            maps(shop, &[(PAYS, "path: web/pay")]);
            shop.git("shop", &["checkout", "-q", "-"]);
            shop.git("shop", &["merge", "-q", "--no-ff", "--no-edit", "moves"]);
        }),
    ];
    for (name, moved) in cases {
        let shop = shop_that_pays_in("src/pay");
        ten_for(&shop, PAYS, &WENT_ALONG, 0);
        assert_eq!(led_to(&shop.outside()), ["lib"], "{name}, before");
        moves(&shop, "src/pay", "web/pay");
        moved(&shop);
        let told = outside_again(&shop);
        assert_eq!(led_to(&told), ["lib"], "{name}");
        assert_eq!(told["isMapHistoryKnown"], true, "{name}");
    }
}

#[test]
fn a_concept_has_what_lies_right_beside_its_files_where_no_other_cites_it() {
    let shop = shop_that_pays_in("src/pay/till.ts");
    let files = ["src/pay/till.ts", "src/shop/main.ts", "src/shop/deep/a.ts"];
    ten_for(&shop, PAYS, &files, 0);
    shop.write("shop", "src/shop/pay.ts", "");
    maps(&shop, &[(PAYS, "path: src/shop/pay.ts")]);
    assert_eq!(led_to(&shop.outside()), ["src/shop/deep"]);
    let cites_main = ("capabilities/shop", "path: src/shop/main.ts");
    maps(&shop, &[(PAYS, "path: src/shop/pay.ts"), cites_main]);
    assert_eq!(
        led_to(&outside_again(&shop)),
        ["capabilities/shop", "src/shop/deep"]
    );
}

#[test]
fn a_file_left_behind_beside_a_cited_one_that_moved_is_still_of_the_concept() {
    let files = ["src/pay/till.ts", "src/pay/util.ts", "lib/coins.ts"];
    let shop = shop_that_pays_in("src/pay/till.ts");
    ten_for(&shop, PAYS, &files, 0);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
    shop.write("shop", "src/server/pay.ts", "");
    maps(&shop, &[(PAYS, "path: src/server/pay.ts")]);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
}

#[test]
fn a_new_concept_beside_a_file_takes_no_other_file_of_its_folder() {
    let files = ["src/pay/till.ts", "src/pay/util.ts", "lib/coins.ts"];
    let shop = shop_that_pays_in("src/pay/till.ts");
    shop.write("shop", "src/pay/refund.ts", "");
    commits(&shop);
    ten_for(&shop, PAYS, &files, 0);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
    let refunds = ("capabilities/refunds", "path: src/pay/refund.ts");
    maps(&shop, &[(PAYS, "path: src/pay/till.ts"), refunds]);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
}

#[test]
fn a_ticket_begun_on_an_older_base_is_judged_by_the_map_of_that() {
    let shop = shop_that_pays_in("src/pay");
    ten_for(&shop, PAYS, &WENT_ALONG, HOUR);
    maps(&shop, &[(PAYS, "path: web/pay")]);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
}

#[test]
fn a_ticket_that_does_not_say_when_it_began_hides_nothing_of_the_others() {
    let shop = shop_that_pays_in("src/pay");
    ten_for(&shop, PAYS, &WENT_ALONG, 0);
    let file = shop.file_of_ticket(1);
    let text = std::fs::read_to_string(&file).unwrap();
    let lines = text.lines().filter(|line| !line.starts_with("began: "));
    std::fs::write(&file, lines.collect::<Vec<_>>().join("\n")).unwrap();
    maps(&shop, &[(PAYS, "path: web/pay")]);
    let told = shop.outside();
    assert_eq!(led_to(&told), ["lib"]);
    assert_eq!(told["isMapHistoryKnown"], false);
}

#[test]
fn a_ticket_begun_before_git_was_there_hides_nothing_of_the_others() {
    let shop = shop_that_pays_in("src/pay");
    ten_for(&shop, PAYS, &WENT_ALONG, 0);
    let file = shop.file_of_ticket(1);
    let text = std::fs::read_to_string(&file).unwrap();
    let began = text.lines().find(|line| line.starts_with("began: "));
    let began = began.unwrap().to_string();
    let text = text.replace(&began, "began: 1970-01-01T00:00:01Z");
    std::fs::write(&file, text).unwrap();
    maps(&shop, &[(PAYS, "path: web/pay")]);
    // A commit of this second would be told even so.
    std::thread::sleep(std::time::Duration::from_millis(1100));
    assert_eq!(led_to(&shop.outside()), ["lib"]);
}

#[test]
fn a_former_cite_of_the_whole_repository_holds_all_of_it() {
    let shop = shop_that_pays_in(".");
    ten_for(&shop, PAYS, &WENT_ALONG, 0);
    maps(&shop, &[(PAYS, "path: web/pay")]);
    assert_eq!(led_to(&shop.outside()), [""; 0]);
}

/// Windows allows no such name.
#[cfg(not(windows))]
#[test]
fn a_note_whose_name_git_puts_in_quotes_is_read_too() {
    tempfile::allow_names_windows_cannot_have();
    let shop = Shop::with_background();
    let pays = "capabilities/pay \"now\"";
    maps(&shop, &[(pays, "path: src/pay")]);
    ten_for(&shop, pays, &WENT_ALONG, 0);
    maps(&shop, &[(pays, "path: web/pay")]);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
}

#[test]
fn a_domain_keeps_what_left_it_before_it_was_renamed() {
    let shop = Shop::with_background();
    let domain = format!("uid: {PAY}\nelements:\n  - lib/money.ts");
    let pays_in = |domain: &str| format!("domain: {domain}\npath: src/pay/index.ts");
    maps(
        &shop,
        &[("domains/shop", &domain), (PAYS, &pays_in("domains/shop"))],
    );
    let files = ["lib/money.ts", "src/pay/index.ts", "web/a.ts"];
    ten_for(&shop, "domains/shop", &files, 0);
    names_uid(&shop, "domains/shop");
    let elsewhere = pays_in("domains/money");
    maps(&shop, &[("domains/shop", &domain), (PAYS, &elsewhere)]);
    maps(&shop, &[("domains/store", &domain), (PAYS, &elsewhere)]);
    assert_eq!(led_to(&shop.outside()), ["web"]);
}

#[test]
fn a_domain_keeps_what_left_it_in_the_commit_that_renamed_it() {
    let shop = Shop::with_background();
    let domain = format!("uid: {PAY}\nelements:\n  - lib/money.ts");
    let pays_in = |domain: &str| format!("domain: {domain}\npath: src/pay/index.ts");
    maps(
        &shop,
        &[("domains/shop", &domain), (PAYS, &pays_in("domains/shop"))],
    );
    let files = ["lib/money.ts", "src/pay/index.ts", "web/a.ts"];
    ten_for(&shop, "domains/shop", &files, 0);
    names_uid(&shop, "domains/shop");
    maps(
        &shop,
        &[
            ("domains/store", &domain),
            (PAYS, &pays_in("domains/money")),
        ],
    );
    assert_eq!(led_to(&shop.outside()), ["web"]);
}

#[test]
fn a_note_that_was_renamed_as_well_has_what_it_had_under_its_old_name() {
    let shop = Shop::with_background();
    let uid = format!("uid: {PAY}");
    maps(&shop, &[(PAYS, &format!("{uid}\npath: src/pay"))]);
    ten_for(&shop, PAYS, &WENT_ALONG, 0);
    names_uid(&shop, PAYS);
    maps(&shop, &[(PAYS, &format!("{uid}\npath: app/pay"))]);
    maps(
        &shop,
        &[("capabilities/settle", &format!("{uid}\npath: web/pay"))],
    );
    let told = shop.outside();
    assert_eq!(led_to(&told), ["lib"]);
    assert_eq!(
        told["standing"]["lines"][0]["from"]["concept"],
        "capabilities/settle"
    );
}

#[test]
fn a_ticket_that_touched_nothing_its_concept_had_went_elsewhere() {
    let shop = shop_that_pays_in("src/pay/till.ts");
    ten_for(&shop, PAYS, &["lib/coins.ts"], 0);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
    // What the concept takes on and gives up elsewhere says nothing of these.
    maps(&shop, &[(PAYS, "path: src/purse/till.ts")]);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
}

#[test]
fn what_a_concept_gave_up_before_a_ticket_began_is_outside_it() {
    let shop = shop_that_pays_in("src/pay");
    maps(&shop, &[(PAYS, "path: web/pay")]);
    // Times are told by the second.
    std::thread::sleep(std::time::Duration::from_millis(1100));
    commits(&shop);
    ten_for(&shop, PAYS, &WENT_ALONG, HOUR);
    assert_eq!(led_to(&shop.outside()), ["lib", "src/pay"]);
}

#[test]
fn a_domain_has_what_a_concept_had_that_it_contained() {
    let shop = Shop::with_background();
    let (money, till) = ("domains/money", "elements/till");
    let domain = (money, "elements:\n  - lib/money.ts");
    let pays = "domain: domains/money\npath: src/pay/index.ts";
    let has_till = format!("{pays}\nelements:\n  - {till}");
    let tills = (till, "path: src/tills/till.ts");
    maps(&shop, &[domain, (PAYS, &has_till), tills]);
    let files = ["src/pay/index.ts", "src/tills/till.ts", "web/a.ts"];
    ten_for(&shop, money, &files, 0);
    assert_eq!(led_to(&shop.outside()), ["web"]);
    // The capability gives up its element, and then the domain gives up the capability.
    maps(&shop, &[domain, (PAYS, pays), tills]);
    assert_eq!(led_to(&shop.outside()), ["web"]);
    maps(&shop, &[domain, (PAYS, "path: src/pay/index.ts"), tills]);
    assert_eq!(led_to(&shop.outside()), ["web"]);
    maps(&shop, &[domain, tills]);
    assert_eq!(led_to(&shop.outside()), ["web"]);
}

#[test]
fn where_git_does_not_tell_what_a_concept_had_no_ticket_that_missed_it_went_elsewhere() {
    let cases: [Done<'_>; 5] = [
        ("a map in no repository", &|shop| {
            shop.maps_in("map", &[(PAYS, "path: web/pay")]);
        }),
        ("a note Git does not follow", &|shop| {
            shop.git("shop", &["rm", "-rq", "--cached", "docs/map"]);
        }),
        ("a map that lay elsewhere before", &|shop| {
            shop.git("shop", &["mv", "docs/map", "docs/later"]);
            shop.maps_in("shop/docs/later", &[(PAYS, "path: web/pay")]);
            commits(shop);
        }),
        ("a note Git shows no lines of", &|shop| {
            shop.write("shop", ".gitattributes", "*.md -diff\n");
            maps(shop, &[(PAYS, "path: web/pay")]);
        }),
        ("a history cut short", &|shop| {
            let last = shop.git("shop", &["rev-parse", "HEAD"]);
            std::fs::write(shop.at("shop/.git/shallow"), format!("{last}\n")).unwrap();
        }),
    ];
    for (name, untold) in cases {
        let shop = shop_that_pays_in("src/pay");
        ten_for(&shop, PAYS, &["lib/coins.ts"], 0);
        // Times are told by the second.
        std::thread::sleep(std::time::Duration::from_millis(1100));
        assert_eq!(led_to(&shop.outside()), ["lib"], "{name}, before");
        untold(&shop);
        let told = outside_again(&shop);
        assert_eq!(told["standing"], json!({ "kind": "no-line" }), "{name}");
        assert_eq!(told["isMapHistoryKnown"], false, "{name}");
    }
}

/// The file in which Git keeps `object`.
fn kept_at(shop: &Shop, object: &str) -> std::path::PathBuf {
    let (folder, name) = object.split_at(2);
    shop.at("shop/.git/objects").join(folder).join(name)
}

/// The worktrees of the ten stood at `commit` when they began.
fn stood_at(shop: &Shop, commit: &str) {
    for number in 1..=10 {
        let file = shop.file_of_ticket(number);
        let text = std::fs::read_to_string(&file).unwrap();
        let start = format!("start: {}\nbase: ", commit.trim());
        std::fs::write(&file, text.replacen("base: ", &start, 1)).unwrap();
    }
}

#[test]
fn a_worktree_that_took_main_in_is_judged_from_where_it_stood() {
    let shop = shop_that_pays_in("src/pay");
    let start = shop.git("shop", &["rev-parse", "HEAD"]);
    maps(&shop, &[(PAYS, "path: web/pay")]);
    // Times are told by the second.
    std::thread::sleep(std::time::Duration::from_millis(1100));
    commits(&shop);
    ten_for(&shop, PAYS, &WENT_ALONG, HOUR);
    stood_at(&shop, &start);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
}

#[test]
fn a_ticket_whose_commits_git_cannot_time_calls_nothing_outside_that_may_have_moved() {
    let shop = shop_that_pays_in("src/pay");
    maps(&shop, &[(PAYS, "path: web/pay")]);
    std::thread::sleep(std::time::Duration::from_millis(1100));
    commits(&shop);
    ten_for(&shop, PAYS, &WENT_ALONG, HOUR);
    let made = ["commit-tree", "-m", "aside", "HEAD^{tree}"];
    let aside = shop.git("shop", &made).trim().to_string();
    stood_at(&shop, &aside);
    let object = kept_at(&shop, &aside);
    std::fs::remove_file(&object).unwrap();
    std::fs::write(&object, "damaged").unwrap();
    let told = shop.outside();
    assert_eq!(led_to(&told), [""; 0]);
    assert_eq!(told["isMapHistoryKnown"], false);
}

#[test]
fn a_history_git_failed_to_tell_is_asked_for_again() {
    let shop = shop_that_pays_in("src/pay");
    let tree = shop.git("shop", &["rev-parse", "HEAD:docs/map"]);
    ten_for(&shop, PAYS, &WENT_ALONG, 0);
    maps(&shop, &[(PAYS, "path: web/pay")]);
    let object = kept_at(&shop, tree.trim());
    let aside = shop.at("aside");
    std::fs::rename(&object, &aside).unwrap();
    assert_eq!(shop.outside()["isMapHistoryKnown"], false);
    std::fs::rename(&aside, &object).unwrap();
    let told = shop.outside();
    assert_eq!(told["isMapHistoryKnown"], true);
    assert_eq!(led_to(&told), ["lib"]);
}

#[test]
fn a_file_only_named_in_the_text_and_one_of_a_contained_concept_hold_nothing_beside_them() {
    let shop = Shop::with_background();
    let card = ("elements/card", "path: web/card.ts");
    let cites = "path: src/pay/till.ts\nelements:\n  - elements/card";
    let names = format!("{cites}\n---\nSee `lib/names.ts`.");
    maps(&shop, &[(PAYS, &names), card]);
    let files = ["src/pay/util.ts", "lib/coins.ts", "web/main.ts"];
    ten_for(&shop, PAYS, &files, 0);
    assert_eq!(led_to(&shop.outside()), ["lib", "web"]);
    let card = ("elements/card", "path: web2/card.ts");
    maps(
        &shop,
        &[
            (PAYS, "path: src/pay/till.ts\nelements:\n  - elements/card"),
            card,
        ],
    );
    assert_eq!(led_to(&shop.outside()), ["lib", "web"]);
}

#[test]
fn an_empty_path_that_went_had_cited_nothing() {
    let shop = Shop::with_background();
    maps(&shop, &[(PAYS, "path:\nelements:\n  - src/pay/till.ts")]);
    ten_for(&shop, PAYS, &WENT_ALONG, 0);
    maps(&shop, &[(PAYS, "path: src/pay")]);
    assert_eq!(led_to(&shop.outside()), ["lib"]);
}
