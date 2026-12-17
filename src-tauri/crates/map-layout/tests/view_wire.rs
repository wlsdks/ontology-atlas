//! The hex board's and the tree's bytes. The WebView's codec is tested against the real program
//! (`src/shared/lib/open-vault/view-layout/view-layout-client.test.ts`); here the reader refuses what no
//! WebView writes, and the head both replies share is where the app and the client look for it.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad index should fail the test loudly"
)]

use map_layout::wire::{answer, View, WireError};

const NUMBER: u32 = 0x0102_0304;

fn word(out: &mut Vec<u8>, value: u32) {
    out.extend(value.to_le_bytes());
}

/// `domain` holds `capability`; with `kept`, the hex board's record puts them at (3, 0) and (4, 0).
fn body(view: View, kept: bool) -> Vec<u8> {
    let mut out = vec![view.tag()];
    word(&mut out, NUMBER);
    word(&mut out, 2);
    for id in ["domain:d", "capability:c"] {
        word(&mut out, id.len() as u32);
        out.extend(id.as_bytes());
    }
    word(&mut out, 2);
    for (string, kind) in [(0, 1_u8), (1, 2)] {
        word(&mut out, string);
        out.push(kind);
    }
    word(&mut out, 1);
    word(&mut out, 0);
    word(&mut out, 1);
    out.push(0);
    if view == View::Hex {
        out.extend(1.35_f64.to_le_bytes());
        out.push(u8::from(kept));
        if kept {
            word(&mut out, 1);
            for (string, q) in [(0, 3), (1, 4)] {
                word(&mut out, 1);
                word(&mut out, string);
                word(&mut out, q);
                word(&mut out, 0);
            }
        }
    }
    out
}

fn ask(body: &[u8]) -> Result<Vec<u8>, WireError> {
    answer(body, 1, &|| false)
}

#[test]
fn a_reply_begins_with_its_view_the_number_asked_and_a_settled_outcome() {
    for view in [View::Hex, View::Tree] {
        let reply = ask(&body(view, true)).unwrap();
        assert_eq!(reply[0], view.tag());
        assert_eq!(reply[1..5], NUMBER.to_le_bytes());
        assert_eq!(reply[5], 0);
    }
}

#[test]
fn a_kept_record_decides_the_cells() {
    let reply = ask(&body(View::Hex, true)).unwrap();
    // Head 10, reseeded 1, bounds 32, tile count 4, then the domain's concept, kind, q and r.
    let tile = &reply[47..];
    assert_eq!(
        (&tile[..4], tile[4], &tile[5..9], &tile[9..13]),
        (&[0; 4][..], 1, &3_i32.to_le_bytes()[..], &[0; 4][..])
    );
}

#[test]
fn every_shorter_or_longer_body_is_malformed() {
    for body in [
        body(View::Hex, false),
        body(View::Hex, true),
        body(View::Tree, false),
    ] {
        assert!(ask(&body).is_ok());
        for end in 1..body.len() {
            assert!(
                matches!(ask(&body[..end]), Err(WireError::Malformed { .. })),
                "{end} of {} bytes",
                body.len()
            );
        }
        let longer = [body.as_slice(), &[0]].concat();
        assert!(matches!(ask(&longer), Err(WireError::Malformed { .. })));
    }
}

#[test]
fn a_byte_the_format_does_not_name_is_malformed() {
    // The first kind, the relation's second id and the relation itself, counted from the body's head.
    let tree = body(View::Tree, false);
    let kind = 1 + 4 + 4 + (4 + 8) + (4 + 12) + 4 + 4;
    for (at, value) in [(0, 9), (kind, 4), (tree.len() - 1, 3), (tree.len() - 5, 2)] {
        let mut wrong = tree.clone();
        wrong[at] = value;
        assert!(
            matches!(ask(&wrong), Err(WireError::Malformed { .. })),
            "byte {at}"
        );
    }
    let mut flat_room = body(View::Hex, false);
    let aspect = flat_room.len() - 9;
    for value in [0.0_f64, -1.0, f64::NAN] {
        flat_room[aspect..aspect + 8].copy_from_slice(&value.to_le_bytes());
        assert!(
            matches!(ask(&flat_room), Err(WireError::Malformed { .. })),
            "{value}"
        );
    }
}

#[test]
fn more_domains_than_a_layout_compares_are_refused() {
    let many = |domains: u32| {
        let mut out = vec![View::Tree.tag()];
        word(&mut out, 1);
        word(&mut out, domains);
        for i in 0..domains {
            word(&mut out, 4);
            out.extend(format!("{i:04}").as_bytes());
        }
        word(&mut out, domains);
        for i in 0..domains {
            word(&mut out, i);
            out.push(1);
        }
        word(&mut out, 0);
        out
    };
    let most = map_layout::wire::MAX_DOMAINS as u32;
    assert!(ask(&many(most)).is_ok());
    assert!(matches!(
        ask(&many(most + 1)),
        Err(WireError::Malformed { .. })
    ));
}

#[test]
fn a_stopped_request_answers_stopped() {
    for view in [View::Hex, View::Tree] {
        assert_eq!(
            answer(&body(view, true), 1, &|| true),
            Err(WireError::Stopped)
        );
    }
}
