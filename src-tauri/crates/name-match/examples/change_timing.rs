//! What one save costs here before the next search: a whole snapshot decoded and prepared, against
//! a change of it, at folders of 2,000 and 20,000 notes, each one concept and one document.
//!   cargo run --release -p name-match --example change_timing

use std::error::Error;
use std::hint::black_box;
use std::time::Instant;

use name_match::wire::{
    PreparedSnapshot, SNAPSHOT_CHANGE_VERSION, SNAPSHOT_FORMAT_VERSION, decode_snapshot,
};

const RUNS: usize = 31;
const REFUSED: &str = "the body was refused";
const SUMMARY: &str = "정산이 끝난 주문을 원장에 적고, 다음 영업일에 은행이 보낸 명세와 맞추어 본다. \
                       Keeps each settled order in the ledger until the bank's statement agrees.";

fn number(body: &mut Vec<u8>, value: usize) -> Result<(), std::num::TryFromIntError> {
    body.extend(u32::try_from(value)?.to_le_bytes());
    Ok(())
}

fn text(body: &mut Vec<u8>, value: &str) -> Result<(), std::num::TryFromIntError> {
    number(body, value.len())?;
    body.extend(value.as_bytes());
    Ok(())
}

fn names(body: &mut Vec<u8>, at: usize, edit: &str) -> Result<(), std::num::TryFromIntError> {
    number(body, 3)?;
    text(body, &format!("Settlement ledger {at}{edit}"))?;
    text(body, &format!("정산 원장 {at}"))?;
    text(body, &format!("Ledger {at}"))
}

fn document(body: &mut Vec<u8>, at: usize, edit: &str) -> Result<(), std::num::TryFromIntError> {
    text(body, &format!("capabilities/settlement-ledger-{at}"))?;
    text(body, &format!("capabilities/settlement-ledger-{at}.md"))?;
    names(body, at, edit)
}

fn whole(notes: usize) -> Result<Vec<u8>, Box<dyn Error>> {
    let mut body = vec![SNAPSHOT_FORMAT_VERSION];
    for count in [1, notes, 0, notes, 0] {
        number(&mut body, count)?;
    }
    // Each concept's kind, then each document's.
    body.extend(std::iter::repeat_n(2, 2 * notes));
    for at in 0..notes {
        text(&mut body, &format!("capabilities/settlement-ledger-{at}"))?;
        names(&mut body, at, "")?;
        text(&mut body, SUMMARY)?;
        number(&mut body, 0)?;
    }
    for at in 0..notes {
        document(&mut body, at, "")?;
    }
    Ok(body)
}

/// Renames every `step`th note: one concept and one document each.
fn renamed(notes: usize, step: usize) -> Result<Vec<u8>, Box<dyn Error>> {
    let edited: Vec<usize> = (0..notes).skip(step / 2).step_by(step).collect();
    let mut body = vec![SNAPSHOT_CHANGE_VERSION];
    for value in [1, 1, 0] {
        number(&mut body, value)?;
    }
    for _list in ["concepts", "documents"] {
        number(&mut body, edited.len())?;
        for at in &edited {
            for value in [*at, 1, 1] {
                number(&mut body, value)?;
            }
        }
    }
    number(&mut body, 0)?;
    for at in &edited {
        body.push(2);
        text(&mut body, &format!("capabilities/settlement-ledger-{at}"))?;
        names(&mut body, *at, " renamed")?;
        text(&mut body, SUMMARY)?;
        number(&mut body, 0)?;
    }
    for at in &edited {
        body.push(2);
        document(&mut body, *at, " renamed")?;
    }
    Ok(body)
}

/// The median, least and most milliseconds of `work`, its result dropped outside the time.
fn timed(work: impl Fn() -> Option<PreparedSnapshot>) -> Result<String, &'static str> {
    let mut spent = Vec::with_capacity(RUNS);
    for _ in 0..RUNS {
        let began = Instant::now();
        let prepared = work().ok_or(REFUSED)?;
        spent.push(began.elapsed().as_secs_f64() * 1000.0);
        black_box(prepared);
    }
    spent.sort_by(f64::total_cmp);
    let at = |index: usize| spent.get(index).copied().unwrap_or_default();
    Ok(format!(
        "{:.3} ms ({:.3}-{:.3})",
        at(RUNS / 2),
        at(0),
        at(RUNS - 1)
    ))
}

fn main() -> Result<(), Box<dyn Error>> {
    let prepare = |body: &[u8]| {
        decode_snapshot(body)
            .ok()
            .map(|message| PreparedSnapshot::new(&message.snapshot))
    };
    for notes in [2_000, 20_000] {
        let body = whole(notes)?;
        let base = prepare(&body).ok_or(REFUSED)?;
        println!("{notes} notes, median of {RUNS} (least-most)");
        println!(
            "  whole folder     {:>9} bytes  {}",
            body.len(),
            timed(|| prepare(&body))?
        );
        for (label, step) in [("one note renamed", notes), ("one in sixteen  ", 16)] {
            let change = renamed(notes, step)?;
            println!(
                "  {label} {:>9} bytes  {}",
                change.len(),
                timed(|| base.changed(&change).ok())?
            );
        }
    }
    Ok(())
}
