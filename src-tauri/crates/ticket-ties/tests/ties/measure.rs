//! How long the first look and the next ones take, over a clone of a real repository:
//! `ATLAS_MEASURED_REPOSITORY=<top> cargo test --release -p ticket-ties --test ties measure -- --ignored --nocapture`.

use std::time::{Duration, Instant};

use ticket_ties::{Watch, kept_rewrites, read_rewrites};

use crate::shop::{Commits, Shop, git, text_of};

const TIMES: usize = 21;
/// What a page shows at once.
const ASKED: usize = 200;

#[test]
#[ignore = "it measures; run it in a release build"]
fn how_long_a_look_takes() {
    for tickets in [1_000, 30_000] {
        measured(tickets);
    }
}

fn measured(tickets: usize) {
    let source = std::env::var("ATLAS_MEASURED_REPOSITORY").expect("a repository to clone");
    let root = tempfile::tempdir().unwrap();
    let clone = ["clone", "-q", "--shared", "--no-checkout", &source, "shop"];
    git(root.path(), &clone);
    let shop = Shop { root };
    // Each ticket has two commits of its own, up to nine steps apart on main.
    let main = shop.git(&["rev-list", "--first-parent", "HEAD"]);
    let main: Vec<&str> = main.lines().collect();
    let folder = shop.store().folder().to_path_buf();
    std::fs::create_dir_all(&folder).unwrap();
    let pairs = (1..10).flat_map(|step| main.iter().zip(main.iter().skip(step)));
    let pairs: Vec<_> = pairs.take(tickets).collect();
    assert_eq!(pairs.len(), tickets, "{} commits on main", main.len());
    for (number, (commit, base)) in (1..).zip(pairs) {
        let commits = Commits {
            base: Some(base),
            commit: Some(commit),
            landed: Some(commit),
        };
        let places = ["src/views/", "capabilities/work-tickets", "docs/"];
        let text = text_of(number, &places, commits);
        // A real ticket has some 5 KB of words.
        let text = text + &"One more line of what was found on the way.\n".repeat(110);
        std::fs::write(folder.join(format!("T-{number}.md")), text).unwrap();
    }
    let look = || {
        let began = Instant::now();
        let ties = shop.ties();
        assert_eq!(ties.tickets.len(), tickets);
        began.elapsed()
    };
    let mut first: Vec<Duration> = (0..3)
        .map(|_| {
            let _none_yet = std::fs::remove_dir_all(shop.cache());
            look()
        })
        .collect();
    first.sort_unstable();
    let mut next: Vec<Duration> = (0..TIMES).map(|_| look()).collect();
    next.sort_unstable();
    let mut after_one: Vec<Duration> = (0..TIMES)
        .map(|time| {
            let file = shop.file_of(7);
            let text = std::fs::read_to_string(&file).unwrap();
            std::fs::write(file, format!("{text}{time}\n")).unwrap();
            look()
        })
        .collect();
    after_one.sort_unstable();
    let ties = shop.ties();
    let asked: Vec<_> = ties.tickets.iter().map(|tie| tie.number).collect();
    let asked = &asked[..ASKED.min(asked.len())];
    let watch = Watch {
        stop: &|| false,
        progress: &|_| {},
    };
    let began = Instant::now();
    let told = read_rewrites(&shop.store(), &ties, &shop.cache(), asked, &watch).unwrap();
    let first_rewrites = began.elapsed();
    assert!(told.git_failed.is_none() && told.not_kept.is_none());
    let mut kept: Vec<Duration> = (0..TIMES)
        .map(|_| {
            let began = Instant::now();
            let told = kept_rewrites(&shop.store(), &ties, &shop.cache(), asked);
            assert_eq!(told.not_read_yet(), 0);
            began.elapsed()
        })
        .collect();
    kept.sort_unstable();
    println!(
        "  rewritten lines of {ASKED}: first {first_rewrites:?}, kept {:?} ({:?} to {:?})",
        kept[TIMES / 2],
        kept[0],
        kept[TIMES - 1]
    );
    let size = std::fs::metadata(shop.kept_file()).unwrap().len();
    println!("{tickets} tickets: first {first:?}, kept {size} bytes");
    println!(
        "  next: {:?} ({:?} to {:?})",
        next[TIMES / 2],
        next[0],
        next[TIMES - 1]
    );
    println!(
        "  after one ticket moved: {:?} ({:?} to {:?})",
        after_one[TIMES / 2],
        after_one[0],
        after_one[TIMES - 1]
    );
}
