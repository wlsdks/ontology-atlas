//! Composed (NFC) and decomposed (NFD) forms of Hangul syllables, by the Unicode algorithm, and of
//! the 58 voiced kana, by table: the only characters with a canonical decomposition in the habit
//! notes' four catalogues. macOS can hand a Korean or Japanese path or line back in either form,
//! so names and lines compare composed. Other text passes through unchanged. O(length).

const S_BASE: u32 = 0xAC00;
const L_BASE: u32 = 0x1100;
const V_BASE: u32 = 0x1161;
const T_BASE: u32 = 0x11A7;
const L_COUNT: u32 = 19;
const V_COUNT: u32 = 21;
const T_COUNT: u32 = 28;
const N_COUNT: u32 = V_COUNT * T_COUNT;
const S_COUNT: u32 = L_COUNT * N_COUNT;

/// `(composed, base, mark)` for every kana in U+3040..U+30FF whose NFD is two characters.
const KANA: [(char, char, char); 58] = [
    ('\u{304C}', '\u{304B}', '\u{3099}'),
    ('\u{304E}', '\u{304D}', '\u{3099}'),
    ('\u{3050}', '\u{304F}', '\u{3099}'),
    ('\u{3052}', '\u{3051}', '\u{3099}'),
    ('\u{3054}', '\u{3053}', '\u{3099}'),
    ('\u{3056}', '\u{3055}', '\u{3099}'),
    ('\u{3058}', '\u{3057}', '\u{3099}'),
    ('\u{305A}', '\u{3059}', '\u{3099}'),
    ('\u{305C}', '\u{305B}', '\u{3099}'),
    ('\u{305E}', '\u{305D}', '\u{3099}'),
    ('\u{3060}', '\u{305F}', '\u{3099}'),
    ('\u{3062}', '\u{3061}', '\u{3099}'),
    ('\u{3065}', '\u{3064}', '\u{3099}'),
    ('\u{3067}', '\u{3066}', '\u{3099}'),
    ('\u{3069}', '\u{3068}', '\u{3099}'),
    ('\u{3070}', '\u{306F}', '\u{3099}'),
    ('\u{3071}', '\u{306F}', '\u{309A}'),
    ('\u{3073}', '\u{3072}', '\u{3099}'),
    ('\u{3074}', '\u{3072}', '\u{309A}'),
    ('\u{3076}', '\u{3075}', '\u{3099}'),
    ('\u{3077}', '\u{3075}', '\u{309A}'),
    ('\u{3079}', '\u{3078}', '\u{3099}'),
    ('\u{307A}', '\u{3078}', '\u{309A}'),
    ('\u{307C}', '\u{307B}', '\u{3099}'),
    ('\u{307D}', '\u{307B}', '\u{309A}'),
    ('\u{3094}', '\u{3046}', '\u{3099}'),
    ('\u{309E}', '\u{309D}', '\u{3099}'),
    ('\u{30AC}', '\u{30AB}', '\u{3099}'),
    ('\u{30AE}', '\u{30AD}', '\u{3099}'),
    ('\u{30B0}', '\u{30AF}', '\u{3099}'),
    ('\u{30B2}', '\u{30B1}', '\u{3099}'),
    ('\u{30B4}', '\u{30B3}', '\u{3099}'),
    ('\u{30B6}', '\u{30B5}', '\u{3099}'),
    ('\u{30B8}', '\u{30B7}', '\u{3099}'),
    ('\u{30BA}', '\u{30B9}', '\u{3099}'),
    ('\u{30BC}', '\u{30BB}', '\u{3099}'),
    ('\u{30BE}', '\u{30BD}', '\u{3099}'),
    ('\u{30C0}', '\u{30BF}', '\u{3099}'),
    ('\u{30C2}', '\u{30C1}', '\u{3099}'),
    ('\u{30C5}', '\u{30C4}', '\u{3099}'),
    ('\u{30C7}', '\u{30C6}', '\u{3099}'),
    ('\u{30C9}', '\u{30C8}', '\u{3099}'),
    ('\u{30D0}', '\u{30CF}', '\u{3099}'),
    ('\u{30D1}', '\u{30CF}', '\u{309A}'),
    ('\u{30D3}', '\u{30D2}', '\u{3099}'),
    ('\u{30D4}', '\u{30D2}', '\u{309A}'),
    ('\u{30D6}', '\u{30D5}', '\u{3099}'),
    ('\u{30D7}', '\u{30D5}', '\u{309A}'),
    ('\u{30D9}', '\u{30D8}', '\u{3099}'),
    ('\u{30DA}', '\u{30D8}', '\u{309A}'),
    ('\u{30DC}', '\u{30DB}', '\u{3099}'),
    ('\u{30DD}', '\u{30DB}', '\u{309A}'),
    ('\u{30F4}', '\u{30A6}', '\u{3099}'),
    ('\u{30F7}', '\u{30EF}', '\u{3099}'),
    ('\u{30F8}', '\u{30F0}', '\u{3099}'),
    ('\u{30F9}', '\u{30F1}', '\u{3099}'),
    ('\u{30FA}', '\u{30F2}', '\u{3099}'),
    ('\u{30FE}', '\u{30FD}', '\u{3099}'),
];

fn kana_composed(base: char, mark: char) -> Option<char> {
    KANA.iter()
        .find(|(_, known_base, known_mark)| *known_base == base && *known_mark == mark)
        .map(|(composed, _, _)| *composed)
}

fn kana_parts(composed: char) -> Option<(char, char)> {
    KANA.iter()
        .find(|(known, _, _)| *known == composed)
        .map(|(_, base, mark)| (*base, *mark))
}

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

/// `text` with every Hangul jamo run and voiced kana pair composed.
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
            let pair = (char::from_u32(*last), char::from_u32(c));
            if let (Some(base), Some(mark)) = pair {
                if let Some(composed) = kana_composed(base, mark) {
                    *last = u32::from(composed);
                    continue;
                }
            }
        }
        out.push(c);
    }
    out.into_iter().filter_map(char::from_u32).collect()
}

/// `text` with every Hangul syllable split into its jamo and every voiced kana into its pair.
pub(crate) fn decompose(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 2);
    for c in text.chars() {
        let code = u32::from(c);
        if let Some((base, mark)) = kana_parts(c) {
            out.push(base);
            out.push(mark);
            continue;
        }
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
