//! Hangul composed (NFC) and decomposed (NFD) forms, by the Unicode algorithm for Hangul
//! syllables alone: macOS can hand a Korean path or line back in either form, and a name or a line
//! is compared as composed. Other scripts pass through unchanged. O(length).

const S_BASE: u32 = 0xAC00;
const L_BASE: u32 = 0x1100;
const V_BASE: u32 = 0x1161;
const T_BASE: u32 = 0x11A7;
const L_COUNT: u32 = 19;
const V_COUNT: u32 = 21;
const T_COUNT: u32 = 28;
const N_COUNT: u32 = V_COUNT * T_COUNT;
const S_COUNT: u32 = L_COUNT * N_COUNT;

fn leading(c: u32) -> Option<u32> {
    (L_BASE..L_BASE + L_COUNT).contains(&c).then(|| c - L_BASE)
}

fn vowel(c: u32) -> Option<u32> {
    (V_BASE..V_BASE + V_COUNT).contains(&c).then(|| c - V_BASE)
}

/// A trailing consonant; `T_BASE` itself is "none" and never one.
fn trailing(c: u32) -> Option<u32> {
    (T_BASE + 1..T_BASE + T_COUNT)
        .contains(&c)
        .then(|| c - T_BASE)
}

/// A composed syllable with no trailing consonant yet.
fn open_syllable(c: u32) -> bool {
    (S_BASE..S_BASE + S_COUNT).contains(&c) && (c - S_BASE).is_multiple_of(T_COUNT)
}

/// `text` with every Hangul jamo run composed into its syllable.
pub(crate) fn compose(text: &str) -> String {
    let mut out: Vec<u32> = Vec::with_capacity(text.len());
    for c in text.chars().map(u32::from) {
        if let Some(last) = out.last_mut() {
            if let (Some(l), Some(v)) = (leading(*last), vowel(c)) {
                *last = S_BASE + (l * V_COUNT + v) * T_COUNT;
                continue;
            }
            if let (true, Some(t)) = (open_syllable(*last), trailing(c)) {
                *last += t;
                continue;
            }
        }
        out.push(c);
    }
    out.into_iter().filter_map(char::from_u32).collect()
}

/// `text` with every Hangul syllable split into its jamo.
pub(crate) fn decompose(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 2);
    for c in text.chars() {
        let code = u32::from(c);
        if !(S_BASE..S_BASE + S_COUNT).contains(&code) {
            out.push(c);
            continue;
        }
        let index = code - S_BASE;
        let parts = [
            Some(L_BASE + index / N_COUNT),
            Some(V_BASE + (index % N_COUNT) / T_COUNT),
            (!index.is_multiple_of(T_COUNT)).then(|| T_BASE + index % T_COUNT),
        ];
        out.extend(parts.into_iter().flatten().filter_map(char::from_u32));
    }
    out
}
